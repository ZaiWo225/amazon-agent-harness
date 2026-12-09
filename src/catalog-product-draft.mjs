import { createHash, randomUUID } from 'node:crypto';
import { CatalogIntakeError } from './catalog-intake-bundle.mjs';
import { writeProductIntakeArchive } from './quantity-archive.mjs';

const markets = new Set(['UK', 'DE', 'FR', 'IT', 'ES']);
const productFields = ['name', 'brand', 'market', 'description'];
const skuFields = ['name', 'size', 'color', 'packQuantity'];
export const maxCatalogSourceBytes = 20 * 1024 * 1024;

export function intakeText(value, limit, label, required = false, multiline = false) {
  if (typeof value !== 'string' && value != null) throw new CatalogIntakeError(label + '格式不正确。');
  const result = value?.trim() ?? '';
  const invalid = multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u : /[\x00-\x1f\x7f]/u;
  if (result.length > limit || invalid.test(result) || !result.isWellFormed() || (required && !result)) {
    throw new CatalogIntakeError(label + (required ? '必填，最多 ' : '最多 ') + limit + ' 个字符。');
  }
  return result;
}

function skuDetails(sku) {
  const quantity = sku.packQuantity;
  const hasQuantity = quantity !== '' && quantity != null;
  if (hasQuantity && (!['number', 'string'].includes(typeof quantity) ||
      !/^(?:[1-9]\d{0,2}|1000)$/u.test(String(quantity)))) {
    throw new CatalogIntakeError('每包装数量可留空，填写时须为 1–1000 的整数。');
  }
  return { name: intakeText(sku.name, 180, 'SKU 名称'), size: intakeText(sku.size, 150, '规格'),
    color: intakeText(sku.color, 100, '颜色'), packQuantity: hasQuantity ? Number(quantity) : null };
}

export function intakeProduct(input, full = false) {
  const name = intakeText(input?.name, 180, '商品名称', full);
  const brand = intakeText(input?.brand, 120, '品牌');
  const market = intakeText(input?.market, 2, '站点', full);
  const description = intakeText(input?.description, 4000, '商品描述', false, true);
  if (market && !markets.has(market)) throw new CatalogIntakeError('请选择可用的 Amazon 站点。');
  const rows = input?.skus ?? [];
  if (!Array.isArray(rows) || (full && !rows.length) || rows.length > 100) {
    throw new CatalogIntakeError('请核对 SKU，单个商品最多 100 个 SKU。');
  }
  const codes = new Set();
  const skus = rows.map((sku, i) => {
    const code = intakeText(sku?.code, 80, '第 ' + (i + 1) + ' 个 SKU 编号', true);
    if (codes.has(code)) throw new CatalogIntakeError('同一商品的 SKU 编号不能重复。');
    codes.add(code);
    const details = skuDetails(sku);
    return { code, ...details, name: details.name || code };
  });
  return { name: name || '未命名商品', brand, market, description, skus };
}

export function intakeDraftDetails(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new CatalogIntakeError('补充资料格式不正确。');
  const normalized = intakeProduct(input);
  const updates = input.skuUpdates ?? [];
  if (!Array.isArray(updates) || updates.length > 100) throw new CatalogIntakeError('SKU 补充资料格式不正确。');
  const ids = new Set();
  const skuUpdates = updates.map(sku => {
    const id = intakeText(sku?.id, 200, 'SKU 标识', true);
    if (ids.has(id)) throw new CatalogIntakeError('同一 SKU 的补充资料不能重复。');
    ids.add(id);
    const details = skuDetails(sku);
    const entries = skuFields.filter(field => Object.hasOwn(sku, field)).map(field => [field, details[field]]);
    return { id, ...Object.fromEntries(entries) };
  });
  return {
    fields: Object.fromEntries(productFields.filter(field => Object.hasOwn(input, field)).map(field => [field, normalized[field]])),
    skus: normalized.skus, skuUpdates,
  };
}

export async function insertCatalogProduct(db, input, timestamp) {
  const workspace = randomUUID();
  const product = randomUUID();
  await db.query(`INSERT INTO amazon_quantity.workspaces (legacy_row_order,id,name,status,created_at)
    SELECT COALESCE(max(legacy_row_order),0)+1,$1,$2,'active',$3 FROM amazon_quantity.workspaces`, [workspace, input.name, timestamp]);
  await db.query(`INSERT INTO amazon_quantity.products (legacy_row_order,id,workspace_id,name,brand,market,description)
    SELECT COALESCE(max(legacy_row_order),0)+1,$1,$2,$3,$4,$5,$6 FROM amazon_quantity.products`,
  [product, workspace, input.name, input.brand, input.market, input.description]);
  return { id: product, workspace_id: workspace, name: input.name, brand: input.brand, market: input.market };
}

