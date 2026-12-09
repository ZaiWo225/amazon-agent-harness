import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { unzipSync } from 'fflate';
import { readVerifiedLegacyBundle } from '../scripts/legacy-data.mjs';

export const maxCatalogZipBytes = 32 * 1024 * 1024;
const maxExpandedBytes = 96 * 1024 * 1024;
const maxAttachmentBytes = 20 * 1024 * 1024;
const reservedName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

export class CatalogIntakeError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function unpackCatalogZip(bytes) {
  let total = 0;
  const names = new Set();
  const entries = unzipSync(bytes, { filter({ name, originalSize }) {
    const directory = name.endsWith('/');
    const path = directory ? name.slice(0, -1) : name;
    const parts = path.split('/');
    const normalized = path.toLowerCase();
    if (names.has(normalized) || names.size >= 1000 || parts.length > 3 ||
        parts.some(part => !part || /[\\:\x00-\x1f\x7f]/.test(part) || /[. ]$/.test(part) || reservedName.test(part))) {
      throw new Error('Invalid entry');
    }
    names.add(normalized);
    total += originalSize;
    if (total > maxExpandedBytes || (parts.at(-2) === 'files' && originalSize > maxAttachmentBytes)) {
      throw new Error('Expanded bundle exceeds its limit');
    }
    return !directory;
  } });
  const rootManifest = Object.keys(entries).filter(name => /^(?:[^/]+\/)?manifest\.json$/.test(name));
  if (rootManifest.length !== 1) throw new Error('Expected one manifest');
  const prefix = rootManifest[0].slice(0, -'manifest.json'.length);
  if (!Object.hasOwn(entries, prefix + 'snapshot.sqlite3')) throw new Error('Snapshot is missing');
  const files = new Map();
  for (const [path, content] of Object.entries(entries)) {
    const relative = path.slice(prefix.length);
    if (!path.startsWith(prefix) || !/^(?:manifest\.json|snapshot\.sqlite3|files\/[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,200})$/.test(relative)) {
      throw new Error('Unexpected bundle file');
    }
    files.set(relative, content);
  }
  return files;
}

function summarizeOwnedCatalog(snapshot, attachments) {
  const tables = new Map(snapshot.map(table => [table.name, table]));
  const rows = name => {
    const table = tables.get(name);
    return table.rows.map(row => Object.fromEntries(table.keys.map((key, i) => [key, row[i]])));
  };
  const workspaces = new Set(rows('workspaces').map(row => row.id));
  const products = new Map(rows('products').map(row => [row.id, row]));
  const skus = new Map(rows('skus').map(row => [row.id, row]));
  const assets = new Map(rows('assets').map(row => [row.id, row]));
  const tasks = new Map(rows('tasks').map(row => [row.id, row]));
  const artifacts = new Map(rows('artifacts').map(row => [row.id, row]));
  const versions = new Map(rows('artifact_versions').map(row => [row.id, row]));
  const allSkus = new Map();
  const workspacesOf = {
    workspace: id => workspaces.has(id) ? id : undefined,
    product: id => products.get(id)?.workspace_id,
    sku: id => products.get(skus.get(id)?.product_id)?.workspace_id,
    asset: id => assets.get(id)?.workspace_id,
    task: id => tasks.get(id)?.workspace_id,
    artifact: id => artifacts.get(id)?.workspace_id,
  };
  const fail = () => { throw new CatalogIntakeError('商品包含有不属于本包商品或项目的记录。请使用只包含新增商品的导出包。'); };
  if (!products.size) throw new CatalogIntakeError('商品包中没有可导入的商品。');
  for (const table of [products, assets, tasks, artifacts]) {
    for (const row of table.values()) if (!workspaces.has(row.workspace_id)) fail();
  }
  for (const sku of skus.values()) {
    if (!products.has(sku.product_id)) fail();
    if (!allSkus.has(sku.product_id)) allSkus.set(sku.product_id, []);
    allSkus.get(sku.product_id).push(sku.code);
  }
  for (const fact of rows('agent_facts')) {
    if (!skus.has(fact.sku_id) || !/^(?:[1-9]\d{0,2}|1000)$/.test(fact.pack_quantity) ||
        !/^[1-9]\d*$/.test(fact.revision)) fail();
  }
  for (const version of versions.values()) {
    const owner = workspacesOf.artifact(version.artifact_id);
    if (!owner || owner !== workspacesOf.task(version.task_id)) fail();
    let archive;
    try { archive = JSON.parse(version.content); } catch { /* Unstructured artifacts keep their original text. */ }
    if (archive?.schema === 'product-intake/v1') {
      if (workspacesOf.product(archive.product_id) !== owner || !Array.isArray(archive.skus) ||
          archive.skus.some(sku => skus.get(sku?.id)?.product_id !== archive.product_id)) fail();
    }
  }
  for (const receipt of rows('archive_edit_receipts')) {
    const owner = workspacesOf.task(receipt.task_id);
    const version = versions.get(receipt.version_id);
    if (!owner || owner !== workspacesOf.artifact(receipt.artifact_id) ||
        (version && version.artifact_id !== receipt.artifact_id)) fail();
  }
  for (const record of rows('management_trash')) {
    if (!Object.hasOwn(workspacesOf, record.kind) || workspacesOf[record.kind](record.entity_id) !== record.workspace_id) fail();
  }
  return {
    attachments,
    products: Array.from(products.values(), ({ id, workspace_id, name, brand, market }) => ({
      id, workspace_id, name, brand, market, skuCodes: allSkus.get(id) ?? [],
    })),
  };
}

export async function withCatalogIntakeBundle(bytes, signal, handle) {
  if (bytes.byteLength > maxCatalogZipBytes) throw new CatalogIntakeError('商品包超过 32 MB。', 413);
  const parent = await realpath(tmpdir());
  const folder = await mkdtemp(join(parent, 'amazon-catalog-intake-'));
  try {
    let data;
    try {
      const entries = unpackCatalogZip(bytes);
      await mkdir(join(folder, 'files'));
      for (const [path, content] of entries) {
        signal?.throwIfAborted();
        const target = path.startsWith('files/') ? join(folder, 'files', path.slice(6)) : join(folder, path);
        await writeFile(target, content, { flag: 'wx' });
      }
      data = await readVerifiedLegacyBundle(folder);
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new CatalogIntakeError('无法校验商品包。请选择包含 manifest.json、snapshot.sqlite3 和对应附件的 v5 ZIP。');
    }
    const preview = summarizeOwnedCatalog(data.snapshot, data.manifest.attachments);
    return await handle({ folder, preview });
  } finally {
    if (dirname(await realpath(folder)) === parent) {
      await rm(folder, { recursive: true, force: true });
    }
  }
}
