import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, readFile, realpath, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { openPostgres } from '../src/postgres-products.mjs';

const tables = [
  'workspaces', 'products', 'skus', 'assets', 'tasks', 'artifacts', 'artifact_versions', 'events',
  'agent_conversations', 'agent_runs', 'agent_messages', 'agent_facts', 'agent_steps', 'agent_approvals',
  'agent_operations', 'agent_fact_history', 'management_trash', 'archive_edit_receipts',
];
const rowOrder = 'legacy_row_order';
const sqlType = { INTEGER: 'bigint', TEXT: 'text' };
const sha256Text = value => createHash('sha256').update(value).digest('hex');

function ident(name) {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error('Invalid schema identifier');
  return `"${name}"`;
}

async function fileDigest(path) {
  const hash = createHash('sha256');
  let size = 0;
  for await (const part of createReadStream(path)) {
    size += part.length;
    hash.update(part);
  }
  return { size, sha256: hash.digest('hex') };
}

function statement(db, query) {
  const value = db.prepare(query);
  value.setReadBigInts(true);
  return value;
}

function readSnapshot(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    if (db.prepare('PRAGMA user_version').get().user_version !== 5) throw new Error('Expected SQLite schema v5');
    if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) {
      throw new Error('SQLite snapshot failed integrity verification');
    }
    const actual = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    if (actual.length !== tables.length || actual.some(({ name }) => !tables.includes(name))) {
      throw new Error('Unexpected SQLite table set');
    }
    const active = db.prepare(`
      SELECT 1 FROM agent_runs WHERE status IN ('queued','running','awaiting_approval','interrupted') LIMIT 1`).get();
    if (active) throw new Error('Snapshot contains active legacy runs');
    return tables.map(name => {
      const table = ident(name);
      const columns = db.prepare(`PRAGMA table_info(${table})`).all();
      for (const column of columns) {
        if (column.name === rowOrder || !Object.hasOwn(sqlType, column.type)) throw new Error('Unsupported legacy column');
        ident(column.name);
      }
      const foreign = db.prepare(`PRAGMA foreign_key_list(${table})`).all();
      if (foreign.some(key => key.seq !== 0 || !tables.includes(key.table))) throw new Error('Unsupported foreign key');
      const unique = db.prepare(`PRAGMA index_list(${table})`).all().filter(index => index.origin === 'u')
        .map(index => db.prepare(`PRAGMA index_info(${ident(index.name)})`).all().map(column => ident(column.name)));
      const keys = [rowOrder, ...columns.map(column => column.name)];
      const rows = statement(db, `SELECT rowid AS ${rowOrder}, * FROM ${table} ORDER BY rowid`).all()
        .map(row => keys.map((key, i) => {
          const value = row[key];
          if (value === null) return null;
          if ((i === 0 || columns[i - 1].type === 'INTEGER') && typeof value === 'bigint') return value.toString();
          if (i > 0 && columns[i - 1].type === 'TEXT' && typeof value === 'string') return value;
          throw new Error('Unexpected SQLite value type');
        }));
      return { name, columns, keys, rows, foreign, unique };
    });
  } finally {
    db.close();
  }
}

function inventory(snapshot) {
  return Object.fromEntries(snapshot.map(table => [table.name, {
    rows: table.rows.length,
    sha256: sha256Text(JSON.stringify([table.keys, table.rows])),
  }]));
}

async function verifyFiles(snapshot, root, copyFrom) {
  const assets = snapshot.find(table => table.name === 'assets');
  const refs = new Set();
  const sourceRoot = copyFrom ? await realpath(copyFrom) : undefined;
  for (const row of assets.rows) {
    const at = name => row[assets.keys.indexOf(name)];
    const ref = at('storage_ref');
    if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,200}$/.test(ref) || refs.has(ref.toLowerCase())) {
      throw new Error('Unsafe or colliding attachment reference');
    }
    refs.add(ref.toLowerCase());
    const target = join(root, ref);
    if (sourceRoot) {
      const source = join(sourceRoot, ref);
      if (!(await lstat(source)).isFile() || dirname(await realpath(source)) !== sourceRoot) {
        throw new Error('Attachment must be a regular file inside the source directory');
      }
      await copyFile(source, target);
    }
    if (!(await lstat(target)).isFile()) throw new Error('Snapshot attachment must be a regular file');
    const { size, sha256 } = await fileDigest(target);
    if (String(size) !== at('size') || sha256 !== at('checksum')) throw new Error('Attachment verification failed');
  }
  return refs.size;
}

