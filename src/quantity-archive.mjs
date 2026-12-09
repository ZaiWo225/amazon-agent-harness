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

function archiveHeads(schema) {
  return `
    WITH candidates AS (
      SELECT a.id AS artifact_id, a.workspace_id, v.id, v.version,
        CASE WHEN v.content IS JSON OBJECT THEN v.content::jsonb END AS doc
      FROM ${schema}.artifacts a LEFT JOIN ${schema}.artifact_versions v ON v.artifact_id = a.id
      WHERE a.workspace_id = $1 OR a.id = $3
    ), heads AS (
      SELECT DISTINCT ON (artifact_id) * FROM candidates
      WHERE artifact_id = $3 OR doc->>'product_id' = $2
      ORDER BY artifact_id, (doc->>'product_id' = $2) DESC NULLS LAST, version DESC NULLS LAST
    ), checked AS (
      SELECT heads.*,
      doc->>'product_id' = $2 AND doc->>'schema' = $4 AND jsonb_typeof(doc->'skus') = 'array'
        AND jsonb_typeof(COALESCE(doc->'manual_history', '[]'::jsonb)) = 'array'
        AND NOT EXISTS (SELECT 1 FROM candidates c WHERE c.artifact_id = heads.artifact_id
          AND c.doc->>'schema' = $4 AND c.doc->>'product_id' IS DISTINCT FROM $2) AS usable,
      EXISTS (SELECT 1 FROM ${schema}.management_trash t
        WHERE t.kind = 'artifact' AND t.entity_id = heads.artifact_id) AS trashed
      FROM heads
    )`;
}

async function uniqueArchive(db, schema, rows, workspaceId, canonicalId) {
  if (rows.length === 0) {
    const { rowCount } = await db.query(`
      SELECT 1 FROM ${schema}.management_trash WHERE kind = 'artifact' AND entity_id = $1`, [canonicalId]);
    if (rowCount) throw new QuantityError('产品档案在回收站中，请恢复后再保存。');
    return null;
  }
  const [archive] = rows;
  if (rows.length !== 1 || archive.workspace_id !== workspaceId || !archive.usable || archive.trashed) {
    throw new QuantityError('产品已有异常或冲突的结构化档案，请核对或恢复后再保存。');
  }
  return archive;
}

export async function findQuantityArchive(db, { workspaceId, productId, skuId }) {
  const schema = 'amazon_quantity';
  const canonicalId = initialQuantityArchiveId(productId);
  const { rows } = await db.query(`
    ${archiveHeads(schema)}
    SELECT checked.id, artifact_id, version, workspace_id, usable, trashed,
      COALESCE(entries.quantities, ARRAY[]::text[]) AS quantities,
      entries.ambiguous AS ambiguous_sku
    FROM checked LEFT JOIN ${schema}.skus target ON target.id = $5 AND target.product_id = $2
    CROSS JOIN LATERAL (
      SELECT array_agg(sku->>'pack_quantity') FILTER (WHERE sku->>'id' = $5) AS quantities,
        bool_or(NULLIF(sku->>'id', '') IS NULL OR sku->>'code' = target.code) AS ambiguous
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(doc->'skus') = 'array' THEN doc->'skus' ELSE '[]'::jsonb END
      ) sku
    ) entries`, [workspaceId, productId, canonicalId, archiveFormat, skuId]);
  const archive = await uniqueArchive(db, schema, rows, workspaceId, canonicalId);
  if (!archive) return null;
  const missingSku = archive.quantities.length === 0;
  if (archive.quantities.length > 1 || (missingSku && archive.ambiguous_sku)) {
    throw new QuantityError('结构化档案中的 SKU 标识有冲突，请核对档案后再保存。');
  }
  return { id: archive.id, artifact_id: archive.artifact_id, version: archive.version,
    quantity: archive.quantities[0], missingSku };
}

