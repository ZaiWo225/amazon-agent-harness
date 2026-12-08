import { createHash } from 'node:crypto';
import { ListingContextError, readListingTarget } from './listing-context.mjs';
import { QuantityError } from './quantity-archive.mjs';
import { transaction } from './postgres-products.mjs';

const parameters = ({ workspace, product, sku, country }, workflow) => [workspace, product, sku, country, workflow];
const isVersion = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(value);

export async function readSkuWorkflowReport(db, scope, workflow, target) {
    const { rows: [row] } = await db.query(`SELECT report FROM amazon_quantity.sku_workflow_reports
      WHERE workspace_id=$1 AND product_id=$2 AND country=$4 AND workflow=$5
        AND (sku_id IS NOT DISTINCT FROM $3::text OR sku_id=ANY($6::text[]))
      ORDER BY (sku_id IS NULL) DESC, report->>'createdAt' DESC, sku_id LIMIT 1`,
    [...parameters(scope, workflow), target.skus?.map(sku => sku.id) ?? []]);
    return row?.report ?? null;
}

export function skuWorkflowReports(pool, workflow, { productLevel = false, review, stage } = {}) {
  async function targetFor(db, scope, options) {
    if (scope.sku === null && !productLevel) throw new ListingContextError('请选择图片规划使用的 SKU。', 400);
    return readListingTarget(db, scope, options);
  }
  async function read(scope) {
    return transaction(pool, async db => {
      await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const target = await targetFor(db, scope);
      return readSkuWorkflowReport(db, scope, workflow, target);
    });
  }
  function verify(report, operationId, expectedVersion, inputHash) {
    if (report?.version === operationId) {
      if (report.inputHash !== inputHash) {
        throw new ListingContextError('此请求标识已用于另一份输入。', 409);
      }
      return true;
    }
    if ((report?.version ?? null) !== expectedVersion) {
      throw new ListingContextError('已有新版本，请重新打开后再生成。', 409);
    }
    return false;
  }
  return {
    read,
    async generate(scope, request, input, build, signal) {
      const { operationId, expectedVersion } = request ?? {};
      if (!isVersion(operationId) || !(expectedVersion === null || isVersion(expectedVersion))) {
        throw new ListingContextError('请求版本无效。', 400);
      }
      const inputHash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
      const current = await read(scope);
      if (verify(current, operationId, expectedVersion, inputHash)) return current;
      const ticket = await review?.begin(scope, stage);
      signal?.throwIfAborted();
      const result = await build();
      const report = { ...result, scope, version: operationId, inputHash, createdAt: new Date().toISOString(),
        ...(ticket && { workflowPrerequisites: ticket.fingerprint }) };
      return transaction(pool, async db => {
        const target = await targetFor(db, scope, { lock: true });
        const live = await readSkuWorkflowReport(db, scope, workflow, target);
        if (verify(live, operationId, expectedVersion, inputHash)) return live;
        await ticket?.verify(db);
        signal?.throwIfAborted();
        await db.query(`INSERT INTO amazon_quantity.sku_workflow_reports
          (workspace_id,product_id,sku_id,country,workflow,report) VALUES ($1,$2,$3,$4,$5,$6)
          ON CONFLICT (workspace_id,product_id,sku_id,country,workflow) DO UPDATE SET report=excluded.report`,
        [...parameters(scope, workflow), report]);
        signal?.throwIfAborted();
        return report;
      });
    },
  };
}

export function skuWorkflowHandler(service, errorText) {
  let running = false;
  const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
  return async request => {
    const params = new URL(request.url).searchParams;
    const scope = Object.fromEntries(['workspace', 'product', 'sku', 'country'].map(key => [key, params.get(key)]));
    try {
      if (request.method === 'GET') return json({ report: await service.read(scope) });
      const raw = await request.text();
      if (Buffer.byteLength(raw) > 8192) return json({ error: '生成请求过大。' }, 413);
      let body;
      try { body = JSON.parse(raw); } catch { return json({ error: '生成请求格式无效。' }, 400); }
      if (running) return json({ error: '已有生成请求正在处理。' }, 429);
      running = true;
      try {
        return json({ report: await service.generate(scope, body, request.signal) });
      } finally {
        running = false;
      }
    } catch (error) {
      if (error instanceof ListingContextError) return json({ error: error.message }, error.status);
      if (error instanceof QuantityError) return json({ error: '产品档案异常或存在冲突。' }, 409);
      return json({ error: errorText }, 503);
    }
  };
}
