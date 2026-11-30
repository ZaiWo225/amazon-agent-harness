import { readFile } from 'node:fs/promises';
import pg from 'pg';

const migration = new URL('../sql/001-product-pilot.sql', import.meta.url);
export const pilotScope = Object.freeze({ workspaceId: 'p1-synthetic', productId: 'p1-product' });

export function openPostgres(connectionString) {
  if (!connectionString) throw new Error('设置 AMAZON_P1_DATABASE_URL 后再启动。');
  return new pg.Pool({ connectionString, max: 4, connectionTimeoutMillis: 5_000, statement_timeout: 15_000 });
}

export async function transaction(pool, execute) {
  const connection = await pool.connect();
  let discard = false;
  try {
    await connection.query('BEGIN');
    const result = await execute(connection);
    await connection.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await connection.query('ROLLBACK');
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    // A dead connection is discarded by the pool rather than reused.
    connection.release(discard);
  }
}

export async function initializePilot(pool) {
  const ddl = await readFile(migration, 'utf8');
  await transaction(pool, async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('amazon_p1/schema', 0))");
    await db.query(ddl);
    await db.query('INSERT INTO amazon_p1.workspaces VALUES ($1) ON CONFLICT DO NOTHING', [pilotScope.workspaceId]);
    await db.query('INSERT INTO amazon_p1.products VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [pilotScope.productId, pilotScope.workspaceId, 'P1 合成产品']);
    await db.query('INSERT INTO amazon_p1.skus VALUES ($1, $2, $3, 1, 0) ON CONFLICT DO NOTHING',
      ['p1-sku', pilotScope.productId, 'P1-SYNTHETIC']);
  });
}

const productSku = `
  SELECT s.id AS "skuId", s.code, s.quantity, s.revision, p.name
  FROM amazon_p1.products p JOIN amazon_p1.skus s ON s.product_id = p.id
  WHERE p.workspace_id = $1 AND p.id = $2`;

export function createProductService(pool) {
  return {
    async read({ workspaceId, productId }) {
      const { rows } = await pool.query(productSku + ' ORDER BY s.code', [workspaceId, productId]);
      return rows;
    },

    async updateQuantity({ workspaceId, productId }, { skuId, operationId, quantity, expectedRevision }, signal) {
      if (typeof operationId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(operationId)) {
        throw new Error('操作 ID 格式无效。');
      }
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) throw new Error('数量须为 1 至 1000 的整数。');
      if (!Number.isInteger(expectedRevision) || expectedRevision < 0) throw new Error('修订号无效。');
      return transaction(pool, async (db) => {
        // Serialize operations even if the same key is used on different products.
        await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [JSON.stringify([workspaceId, operationId])]);
        const { rows: [sku] } = await db.query(productSku + ' AND s.id = $3 FOR UPDATE OF p, s',
          [workspaceId, productId, skuId]);
        if (!sku) throw new Error('SKU 不属于当前产品和项目。');
        signal?.throwIfAborted();
        const request = { productId, skuId, quantity, expectedRevision };
        const args = [workspaceId, operationId, request];
        const { rows: [prior] } = await db.query(`
          SELECT request = $3::jsonb AS matches, result FROM amazon_p1.receipts
          WHERE workspace_id = $1 AND operation_id = $2`, args);
        if (prior) {
          if (!prior.matches) throw new Error('操作 ID 已绑定其他参数。');
          return prior.result;
        }
        if (sku.revision !== expectedRevision) throw new Error('修订已变化，请重新读取 SKU。');
        const changed = sku.quantity !== quantity;
        let revision = sku.revision;
        if (changed) {
          const { rows: [saved] } = await db.query(`
            UPDATE amazon_p1.skus SET quantity = $2, revision = revision + 1
            WHERE id = $1 RETURNING quantity, revision`, [skuId, quantity]);
          if (saved.quantity !== quantity) throw new Error('保存回读失败。');
          revision = saved.revision;
        }
        const result = { operationId, workspaceId, productId, skuId, before: sku.quantity, quantity, revision,
          status: changed ? 'saved' : 'unchanged' };
        await db.query(`
          INSERT INTO amazon_p1.receipts (workspace_id, operation_id, product_id, sku_id, request, result)
          VALUES ($1, $2, $3, $4, $5, $6)`, [workspaceId, operationId, productId, skuId, request, result]);
        await db.query('INSERT INTO amazon_p1.outbox (workspace_id, operation_id) VALUES ($1, $2)', [workspaceId, operationId]);
        signal?.throwIfAborted();
        return result;
      });
    },
  };
}