export async function exportLegacy(source, output) {
  const sourceRoot = await realpath(source);
  const parent = await realpath(dirname(resolve(output)));
  const destination = join(parent, basename(resolve(output)));
  const outputFromSource = relative(sourceRoot, destination);
  if (!outputFromSource || (!isAbsolute(outputFromSource) && outputFromSource.split(/[\\/]/)[0] !== '..')) {
    throw new Error('Snapshot destination must be outside the source directory');
  }
  const existing = await lstat(destination).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (existing) throw new Error('Snapshot destination already exists');
  const staging = await mkdtemp(join(parent, '.amazon-export-'));
  const dbPath = join(staging, 'snapshot.sqlite3');
  const db = new DatabaseSync(join(sourceRoot, 'app.sqlite3'), { readOnly: true });
  try {
    await backup(db, dbPath);
  } finally {
    db.close();
  }
  const tables = readSnapshot(dbPath);
  const files = join(staging, 'files');
  await mkdir(files);
  const attachments = await verifyFiles(tables, files, join(sourceRoot, 'files'));
  const manifest = {
    format: 1,
    schemaVersion: 5,
    sqlite: await fileDigest(dbPath),
    attachments,
    tables: inventory(tables),
  };
  await writeFile(join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  // The caller receives a complete bundle only after all files have passed verification.
  await rename(staging, destination);
  return manifest;
}

function tableDdl(schema, table) {
  const fields = [`${rowOrder} bigint NOT NULL UNIQUE`];
  for (const column of table.columns) {
    fields.push(`${ident(column.name)} ${sqlType[column.type]}${column.notnull ? ' NOT NULL' : ''}`);
  }
  const primary = table.columns.filter(column => column.pk).sort((a, b) => a.pk - b.pk);
  fields.push(`PRIMARY KEY (${primary.map(column => ident(column.name)).join(', ')})`);
  for (const distinct of table.unique) fields.push(`UNIQUE (${distinct.join(', ')})`);
  return `CREATE TABLE ${schema}.${ident(table.name)} (${fields.join(', ')})`;
}

async function reconcile(connection, schema, snapshot) {
  for (const table of snapshot) {
    const query = `SELECT ${table.keys.map(ident).join(', ')} FROM ${schema}.${ident(table.name)} ORDER BY ${rowOrder}`;
    const { rows } = await connection.query({ text: query, rowMode: 'array' });
    if (JSON.stringify(rows) !== JSON.stringify(table.rows)) throw new Error(`PostgreSQL reconciliation failed for ${table.name}`);
  }
}

export async function readVerifiedLegacyBundle(bundlePath) {
  const manifest = JSON.parse(await readFile(join(bundlePath, 'manifest.json'), 'utf8'));
  const dbPath = join(bundlePath, 'snapshot.sqlite3');
  const sqlite = await fileDigest(dbPath);
  if (manifest.format !== 1 || manifest.schemaVersion !== 5
      || manifest.sqlite?.size !== sqlite.size || manifest.sqlite?.sha256 !== sqlite.sha256) {
    throw new Error('Snapshot manifest mismatch');
  }
  const snapshot = readSnapshot(dbPath);
  const counts = Object.fromEntries(snapshot.map(table => [table.name, table.rows.length]));
  if (JSON.stringify(inventory(snapshot)) !== JSON.stringify(manifest.tables)
      || await verifyFiles(snapshot, join(bundlePath, 'files')) !== manifest.attachments) {
    throw new Error('Snapshot record or attachment count mismatch');
  }
  return { manifest, sqlite, snapshot, counts };
}

export async function importLegacy(pool, bundlePath) {
  const { manifest, sqlite, snapshot, counts } = await readVerifiedLegacyBundle(bundlePath);
  const schemaName = 'amazon_stage_' + sqlite.sha256.slice(0, 24);
  const schema = ident(schemaName);
  const connection = await pool.connect();
  let discard = false;
  try {
    await connection.query('BEGIN');
    await connection.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [schemaName]);
    const { rows: [namespace] } = await connection.query('SELECT to_regnamespace($1) AS schema', [schemaName]);
    if (namespace.schema === null) {
      await connection.query(`CREATE SCHEMA ${schema}`);
      for (const table of snapshot) await connection.query(tableDdl(schema, table));
      for (const table of snapshot) {
        for (const key of table.foreign) {
          await connection.query(`ALTER TABLE ${schema}.${ident(table.name)} ADD FOREIGN KEY (${ident(key.from)})
            REFERENCES ${schema}.${ident(key.table)} (${ident(key.to)}) DEFERRABLE INITIALLY DEFERRED`);
        }
        const insert = `INSERT INTO ${schema}.${ident(table.name)} VALUES (${table.keys.map((_, i) => '$' + (i + 1)).join(', ')})`;
        for (const row of table.rows) await connection.query(insert, row);
      }
      await connection.query(`CREATE TABLE ${schema}.import_source (sha256 text PRIMARY KEY)`);
      await connection.query(`INSERT INTO ${schema}.import_source VALUES ($1)`, [sqlite.sha256]);
    } else {
      const { rows } = await connection.query(`SELECT sha256 FROM ${schema}.import_source`);
      if (rows.length !== 1 || rows[0].sha256 !== sqlite.sha256) throw new Error('Existing staging schema belongs to another snapshot');
    }
    await reconcile(connection, schema, snapshot);
    await connection.query('COMMIT');
    return { stagingSchema: schemaName, replay: namespace.schema !== null, counts, attachments: manifest.attachments };
  } catch (error) {
    try {
      await connection.query('ROLLBACK');
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    connection.release(discard);
  }
}

async function main([action, first, second]) {
  if (action === 'export' && first && second) {
    const { tables, attachments } = await exportLegacy(first, second);
    const counts = Object.fromEntries(Object.entries(tables).map(([name, table]) => [name, table.rows]));
    console.log(JSON.stringify({ counts, attachments }));
  } else if (action === 'import' && first && !second) {
    if (!process.env.AMAZON_MIGRATION_DATABASE_URL) throw new Error('AMAZON_MIGRATION_DATABASE_URL is required');
    const pool = openPostgres(process.env.AMAZON_MIGRATION_DATABASE_URL);
    try {
      console.log(JSON.stringify(await importLegacy(pool, first)));
    } finally {
      await pool.end();
    }
  } else {
    throw new Error('Use export <legacy-data> <new-bundle> or import <bundle>');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    // SQL errors can include real record values. CLI displays only stage and error code.
    console.error(`Legacy data operation failed (${error.code ?? error.name})`);
    process.exitCode = 1;
  });
}
