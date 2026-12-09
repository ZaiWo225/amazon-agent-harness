import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { dirname } from 'node:path';
import { transaction } from './postgres-products.mjs';
import { createQuantityArchive } from './quantity-archive.mjs';
import { appendLocalProductBundle } from '../scripts/append-local-product-bundle.mjs';
import { CatalogIntakeError, maxCatalogZipBytes, withCatalogIntakeBundle } from './catalog-intake-bundle.mjs';

const manualPath = '/api/commerce/catalog-intake';
const bundlePath = '/api/commerce/catalog-intake-bundle';
const markets = new Set(['UK', 'DE', 'FR', 'IT', 'ES']);
const approvalPattern = /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.(\d{13})\.([a-f0-9]{64})\.([a-f0-9]{64})$/u;
const approvalLifetime = 30 * 60 * 1000;
const hash = value => createHash('sha256').update(value).digest('hex');

function text(value, limit, label, required = false, multiline = false) {
  if (typeof value !== 'string' && value != null) throw new CatalogIntakeError(label + '格式不正确。');
  const result = value?.trim() ?? '';
  const invalid = multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u : /[\x00-\x1f\x7f]/u;
  if (result.length > limit || invalid.test(result) || !result.isWellFormed() || (required && !result)) {
    throw new CatalogIntakeError(label + (required ? '必填，最多 ' : '最多 ') + limit + ' 个字符。');
  }
  return result;
}

function manualProduct(input) {
  const name = text(input?.name, 180, '商品名称', true);
  const brand = text(input?.brand, 120, '品牌');
  const market = text(input?.market, 2, '站点', true);
  const description = text(input?.description, 4000, '商品描述', false, true);
  if (!markets.has(market)) throw new CatalogIntakeError('请选择可用的 Amazon 站点。');
  if (!Array.isArray(input?.skus) || !input.skus.length || input.skus.length > 100) {
    throw new CatalogIntakeError('请填写 1–100 个 SKU。');
  }
  const codes = new Set();
  const skus = input.skus.map((sku, i) => {
    const code = text(sku?.code, 80, '第 ' + (i + 1) + ' 个 SKU 编号', true);
    if (codes.has(code)) throw new CatalogIntakeError('同一商品的 SKU 编号不能重复。');
    codes.add(code);
    const quantity = sku.packQuantity;
    const packQuantity = quantity === '' || quantity == null ? null : Number(quantity);
    if (packQuantity !== null && (!['number', 'string'].includes(typeof quantity) ||
        !/^(?:[1-9]\d{0,2}|1000)$/u.test(String(quantity)) || !Number.isInteger(packQuantity))) {
      throw new CatalogIntakeError('每包装数量可留空，填写时须为 1–1000 的整数。');
    }
    return {
      code, name: text(sku.name, 180, 'SKU 名称') || code,
      size: text(sku.size, 150, '规格'), color: text(sku.color, 100, '颜色'), packQuantity,
    };
  });
  return { name, brand, market, description, skus };
}

async function readReceipt(db, claim) {
  const { rows: [receipt] } = await db.query(`
    SELECT session_id, kind, payload_hash, token_hash, result FROM amazon_quantity.catalog_intake_receipts WHERE approval_id=$1`, [claim.id]);
  if (!receipt) return null;
  if (receipt.session_id !== claim.session || receipt.kind !== claim.kind ||
      receipt.payload_hash !== claim.hash || receipt.token_hash !== claim.tokenHash) {
    throw new CatalogIntakeError('确认与当前聊天或商品资料不匹配，请重新预览。', 409);
  }
  return { ...receipt.result, replay: true };
}

async function recordReceipt(db, claim, result) {
  await db.query(`
    INSERT INTO amazon_quantity.catalog_intake_receipts (approval_id,session_id,kind,payload_hash,token_hash,result)
    VALUES ($1,$2,$3,$4,$5,$6)`, [claim.id, claim.session, claim.kind, claim.hash, claim.tokenHash, result]);
  return result;
}