export async function insertCatalogSkus(db, product, skus, operation) {
  const skuIds = [];
  for (const sku of skus) {
    const id = randomUUID();
    await db.query(`INSERT INTO amazon_quantity.skus (legacy_row_order,id,product_id,code,name,attributes)
      SELECT COALESCE(max(legacy_row_order),0)+1,$1,$2,$3,$4,$5 FROM amazon_quantity.skus`,
    [id, product, sku.code, sku.name, JSON.stringify({ size: sku.size, color: sku.color })]);
    if (sku.packQuantity !== null) {
      await db.query(`INSERT INTO amazon_quantity.agent_facts (sku_id,pack_quantity,revision,source) VALUES ($1,$2,1,$3)`,
        [id, sku.packQuantity, 'Harness manual catalog intake ' + operation]);
    }
    skuIds.push(id);
  }
  return skuIds;
}

export function intakeScope(input) {
  return {
    workspace: intakeText(input?.workspace, 200, '项目标识', true),
    product: intakeText(input?.product, 200, '商品标识', true),
  };
}

async function lockDraft(db, { workspace, product }) {
  const { rows: [current] } = await db.query(`
    SELECT p.id, p.workspace_id, p.name, p.brand, p.market, p.description, d.revision
    FROM amazon_quantity.catalog_product_drafts d JOIN amazon_quantity.products p ON p.id=d.product_id
    WHERE p.workspace_id=$1 AND p.id=$2 AND NOT EXISTS (SELECT 1 FROM amazon_quantity.management_trash t
      WHERE (t.kind='workspace' AND t.entity_id=p.workspace_id) OR (t.kind='product' AND t.entity_id=p.id))
    FOR UPDATE OF p, d`, [workspace, product]);
  if (!current) throw new CatalogIntakeError('在此项目下找不到可补充资料的商品。', 404);
  return current;
}

export async function createCatalogDraft(db, name) {
  const product = await insertCatalogProduct(db, intakeProduct({ name }), new Date().toISOString());
  await db.query('INSERT INTO amazon_quantity.catalog_product_drafts (product_id) VALUES ($1)', [product.id]);
  return product;
}

async function saveArchive(db, { workspace, product }, operation, timestamp, summary, change) {
  const task = randomUUID();
  await db.query(`INSERT INTO amazon_quantity.tasks (id,workspace_id,kind,request,status,created_at,started_at,finished_at,summary,origin)
    VALUES ($1,$2,'manual',$3,'completed',$4,$4,$4,$3,'manual')`, [task, workspace, summary, timestamp]);
  await writeProductIntakeArchive(db, { workspaceId: workspace, productId: product }, operation, task, timestamp, change);
}

async function updateCatalogSku(db, product, input, operation) {
  const { rows: [sku] } = await db.query(`SELECT s.code, s.name, s.attributes, f.pack_quantity::int AS quantity
    FROM amazon_quantity.skus s LEFT JOIN amazon_quantity.agent_facts f ON f.sku_id=s.id
    WHERE s.id=$1 AND s.product_id=$2 AND NOT EXISTS (SELECT 1 FROM amazon_quantity.management_trash t
      WHERE t.kind='sku' AND t.entity_id=s.id) FOR UPDATE OF s`, [input.id, product]);
  if (!sku) throw new CatalogIntakeError('在当前商品中找不到要补充的 SKU。', 404);
  const name = input.name === undefined ? sku.name : input.name || sku.code;
  let fields;
  try { fields = JSON.parse(sku.attributes); } catch { /* handled below */ }
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
    throw new CatalogIntakeError('SKU 原有规格格式异常，请核对后再保存。', 409);
  }
  const attributes = { ...fields };
  for (const key of ['size', 'color']) {
    if (input[key] !== undefined) attributes[key] = input[key];
  }
  const changed = name !== sku.name || attributes.size !== fields.size || attributes.color !== fields.color;
  if (changed) await db.query('UPDATE amazon_quantity.skus SET name=$2, attributes=$3 WHERE id=$1',
    [input.id, name, JSON.stringify(attributes)]);
  const quantity = input.packQuantity;
  if (quantity == null || quantity === sku.quantity) return changed;
  if (sku.quantity !== null) throw new CatalogIntakeError('已有包装数量，请通过 SKU 的数量操作修改。', 409);
  await db.query(`INSERT INTO amazon_quantity.agent_facts (sku_id,pack_quantity,revision,source) VALUES ($1,$2,1,$3)`,
    [input.id, quantity, 'Harness manual catalog intake ' + operation]);
  return true;
}

