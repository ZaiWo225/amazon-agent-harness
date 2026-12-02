import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { renderListingHTML } from '../src/listing-html.mjs';
import { createListingStore, listingHandler } from '../src/listing-store.mjs';
import { presentImagePlan } from '../src/image-planning.mjs';
import { findUnverifiedClaim, fitSkillDescription, fitSkillHighlights, fitSkillSearchTerms,
  scopedSkillSupplement, validateSkillDescription } from '../src/listing-writing-skill.mjs';

const sample = title => ({
  demo: true, productName: 'Example', site: 'UK', language: 'English', parentTitle: 'Example parent',
  variants: [{ sku: 'DEMO-GY-20', color: 'Grey', size: 'Example size', titlePart1: title,
    bullets: Array.from({ length: 5 }, (_, i) => ({ text: `Example ${i + 1}` })),
    descriptionHtml: '<p>Example description</p>', searchTerms: '中文' }],
});

test('image plans with unverified pack quantity keep fit copy and suppress paired quantity copy', () => {
  const image = { prompt: 'Use a photograph.', negativePrompt: 'watermark, Avoid watermark, stray items.',
    overlay: ['900 x 60 x 20 mm', '1 x rubber ramp'], overlayZh: ['尺寸 900 x 60 x 20 mm', '斜坡垫1条'],
    contentBody: 'Measure the gap first. The package includes one rubber ramp.' };
  const saved = { ruleHashes: {}, facts: [], main: image, gallery: [image], aplus: [image], gaps: ['packQuantity 待查'] };
  const view = presentImagePlan(saved);
  assert.deepEqual(view.aplus[0].overlay, ['900 x 60 x 20 mm']);
  assert.deepEqual(view.aplus[0].overlayZh, ['尺寸 900 x 60 x 20 mm']);
  assert.equal(view.aplus[0].contentBody, 'Measure the gap first.');
  assert.equal(view.aplus[0].negativePrompt, 'watermark, stray items');
  const verified = presentImagePlan({ ...saved, facts: [{ id: 'sku.pack_quantity' }] });
  assert.deepEqual(verified.aplus[0].overlay, image.overlay);
});

test('Skill report keeps source, bilingual preview and grouped bullet fields independently copyable', () => {
  const listing = sample('Example Small');
  listing.writingSkill = 'local-skill-hash';
  const [variant] = listing.variants;
  variant.descriptionHtml = Array.from({ length: 6 }, (_, i) => `<b>Heading ${i + 1}</b><br>${'Practical product information. '.repeat(7)}`).join('<br><br>');
  variant.descriptionZh = Array.from({ length: 6 }, (_, i) => `<b>标题 ${i + 1}</b><br>商品资料`).join('<br><br>');
  variant.searchTerms = 'entry';
  variant.termNotes = [{ word: 'entry', zh: '入口', supplemental: true }];
  validateSkillDescription(variant.descriptionHtml, variant.descriptionZh);
  assert.throws(() => validateSkillDescription(variant.descriptionHtml.replace('<b>', '<b onclick=x>'), variant.descriptionZh), /受限 HTML/);
  assert.throws(() => validateSkillDescription(variant.descriptionHtml, 'One paragraph'), /六段/);
  const html = renderListingHTML(listing);
  assert.match(html, /整组五点[\s\S]*Example 1\nExample 2\nExample 3\nExample 4\nExample 5/u);
  assert.equal((html.match(/class="desc-pair"/g) ?? []).length, 6);
  assert.match(html, /&lt;b&gt;Heading 1&lt;\/b&gt;[\s\S]*<b>Heading 1<\/b>/u);
  assert.match(html, /entry（入口 · 补充词）/u);
});

test('Skill search terms fit the UTF-8 band from ordered candidates', () => {
  const candidates = Array.from({ length: 30 }, (_, i) => 'moté' + String.fromCharCode(97 + i));
  const safe = candidates.map((term, index) => term + 'exemple' + (index % 2 ? 's' : ''));
  const chosen = fitSkillSearchTerms(safe);
  assert.ok(Buffer.byteLength(chosen.join(' ')) >= 230 && Buffer.byteLength(chosen.join(' ')) <= 240);
  assert.deepEqual(chosen, safe.filter(term => chosen.includes(term)));
  assert.throws(() => fitSkillSearchTerms(['plancher', 'entrée']), /不足 230/u);
});

test('Skill description can drop excess inline emphasis without changing German pack and dimension text', () => {
  const section = '<b>Montage</b><br>' + '<b>Für passende Innentüren.</b> '.repeat(9);
  const en = Array(6).fill(section).join('<br><br>');
  const zh = Array(6).fill('<b>安装</b><br><b>适用于匹配的室内门。</b>').join('<br><br>');
  assert.ok(en.length > 1800);
  const fitted = fitSkillDescription(en, zh, 'de-DE');
  validateSkillDescription(fitted.english, fitted.chinese);
  const plain = value => value.replace(/<\/?b>/gu, '');
  assert.equal(plain(fitted.english), plain(en));
  assert.equal(plain(fitted.chinese), plain(zh));
  assert.equal((fitted.english.match(/<b>Montage<\/b>/gu) ?? []).length, 6);
});

test('Skill description can shorten aligned usage text while keeping six sections and specifications', () => {
  const section = '<b>Practical notes</b><br>' + 'Example product information to check before use. '.repeat(5);
  const en = [section, section,
    '<b>Usage</b><br>Check the fit before you leave the ramp in place. ' +
    'Consider everyday use and check the approach for clear space. '.repeat(10),
    section, section, section].join('<br><br>');
  const zh = ['产品概述', '特点', '<b>场景</b><br>确认合适。' + '核对通行空间。'.repeat(10),
    '规格', '适配', '包装'].join('<br><br>');
  const fitted = fitSkillDescription(en, zh);
  validateSkillDescription(fitted.english, fitted.chinese);
  assert.ok(fitted.english.length < en.length);
  assert.ok(fitted.chinese.length < zh.length);
  assert.equal(fitted.english.split('<br><br>')[3], section);
  assert.equal(fitted.chinese.split('<br><br>')[3], '规格');
});

test('Skill highlights shorten overlong bilingual groups together', () => {
  const first = ['Ribbed rubber finish', 'For low changes in floor height', 'Suitable for slim thresholds'];
  const extended = first.concat('Long additional information about planning the position');
  assert.deepEqual(fitSkillHighlights(extended.join(', '), '条纹表面，低高差，窄门槛，摆放提示'), {
    english: first.join(', '), chinese: '条纹表面，低高差，窄门槛',
  });
});

test('Unconfirmed terms are matched across word separators within the configured product and site', () => {
  const supplemental = { workspace: 'w', product: 'p', country: 'UK', unverifiedClaims: ['self adhesive', '胶贴'] };
  assert.equal(scopedSkillSupplement({ supplemental }, supplemental), supplemental);
  assert.equal(scopedSkillSupplement({ supplemental }, { ...supplemental, country: 'DE' }), null);
  assert.equal(findUnverifiedClaim('Self-adhesive strip', supplemental.unverifiedClaims), 'self adhesive');
  assert.equal(findUnverifiedClaim('配双面胶贴', supplemental.unverifiedClaims), '胶贴');
  assert.equal(findUnverifiedClaim('Rubber ramp', supplemental.unverifiedClaims), undefined);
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
