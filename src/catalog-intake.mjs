import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { dirname } from 'node:path';
import { transaction } from './postgres-products.mjs';
import { createQuantityArchive, QuantityError } from './quantity-archive.mjs';
import { appendLocalProductBundle } from '../scripts/append-local-product-bundle.mjs';
import { CatalogIntakeError, maxCatalogZipBytes, withCatalogIntakeBundle } from './catalog-intake-bundle.mjs';
import { createCatalogDraft, insertCatalogProduct, insertCatalogSkus, intakeDraftDetails, intakeProduct, intakeScope, intakeText,
  maxCatalogSourceBytes, updateCatalogDraft, uploadCatalogSource } from './catalog-product-draft.mjs';

const manualPath = '/api/commerce/catalog-intake';
const bundlePath = '/api/commerce/catalog-intake-bundle';
const sourcePath = '/api/commerce/catalog-product-source';
const requestPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const approvalPattern = /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.(\d{13})\.([a-f0-9]{64})\.([a-f0-9]{64})$/u;
const approvalLifetime = 30 * 60 * 1000;
const hash = value => createHash('sha256').update(value).digest('hex');
const liveProduct = `NOT EXISTS (SELECT 1 FROM amazon_quantity.management_trash t WHERE
  (t.kind='product' AND t.entity_id=p.id) OR (t.kind='workspace' AND t.entity_id=p.workspace_id))`;
const catalogProduct = `SELECT p.id, p.workspace_id, p.name, p.brand, p.market, d.revision
  FROM amazon_quantity.products p LEFT JOIN amazon_quantity.catalog_product_drafts d ON d.product_id=p.id`;

async function findExactCatalogProduct(db, name) {
  const { rows } = await db.query(`${catalogProduct}
    WHERE lower(btrim(normalize(p.name, NFKC)))=lower(btrim(normalize($1, NFKC))) AND ${liveProduct} LIMIT 2`, [name]);
  if (rows.length > 1) throw new CatalogIntakeError('数据库里有多条同名商品，请在数据管理中选择。', 409);
  return rows[0];
}

export async function latestChatCatalogProduct(db, sessionId) {
  const { rows: [product] } = await db.query(`${catalogProduct}
    WHERE p.id=(SELECT r.result->'products'->0->>'id' FROM amazon_quantity.catalog_intake_receipts r
      WHERE r.session_id=$1 AND r.kind='manual' AND r.result->>'kind' IN ('chat-draft','chat-details','draft')
      ORDER BY r.created_at DESC, r.approval_id DESC LIMIT 1) AND ${liveProduct}`, [sessionId]);
  return product;
}

