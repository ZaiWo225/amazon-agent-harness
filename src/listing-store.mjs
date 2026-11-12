import { mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { renderListingHTML } from './listing-html.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };

// Deliberately limited to the two isolated demo records, not a production product API.
function validateDocument(id, document) {
  if (!document || typeof document !== 'object' || Array.isArray(document)) fail('文案格式无效');
  if (JSON.stringify(document).length > 100000) fail('文案过大');
  if (document.demo !== true || document.site !== id.toUpperCase()) fail('仅支持对应站点的示例文案');
  if (!Array.isArray(document.variants) || document.variants.length !== 1 || document.variants[0].sku !== 'DEMO-GY-20') fail('示例 SKU 不匹配');
  const variant = document.variants[0];
  if (!Array.isArray(variant.bullets) || variant.bullets.length !== 5) fail('请填写五点描述');
  const strings = [document.productName, document.language, variant.titlePart1, variant.descriptionHtml, variant.searchTerms, ...variant.bullets.map(b => b?.text)];
  if (strings.some(value => typeof value !== 'string' || !value.trim())) fail('请填写标题、五点、描述和 Search Terms');
}

export function createListingStore(root) {
  if (root instanceof URL) root = fileURLToPath(root);
  function directory(id) {
    if (!['uk', 'de'].includes(id)) fail('未知示例文案');
    return join(root, id);
  }
  function index(id) {
    try { return JSON.parse(readFileSync(join(directory(id), 'index.json'), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  }
  function read(id, previous = false) {
    const versions = index(id);
    const entry = versions[previous ? 1 : 0];
    if (!entry) return { currentHash: versions[0]?.hash ?? null, entry: null };
    const html = readFileSync(join(directory(id), `${entry.hash}.html`), 'utf8');
    if (digest(html) !== entry.hash) fail('HTML 文件校验失败', 500);
    return { currentHash: versions[0].hash, entry: { ...entry, html } };
  }
  function save(id, document, expectedHash) {
    const dir = directory(id);
    validateDocument(id, document);
    const html = renderListingHTML(document);
    const hash = digest(html);
    const versions = index(id);
    if (versions[0]?.hash === hash) return read(id);
    if (expectedHash !== (versions[0]?.hash ?? null)) fail('文案已被其他窗口更新，请重新打开再保存', 409);
    mkdirSync(dir, { recursive: true });
    const entry = { hash, savedAt: new Date().toISOString(), document };
    const next = [entry, ...versions.filter(v => v.hash !== hash)].slice(0, 2);
    const temporary = join(dir, `.index-${randomUUID()}.tmp`);
    // Immutable content first; atomic index replacement is the commit point.
    writeFileSync(join(dir, `${hash}.html`), html, 'utf8');
    writeFileSync(temporary, JSON.stringify(next), 'utf8');
    renameSync(temporary, join(dir, 'index.json'));
    for (const name of readdirSync(dir)) {
      if (/^[a-f0-9]{64}\.html$/.test(name) && !next.some(v => name === `${v.hash}.html`)) unlinkSync(join(dir, name));
    }
    return read(id);
  }
  return { read, save };
}

export function listingHandler(store) {
  return async request => {
    try {
      const text = await request.text();
      if (Buffer.byteLength(text) > 150000) fail('文案过大', 413);
      let body;
      try { body = JSON.parse(text); } catch { fail('请求格式无效'); }
      let result;
      if (body.action === 'read') result = store.read(body.id, body.previous === true);
      else if (body.action === 'save') result = store.save(body.id, body.document, body.expectedHash);
      else fail('未知操作');
      return Response.json(result, { headers: { 'cache-control': 'no-store' } });
    } catch (error) {
      return Response.json({ error: error.status ? error.message : '无法读写 HTML 文件，请检查服务器日志与数据目录' }, { status: error.status || 500, headers: { 'cache-control': 'no-store' } });
    }
  };
}