async function createManualProduct(db, input, approvalId) {
  const workspace = randomUUID();
  const product = randomUUID();
  const task = randomUUID();
  const timestamp = new Date().toISOString();
  // Use the same catalog lock as bundle append when allocating legacy order values.
  await db.query(`INSERT INTO amazon_quantity.workspaces (legacy_row_order,id,name,status,created_at)
    SELECT COALESCE(max(legacy_row_order),0)+1,$1,$2,'active',$3 FROM amazon_quantity.workspaces`, [workspace, input.name, timestamp]);
  await db.query(`INSERT INTO amazon_quantity.products (legacy_row_order,id,workspace_id,name,brand,market,description)
    SELECT COALESCE(max(legacy_row_order),0)+1,$1,$2,$3,$4,$5,$6 FROM amazon_quantity.products`,
  [product, workspace, input.name, input.brand, input.market, input.description]);
  for (const sku of input.skus) {
    const id = randomUUID();
    await db.query(`INSERT INTO amazon_quantity.skus (legacy_row_order,id,product_id,code,name,attributes)
      SELECT COALESCE(max(legacy_row_order),0)+1,$1,$2,$3,$4,$5 FROM amazon_quantity.skus`,
    [id, product, sku.code, sku.name, JSON.stringify({ size: sku.size, color: sku.color })]);
    if (sku.packQuantity !== null) {
      await db.query(`INSERT INTO amazon_quantity.agent_facts (sku_id,pack_quantity,revision,source) VALUES ($1,$2,1,$3)`,
        [id, sku.packQuantity, 'Harness manual catalog intake ' + approvalId]);
    }
  }
  await db.query(`INSERT INTO amazon_quantity.tasks (id,workspace_id,kind,request,status,created_at,started_at,finished_at,summary,origin)
    VALUES ($1,$2,'manual','聊天窗口新增商品','completed',$3,$3,$3,'新增商品及首版档案','manual')`, [task, workspace, timestamp]);
  await createQuantityArchive(db, { workspaceId: workspace, productId: product }, approvalId, task, timestamp);
  return {
    id: product, workspace_id: workspace, name: input.name, brand: input.brand, market: input.market,
    skuCodes: input.skus.map(sku => sku.code),
  };
}

export function createCatalogIntake(pool, { catalogBundle, seedSchema } = {}) {
  const secret = randomBytes(32);
  const bundleEnabled = !!catalogBundle && /^amazon_stage_[a-f0-9]{24}$/u.test(seedSchema ?? '');
  const sign = (session, kind, data) => createHmac('sha256', secret).update(JSON.stringify([session, kind, data])).digest('hex');
  function preview(session, kind, digest, data) {
    const claim = [randomUUID(), Date.now() + approvalLifetime, digest].join('.');
    return { kind, preview: data, approval: claim + '.' + sign(session, kind, claim) };
  }
  async function checkApproval(session, kind, digest, approval) {
    const fields = typeof approval === 'string' && approvalPattern.exec(approval);
    const invalid = '确认已失效或资料已变化，请重新预览。';
    if (!fields || fields[3] !== digest) throw new CatalogIntakeError(invalid, 409);
    const [, id, expires, , signature] = fields;
    const claim = { id, session, kind, hash: digest, tokenHash: hash(approval) };
    const existing = await readReceipt(pool, claim);
    if (existing) return { existing };
    const expected = sign(session, kind, [id, expires, digest].join('.'));
    if (Number(expires) <= Date.now() || !timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'))) {
      throw new CatalogIntakeError(invalid, 409);
    }
    return { claim };
  }
  return {
    bundleEnabled,
    async manual(session, input, approval, signal) {
      const product = manualProduct(input);
      const digest = hash(JSON.stringify(product));
      if (approval === undefined) return preview(session, 'manual', digest, product);
      const { existing, claim } = await checkApproval(session, 'manual', digest, approval);
      if (existing) return existing;
      return transaction(pool, async db => {
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended('amazon_quantity/schema', 0))");
        const prior = await readReceipt(db, claim);
        if (prior) return prior;
        signal?.throwIfAborted();
        const saved = await createManualProduct(db, product, claim.id);
        signal?.throwIfAborted();
        return recordReceipt(db, claim, { kind: 'manual', products: [saved], replay: false });
      });
    },
    async bundle(session, bytes, approval, signal) {
      if (!bundleEnabled) throw new CatalogIntakeError('当前工作台未配置商品包目录。', 409);
      const digest = hash(bytes);
      const checked = approval === undefined ? null : await checkApproval(session, 'bundle', digest, approval);
      if (checked?.existing) return checked.existing;
      return withCatalogIntakeBundle(bytes, signal, async ({ folder, preview: summary }) => {
        if (!checked) return preview(session, 'bundle', digest, summary);
        signal?.throwIfAborted();
        return appendLocalProductBundle(pool, dirname(catalogBundle), folder, seedSchema, {
          catalogBundle,
          async recordResult(db, result) {
            const prior = await readReceipt(db, checked.claim);
            if (prior) return prior;
            signal?.throwIfAborted();
            return recordReceipt(db, checked.claim, { kind: 'bundle', products: summary.products,
              attachments: summary.attachments, replay: result.replay });
          },
        });
      });
    },
  };
}