async function readReceipt(db, claim) {
  const { rows: [receipt] } = await db.query(`
    SELECT session_id, kind, payload_hash, token_hash, result FROM amazon_quantity.catalog_intake_receipts WHERE approval_id=$1`, [claim.id]);
  if (!receipt) return null;
  if (receipt.session_id !== claim.session || receipt.kind !== claim.kind ||
      receipt.payload_hash !== claim.hash || receipt.token_hash !== claim.tokenHash) {
    throw new CatalogIntakeError('本次操作与聊天或商品资料不匹配，请重新打开后操作。', 409);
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
  const task = randomUUID();
  const timestamp = new Date().toISOString();
  const saved = await insertCatalogProduct(db, input, timestamp);
  await insertCatalogSkus(db, saved.id, input.skus, approvalId);
  await db.query(`INSERT INTO amazon_quantity.tasks (id,workspace_id,kind,request,status,created_at,started_at,finished_at,summary,origin)
    VALUES ($1,$2,'manual','聊天窗口新增商品','completed',$3,$3,$3,'新增商品及首版档案','manual')`, [task, saved.workspace_id, timestamp]);
  await createQuantityArchive(db, { workspaceId: saved.workspace_id, productId: saved.id }, approvalId, task, timestamp);
  return { ...saved, skuCodes: input.skus.map(sku => sku.code) };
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
  function mutate(signal, action) {
    return transaction(pool, async db => {
      // Also used by bundle append when allocating legacy order values.
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended('amazon_quantity/schema', 0))");
      signal?.throwIfAborted();
      const result = await action(db);
      signal?.throwIfAborted();
      return result;
    });
  }
  function saveOnce(claim, action, signal) {
    return mutate(signal, async db => {
      const prior = await readReceipt(db, claim);
      if (prior) return prior;
      return recordReceipt(db, claim, await action(db));
    });
  }
  return {
    bundleEnabled,
    createFromChat(session, name, id, signal) {
      const approvedName = intakeText(name, 180, '商品名称', true);
      const claim = { id, session, kind: 'manual', hash: hash(JSON.stringify(['chat-create', approvedName])),
        tokenHash: hash('catalog-chat-create:' + id) };
      return saveOnce(claim, async db => {
        const existing = await findExactCatalogProduct(db, approvedName);
        const product = existing ?? await createCatalogDraft(db, approvedName);
        return { kind: 'chat-draft', products: [product], created: !existing, replay: false };
      }, signal);
    },
    updateFromChat(session, target, details, id, signal) {
      const claim = { id, session, kind: 'manual', hash: hash(JSON.stringify(['chat-details', target, details])),
        tokenHash: hash('catalog-chat-details:' + id) };
      return saveOnce(claim, async db => {
        const product = target ? await findExactCatalogProduct(db, target) : await latestChatCatalogProduct(db, session);
        if (!product) throw new CatalogIntakeError('请说明要补充的商品，例如「给斜坡垫补充资料：品牌是……」。', 404);
        if (product.revision == null) throw new CatalogIntakeError('这个商品当前没有开放聊天补录，请在数据管理中核对。', 409);
        const { rows } = await db.query('SELECT id, code FROM amazon_quantity.skus WHERE product_id=$1', [product.id]);
        const known = new Map(rows.map(row => [row.code, row.id]));
        const skus = [];
        const skuUpdates = [];
        const codes = new Set();
        for (const row of details.skus) {
          const code = intakeText(row.code, 80, 'SKU 编号', true);
          if (codes.has(code)) throw new CatalogIntakeError('同一 SKU 的补充资料不能重复。');
          codes.add(code);
          const existing = known.get(code);
          if (existing) skuUpdates.push({ ...row, id: existing });
          else skus.push(row);
        }
        const input = intakeDraftDetails({ ...details.fields, skus, skuUpdates });
        const saved = await updateCatalogDraft(db, { workspace: product.workspace_id, product: product.id }, product.revision, input, id);
        return { kind: 'chat-details', products: [saved], changed: saved.revision !== product.revision, replay: false };
      }, signal);
    },
    async manual(session, input, approval, signal) {
      const product = intakeProduct(input, true);
      const digest = hash(JSON.stringify(product));
      if (approval === undefined) return preview(session, 'manual', digest, product);
      const { existing, claim } = await checkApproval(session, 'manual', digest, approval);
      if (existing) return existing;
      return saveOnce(claim, async db => {
        const saved = await createManualProduct(db, product, claim.id);
        return { kind: 'manual', products: [saved], replay: false };
      }, signal);
    },
    changeDraft(session, input, signal) {
      const id = input.requestId;
      if (typeof id !== 'string' || !requestPattern.test(id)) throw new CatalogIntakeError('商品操作标识无效。');
      const create = input.action === 'create';
      const name = intakeText(input.name, 180, '商品名称');
      const scope = create ? null : intakeScope(input);
      const revision = input.revision;
      if (!create && (!Number.isSafeInteger(revision) || revision < 0)) throw new CatalogIntakeError('商品资料版本无效。');
      const details = create ? null : intakeDraftDetails(input.details);
      const claim = { id, session, kind: 'manual', hash: hash(JSON.stringify([input.action, name, scope, revision, details])),
        tokenHash: hash('catalog-product-draft:' + id) };
      return saveOnce(claim, async db => {
        const product = create ? await createCatalogDraft(db, name) : await updateCatalogDraft(db, scope, revision, details, id);
        return { kind: 'draft', products: [product], replay: false };
      }, signal);
    },
    upload(scope, filename, bytes, signal) {
      const target = intakeScope(scope);
      const name = intakeText(filename, 255, '附件文件名', true);
      return mutate(signal, db => uploadCatalogSource(db, target, name, bytes));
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
      if (kind === 'source') {
        const params = new URL(request.url).searchParams;
        const scope = { workspace: params.get('workspace'), product: params.get('product') };
        const bytes = await readBody(request, maxCatalogSourceBytes);
        return response(await intake.upload(scope, params.get('name'), bytes, request.signal));
      }
      let body;
      try { body = JSON.parse((await readBody(request, 128 * 1024)).toString('utf8')); }
      catch (error) {
        if (error instanceof CatalogIntakeError) throw error;
        throw new CatalogIntakeError('商品资料格式不正确。');
      }
      const session = sessionId(body?.session);
      if (body.action === 'create' || body.action === 'update') return response(await intake.changeDraft(session, body, request.signal));
      return response(await intake.manual(session, body?.product, body?.approval, request.signal));
    } catch (error) {
      if (error instanceof CatalogIntakeError) return response({ error: error.message }, error.status);
      if (error instanceof QuantityError) return response({ error: error.message }, 409);
      if (error.code === '23505') return response({ error: kind === 'bundle' ?
        '商品包与现有项目、商品、SKU 或附件标识冲突，未新增商品。' : '商品、SKU 或附件标识已存在。' }, 409);
      return response({ error: '商品资料暂时无法保存，请重试。' }, 503);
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
  ctx.effect(() => ctx.connection.fetch.register({
    path: sourcePath, methods: ['POST'], requestBody: 'streaming', fetch: catalogIntakeHandler(intake, 'source'),
  }));
  return intake;
}
