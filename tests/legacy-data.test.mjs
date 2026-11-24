import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { exportLegacy, importLegacy } from '../scripts/legacy-data.mjs';
import { openPostgres } from '../src/postgres-products.mjs';
import { catalogHandler, createMigratedCatalog } from '../src/migrated-catalog.mjs';

const legacyApp = process.env.AMAZON_MIGRATION_TEST_LEGACY_APP;
const dbUrl = process.env.AMAZON_P1_TEST_DATABASE_URL;

test('v5 snapshot reconciliation preserves attachment bytes and bigint IDs', { skip: !legacyApp || !dbUrl }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'amazon-v5-'));
  const source = join(root, 'source');
  const output = join(root, 'bundle');
  const pool = openPostgres(dbUrl);
  let stagingSchema;
  try {
    await mkdir(join(source, 'files'), { recursive: true });
    const sourceFile = join(source, 'files', 'file-ref');
    const content = Buffer.from('证据\r\n来源原文\n');
    await writeFile(sourceFile, content);
    const db = new DatabaseSync(join(source, 'app.sqlite3'));
    try {
      for (const file of ['schema.sql', 'migration_2.sql', 'migration_3.sql', 'migration_4.sql', 'migration_5.sql']) {
        db.exec(await readFile(join(legacyApp, file), 'utf8'));
      }
      db.exec(`
        INSERT INTO workspaces (id, name, created_at) VALUES ('w', '合成项目', '2026-11-24');
        INSERT INTO products (id, workspace_id, name) VALUES ('p', 'w', '合成商品1'), ('hidden', 'w', '已删除产品');
        INSERT INTO skus VALUES ('s', 'p', 'sku-code', '合成变体', '旧格式规格');
        INSERT INTO agent_facts VALUES ('s', 3, 1, '合成');
        INSERT INTO management_trash VALUES ('deleted', 'w', 'product', 'hidden', '已删除产品', '2026-11-24');
        INSERT INTO events VALUES (9007199254740993, 'w', '原始文本', 'w', '2026-11-24');`);
      db.prepare("INSERT INTO assets VALUES ('f', 'w', '来源.md', 'text/markdown', ?, ?, 'file-ref', '2026-11-24')")
        .run(content.length, createHash('sha256').update(content).digest('hex'));
    } finally {
      db.close();
    }
    const manifest = await exportLegacy(source, output);
    assert.equal(manifest.attachments, 1);
    assert.equal(Object.keys(manifest.tables).length, 18);
    await assert.rejects(exportLegacy(source, output), /already exists/);
    await assert.rejects(exportLegacy(source, join(source, 'bundle')), /outside the source/);
    const copy = join(root, 'corrupt');
    await cp(output, copy, { recursive: true });
    await writeFile(join(copy, 'files', 'file-ref'), 'changed file');
    await assert.rejects(importLegacy(pool, copy), /verification failed/);
    const results = await Promise.all([importLegacy(pool, output), importLegacy(pool, output)]);
    stagingSchema = results[0].stagingSchema;
    assert.deepEqual(results.map(value => value.replay).sort(), [false, true]);
    assert.equal(results[1].stagingSchema, stagingSchema);
    assert.match(stagingSchema, /^amazon_stage_[a-f0-9]{24}$/);
    const { rows: [event] } = await pool.query(`SELECT id, message FROM "${stagingSchema}".events`);
    assert.deepEqual(event, { id: '9007199254740993', message: '原始文本' });
    assert.deepEqual(await readFile(join(output, 'files', 'file-ref')), content);
    const handle = catalogHandler(createMigratedCatalog(pool, stagingSchema));
    const request = path => handle(new Request('http://localhost/api/commerce/migrated-products' + path));
    const catalog = await (await request('')).json();
    assert.deepEqual(catalog.products.map(product => product.id), ['p']);
    const detail = await (await request('?workspace=w&product=p')).json();
    assert.equal(detail.skus[0].pack_quantity, '3');
    assert.equal(detail.sources[0].filename, '来源.md');
    assert.equal((await request('?workspace=unknown&product=p')).status, 404);
    assert.equal((await request('?workspace=w&product=hidden')).status, 404);
  } finally {
    try {
      if (/^amazon_stage_[a-f0-9]{24}$/.test(stagingSchema)) await pool.query(`DROP SCHEMA "${stagingSchema}" CASCADE`);
      await rm(root, { recursive: true });
    } finally {
      await pool.end();
    }
  }
});
