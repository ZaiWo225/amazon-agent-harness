import { randomUUID } from 'node:crypto';
import { link, readFile, realpath, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importLegacy } from './legacy-data.mjs';
import { openMigratedAttachments } from '../src/migrated-attachments.mjs';
import { openPostgres, transaction } from '../src/postgres-products.mjs';
import { quantityImportTables, quantitySchema } from '../src/quantity-rehearsal.mjs';

function ident(value) {
  if (!/^[a-z_][a-z0-9_]*$/.test(value)) throw new Error('Invalid catalog identifier');
  return '"' + value + '"';
}

export async function appendLocalProductBundle(pool, root, incoming, seedSchema, { catalogBundle, recordResult } = {}) {
  if (!/^amazon_stage_[a-f0-9]{24}$/.test(seedSchema ?? '')) throw new Error('Invalid catalog seed');
  const seed = ident(seedSchema);
  const target = ident(quantitySchema);
  const bundle = catalogBundle ?? join(root, 'bundle');
  const { rows: [origin] } = await pool.query(`
    SELECT o.sha256 FROM ${target}.import_source o JOIN ${seed}.import_source s USING (sha256)
    WHERE current_database() ~ '^amazon_quantity_(rehearsal|test)(_[a-z0-9]+)?$'`);
  if (!origin || origin.sha256.slice(0, 24) !== seedSchema.slice(-24)) throw new Error('Catalog does not match its seed');
  const downloadExisting = await openMigratedAttachments(bundle, origin.sha256);
  if (await realpath(bundle) === await realpath(incoming)) throw new Error('Choose a separate new product bundle');
  const imported = await importLegacy(pool, incoming);
  const stage = ident(imported.stagingSchema);
  if (stage === seed || !imported.counts.products) throw new Error('Choose a bundle with new products');
  const { rows: [newOrigin] } = await pool.query(`SELECT sha256 FROM ${stage}.import_source`);
  const downloadIncoming = await openMigratedAttachments(incoming, newOrigin.sha256);

  return transaction(pool, async db => {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('amazon_quantity/schema', 0))");
    await db.query(`CREATE TABLE IF NOT EXISTS ${target}.appended_catalog_sources (staging_schema text PRIMARY KEY)`);
    const prior = await db.query(`SELECT 1 FROM ${target}.appended_catalog_sources WHERE staging_schema=$1`, [imported.stagingSchema]);
    const { rows: assets } = await db.query(`SELECT * FROM ${stage}.assets ORDER BY legacy_row_order`);
    if (prior.rowCount) {
      for (const asset of assets) await downloadExisting(asset);
      const result = { replay: true, products: imported.counts.products };
      return recordResult ? recordResult(db, result) : result;
    }

    for (const table of quantityImportTables) {
      const name = ident(table);
      const { rows: columns } = await db.query(`
        SELECT column_name, is_identity FROM information_schema.columns
        WHERE table_schema=$1 AND table_name=$2 ORDER BY ordinal_position`, [quantitySchema, table]);
      const names = columns.filter(column => column.is_identity !== 'YES').map(column => ident(column.column_name));
      const fields = names.map(column => column === '"legacy_row_order"' ?
        `(SELECT COALESCE(max(legacy_row_order),0) FROM ${target}.${name}) + row_number() OVER (ORDER BY incoming.legacy_row_order)` :
        'incoming.' + column);
      await db.query(`INSERT INTO ${target}.${name} (${names.join(', ')}) SELECT ${fields.join(', ')}
        FROM ${stage}.${name} incoming ORDER BY incoming.legacy_row_order`);
    }

    for (const asset of assets) {
      const content = Buffer.from(await (await downloadIncoming(asset)).arrayBuffer());
      const file = join(bundle, 'files', asset.storage_ref);
      const temporary = join(bundle, 'files', '.append-' + randomUUID());
      await writeFile(temporary, content, { flag: 'wx' });
      try {
        await link(temporary, file);
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      } finally {
        await unlink(temporary);
      }
      // Before publishing the rows, apply the same size, path and digest checks as downloads.
      await downloadExisting(asset);
    }
    await db.query(`INSERT INTO ${target}.appended_catalog_sources VALUES ($1)`, [imported.stagingSchema]);
    const result = { replay: false, products: imported.counts.products };
    return recordResult ? recordResult(db, result) : result;
  });
}

async function main(bundle) {
  if (!bundle) throw new Error('Usage: node scripts/append-local-product-bundle.mjs <new verified bundle>');
  const root = resolve(import.meta.dirname, '../data/local-catalog');
  const config = JSON.parse(await readFile(join(root, 'config.json'), 'utf8').then(text => text.replace(/^\uFEFF/u, '')));
  const pool = openPostgres(config.databaseUrl);
  try {
    console.log(JSON.stringify(await appendLocalProductBundle(pool, root, resolve(bundle), config.sourceSchema)));
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2]).catch(error => {
    console.error('Catalog append failed.' + (error.code === '23505' ? ' An existing catalog ID or attachment reference conflicts.' : ' Check bundle and catalog configuration.'));
    process.exitCode = 1;
  });
}
