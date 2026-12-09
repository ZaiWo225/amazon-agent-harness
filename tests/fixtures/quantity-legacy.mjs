import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { zipSync } from 'fflate';
import { exportLegacy } from '../../scripts/legacy-data.mjs';

async function initializeLegacy(db, legacyApp) {
  for (const file of ['schema.sql', 'migration_2.sql', 'migration_3.sql', 'migration_4.sql', 'migration_5.sql']) {
    db.exec(await readFile(join(legacyApp, file), 'utf8'));
  }
}

export async function createNewProductBundle(root, legacyApp, { dir, name, prefix = 'append', unrelatedTrash }) {
  const source = join(root, dir);
  const files = join(source, 'files');
  await mkdir(files, { recursive: true });
  const database = new DatabaseSync(join(source, 'app.sqlite3'));
  const now = '2026-12-09';
  const workspace = prefix + '-w';
  const product = prefix + '-p';
  try {
    await initializeLegacy(database, legacyApp);
    database.prepare('INSERT INTO workspaces VALUES (?,?,?,?)').run(workspace, name, 'active', now);
    database.prepare('INSERT INTO products (id,workspace_id,name,market) VALUES (?,?,?,?)').run(product, workspace, name, 'UK');
    database.prepare('INSERT INTO skus (id,product_id,code,name) VALUES (?,?,?,?)').run(prefix + '-s', product, 'EXTRA', 'Extra SKU');
    const evidence = Buffer.from('New catalog source');
    const digest = createHash('sha256').update(evidence).digest('hex');
    const file = prefix + '.txt';
    await writeFile(join(files, file), evidence);
    database.prepare('INSERT INTO assets VALUES (?,?,?,?,?,?,?,?)')
      .run(prefix + '-a', workspace, file, 'text/plain', evidence.length, digest, file, now);
    if (unrelatedTrash) database.prepare('INSERT INTO management_trash VALUES (?,?,?,?,?,?)')
      .run(prefix + '-trash', workspace, 'product', unrelatedTrash, 'Outside the bundle', now);
  } finally {
    database.close();
  }
  const bundle = join(root, dir + '-bundle');
  await exportLegacy(source, bundle);
  return bundle;
}

export async function zipProductBundle(bundle) {
  const root = 'new-product/';
  const entries = {};
  for (const filename of ['manifest.json', 'snapshot.sqlite3']) entries[root + filename] = await readFile(join(bundle, filename));
  for (const filename of await readdir(join(bundle, 'files'))) entries[root + 'files/' + filename] = await readFile(join(bundle, 'files', filename));
  return zipSync(entries);
}

