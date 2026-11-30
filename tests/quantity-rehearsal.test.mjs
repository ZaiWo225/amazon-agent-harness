import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { exportLegacy, importLegacy } from '../scripts/legacy-data.mjs';
import { createMigratedCatalog } from '../src/migrated-catalog.mjs';
import { openPostgres } from '../src/postgres-products.mjs';
import { createQuantityService, initializeQuantityRehearsal, parseQuantityCommand, quantitySchema,
  registerQuantityCommand } from '../src/quantity-rehearsal.mjs';
import { quantityChatTools, registerQuantityChat, requestedQuantity } from '../src/quantity-chat.mjs';

const legacyApp = process.env.AMAZON_MIGRATION_TEST_LEGACY_APP;
const dbUrl = process.env.AMAZON_P1_TEST_DATABASE_URL;
const message = (text, kind = 'user') => ({ source: { kind }, content: [{ type: 'text', text }] });

test('chat authorization requires a single unambiguous human instruction for the current SKU', () => {
  assert.equal(requestedQuantity(message('把这个 SKU 的每包装数量改成 4')), 4);
  assert.equal(requestedQuantity(message('请将当前 SKU 的每包数量设为４件！')), 4);
  for (const text of ['这个 SKU 的每包装数量是多少？', '能把这个 SKU 的每包装数量改成 4 吗？',
    '不要把这个 SKU 的每包装数量改成 4', '把这个 SKU 的每包装数量改成 4，再改另一个 SKU',
    '“把这个 SKU 的每包装数量改成 4”', '把这个 SKU 的每包装数量改成 1001']) {
    assert.equal(requestedQuantity(message(text)), undefined, text);
  }
  assert.equal(requestedQuantity(message('把这个 SKU 的每包装数量改成 4', 'runtime-context')), undefined);
  const attachment = message('把这个 SKU 的每包装数量改成 4');
  attachment.content.push({ type: 'image' });
  assert.equal(requestedQuantity(attachment), undefined);
});

test('quantity command accepts only a scoped target, revision and integer quantity', () => {
  assert.deepEqual(parseQuantityCommand(' w p s 0 3 '), {
    workspaceId: 'w', productId: 'p', skuId: 's', revision: '0', quantity: 3,
  });
  for (const input of ['w p s 0 0', 'w p s 0 1001', 'w p s 0 1.5', 'w p s -1 3', 'w p s 9223372036854775807 3',
    'w p s 0 3 extra', 'w p s 0\n3']) assert.throws(() => parseQuantityCommand(input));
});

async function fixture(root) {
  const source = join(root, 'source');
  await mkdir(join(source, 'files'), { recursive: true });
  const sqlite = new DatabaseSync(join(source, 'app.sqlite3'));
  const archive = { schema: 'product-intake/v1', product_id: 'p',
    skus: [{ id: 's', pack_quantity: 2, size: 'legacy' }, { id: 'other', pack_quantity: 9 }],
    source_manifest: [{ evidence: 'preserved' }] };
  try {
    for (const file of ['schema.sql', 'migration_2.sql', 'migration_3.sql', 'migration_4.sql', 'migration_5.sql']) {
      sqlite.exec(await readFile(join(legacyApp, file), 'utf8'));
    }
    sqlite.exec(`
      INSERT INTO workspaces VALUES ('w','Workshop','active','2026-11-30'), ('w2','Other','active','2026-11-30');
      INSERT INTO products (id,workspace_id,name) VALUES ('p','w','Product'), ('p2','w2','Other product');
      INSERT INTO skus (id,product_id,code,name) VALUES ('s','p','TARGET','Target'), ('other','p','OTHER','Other'), ('s2','p2','CROSS','Cross');
      INSERT INTO agent_facts VALUES ('s',2,1,'legacy'), ('other',9,4,'legacy');
      INSERT INTO artifacts VALUES ('a','w','Archive','2026-11-30');
      INSERT INTO tasks (id,workspace_id,kind,request,status,created_at,started_at)
      VALUES ('t1','w','manual','','completed','2026-11-30','2026-11-30'),
        ('t2','w','manual','','completed','2026-11-30','2026-11-30'),
        ('t3','w','manual','','completed','2026-11-30','2026-11-30');
    `);
    const insert = sqlite.prepare("INSERT INTO artifact_versions VALUES (?, 'a', ?, ?, ?, '2026-11-30')");
    insert.run('v1', 't1', 1, JSON.stringify(archive));
    insert.run('v2', 't2', 2, JSON.stringify(archive));
    insert.run('v3', 't3', 3, 'non-structured artifact text');
    sqlite.exec("INSERT INTO archive_edit_receipts VALUES ('t1','a','v1',1)");
  } finally {
    sqlite.close();
  }
  const bundle = join(root, 'bundle');
  await exportLegacy(source, bundle);
  return bundle;
}

