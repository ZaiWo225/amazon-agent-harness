import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createProductService, initializePilot, openPostgres } from '../src/postgres-products.mjs';

const databaseUrl = process.env.AMAZON_P1_TEST_DATABASE_URL;

test('PostgreSQL serializes edits, preserves receipts and rolls back cancellation', { skip: !databaseUrl }, async () => {
  const pool = openPostgres(databaseUrl);
  const workspaceId = randomUUID();
  const productId = randomUUID();
  const skuId = randomUUID();
  const scope = { workspaceId, productId };
  let initialized = false;
  try {
    await initializePilot(pool);
    initialized = true;
    await pool.query('INSERT INTO amazon_p1.workspaces VALUES ($1)', [workspaceId]);
    await pool.query('INSERT INTO amazon_p1.products VALUES ($1, $2, $3)', [productId, workspaceId, '合成']);
    await pool.query('INSERT INTO amazon_p1.skus VALUES ($1, $2, $3, 1, 0)', [skuId, productId, 'fixture']);
    const products = createProductService(pool);
    assert.deepEqual(await products.read({ ...scope, workspaceId: 'foreign' }), []);
    const args = { skuId, quantity: 2, expectedRevision: 0, operationId: 'same' };
    await assert.rejects(products.updateQuantity({ ...scope, workspaceId: 'foreign' }, args), /不属于/);
    const results = await Promise.all([products.updateQuantity(scope, args), products.updateQuantity(scope, args)]);
    assert.deepEqual(results[0], results[1]);
    assert.equal(results[0].revision, 1);
    await assert.rejects(products.updateQuantity(scope, { ...args, quantity: 3 }), /其他参数/);
    await assert.rejects(products.updateQuantity(scope, { ...args, operationId: 'stale' }), /修订已变化/);
    const racing = await Promise.allSettled([3, 4].map(quantity =>
      products.updateQuantity(scope, { ...args, quantity, expectedRevision: 1, operationId: 'race-' + quantity })));
    assert.equal(racing.filter(result => result.status === 'fulfilled').length, 1);
    assert.match(racing.find(result => result.status === 'rejected').reason.message, /修订已变化/);
    const [current] = await products.read(scope);
    assert.equal(current.revision, 2);
    const unchanged = await products.updateQuantity(scope, {
      ...args, operationId: 'no-change', quantity: current.quantity, expectedRevision: 2,
    });
    assert.equal(unchanged.status, 'unchanged');
    assert.equal(unchanged.revision, 2);
    // Abort after SQL writes, at the service's final check before COMMIT.
    let checks = 0;
    const signal = { throwIfAborted() { if (++checks === 2) throw Error('cancelled'); } };
    await assert.rejects(products.updateQuantity(scope, {
      ...args, operationId: 'cancel-after-write', quantity: 5, expectedRevision: 2,
    }, signal), /cancelled/);
    assert.deepEqual((await products.read(scope))[0], current);
    const count = async table => (await pool.query(
      `SELECT count(*)::int AS count FROM amazon_p1.${table} WHERE workspace_id = $1`, [workspaceId])).rows[0].count;
    assert.equal(await count('receipts'), 3);
    assert.equal(await count('outbox'), 3);
    const secondPool = openPostgres(databaseUrl);
    try {
      assert.deepEqual(await createProductService(secondPool).updateQuantity(scope, args), results[0]);
    } finally {
      await secondPool.end();
    }
  } finally {
    try {
      if (initialized) {
        await pool.query('DELETE FROM amazon_p1.outbox WHERE workspace_id = $1', [workspaceId]);
        await pool.query('DELETE FROM amazon_p1.receipts WHERE workspace_id = $1', [workspaceId]);
        await pool.query('DELETE FROM amazon_p1.skus WHERE id = $1', [skuId]);
        await pool.query('DELETE FROM amazon_p1.products WHERE id = $1', [productId]);
        await pool.query('DELETE FROM amazon_p1.workspaces WHERE id = $1', [workspaceId]);
      }
    } finally {
      await pool.end();
    }
  }
});
