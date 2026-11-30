import { createHash, randomUUID } from 'node:crypto';

const archiveFormat = 'product-intake/v1';
const urlNamespace = Buffer.from('6ba7b8119dad11d180b400c04fd430c8', 'hex');
const maxArchiveBytes = 4_000_000;

export class QuantityError extends Error {}

export function initialQuantityArchiveId(productId) {
  // Match the legacy product-intake UUIDv5 so an existing archive can be recovered by its original ID.
  const bytes = createHash('sha1').update(urlNamespace).update(productId + ':intake').digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytes.toString('hex');
}

export async function findQuantityArchive(db, { workspaceId, productId, skuId }) {
  const canonicalId = initialQuantityArchiveId(productId);
  const { rows } = await db.query(`
    WITH candidates AS (
      SELECT a.id AS artifact_id, a.workspace_id, v.id, v.version,
        CASE WHEN v.content IS JSON OBJECT THEN v.content::jsonb END AS doc
      FROM amazon_quantity.artifacts a LEFT JOIN amazon_quantity.artifact_versions v ON v.artifact_id = a.id
      WHERE a.workspace_id = $1 OR a.id = $4
    ), heads AS (
      SELECT DISTINCT ON (artifact_id) * FROM candidates
      WHERE artifact_id = $4 OR doc->>'product_id' = $2
      ORDER BY artifact_id, (doc->>'product_id' = $2) DESC NULLS LAST, version DESC NULLS LAST
    )
    SELECT id, artifact_id, version, workspace_id,
      doc->>'product_id' = $2 AND doc->>'schema' = $5 AND jsonb_typeof(doc->'skus') = 'array'
        AND jsonb_typeof(COALESCE(doc->'manual_history', '[]'::jsonb)) = 'array'
        AND NOT EXISTS (SELECT 1 FROM candidates c WHERE c.artifact_id = heads.artifact_id
          AND c.doc->>'schema' = $5 AND c.doc->>'product_id' IS DISTINCT FROM $2) AS usable,
      EXISTS (SELECT 1 FROM amazon_quantity.management_trash t
        WHERE t.kind = 'artifact' AND t.entity_id = artifact_id) AS trashed,
      ARRAY(SELECT sku->>'pack_quantity' FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(doc->'skus') = 'array' THEN doc->'skus' ELSE '[]'::jsonb END
      ) sku WHERE sku->>'id' = $3) AS quantities
    FROM heads`, [workspaceId, productId, skuId, canonicalId, archiveFormat]);
  if (rows.length === 0) {
    const { rowCount } = await db.query(`
      SELECT 1 FROM amazon_quantity.management_trash WHERE kind = 'artifact' AND entity_id = $1`, [canonicalId]);
    if (rowCount) throw new QuantityError('产品档案在回收站中，请恢复后再保存。');
    return null;
  }
  const [archive] = rows;
  if (rows.length !== 1 || archive.workspace_id !== workspaceId || !archive.usable || archive.trashed) {
    throw new QuantityError('产品已有异常或冲突的结构化档案，请核对或恢复后再保存。');
  }
  if (archive.quantities.length !== 1) throw new QuantityError('结构化档案中的目标 SKU 缺失或重复，请核对档案。');
  return { id: archive.id, artifact_id: archive.artifact_id, version: archive.version, quantity: archive.quantities[0] };
}

function archiveSku(row) {
  let fields;
  try {
    fields = JSON.parse(row.attributes);
  } catch {
    // Older SKU records may store plain text here. The snapshot still carries that text.
  }
  return {
    ...row,
    size: typeof fields?.size === 'string' ? fields.size : '',
    color: typeof fields?.color === 'string' ? fields.color : '',
    accessories: Array.isArray(fields?.accessories) ? fields.accessories : [],
  };
}