test('migrated quantity, archive and catalog remain consistent through conflict, rollback and replay',
  { skip: !legacyApp || !dbUrl }, async () => {
    const root = await mkdtemp(join(tmpdir(), 'amazon-quantity-'));
    const database = 'amazon_quantity_test_' + randomBytes(5).toString('hex');
    const admin = openPostgres(dbUrl);
    const url = new URL(dbUrl);
    url.pathname = '/' + database;
    let created = false;
    let pool;
    try {
      const bundle = await fixture(root);
      await admin.query(`CREATE DATABASE ${database}`);
      created = true;
      pool = openPostgres(url.href);
      const { stagingSchema } = await importLegacy(pool, bundle);
      await initializeQuantityRehearsal(pool, stagingSchema);
      const save = createQuantityService(pool);
      await assert.rejects(save('session', 'w2 p s 1 3'), /不属于/);
      const [saved, duplicate] = await Promise.all([save('session', 'w p s 1 3'), save('session', 'w p s 1 3')]);
      assert.equal(saved.operationId, duplicate.operationId);
      assert.equal([saved, duplicate].filter(receipt => receipt.replay).length, 1);
      assert.equal(saved.quantity, 3);
      assert.equal(saved.version, '4');
      assert.equal(saved.revision, '2');
      await assert.rejects(save('session', 'w p s 1 5'), /修订已变化/);
      await assert.rejects(save('session', 'w2 p2 s2 0 3'), /绑定其他产品/);
      const unchanged = await save('session', 'w p s 2 3');
      assert.equal(unchanged.version, '4');
      assert.equal(unchanged.changed, false);
      assert.equal(unchanged.archiveChanged, false);
      let abortChecks = 0;
      await assert.rejects(save('session', 'w p s 2 4', {
        throwIfAborted() { if (++abortChecks === 2) throw Error('test cancelled before commit'); },
      }), /before commit/);
      const catalog = createMigratedCatalog(pool, quantitySchema);
      const { skus } = await catalog.detail('w', 'p');
      assert.deepEqual(skus.map(sku => [sku.id, sku.pack_quantity, sku.revision]), [['s', '3', '2'], ['other', '9', '4']]);
      const { rows: versions } = await pool.query('SELECT version, content FROM amazon_quantity.artifact_versions ORDER BY version');
      assert.deepEqual(versions.map(row => row.version), ['2', '3', '4']);
      assert.equal(versions[1].content, 'non-structured artifact text');
      const archive = JSON.parse(versions[2].content);
      assert.deepEqual(archive.skus, [{ id: 's', pack_quantity: 3, size: 'legacy' }, { id: 'other', pack_quantity: 9 }]);
      assert.deepEqual(archive.source_manifest, [{ evidence: 'preserved' }]);
      assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM amazon_quantity.archive_edit_receipts')).rows[0].n, 3);
      await pool.end();
      pool = openPostgres(url.href);
      await initializeQuantityRehearsal(pool, stagingSchema);
      assert.deepEqual(await createQuantityService(pool)('session', 'w p s 1 3'), { ...saved, replay: true });
      assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM amazon_quantity.quantity_receipts')).rows[0].n, 2);
      assert.equal((await importLegacy(pool, bundle)).replay, true);
      await checkChat(pool);
    } finally {
      if (pool) await pool.end();
      try {
        if (created) await admin.query(`DROP DATABASE ${database}`);
      } finally {
        await admin.end();
        await rm(root, { recursive: true });
      }
    }
  });

async function checkChat(pool) {
  const commands = new Map();
  const tools = new Map();
  const hooks = new Map();
  const ctx = {
    effect() {},
    on: (name, handler) => hooks.set(name, handler),
    commands: { register: command => commands.set(command.name, command.handler) },
    tools: { register: tool => tools.set(tool.name, tool) },
  };
  registerQuantityCommand(ctx, pool);
  registerQuantityChat(ctx, pool);
  const session = { id: 'chat' };
  const execution = { agent: { session }, signal: new AbortController().signal };
  const select = rawInput => commands.get('quantity-sku')({ ...execution, rawInput });
  const read = () => tools.get(quantityChatTools[0]).execute({}, execution);
  const save = (quantity, expectedRevision = '2') => tools.get(quantityChatTools[1]).execute({ quantity, expectedRevision }, execution);
  const event = (type, data) => hooks.get('session/event')(session, { type, data });
  assert.equal((await select('w2 p s')).kind, 'error');
  assert.equal((await select('w p s')).kind, 'success');
  assert.equal((await select('w p other')).kind, 'error');
  await assert.rejects(createQuantityService(pool)('chat', 'w p other 4 10'), /绑定的 SKU/);
  event('turn/start');
  event('user/message', message('这个 SKU 的每包装数量是多少？'));
  assert.deepEqual(JSON.parse(await read()), { quantity: 3, revision: '2' });
  await assert.rejects(save(4), /没有明确授权/);
  event('turn/end');
  event('turn/start');
  event('user/message', message('把这个 SKU 的每包装数量改成 4'));
  event('user/message', message('不要修改'));
  await assert.rejects(save(4), /没有明确授权/);
  event('turn/end');
  event('turn/start');
  event('user/message', message('把这个 SKU 的每包装数量改成 4'));
  await assert.rejects(save(4), /本轮读取/);
  await read();
  await assert.rejects(save(4, '1'), /本轮读取/);
  await assert.rejects(save(5), /没有明确授权/);
  assert.match(await save(4), /已保存.*3 → 4.*档案 v5/);
  assert.match(await save(4), /已找回原保存收据/);
  event('turn/end');
  await assert.rejects(save(4), /没有明确授权/);
  const result = await createMigratedCatalog(pool, quantitySchema).detail('w', 'p');
  assert.deepEqual(result.skus.map(sku => [sku.id, sku.pack_quantity]), [['s', '4'], ['other', '9']]);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM amazon_quantity.quantity_receipts')).rows[0].n, 3);
}