export async function readProductArchive(db, schemaName, workspaceId, productId, { includeArtifactId = false } = {}) {
  if (schemaName !== 'amazon_quantity' && !/^amazon_stage_[a-f0-9]{24}$/.test(schemaName ?? '')) {
    throw new Error('Invalid archive schema.');
  }
  const schema = `"${schemaName}"`;
  const canonicalId = initialQuantityArchiveId(productId);
  const { rows } = await db.query(`
    ${archiveHeads(schema)}
    SELECT artifact_id, workspace_id, usable, trashed FROM checked`,
  [workspaceId, productId, canonicalId, archiveFormat]);
  const archive = await uniqueArchive(db, schema, rows, workspaceId, canonicalId);
  if (!archive) return { versions: [] };
  const { rows: versions } = await db.query(`
    SELECT version, created_at,
      CASE WHEN octet_length(content) <= $4 THEN content END AS content
    FROM ${schema}.artifact_versions
    WHERE artifact_id = $1 AND CASE WHEN content IS JSON OBJECT
      THEN content::jsonb->>'schema' = $2 AND content::jsonb->>'product_id' = $3 END
    ORDER BY version DESC LIMIT 2`, [archive.artifact_id, archiveFormat, productId, maxArchiveBytes]);
  return includeArtifactId ? { artifactId: archive.artifact_id, versions } : { versions };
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

async function readArchiveSkus(db, productId, skuId = null) {
  const { rows } = await db.query(`
    SELECT s.id, s.product_id, s.code, s.name, s.attributes, f.pack_quantity::int AS pack_quantity
    FROM amazon_quantity.skus s LEFT JOIN amazon_quantity.agent_facts f ON f.sku_id = s.id
    WHERE s.product_id = $1 AND ($2::text IS NULL OR s.id = $2)
      AND NOT EXISTS (SELECT 1 FROM amazon_quantity.management_trash t WHERE t.kind = 'sku' AND t.entity_id = s.id)
    ORDER BY s.legacy_row_order`, [productId, skuId]);
  return rows.map(archiveSku);
}

async function readArchiveProduct(db, workspaceId, productId) {
  const { rows: [product] } = await db.query(`
    SELECT name, brand, market, description FROM amazon_quantity.products WHERE workspace_id = $1 AND id = $2`,
  [workspaceId, productId]);
  return product;
}

function applyIntakeChange(doc, change, product, updatedSkus, operationId, timestamp) {
  if (change.source) {
    doc.source_manifest ??= [];
    doc.source_manifest.push(change.source);
  } else {
    const confirmation = { source: 'user', at: timestamp };
    const fields = { ...doc.product?.field_confirmations };
    for (const field of change.confirmed) {
      if (product[field]) fields[field] = confirmation;
      else delete fields[field];
    }
    doc.product = { ...doc.product, ...product, field_confirmations: fields };
    for (const sku of updatedSkus) {
      const matches = doc.skus.filter(row => row?.id === sku.id || row?.code === sku.code);
      if (matches.length > 1 || (matches.length && matches[0].id !== sku.id)) {
        throw new QuantityError('结构化档案中的 SKU 标识有冲突，资料未保存。');
      }
      const [existing] = matches;
      const { name, size, color, attributes, pack_quantity } = sku;
      const fields = { name, size, color, attributes, pack_quantity, manual_confirmation: confirmation };
      if (existing) Object.assign(existing, fields);
      else doc.skus.push({ ...sku, ...fields });
    }
  }
  doc.manual_history ??= [];
  doc.manual_history.push({ operation_id: operationId, source: 'user_request', at: timestamp,
    modules: change.source ? ['sources'] : ['product', 'sku'] });
}

export async function createQuantityArchive(db, { workspaceId, productId, reviewSkuIds = [], intake }, operationId, taskId, timestamp) {
  const product = await readArchiveProduct(db, workspaceId, productId);
  const skus = await readArchiveSkus(db, productId);
  for (const sku of skus) {
    if (reviewSkuIds.includes(sku.id)) sku.pack_contents_pending = true;
  }
  const doc = {
    schema: archiveFormat, product_id: productId, product, skus: intake && !intake.source ? [] : skus,
    common_facts: [], research: [], issues: [], keyword_libraries: [],
    missing_keyword_countries: ['DE', 'ES', 'FR', 'IT', 'UK'], source_manifest: [],
    manual_history: [],
  };
  if (intake) {
    applyIntakeChange(doc, intake, product, skus, operationId, timestamp);
  } else {
    doc.manual_history.push({ operation_id: operationId, source: 'user_request', at: timestamp, modules: ['sku'] });
  }
  const content = JSON.stringify(doc);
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

export async function writeQuantityArchive(db, archive, { productId, skuId, quantity }, operationId, taskId, timestamp) {
  let addedSku = null;
  if (archive.missingSku) {
    const [sku] = await readArchiveSkus(db, productId, skuId);
    if (sku?.pack_quantity !== quantity) throw new QuantityError('无法核对目标 SKU 的数量，修改未保存。');
    addedSku = JSON.stringify(sku);
  }
  const { rows: [next] } = await db.query(`
    WITH source AS (
      SELECT content::jsonb AS doc FROM amazon_quantity.artifact_versions WHERE id = $1
    ), updated_skus AS (
      SELECT CASE WHEN $10::jsonb IS NOT NULL
        THEN jsonb_set(doc, '{skus}', (doc->'skus') || jsonb_build_array($10::jsonb))
        ELSE jsonb_set(doc, ARRAY['skus', (target.ordinality - 1)::text, 'pack_quantity'], to_jsonb($3::int))
      END AS doc
      FROM source LEFT JOIN LATERAL (
        SELECT sku.ordinality FROM jsonb_array_elements(doc->'skus') WITH ORDINALITY sku(value, ordinality)
        WHERE sku.value->>'id' = $2
      ) target ON $10::jsonb IS NULL
      WHERE $10::jsonb IS NOT NULL OR target.ordinality IS NOT NULL
    ), rewritten AS (
      SELECT jsonb_set(
        doc,
        '{manual_history}',
        COALESCE(doc->'manual_history', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
          'operation_id', $4::text, 'source', 'user_request', 'at', $5::text, 'modules', jsonb_build_array('sku')))
      ) AS doc
      FROM updated_skus
      WHERE jsonb_typeof(COALESCE(doc->'manual_history', '[]'::jsonb)) = 'array'
    )
    INSERT INTO amazon_quantity.artifact_versions (id, artifact_id, task_id, version, content, created_at)
    SELECT $6, $7, $8, (SELECT MAX(version) + 1 FROM amazon_quantity.artifact_versions WHERE artifact_id = $7),
      doc::text, $5 FROM rewritten WHERE octet_length(doc::text) <= $9
    RETURNING id, artifact_id, version`, [archive.id, skuId, quantity, operationId, timestamp, randomUUID(),
    archive.artifact_id, taskId, maxArchiveBytes, addedSku]);
  if (!next) throw new QuantityError('结构化档案无效或过大，数量未保存。');
  await retainQuantityArchives(db, archive.artifact_id);
  return next;
}

async function retainQuantityArchives(db, artifactId) {
  await db.query(`
    DELETE FROM amazon_quantity.artifact_versions WHERE id IN (
      SELECT id FROM amazon_quantity.artifact_versions
      WHERE artifact_id = $1 AND CASE WHEN content IS JSON OBJECT THEN content::jsonb->>'schema' END = $2
      ORDER BY version DESC OFFSET 2
    )`, [artifactId, archiveFormat]);
}

export async function writeProductIntakeArchive(db, scope, operationId, taskId, timestamp, change) {
  const { workspaceId, productId } = scope;
  const archive = await readProductArchive(db, 'amazon_quantity', workspaceId, productId, { includeArtifactId: true });
  const [head] = archive.versions;
  if (!head) return createQuantityArchive(db, { ...scope, intake: change }, operationId, taskId, timestamp);
  if (head.content === null) throw new QuantityError('产品档案过大，资料未保存。');
  const doc = JSON.parse(head.content);
  const product = change.source ? null : await readArchiveProduct(db, workspaceId, productId);
  const changedIds = new Set(change.skuIds);
  const updated = changedIds.size ? (await readArchiveSkus(db, productId)).filter(sku => changedIds.has(sku.id)) : [];
  applyIntakeChange(doc, change, product, updated, operationId, timestamp);
  const content = JSON.stringify(doc);
  if (Buffer.byteLength(content) > maxArchiveBytes) throw new QuantityError('产品档案过大，资料未保存。');
  if (change.renamed) await db.query('UPDATE amazon_quantity.artifacts SET title=$2 WHERE id=$1',
    [archive.artifactId, product.name + ' · 产品研究档案']);
  await db.query(`INSERT INTO amazon_quantity.artifact_versions (id, artifact_id, task_id, version, content, created_at)
    VALUES ($1,$2,$3,(SELECT MAX(version)+1 FROM amazon_quantity.artifact_versions WHERE artifact_id=$2),$4,$5)`,
  [randomUUID(), archive.artifactId, taskId, content, timestamp]);
  await retainQuantityArchives(db, archive.artifactId);
}

export async function writeQuantityGroupArchive(db, { workspaceId, productId, skuIds, quantity }, operationId, taskId, timestamp) {
  const archive = await readProductArchive(db, 'amazon_quantity', workspaceId, productId, { includeArtifactId: true });
  const [head] = archive.versions;
  if (!head) return createQuantityArchive(db, { workspaceId, productId, reviewSkuIds: skuIds }, operationId, taskId, timestamp);
  if (head.content === null) throw new QuantityError('产品档案过大，批量修改未保存。');
  const doc = JSON.parse(head.content);
  const live = new Map((await readArchiveSkus(db, productId)).map(sku => [sku.id, sku]));
  for (const id of skuIds) {
    const current = live.get(id);
    const matching = doc.skus.filter(sku => sku?.id === id);
    if (!current || matching.length > 1 ||
        doc.skus.some(sku => sku?.code === current.code && sku.id !== id) ||
        (matching[0]?.code && matching[0].code !== current.code)) {
      throw new QuantityError('结构化档案中的 SKU 标识有冲突，批量修改未保存。');
    }
    const entry = matching[0] ?? current;
    entry.pack_quantity = quantity;
    entry.pack_contents_pending = true;
    if (!matching.length) doc.skus.push(entry);
  }
  doc.manual_history ??= [];
  doc.manual_history.push({ operation_id: operationId, source: 'user_request', at: timestamp, modules: ['sku'], sku_ids: skuIds });
  const content = JSON.stringify(doc);
  if (Buffer.byteLength(content) > maxArchiveBytes) throw new QuantityError('产品档案过大，批量修改未保存。');
  const { rows: [next] } = await db.query(`
    INSERT INTO amazon_quantity.artifact_versions (id, artifact_id, task_id, version, content, created_at)
    VALUES ($1,$2,$3,(SELECT MAX(version)+1 FROM amazon_quantity.artifact_versions WHERE artifact_id=$2),$4,$5)
    RETURNING id, artifact_id, version`, [randomUUID(), archive.artifactId, taskId, content, timestamp]);
  await retainQuantityArchives(db, archive.artifactId);
  return next;
}