export async function updateCatalogDraft(db, scope, revision, input, operation) {
  const current = await lockDraft(db, scope);
  if (current.revision !== revision) throw new CatalogIntakeError('商品资料已在其他窗口更新，请重新打开后再保存。', 409);
  const { product, workspace } = scope;
  const next = { ...current, ...input.fields };
  const changed = productFields.filter(field => next[field] !== current[field]);
  const confirmed = changed.filter(field => field === 'brand' || field === 'description');
  const skuIds = [];
  for (const sku of input.skuUpdates) {
    if (await updateCatalogSku(db, product, sku, operation)) skuIds.push(sku.id);
  }
  if (!changed.length && !input.skus.length && !skuIds.length) return current;
  if (input.skus.length) {
    const { rows } = await db.query('SELECT code FROM amazon_quantity.skus WHERE product_id=$1', [product]);
    if (rows.length + input.skus.length > 100) throw new CatalogIntakeError('单个商品最多 100 个 SKU。');
    const used = new Set(rows.map(row => row.code));
    if (input.skus.some(sku => used.has(sku.code))) throw new CatalogIntakeError('SKU 编号已存在于当前商品。', 409);
  }
  const timestamp = new Date().toISOString();
  await db.query(`UPDATE amazon_quantity.products SET name=$2, brand=$3, market=$4, description=$5 WHERE id=$1`,
    [product, next.name, next.brand, next.market, next.description]);
  if (next.name !== current.name) await db.query('UPDATE amazon_quantity.workspaces SET name=$2 WHERE id=$1', [workspace, next.name]);
  skuIds.push(...await insertCatalogSkus(db, product, input.skus, operation));
  await saveArchive(db, scope, operation, timestamp, '聊天补充商品资料', {
    confirmed, skuIds, renamed: next.name !== current.name,
  });
  await db.query('UPDATE amazon_quantity.catalog_product_drafts SET revision=revision+1 WHERE product_id=$1', [product]);
  return { ...next, revision: revision + 1 };
}

export async function uploadCatalogSource(db, scope, filename, bytes) {
  if (!bytes.length || bytes.length > maxCatalogSourceBytes) throw new CatalogIntakeError('附件须为 1 字节至 20 MB。');
  if (/[\\/]/u.test(filename)) throw new CatalogIntakeError('附件文件名无效。');
  await lockDraft(db, scope);
  const checksum = createHash('sha256').update(bytes).digest('hex');
  const { rows } = await db.query(`SELECT a.id, a.filename, a.checksum FROM amazon_quantity.assets a
    WHERE a.workspace_id=$1 AND NOT EXISTS (SELECT 1 FROM amazon_quantity.management_trash t
      WHERE t.kind='asset' AND t.entity_id=a.id)`, [scope.workspace]);
  const duplicate = rows.find(asset => asset.checksum === checksum && asset.filename === filename);
  if (duplicate) return { id: duplicate.id, filename, replay: true };
  if (rows.length >= 100) throw new CatalogIntakeError('单个商品最多保存 100 份资料。');
  const id = randomUUID();
  const timestamp = new Date().toISOString();
  await db.query(`INSERT INTO amazon_quantity.assets (legacy_row_order,id,workspace_id,filename,mime_type,size,checksum,storage_ref,created_at)
    SELECT COALESCE(max(legacy_row_order),0)+1,$1,$2,$3,'application/octet-stream',$4,$5,$1,$6 FROM amazon_quantity.assets`,
  [id, scope.workspace, filename, bytes.length, checksum, timestamp]);
  await db.query('INSERT INTO amazon_quantity.catalog_source_uploads (asset_id,content) VALUES ($1,$2)', [id, bytes]);
  await saveArchive(db, scope, id, timestamp, '聊天上传商品来源', {
    source: { asset_id: id, filename, sha256: checksum, source_role: 'provided_source', status: 'unparsed' },
  });
  return { id, filename, replay: false };
}