export async function createQuantityFixture(root, legacyApp) {
  const source = join(root, 'source');
  await mkdir(join(source, 'files'), { recursive: true });
  const evidence = Buffer.from('Synthetic size and pack specification for SKU KEEP.\n', 'utf8');
  const evidenceFile = 'synthetic-partial-spec.txt';
  const checksum = createHash('sha256').update(evidence).digest('hex');
  await writeFile(join(source, 'files', evidenceFile), evidence);
  const sqlite = new DatabaseSync(join(source, 'app.sqlite3'));
  const archive = { schema: 'product-intake/v1', product_id: 'p',
    skus: [{ id: 's', pack_quantity: 2, size: 'legacy' }, { id: 'other', pack_quantity: 9 }],
    source_manifest: [{ evidence: 'preserved' }] };
  const crossArchive = { schema: 'product-intake/v1', product_id: 'p2',
    product: { brand: 'Example Brand', description: 'Unconfirmed description',
      evidence: [{ asset_id: 'competitor', locator: 'line 9' }],
      field_confirmations: { brand: { source: 'user' } } },
    skus: [{ id: 's2', code: 'TARGET', pack_quantity: 5, size: 'M', color: 'green',
      manual_confirmation: { source: 'user' } }],
    source_manifest: [{ asset_id: 'manual', filename: 'specification.txt', source_role: 'product_source' },
      { asset_id: 'competitor', filename: 'competitor.txt', source_role: 'research_reference' }],
    common_facts: [
      { field: 'Material', value: 'Aluminium', status: 'confirmed', sku_codes: [],
        evidence: [{ asset_id: 'manual', locator: 'line 2', quote: 'Aluminium' }] },
      { field: 'Finish', value: 'Matte', status: 'provided', sku_codes: [] },
      { field: 'Length', value: '90 cm', status: 'confirmed', sku_codes: ['OTHER'] },
      { field: 'Warranty', value: 'Ten years', status: 'confirmed', sku_codes: ['TARGET'],
        evidence: [{ asset_id: 'competitor', locator: 'line 9' }] },
    ],
    research: [{ text: 'Candidate claim', status: 'candidate', sku_codes: [] }],
    issues: [{ kind: 'missing', text: 'Confirm compatibility', sku_codes: ['TARGET'] },
      { kind: 'conflict', text: 'Another variant conflict', sku_codes: ['OTHER'] }],
    keyword_libraries: [{ country: 'UK', filename: 'UK research', entries: [{ text: 'legacy UK term', locator: 'line 4' }] }],
    keyword_overrides: { DE: { text: 'Manueller Begriff\nMANUELLER BEGRIFF' } } };
  const partialArchive = { schema: 'product-intake/v1', product_id: 'p4', product: { name: 'Partial archive product' },
    skus: [{ id: 'kept', code: 'KEEP', pack_quantity: 12, size: 'from existing archive', evidence: ['partial-source'] }],
    common_facts: [{ value: 'prior verified specification', evidence: ['partial-source'] }],
    research: [{ note: 'preserve this annotated finding' }], issues: [], keyword_libraries: [],
    source_manifest: [{ asset_id: 'partial-source', filename: evidenceFile, sha256: checksum }],
    manual_history: [{ operation_id: 'legacy-record', source: 'user_request', modules: ['sku'] }] };
  try {
    await initializeLegacy(sqlite, legacyApp);
    sqlite.exec(`
      INSERT INTO workspaces VALUES ('w','Workshop','active','2026-11-30'), ('w2','Other','active','2026-11-30');
      INSERT INTO products (id,workspace_id,name) VALUES
        ('p','w','Product'), ('p2','w2','Other product'), ('p3','w','Unarchived product'), ('p4','w','Partial archive product');
      INSERT INTO skus (id,product_id,code,name) VALUES ('s','p','TARGET','Target'), ('other','p','OTHER','Other'), ('s2','p2','TARGET','Cross');
      INSERT INTO skus (id,product_id,code,name,attributes) VALUES
        ('new','p3','NEW','Target without an archive','{"size":"L","color":"white","accessories":["clip"]}'),
        ('unknown','p3','UNKNOWN','Unknown quantity','original specs'),
        ('hidden','p3','HIDDEN','Trashed SKU',''),
        ('kept','p4','KEEP','Already in archive',''),
        ('omitted','p4','ADD','Target missing from archive','{"size":"M","color":"green","accessories":["clip"]}'),
        ('untouched','p4','UNTOUCHED','Other SKU outside this edit','');
      INSERT INTO agent_facts VALUES ('s',2,1,'legacy'), ('other',9,4,'legacy'), ('s2',5,1,'legacy'),
        ('new',2,1,'legacy'), ('kept',12,1,'legacy'), ('omitted',5,7,'legacy');
      INSERT INTO management_trash VALUES ('trash-sku','w','sku','hidden','Trashed SKU','2026-11-30');
      INSERT INTO artifacts VALUES ('a','w','Archive','2026-11-30'), ('a2','w2','Archive 2','2026-11-30'),
        ('ap','w','Partial archive','2026-12-01');
      INSERT INTO tasks (id,workspace_id,kind,request,status,created_at,started_at)
      VALUES ('t1','w','manual','','completed','2026-11-30','2026-11-30'),
        ('t2','w','manual','','completed','2026-11-30','2026-11-30'),
        ('t3','w','manual','','completed','2026-11-30','2026-11-30'),
        ('t4','w2','manual','','completed','2026-11-30','2026-11-30'),
        ('tp','w','manual','','completed','2026-12-01','2026-12-01');
    `);
    const insert = sqlite.prepare("INSERT INTO artifact_versions VALUES (?, ?, ?, ?, ?, '2026-11-30')");
    insert.run('v1', 'a', 't1', 1, JSON.stringify(archive));
    insert.run('v2', 'a', 't2', 2, JSON.stringify(archive));
    insert.run('v3', 'a', 't3', 3, 'non-structured artifact text');
    insert.run('v4', 'a2', 't4', 1, JSON.stringify(crossArchive));
    insert.run('vp', 'ap', 'tp', 1, JSON.stringify(partialArchive));
    sqlite.prepare("INSERT INTO assets VALUES ('partial-source','w',?,'text/plain',?,?,?,'2026-12-01')")
      .run(evidenceFile, evidence.length, checksum, evidenceFile);
    sqlite.exec("INSERT INTO archive_edit_receipts VALUES ('t1','a','v1',1)");
  } finally {
    sqlite.close();
  }
  const bundle = join(root, 'bundle');
  await exportLegacy(source, bundle);
  return bundle;
}
