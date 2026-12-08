import { keywordCountries, readSiteKeywords } from './keyword-library.mjs';
import { transaction } from './postgres-products.mjs';
import { QuantityError, readProductArchive } from './quantity-archive.mjs';

export class ListingContextError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const present = value => typeof value === 'string' && value.trim() &&
  !/^(unknown|待确认|未知|待补充)$/iu.test(value.trim());
const records = value => Array.isArray(value) ? value.filter(row => row && typeof row === 'object') : [];
const inScope = (row, code) => Array.isArray(row.sku_codes) &&
  (row.sku_codes.length === 0 || row.sku_codes.includes(code));

export async function readListingTarget(db, scope, { lock = false } = {}) {
  const { workspace, product, sku, country } = scope;
  const ids = sku === null ? [workspace, product] : [workspace, product, sku];
  if (!ids.every(id => typeof id === 'string' && id.trim() && id.length <= 200)
    || !keywordCountries.includes(country)) {
    throw new ListingContextError('项目、产品、SKU 或站点无效。', 400);
  }
  if (sku === null) {
    const { rows: [target] } = await db.query(`
      SELECT p.name AS product_name FROM amazon_quantity.products p
      JOIN amazon_quantity.workspaces w ON w.id = p.workspace_id
      WHERE w.id = $1 AND p.id = $2 AND NOT EXISTS (
        SELECT 1 FROM amazon_quantity.management_trash t
        WHERE (t.kind = 'workspace' AND t.entity_id = w.id) OR (t.kind = 'product' AND t.entity_id = p.id))
      ${lock ? 'FOR UPDATE OF p' : ''}`, [workspace, product]);
    if (!target) throw new ListingContextError('在指定项目中找不到可用的产品。', 404);
    const { rows } = await db.query(`
      SELECT s.id, s.code FROM amazon_quantity.skus s WHERE s.product_id = $1
      AND NOT EXISTS (SELECT 1 FROM amazon_quantity.management_trash t WHERE t.kind = 'sku' AND t.entity_id = s.id)
      ORDER BY s.code, s.id`, [product]);
    if (!rows.length) throw new ListingContextError('此产品暂无有效 SKU。', 409);
    return { ...target, skus: rows };
  }
  const { rows: [target] } = await db.query(`
    SELECT p.name AS product_name, s.code AS sku_code, f.pack_quantity::int, f.source, f.revision
    FROM amazon_quantity.products p
    JOIN amazon_quantity.workspaces w ON w.id = p.workspace_id
    JOIN amazon_quantity.skus s ON s.product_id = p.id
    LEFT JOIN amazon_quantity.agent_facts f ON f.sku_id = s.id
    WHERE w.id = $1 AND p.id = $2 AND s.id = $3
      AND NOT EXISTS (SELECT 1 FROM amazon_quantity.management_trash t
        WHERE (t.kind = 'workspace' AND t.entity_id = w.id)
          OR (t.kind = 'product' AND t.entity_id = p.id)
          OR (t.kind = 'sku' AND t.entity_id = s.id))
    ${lock ? 'FOR UPDATE OF p, s' : ''}`, [workspace, product, sku]);
  if (!target) throw new ListingContextError('在指定项目和产品中找不到可用的 SKU。', 404);
  return target;
}

function readArchiveFacts(archive, { sku }, target, reference) {
  const facts = [];
  const sources = new Map(records(archive.source_manifest).map(source => [source.asset_id, source]));
  const add = (path, label, value, item, confirmation) => {
    const refs = records(item?.evidence);
    const evidence = refs.filter(ref => sources.get(ref.asset_id)?.source_role !== 'research_reference');
    // Direct user confirmation is evidence for this value even if a migrated record carries older research references.
    if (refs.length !== evidence.length && confirmation?.source !== 'user') return;
    facts.push({ id: path, label, value, source: {
      ...reference, path, confirmation: confirmation ?? null,
      evidence: evidence.map(({ asset_id, locator, quote }) => {
        const source = sources.get(asset_id);
        return { assetId: asset_id, locator, quote, filename: source?.filename, sha256: source?.sha256 };
      }),
    } });
  };
  const product = archive.product;
  for (const [field, label] of Object.entries({ brand: '品牌', description: '产品简介' })) {
    const confirmation = product?.field_confirmations?.[field] ?? product?.manual_fields?.[field];
    if (confirmation?.source === 'user' && present(product[field]) &&
        !(field === 'description' && records(archive.skus).some(row => row.id === sku && row.pack_contents_pending))) {
      add(`product.${field}`, label, product[field], product, confirmation);
    }
  }

  const variants = Array.isArray(archive.skus) ? archive.skus : [];
  const matches = sku === null ? [] : variants.filter(row => row?.id === sku);
  if (matches.length > 1 || (matches[0]?.code && matches[0].code !== target.sku_code)) {
    throw new ListingContextError('档案中的 SKU 标识有冲突，请核对档案。', 409);
  }
  const variant = matches[0];
  const confirmation = variant?.manual_confirmation ?? variant?.manual_edit;
  if (confirmation?.source === 'user') {
    const path = `skus[${variants.indexOf(variant)}]`;
    if (present(variant.size)) add(`${path}.size`, '尺寸', variant.size, variant, confirmation);
    if (present(variant.color)) add(`${path}.color`, '颜色', variant.color, variant, confirmation);
    if (!variant.pack_contents_pending && Array.isArray(variant.accessories) && variant.accessories.length && variant.accessories.every(present)) {
      add(`${path}.accessories`, '配件', variant.accessories, variant, confirmation);
    }
  }
  if (Array.isArray(archive.common_facts)) {
    for (const [index, row] of archive.common_facts.entries()) {
      const applies = sku === null ? Array.isArray(row?.sku_codes) && row.sku_codes.length === 0 :
        row && inScope(row, target.sku_code);
      if (variant?.pack_contents_pending && /包装|配件|装箱|套装|liefermeng|lieferumfang|verpackung|pack|accessor/i.test(row?.field ?? '')) continue;
      if (row?.status === 'confirmed' && applies && present(row.field) && present(row.value)) {
        add(`common_facts[${index}]`, row.field, row.value, row, row.manual_edit);
      }
    }
  }
  return facts;
}

