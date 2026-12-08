import { createHash } from 'node:crypto';
import { transaction } from './postgres-products.mjs';
import { QuantityError, readProductArchive } from './quantity-archive.mjs';
import { ListingContextError, readListingTarget } from './listing-context.mjs';

export const keywordCountries = ['DE', 'ES', 'FR', 'IT', 'UK'];
const categories = ['unclassified', 'core', 'long-tail', 'competitor', 'negative'];
const maxTerms = 5000;
const keyFor = term => term.trim().normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ');
const hash = input => createHash('sha256').update(input).digest('hex');

class KeywordError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function validateScope({ workspace, product, country }) {
  if (![workspace, product].every(id => typeof id === 'string' && id.length > 0 && id.length <= 200)
      || !keywordCountries.includes(country)) throw new KeywordError('项目、产品或站点无效。');
}

function markdownKeywords(source) {
  const headings = [
    [/^(?:精准)?核心(?:关键词|词)$/u, 'core'],
    [/^长尾(?:关键词|词)$/u, 'long-tail'],
    [/^(?:[\p{Script=Han}]{1,5}站)?竞品(?:关键词|词|asin)$/iu, 'competitor'],
    [/^(?:否定|排除)(?:关键词|词)$/u, 'negative'],
  ];
  let category = 'unclassified';
  let fence = '';
  return source.split(/\r\n?|\n/u).flatMap((value, index) => {
    let term = value.trim();
    const marker = term.match(/^(`{3,}|~{3,})/u)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = '';
      return [];
    }
    if (fence || !term || /^(?:<!--|\[.+\]:\s|>|https?:\/\/|[-*_]{3,}$)/u.test(term)) return [];
    const heading = term.replace(/^#{1,6}\s+/u, '').replace(/[*_`：:]/gu, '').trim();
    const found = headings.find(([pattern]) => pattern.test(heading));
    if (found || /^#{1,6}\s/u.test(term)) {
      category = found?.[1] ?? 'unclassified';
      return [];
    }
    if (term.startsWith('|')) {
      term = term.split('|')[1]?.trim() ?? '';
      if (!term || /^(?:[:\s-]+|关键词|keyword|搜索词)$/iu.test(term)) return [];
    }
    term = term.replace(/^(?:[-*+]\s+|\d+[.)]\s+)/u, '').trim();
    const wrapped = term.match(/^(\*\*|`)(.+)\1$/u);
    return [{ term: wrapped?.[2] ?? term, line: index + 1, category }];
  }).filter(row => row.term);
}

function parseEdit(edit) {
  if (!edit || typeof edit.operationId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(edit.operationId)
      || !Number.isSafeInteger(edit.revision) || edit.revision < 0) {
    throw new KeywordError('请求标识或修订号无效。');
  }
  if (edit.action === 'classify' && typeof edit.key === 'string' && edit.key.length <= 500 && categories.includes(edit.category)) {
    return { action: 'classify', key: edit.key, category: edit.category };
  }
  if (edit.action === 'skill-classify' && typeof edit.sku === 'string' && edit.sku.trim() && edit.sku.length <= 200) {
    return { action: 'skill-classify', sku: edit.sku };
  }
  if (edit.action !== 'import' || typeof edit.text !== 'string' || edit.text.length > 60000
      || typeof edit.source !== 'string' || !edit.source.trim() || edit.source.length > 200) {
    throw new KeywordError('请填写来源和关键词，每行一条，最多 60000 个字符。');
  }
  const lines = edit.format === 'markdown' && /\.md$/iu.test(edit.source.trim())
    ? markdownKeywords(edit.text)
    : edit.text.split(/\r\n?|\n/u).map((value, index) => ({ term: value.trim(), line: index + 1 }))
      .filter(row => row.term);
  if (!lines.length || lines.length > maxTerms || lines.some(row => row.term.length > 250 || keyFor(row.term).length > 500)) {
    throw new KeywordError('请输入 1–5000 行关键词，每条最多 250 个字符。');
  }
  return { action: 'import', source: edit.source.trim(), sha256: hash(edit.text), lines };
}

async function assertProduct(db, { workspace, product }, lock) {
  const { rowCount } = await db.query(`
    SELECT p.id FROM amazon_quantity.products p WHERE p.workspace_id = $1 AND p.id = $2
      AND NOT EXISTS (SELECT 1 FROM amazon_quantity.management_trash t
        WHERE (t.kind = 'workspace' AND t.entity_id = $1) OR (t.kind = 'product' AND t.entity_id = $2))
    ${lock ? 'FOR UPDATE OF p' : ''}`, [workspace, product]);
  if (!rowCount) throw new KeywordError('在此项目找不到该产品。', 404);
}

function keepFirst(entries, term, source, category = 'unclassified') {
  if (typeof term !== 'string' || !term.trim()) return;
  const key = keyFor(term);
  if (!entries.has(key)) entries.set(key, { key, term: term.trim(), category, source });
}

// Callers verify product ownership in this transaction before reading.
export async function readSiteKeywords(db, { workspace, product, country }, archiveSnapshot) {
  const { rows: [saved] } = await db.query(`
    SELECT revision, entries FROM amazon_quantity.keyword_libraries
    WHERE workspace_id=$1 AND product_id=$2 AND country=$3`, [workspace, product, country]);
  if (saved) return saved;
  const { versions: [current] } = archiveSnapshot ?? await readProductArchive(db, 'amazon_quantity', workspace, product);
  if (!current) return { revision: 0, entries: [] };
  if (current.content === null) throw new KeywordError('档案超出读取上限，无法安全迁入已有关键词。', 409);
  const archive = JSON.parse(current.content);
  const entries = new Map();
  const override = archive.keyword_overrides?.[country];
  if (override != null) {
    if (typeof override.text !== 'string') throw new KeywordError('已有关键词覆盖记录格式异常。', 409);
    for (const [index, term] of override.text.split(/\r\n?|\n/u).entries()) {
      keepFirst(entries, term, { kind: 'archive-override', label: '迁入的人工关键词', version: current.version, line: index + 1 });
    }
  } else {
    for (const library of archive.keyword_libraries ?? []) {
      if (library.country !== country) continue;
      for (const [index, entry] of library.entries.entries()) {
        keepFirst(entries, entry?.text, { kind: 'archive', label: library.filename ?? '迁入档案',
          assetId: library.asset_id ?? null, locator: entry?.locator ?? null, sha256: library.sha256 ?? null,
          version: current.version, line: index + 1 });
      }
    }
  }
  return { revision: 0, entries: [...entries.values()] };
}

export function createKeywordLibrary(pool, { classifier, rule } = {}) {
  return {
    async read(scope) {
      validateScope(scope);
      return transaction(pool, async db => {
        await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
        await assertProduct(db, scope, false);
        return readSiteKeywords(db, scope);
      });
    },
    async save(scope, edit, signal) {
      validateScope(scope);
      const action = parseEdit(edit);
      const fingerprint = hash(JSON.stringify([edit.revision, action]));
      const scopeArgs = [scope.workspace, scope.product, scope.country];
      async function readReceipt(db) {
        const { rows: [prior] } = await db.query(`
          SELECT request_hash, result FROM amazon_quantity.keyword_receipts
          WHERE workspace_id=$1 AND product_id=$2 AND country=$3 AND operation_id=$4`, [...scopeArgs, edit.operationId]);
        if (prior) {
          if (prior.request_hash !== fingerprint) throw new KeywordError('请求标识已用于另一项操作。', 409);
          return prior.result;
        }
        return null;
      }
      let classification;
      if (action.action === 'skill-classify') {
        if (!classifier || !rule) throw new KeywordError('此实例未启用词库 Skill。', 409);
        const snapshot = await transaction(pool, async db => {
          await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
          await assertProduct(db, scope, false);
          const prior = await readReceipt(db);
          if (prior) return { prior };
          const library = await readSiteKeywords(db, scope);
          if (library.revision !== edit.revision) throw new KeywordError('关键词库已更新，请重新读取后再保存。', 409);
          return { pending: library.entries.filter(entry => entry.category === 'unclassified' &&
            !entry.classification).slice(0, 60) };
        });
        if (snapshot.prior) return snapshot.prior;
        if (!snapshot.pending.length) throw new KeywordError('没有尚未按 Skill 处理的未分类词。', 409);
        signal?.throwIfAborted();
        classification = await classifier({ ...scope, sku: action.sku }, snapshot.pending, signal);
      }
      return transaction(pool, async db => {
        await assertProduct(db, scope, true);
        const prior = await readReceipt(db);
        if (prior) return prior;
        signal?.throwIfAborted();
        const library = await readSiteKeywords(db, scope);
        if (library.revision !== edit.revision) throw new KeywordError('关键词库已更新，请重新读取后再保存。', 409);
        const entries = new Map(library.entries.map(entry => [entry.key, entry]));
        let added = 0;
        if (action.action === 'import') {
          for (const { term, line, category } of action.lines) {
            keepFirst(entries, term, { kind: 'import', label: action.source, sha256: action.sha256, line }, category);
          }
          added = entries.size - library.entries.length;
        } else if (classification) {
          await readListingTarget(db, { ...scope, sku: action.sku }, { lock: true });
          for (const { key, category, reason, negativeMatch } of classification.entries) {
            const entry = entries.get(key);
            if (!entry || entry.category !== 'unclassified' || entry.classification) {
              throw new KeywordError('只可更新未分类且未处理的关键词。', 409);
            }
            entries.set(key, { ...entry, category, classification: { sku: action.sku, reason,
              ...(negativeMatch && { negativeMatch }), ruleSet: rule.stamp } });
          }
        } else {
          const entry = entries.get(action.key);
          if (!entry) throw new KeywordError('找不到要分类的关键词。', 404);
          const { classification: old, ...original } = entry;
          entries.set(action.key, { ...original, category: action.category });
        }
        if (entries.size > maxTerms) throw new KeywordError('此站点的关键词库超过 5000 条上限。', 409);
        const revision = library.revision + 1;
        await db.query(`
          INSERT INTO amazon_quantity.keyword_libraries (workspace_id,product_id,country,revision,entries)
          VALUES ($1,$2,$3,$4,$5) ON CONFLICT (workspace_id,product_id,country)
          DO UPDATE SET revision=excluded.revision, entries=excluded.entries`,
        [...scopeArgs, revision, JSON.stringify([...entries.values()])]);
        const result = { revision, total: entries.size, added,
          duplicates: action.action === 'import' ? action.lines.length - added : 0,
          ...(classification && { processed: classification.entries.length, ruleSet: rule.stamp, model: classification.model ?? null }) };
        await db.query(`
          INSERT INTO amazon_quantity.keyword_receipts VALUES ($1,$2,$3,$4,$5,$6)`,
        [...scopeArgs, edit.operationId, fingerprint, result]);
        signal?.throwIfAborted();
        return result;
      });
    },
  };
}

export function keywordLibraryHandler(library) {
  const json = (value, status = 200) => Response.json(value, { status, headers: { 'cache-control': 'no-store' } });
  return async request => {
    const params = new URL(request.url).searchParams;
    const scope = Object.fromEntries(['workspace', 'product', 'country'].map(key => [key, params.get(key)]));
    try {
      if (request.method === 'GET') return json(await library.read(scope));
      const body = await request.text();
      if (body.length > 400000) return json({ error: '关键词请求过大。' }, 413);
      let parsed;
      try { parsed = JSON.parse(body); }
      catch { throw new KeywordError('关键词请求格式无效。'); }
      return json(await library.save(scope, parsed, request.signal));
    } catch (error) {
      if (error instanceof KeywordError) return json({ error: error.message }, error.status);
      if (error instanceof ListingContextError) return json({ error: error.message }, error.status);
      if (error instanceof QuantityError) return json({ error: '产品档案有冲突，请核对后再导入。' }, 409);
      return json({ error: '暂时无法读取或保存关键词。' }, 503);
    }
  };
}
