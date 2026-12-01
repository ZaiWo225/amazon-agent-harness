import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { renderListingHTML } from '../src/listing-html.mjs';
import { createListingStore, listingHandler } from '../src/listing-store.mjs';

const sample = title => ({
  demo: true, productName: 'Example', site: 'UK', language: 'English', parentTitle: 'Example parent',
  variants: [{ sku: 'DEMO-GY-20', color: 'Grey', size: 'Example size', titlePart1: title,
    bullets: Array.from({ length: 5 }, (_, i) => ({ text: `Example ${i + 1}` })),
    descriptionHtml: '<p>Example description</p>', searchTerms: '中文' }],
});

test('family HTML renders independent bilingual fields and keeps review notes separate', () => {
  const listing = sample('Example XL');
  const [primary] = listing.variants;
  listing.plainText = true;
  listing.parent = { ...primary, titlePart1: 'Example family', searchTerms: 'private-parent-terms' };
  listing.variants = [
    { ...primary, titleZh: '大号', titlePart2: 'Large size', highlightsZh: '宽面',
      descriptionHtml: 'Paragraph one.\n\nParagraph two.', descriptionZh: '描述对照' },
    { ...primary, sku: 'DEMO-S', titlePart1: 'Example S', titleZh: '小号' },
  ];
  listing.review = [{ label: 'DEMO-S', items: ['待确认 <配件>'] }];
  const html = renderListingHTML(listing);
  assert.match(html, /href="#parent".*href="#sku-0".*href="#sku-1"/u);
  assert.match(html, /Item Name[\s\S]*Example XL[\s\S]*大号[\s\S]*Item Highlights[\s\S]*Large size/u);
  assert.match(html, /Product Description[\s\S]*Paragraph one\.\n\nParagraph two\./u);
  assert.match(html, /上架前待确认[\s\S]*待确认 &lt;配件&gt;/u);
  assert.doesNotMatch(html, /private-parent-terms|复制 HTML/u);
});

test('standalone HTML follows reference structure and escapes untrusted content', () => {
  const payload = sample('</script><img src=x onerror=alert(1)>');
  payload.variants[0].descriptionHtml = '<p>Safe</p><script>alert(1)</script><img onerror=x><b onclick=x>bad</b>';
  const html = renderListingHTML(payload);
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /产品概述与变体结构/);
  assert.match(html, /父体通用标题/);
  assert.match(html, /Bullet 5/);
  assert.match(html, /UTF-8 6 字节/);
  assert.match(html, /<p>Safe<\/p>/);
  assert.doesNotMatch(html, /<img|<b onclick|<script>alert/);
  assert.equal((html.match(/<script>/g) || []).length, 1);
  assert.match(html, /示例文案/);
  assert.match(html, /不代表已通过平台合规审核/);
});

test('HTML store survives new process, rejects stale edits, retries safely and retains only two versions', () => {
  const root = mkdtempSync(join(tmpdir(), 'listing-test-'));
  try {
    const store = createListingStore(root);
    assert.equal(store.read('uk').entry, null);
    const a = store.save('uk', sample('First'), null);
    const b = store.save('uk', sample('Second'), a.currentHash);
    assert.equal(store.save('uk', sample('Second'), null).currentHash, b.currentHash);
    assert.throws(() => store.save('uk', sample('Stale'), a.currentHash), { status: 409 });
    const c = store.save('uk', sample('Third'), b.currentHash);
    assert.equal(store.read('uk', true).entry.document.variants[0].titlePart1, 'Second');
    assert.equal(readdirSync(join(root, 'uk')).filter(name => name.endsWith('.html')).length, 2);
    assert.equal(readFileSync(join(root, 'uk', c.currentHash + '.html'), 'utf8'), c.entry.html);
    const moduleUrl = new URL('../src/listing-store.mjs', import.meta.url).href;
    const script = `import {createListingStore} from ${JSON.stringify(moduleUrl)}; console.log(createListingStore(${JSON.stringify(root)}).read('uk').currentHash);`;
    assert.equal(execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' }).trim(), c.currentHash);
    assert.throws(() => store.read('../escape'), { status: 400 });
    assert.throws(() => store.save('de', sample('Wrong site'), null), { status: 400 });
    assert.throws(() => store.save('uk', { ...sample('Wrong SKU'), variants: [] }, null), { status: 400 });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('API returns bounded errors and structured receipt', async () => {
  const root = mkdtempSync(join(tmpdir(), 'listing-api-'));
  try {
    const handle = listingHandler(createListingStore(root));
    const request = body => new Request('http://localhost/api/commerce/listing', { method: 'POST', body: JSON.stringify(body) });
    assert.equal((await handle(request({ action: 'save', id: 'uk', document: sample('First'), expectedHash: null }))).status, 200);
    assert.equal((await handle(request({ action: 'save', id: 'uk', document: sample('Conflict'), expectedHash: null }))).status, 409);
    assert.equal((await handle(request({ action: 'read', id: '../../etc' }))).status, 400);
    assert.equal((await handle(new Request('http://localhost/api/commerce/listing', { method: 'POST', body: 'x'.repeat(150001) }))).status, 413);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