async function readContext(db, scope, includeAllKeywords) {
  const { workspace, product, sku, country } = scope;
  const target = await readListingTarget(db, scope);
  if (target.skus?.length === 1) {
    const [only] = target.skus;
    const context = await readContext(db, { ...scope, sku: only.id }, includeAllKeywords);
    return { ...context, scope, skuCode: undefined, skuCodes: [only.code] };
  }
  const snapshot = await readProductArchive(db, 'amazon_quantity', workspace, product, { includeArtifactId: true });
  const [current] = snapshot.versions;
  if (current?.content === null) throw new ListingContextError('档案过大，无法读取写作资料。', 409);
  const archive = current ? JSON.parse(current.content) : {};
  const reference = current ? { kind: 'archive', artifactId: snapshot.artifactId, version: current.version } : null;
  const facts = readArchiveFacts(archive, scope, target, reference);
  if (target.pack_quantity != null) {
    facts.push({ id: 'sku.pack_quantity', label: '每包装数量', value: target.pack_quantity,
      source: { kind: 'sku-fact', skuId: sku, source: target.source, revision: target.revision } });
  }

  const library = await readSiteKeywords(db, scope, snapshot);
  const keywords = includeAllKeywords ? library.entries :
    library.entries.filter(entry => !['negative', 'competitor'].includes(entry.category) &&
      !(entry.category === 'unclassified' && entry.classification));
  const pending = records(archive.issues)
    .filter(row => inScope(row, target.sku_code) && present(row.text))
    .map(({ kind, text }) => ({ kind, text }));
  if (records(archive.skus).some(row => row.id === sku && row.pack_contents_pending)) {
    pending.push({ kind: 'packaging-review', text: '包装数量已更新。请复核配件数量、原始规格与历史文案，然后再上架。' });
  }
  if (!facts.some(fact => fact.id === 'product.brand')) pending.push({ kind: 'brand', text: '确认品牌名称或是否允许无品牌写作。' });
  if (!facts.length) pending.push({ kind: 'missing', text: '补充此 SKU 的已确认商品事实。' });
  if (!keywords.length) pending.push({ kind: 'missing', text: '补充该站点可供文案使用的关键词。' });

  return { scope: { workspace, product, sku, country }, productName: target.product_name, skuCode: target.sku_code,
    ...(target.skus && { skuCodes: target.skus.map(row => row.code) }),
    archive: reference, facts, keywordRevision: library.revision, keywords, pending };
}

export function readListingContext(pool, scope, { includeAllKeywords = false, includeSkuBaselines = false } = {}) {
  return transaction(pool, async db => {
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    const context = await readContext(db, scope, includeAllKeywords);
    if (!includeSkuBaselines || scope.sku !== null || context.skuCodes.length <= 1) return context;
    const { skus } = await readListingTarget(db, scope);
    const common = new Set(context.facts.map(fact => fact.id));
    const skuBaselines = [];
    for (const [index, sku] of skus.entries()) {
      const variant = await readContext(db, { ...scope, sku: sku.id }, false);
      const facts = variant.facts.filter(fact => !common.has(fact.id)).map(fact => ({
        ...fact, id: `variant[${index}].${fact.id}`, baseId: fact.id, skuCode: sku.code,
      }));
      skuBaselines.push({ sku: sku.code, facts });
    }
    return { ...context, skuBaselines };
  });
}

export function readListingFamily(pool, scope) {
  return transaction(pool, async db => {
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    if (scope.sku === null) {
      const { skus } = await readListingTarget(db, scope);
      if (skus.length > 12) throw new ListingContextError('整款 Listing 最多支持 12 个有效 SKU。', 409);
      const contexts = [];
      for (const row of skus) contexts.push(await readContext(db, { ...scope, sku: row.id }, false));
      return contexts;
    }
    const primary = await readContext(db, scope, false);
    const { rows } = await db.query(`
      SELECT id FROM amazon_quantity.skus s WHERE product_id = $1 AND id <> $2
      AND NOT EXISTS (SELECT 1 FROM amazon_quantity.management_trash t
        WHERE t.kind = 'sku' AND t.entity_id = s.id)
      ORDER BY code, id LIMIT 12`, [scope.product, scope.sku]);
    if (rows.length > 11) throw new ListingContextError('整款 Listing 最多支持 12 个有效 SKU。', 409);
    const contexts = [primary];
    for (const row of rows) contexts.push(await readContext(db, { ...scope, sku: row.id }, false));
    return contexts;
  });
}

export function listingContextHandler(pool) {
  return async request => {
    const params = new URL(request.url).searchParams;
    const scope = Object.fromEntries(['workspace', 'product', 'sku', 'country'].map(key => [key, params.get(key)]));
    const headers = { 'cache-control': 'no-store' };
    try {
      return Response.json(await readListingContext(pool, scope), { headers });
    } catch (error) {
      if (error instanceof ListingContextError) {
        return Response.json({ error: error.message }, { status: error.status, headers });
      }
      if (error instanceof QuantityError) {
        return Response.json({ error: '产品档案异常或存在冲突。' }, { status: 409, headers });
      }
      return Response.json({ error: '暂时无法读取 Listing 写作资料。' }, { status: 503, headers });
    }
  };
}
