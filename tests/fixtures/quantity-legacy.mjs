import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { exportLegacy } from '../../scripts/legacy-data.mjs';

export async function createQuantityFixture(root, legacyApp) {
  const source = join(root, 'source');
  await mkdir(join(source, 'files'), { recursive: true });
  const sqlite = new DatabaseSync(join(source, 'app.sqlite3'));
  const archive = { schema: 'product-intake/v1', product_id: 'p',
    skus: [{ id: 's', pack_quantity: 2, size: 'legacy' }, { id: 'other', pack_quantity: 9 }],
    source_manifest: [{ evidence: 'preserved' }] };
  const crossArchive = { schema: 'product-intake/v1', product_id: 'p2',
    skus: [{ id: 's2', pack_quantity: 5 }], source_manifest: [] };
  try {
    for (const file of ['schema.sql', 'migration_2.sql', 'migration_3.sql', 'migration_4.sql', 'migration_5.sql']) {
      sqlite.exec(await readFile(join(legacyApp, file), 'utf8'));
    }
    sqlite.exec(`
      INSERT INTO workspaces VALUES ('w','Workshop','active','2026-11-30'), ('w2','Other','active','2026-11-30');
      INSERT INTO products (id,workspace_id,name) VALUES ('p','w','Product'), ('p2','w2','Other product'), ('p3','w','Unarchived product');
      INSERT INTO skus (id,product_id,code,name) VALUES ('s','p','TARGET','Target'), ('other','p','OTHER','Other'), ('s2','p2','TARGET','Cross');
      INSERT INTO skus (id,product_id,code,name,attributes) VALUES
        ('new','p3','NEW','Target without an archive','{"size":"L","color":"white","accessories":["clip"]}'),
        ('unknown','p3','UNKNOWN','Unknown quantity','original specs'),
        ('hidden','p3','HIDDEN','Trashed SKU','');
      INSERT INTO agent_facts VALUES ('s',2,1,'legacy'), ('other',9,4,'legacy'), ('s2',5,1,'legacy'), ('new',2,1,'legacy');
      INSERT INTO management_trash VALUES ('trash-sku','w','sku','hidden','Trashed SKU','2026-11-30');
      INSERT INTO artifacts VALUES ('a','w','Archive','2026-11-30'), ('a2','w2','Archive 2','2026-11-30');
      INSERT INTO tasks (id,workspace_id,kind,request,status,created_at,started_at)
      VALUES ('t1','w','manual','','completed','2026-11-30','2026-11-30'),
        ('t2','w','manual','','completed','2026-11-30','2026-11-30'),
        ('t3','w','manual','','completed','2026-11-30','2026-11-30'),
        ('t4','w2','manual','','completed','2026-11-30','2026-11-30');
    `);
    const insert = sqlite.prepare("INSERT INTO artifact_versions VALUES (?, ?, ?, ?, ?, '2026-11-30')");
    insert.run('v1', 'a', 't1', 1, JSON.stringify(archive));
    insert.run('v2', 'a', 't2', 2, JSON.stringify(archive));
    insert.run('v3', 'a', 't3', 3, 'non-structured artifact text');
    insert.run('v4', 'a2', 't4', 1, JSON.stringify(crossArchive));
    sqlite.exec("INSERT INTO archive_edit_receipts VALUES ('t1','a','v1',1)");
  } finally {
    sqlite.close();
  }
  const bundle = join(root, 'bundle');
  await exportLegacy(source, bundle);
  return bundle;
}