export async function createQuantityArchive(db, { workspaceId, productId }, operationId, taskId, timestamp) {
  const { rows: [product] } = await db.query(`
    SELECT name, brand, market, description FROM amazon_quantity.products WHERE workspace_id = $1 AND id = $2`,
  [workspaceId, productId]);
  const { rows: skus } = await db.query(`
    SELECT s.id, s.product_id, s.code, s.name, s.attributes, f.pack_quantity::int AS pack_quantity
    FROM amazon_quantity.skus s LEFT JOIN amazon_quantity.agent_facts f ON f.sku_id = s.id
    WHERE s.product_id = $1 AND NOT EXISTS (SELECT 1 FROM amazon_quantity.management_trash t
      WHERE t.kind = 'sku' AND t.entity_id = s.id) ORDER BY s.legacy_row_order`, [productId]);
  const content = JSON.stringify({
    schema: archiveFormat, product_id: productId, product, skus: skus.map(archiveSku),
    common_facts: [], research: [], issues: [], keyword_libraries: [],
    missing_keyword_countries: ['DE', 'ES', 'FR', 'IT', 'UK'], source_manifest: [],
    manual_history: [{ operation_id: operationId, source: 'user_request', at: timestamp, modules: ['sku'] }],
  });
  if (Buffer.byteLength(content) > maxArchiveBytes) throw new QuantityError('基础档案过大，数量未保存。');
  const artifactId = initialQuantityArchiveId(productId);
  await db.query(`
    INSERT INTO amazon_quantity.artifacts (id, workspace_id, title, created_at) VALUES ($1,$2,$3,$4)`,
  [artifactId, workspaceId, product.name + ' · 产品研究档案', timestamp]);
  const { rows: [initial] } = await db.query(`
    INSERT INTO amazon_quantity.artifact_versions (id, artifact_id, task_id, version, content, created_at)
    VALUES ($1,$2,$3,1,$4,$5) RETURNING id, artifact_id, version`, [randomUUID(), artifactId, taskId, content, timestamp]);
  return initial;
}

export async function writeQuantityArchive(db, archive, { skuId, quantity }, operationId, taskId, timestamp) {
  const { rows: [next] } = await db.query(`
    WITH source AS (
      SELECT content::jsonb AS doc FROM amazon_quantity.artifact_versions WHERE id = $1
    ), rewritten AS (
      SELECT jsonb_set(
        jsonb_set(doc, ARRAY['skus', (sku.ordinality - 1)::text, 'pack_quantity'], to_jsonb($3::int)),
        '{manual_history}',
        COALESCE(doc->'manual_history', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
          'operation_id', $4::text, 'source', 'user_request', 'at', $5::text, 'modules', jsonb_build_array('sku')))
      ) AS doc
      FROM source, jsonb_array_elements(doc->'skus') WITH ORDINALITY sku(value, ordinality)
      WHERE sku.value->>'id' = $2
        AND jsonb_typeof(COALESCE(doc->'manual_history', '[]'::jsonb)) = 'array'
    )
    INSERT INTO amazon_quantity.artifact_versions (id, artifact_id, task_id, version, content, created_at)
    SELECT $6, $7, $8, (SELECT MAX(version) + 1 FROM amazon_quantity.artifact_versions WHERE artifact_id = $7),
      doc::text, $5 FROM rewritten WHERE octet_length(doc::text) <= $9
    RETURNING id, artifact_id, version`, [archive.id, skuId, quantity, operationId, timestamp, randomUUID(),
    archive.artifact_id, taskId, maxArchiveBytes]);
  if (!next) throw new QuantityError('结构化档案无效或过大，数量未保存。');
  await db.query(`
    DELETE FROM amazon_quantity.artifact_versions WHERE id IN (
      SELECT id FROM amazon_quantity.artifact_versions
      WHERE artifact_id = $1 AND CASE WHEN content IS JSON OBJECT THEN content::jsonb->>'schema' END = $2
      ORDER BY version DESC OFFSET 2
    )`, [archive.artifact_id, archiveFormat]);
  return next;
}
