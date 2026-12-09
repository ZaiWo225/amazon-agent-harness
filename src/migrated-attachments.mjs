import { createHash } from 'node:crypto';
import { lstat, open, readFile, realpath } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const maxBytes = 20 * 1024 * 1024;
const metadata = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

export function catalogAttachmentResponse(asset, bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length !== Number(asset.size) || bytes.length > maxBytes ||
      createHash('sha256').update(bytes).digest('hex') !== asset.checksum) {
    throw new Error('Attachment checksum or size mismatch.');
  }
  const name = (asset.filename.replace(/[\\/\x00-\x1f\x7f]/g, '_').trim() || 'attachment').slice(0, 255);
  const encoded = encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16));
  return new Response(bytes, { headers: { ...metadata, 'content-type': 'application/octet-stream',
    'content-disposition': "attachment; filename*=UTF-8''" + encoded } });
}

export async function openMigratedAttachments(bundle, snapshotSha) {
  const manifest = JSON.parse(await readFile(join(bundle, 'manifest.json'), 'utf8'));
  if (manifest.format !== 1 || manifest.schemaVersion !== 5 || !/^[a-f0-9]{64}$/.test(snapshotSha ?? '')
      || manifest.sqlite?.sha256 !== snapshotSha) {
    throw new Error('Attachment bundle does not match the migrated snapshot.');
  }
  const root = await realpath(bundle);
  const files = join(root, 'files');
  if (!(await lstat(files)).isDirectory() || await realpath(files) !== files) {
    throw new Error('Invalid migrated attachment directory.');
  }
  return async function download(asset) {
    const size = Number(asset.size);
    if (!Number.isSafeInteger(size) || size < 0 || size > maxBytes ||
        !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,200}$/.test(asset.storage_ref) ||
        !/^[a-f0-9]{64}$/.test(asset.checksum)) throw new Error('Invalid migrated attachment metadata.');
    const path = join(files, asset.storage_ref);
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size !== size || dirname(await realpath(path)) !== files) {
      throw new Error('Invalid migrated attachment.');
    }
    const handle = await open(path, 'r');
    let bytes;
    try {
      const actual = await handle.stat();
      if (!actual.isFile() || actual.size !== size || actual.ino !== stat.ino || actual.dev !== stat.dev) {
        throw new Error('Attachment changed while opening.');
      }
      const buffer = Buffer.alloc(size + 1);
      let offset = 0;
      while (offset < buffer.length) {
        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      if (offset !== size) throw new Error('Attachment size changed.');
      bytes = buffer.subarray(0, size);
    } finally {
      await handle.close();
    }
    return catalogAttachmentResponse(asset, bytes);
  };
}

export function attachmentHandler(catalog, download) {
  const error = (message, status) => Response.json({ error: message }, { status, headers: metadata });
  return async request => {
    const params = new URL(request.url).searchParams;
    const ids = ['workspace', 'product', 'asset'].map(key => params.get(key));
    if (ids.some(id => !id || id.length > 200)) return error('项目、产品或附件标识无效。', 400);
    let asset;
    try { asset = await catalog.attachment(...ids); }
    catch { return error('暂时无法读取附件资料。', 503); }
    if (!asset) return error('在此产品所属项目中找不到附件。', 404);
    try { return await download(asset); }
    catch { return error('附件缺失或完整性核对失败。', 409); }
  };
}
