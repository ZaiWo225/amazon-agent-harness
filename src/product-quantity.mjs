import { createHash } from 'node:crypto';
import { transaction } from './postgres-products.mjs';
import { bindSession, selectedSku } from './quantity-rehearsal.mjs';
import { QuantityError, writeQuantityGroupArchive } from './quantity-archive.mjs';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const visible = (kind, id) => `NOT EXISTS (SELECT 1 FROM amazon_quantity.management_trash t WHERE t.kind='${kind}' AND t.entity_id=${id})`;
const productQuery = `SELECT p.workspace_id AS "workspaceId", p.id AS "productId", p.name
  FROM amazon_quantity.products p JOIN amazon_quantity.workspaces w ON w.id=p.workspace_id
  WHERE ${visible('workspace', 'w.id')} AND ${visible('product', 'p.id')}`;

export async function findPackProduct(db, name) {
  const query = typeof name === 'string' && name.normalize('NFKC').trim();
  if (!query || query.length < 2 || query.length > 120) throw new QuantityError('请提供具体产品名称，例如「铝合金门锁」。');
  const { rows } = await db.query(`${productQuery} AND strpos(lower(p.name),lower($1))>0
    ORDER BY (lower(p.name)=lower($1)) DESC,p.name,p.id LIMIT 2`, [query]);
  if (!rows.length) throw new QuantityError('产品库中找不到此商品，请核对名称。');
  if (rows.length > 1 && (rows[0].name.toLowerCase() !== query.toLowerCase() ||
      rows[1].name.toLowerCase() === query.toLowerCase())) {
    throw new QuantityError('名称匹配到多款商品。请提供唯一的完整名称。');
  }
  return rows[0];
}

export async function boundPackProduct(db, sessionId) {
  const { rows: [product] } = await db.query(`${productQuery} AND EXISTS (
    SELECT 1 FROM amazon_quantity.session_scope b WHERE b.session_id=$1 AND b.workspace_id=w.id AND b.product_id=p.id)
    AND NOT EXISTS (SELECT 1 FROM amazon_quantity.session_sku_scope WHERE session_id=$1)`, [sessionId]);
  return product;
}

export async function readPackGroups(db, product, { lock = false } = {}) {
  const { workspaceId, productId } = product;
  const { rows: [target] } = await db.query(`${productQuery} AND w.id=$1 AND p.id=$2 ${lock ? 'FOR UPDATE OF p' : ''}`,
    [workspaceId, productId]);
  if (!target) throw new QuantityError('该商品已经不可用。');
  const { rows } = await db.query(`SELECT s.id,s.code,f.pack_quantity::int AS quantity,f.revision
    FROM amazon_quantity.skus s LEFT JOIN amazon_quantity.agent_facts f ON f.sku_id=s.id
    WHERE s.product_id=$1 AND ${visible('sku', 's.id')} ORDER BY s.code,s.id`, [productId]);
  const byQuantity = Map.groupBy(rows, row => row.quantity);
  const groups = [...byQuantity].map(([quantity, skus]) => ({
    quantity, skus, snapshot: digest([workspaceId, productId, quantity, skus]),
  })).sort((a,b) => (a.quantity ?? Infinity) - (b.quantity ?? Infinity));
  return { ...target, groups };
}

export function packProductLink({ workspaceId, productId }) {
  return '/?' + new URLSearchParams({ amazonWorkspace: workspaceId, amazonProduct: productId });
}

export function createPackGroupService(pool) {
  return async function savePackGroup(sessionId, product, { from, to, snapshot }, signal) {
    if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 240 ||
        ![from,to].every(n => Number.isInteger(n) && n >= 1 && n <= 1000) || from === to ||
        !/^[a-f0-9]{64}$/.test(snapshot ?? '')) throw new QuantityError('需要明确的原数量、目标数量和本轮查询快照。');
    const operationId = digest(['product-pack-group', sessionId, product.workspaceId, product.productId, from, to, snapshot]);
    return transaction(pool, async db => {
      signal?.throwIfAborted();
      const current = await readPackGroups(db, product, { lock: true });
      await bindSession(db, sessionId, product);
      if (await selectedSku(db, sessionId)) throw new QuantityError('当前对话只绑定单个 SKU，请新建对话处理整组。');
      const receipt = await db.query('SELECT result FROM amazon_quantity.quantity_receipts WHERE operation_id=$1 AND session_id=$2',
        [operationId, sessionId]);
      if (receipt.rowCount) return { ...receipt.rows[0].result, replay: true };
      const group = current.groups.find(item => item.quantity === from);
      if (!group || group.snapshot !== snapshot) throw new QuantityError('该包装组或其修订已变化，请重新查询后再修改。');
      const ids = group.skus.map(sku => sku.id);
      const taskId = 'quantity-' + operationId;
      const timestamp = new Date().toISOString();
      await db.query(`
        INSERT INTO amazon_quantity.tasks (id,workspace_id,kind,request,status,created_at,started_at,finished_at,summary,origin)
        VALUES ($1,$2,'manual',$3,'completed',$4,$4,$4,'','agent')`,
      [taskId, current.workspaceId, JSON.stringify({ from, to, ids }), timestamp]);
      const update = await db.query(`UPDATE amazon_quantity.agent_facts SET pack_quantity=$1, revision=revision+1, source=$2
        WHERE sku_id=ANY($3::text[]) AND pack_quantity=$4 RETURNING sku_id`, [to,'Harness user command '+operationId,ids,from]);
      if (update.rowCount !== ids.length) throw new QuantityError('包装组已变化，批量修改未保存。');
      const archive = await writeQuantityGroupArchive(db, { ...current, skuIds: ids, quantity: to }, operationId, taskId, timestamp);
      const result = { operationId, workspaceId: current.workspaceId, productId: current.productId, name: current.name,
        from, to, skus: group.skus.map(sku => sku.code), archiveVersion: archive.version, productUrl: packProductLink(current) };
      await db.query('UPDATE amazon_quantity.tasks SET summary=$2 WHERE id=$1', [taskId, JSON.stringify(result)]);
      await db.query('INSERT INTO amazon_quantity.archive_edit_receipts (task_id,artifact_id,version_id,version) VALUES ($1,$2,$3,$4)',
        [taskId,archive.artifact_id,archive.id,archive.version]);
      await db.query('INSERT INTO amazon_quantity.quantity_receipts VALUES ($1,$2,$3,$4)', [operationId,sessionId,taskId,result]);
      signal?.throwIfAborted();
      return result;
    });
  };
}
