import { openPostgres, transaction } from './postgres-products.mjs';
import { quantitySchema } from './quantity-rehearsal.mjs';
import { QuantityError, readProductArchive } from './quantity-archive.mjs';

const catalogPath = '/api/commerce/migrated-products';
const archivePath = '/api/commerce/migrated-product-archive';
const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });

export function createMigratedCatalog(pool, schemaName) {
  if (schemaName !== quantitySchema && !/^amazon_stage_[a-f0-9]{24}$/.test(schemaName ?? '')) {
    throw new Error('AMAZON_LEGACY_SCHEMA must name a verified migration stage.');
  }
  const schema = `"${schemaName}"`;
  const visible = (kind, column) => `NOT EXISTS (
    SELECT 1 FROM ${schema}.management_trash deleted WHERE deleted.kind = '${kind}' AND deleted.entity_id = ${column})`;
  const activeProduct = `
    FROM ${schema}.products p JOIN ${schema}.workspaces w ON w.id = p.workspace_id
    WHERE ${visible('workspace', 'w.id')} AND ${visible('product', 'p.id')}`;
  return {
    async archive(workspaceId, productId) {
      return transaction(pool, async db => {
        await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
        const { rowCount } = await db.query(`SELECT p.id ${activeProduct} AND w.id = $1 AND p.id = $2`,
          [workspaceId, productId]);
        if (!rowCount) return null;
        return readProductArchive(db, schemaName, workspaceId, productId);
      });
    },
    async list(offset) {
      const { rows } = await pool.query(`
        SELECT p.id, p.workspace_id, p.name, p.brand, p.market, w.name AS workspace_name
        ${activeProduct} ORDER BY p.legacy_row_order LIMIT 51 OFFSET $1`, [offset]);
      return { products: rows.slice(0, 50), nextOffset: rows.length > 50 ? offset + 50 : null,
        quantityEditing: schemaName === quantitySchema };
    },
    async detail(workspaceId, productId) {
      const { rows: [product] } = await pool.query(`
        SELECT p.id, p.workspace_id, p.name, p.brand, p.market, p.description, w.name AS workspace_name
        ${activeProduct} AND w.id = $1 AND p.id = $2`, [workspaceId, productId]);
      if (!product) return null;
      const [skuList, sourceList] = await Promise.all([
        pool.query(`
          SELECT s.id, s.code, s.name, s.attributes, f.pack_quantity, COALESCE(f.revision, 0) AS revision
          FROM ${schema}.skus s LEFT JOIN ${schema}.agent_facts f ON f.sku_id = s.id
          WHERE s.product_id = $1 AND ${visible('sku', 's.id')} ORDER BY s.legacy_row_order LIMIT 101`, [productId]),
        pool.query(`
          SELECT a.id, a.filename, a.mime_type, a.size
          FROM ${schema}.assets a WHERE a.workspace_id = $1 AND ${visible('asset', 'a.id')}
          ORDER BY a.created_at DESC, a.legacy_row_order DESC LIMIT 101`, [workspaceId]),
      ]);
      return { product, skus: skuList.rows.slice(0, 100), sources: sourceList.rows.slice(0, 100),
        truncated: skuList.rows.length > 100 || sourceList.rows.length > 100 };
    },
  };
}

export function catalogHandler(catalog) {
  return async request => {
    const params = new URL(request.url).searchParams;
    const productId = params.get('product');
    const workspaceId = params.get('workspace');
    try {
      if (params.has('product') || params.has('workspace')) {
        if (!productId || !workspaceId || productId.length > 200 || workspaceId.length > 200) {
          return json({ error: '项目和产品标识无效。' }, 400);
        }
        const record = await catalog.detail(workspaceId, productId);
        return record ? json(record) : json({ error: '在指定项目中找不到此产品。' }, 404);
      }
      const offset = Number(params.get('offset') ?? 0);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000) return json({ error: '页码无效。' }, 400);
      return json(await catalog.list(offset));
    } catch {
      return json({ error: '无法读取迁移演练库。' }, 503);
    }
  };
}

export function archiveHandler(catalog) {
  return async request => {
    const params = new URL(request.url).searchParams;
    const workspaceId = params.get('workspace');
    const productId = params.get('product');
    if (!productId || !workspaceId || productId.length > 200 || workspaceId.length > 200) {
      return json({ error: '项目和产品标识无效。' }, 400);
    }
    try {
      const archive = await catalog.archive(workspaceId, productId);
      return archive ? json(archive) : json({ error: '在指定项目中找不到此产品。' }, 404);
    } catch (error) {
      if (error instanceof QuantityError) return json({ error: '档案异常或在回收站中，请核对后查看。' }, 409);
      return json({ error: '暂时无法读取档案。' }, 503);
    }
  };
}

export function registerMigratedCatalog(ctx, rehearsalPool) {
  const databaseUrl = process.env.AMAZON_LEGACY_DATABASE_URL;
  const schemaName = process.env.AMAZON_LEGACY_SCHEMA;
  if (!rehearsalPool && !databaseUrl && !schemaName) return;
  const pool = rehearsalPool ?? openPostgres(databaseUrl);
  if (!rehearsalPool) {
    if (schemaName === quantitySchema) throw new Error('The writable catalog requires the quantity rehearsal profile.');
    ctx.effect(() => () => pool.end());
    pool.on('error', () => console.error('amazon-catalog: PostgreSQL idle connection lost'));
  }
  const catalog = createMigratedCatalog(pool, rehearsalPool ? quantitySchema : schemaName);
  ctx.effect(() => ctx.connection.fetch.register({
    path: catalogPath, methods: ['GET'], requestBody: 'buffered', fetch: catalogHandler(catalog),
  }));
  ctx.effect(() => ctx.connection.fetch.register({
    path: archivePath, methods: ['GET'], requestBody: 'buffered', fetch: archiveHandler(catalog),
  }));
}