async function readBody(request, limit) {
  const tooLarge = () => new CatalogIntakeError('文件或资料超过允许的大小。', 413);
  if (Number(request.headers.get('content-length')) > limit) throw tooLarge();
  if (!request.body) throw new CatalogIntakeError('请提供商品资料。');
  const reader = request.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > limit) {
        await reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, bytes);
}

function sessionId(value) {
  if (typeof value !== 'string' || !/^session-[a-f0-9-]{1,80}$/u.test(value)) {
    throw new CatalogIntakeError('当前对话标识无效，请重新打开添加商品。');
  }
  return value;
}

export function catalogIntakeHandler(intake, kind) {
  const response = (value, status = 200) => Response.json(value, { status, headers: { 'cache-control': 'no-store' } });
  return async request => {
    try {
      if (request.method === 'GET') return response({ bundleEnabled: intake.bundleEnabled });
      if (kind === 'bundle') {
        const session = sessionId(request.headers.get('x-amazon-intake-session'));
        const approval = request.headers.get('x-amazon-intake-approval') ?? undefined;
        const bytes = await readBody(request, maxCatalogZipBytes);
        return response(await intake.bundle(session, bytes, approval, request.signal));
      }
      let body;
      try { body = JSON.parse((await readBody(request, 128 * 1024)).toString('utf8')); }
      catch (error) {
        if (error instanceof CatalogIntakeError) throw error;
        throw new CatalogIntakeError('商品资料格式不正确。');
      }
      return response(await intake.manual(sessionId(body?.session), body?.product, body?.approval, request.signal));
    } catch (error) {
      if (error instanceof CatalogIntakeError) return response({ error: error.message }, error.status);
      if (error.code === '23505') return response({ error: '商品包与现有项目、商品、SKU 或附件标识冲突，未新增商品。' }, 409);
      return response({ error: '商品暂时无法入库。可用原预览重试，或重新上传后再确认。' }, 503);
    }
  };
}

export function registerCatalogIntake(ctx, pool, options) {
  const intake = createCatalogIntake(pool, options);
  ctx.effect(() => ctx.connection.fetch.register({
    path: manualPath, methods: ['GET', 'POST'], requestBody: 'buffered', fetch: catalogIntakeHandler(intake, 'manual'),
  }));
  ctx.effect(() => ctx.connection.fetch.register({
    path: bundlePath, methods: ['POST'], requestBody: 'streaming', fetch: catalogIntakeHandler(intake, 'bundle'),
  }));
}
