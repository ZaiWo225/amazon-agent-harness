import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readCompetitorReport } from './competitor-analysis.mjs';
import { readSiteKeywords } from './keyword-library.mjs';
import { ListingContextError, readListingTarget } from './listing-context.mjs';
import { readListingVersions } from './product-listings.mjs';
import { transaction } from './postgres-products.mjs';
import { QuantityError, readProductArchive } from './quantity-archive.mjs';
import { readSkuWorkflowReport } from './sku-workflow-reports.mjs';

const nodes = [
  ['keywords', '关键词库', []],
  ['competitors', '竞品分析', []],
  ['listing', '整款 Listing', ['keywords']],
  ['advertising', '广告架构', ['keywords']],
  ['images', '图片规划', ['listing']],
];
const digest = input => createHash('sha256').update(JSON.stringify(input)).digest('hex');
const fail = (message, status = 409) => { throw new ListingContextError(message, status); };
const ticketPrefix = 'inputs-v2:';
const reviewFingerprint = (keys, sku, version, inputs) => version ? digest([keys, sku, version, inputs]) : null;

export function createWorkflowReview(pool) {
  async function state(db, scope, { lock = false } = {}) {
    const productScope = { ...scope, sku: null };
    const skuKey = scope.sku ?? '';
    const target = await readListingTarget(db, productScope, { lock });
    const imageSku = target.skus.find(sku => sku.id === skuKey);
    if (skuKey && !imageSku) fail('请选择该商品的有效图片 SKU。', 404);
    const [workspace, product, country] = [scope.workspace, scope.product, scope.country];
    const keys = [workspace, product, country];
    const archive = await readProductArchive(db, 'amazon_quantity', workspace, product, { includeArtifactId: true });
    const keywords = await readSiteKeywords(db, productScope, archive);
    const competitor = await readCompetitorReport(db, productScope, target.skus.map(sku => sku.id));
    const listingVersions = await readListingVersions(db, productScope, target);
    const listing = listingVersions?.current_version;
    const ads = await readSkuWorkflowReport(db, productScope, 'sponsored-products', target);
    const image = imageSku ? await readSkuWorkflowReport(db, scope, 'image-plan', {}) : null;
    const { rows: reviews } = await db.query(
      `SELECT stage, sku_key, fingerprint, decision, note, reviewed_at FROM amazon_quantity.workflow_reviews
       WHERE workspace_id=$1 AND product_id=$2 AND country=$3 AND sku_key IN ('',$4)`, [...keys, skuKey]);
    const keywordVersion = keywords.entries.some(entry => !['negative', 'competitor'].includes(entry.category)) ?
      digest([keywords.revision, keywords.entries]) : null;
    const assetVersions = {
      keywords: keywords.entries.some(entry => !['negative', 'competitor'].includes(entry.category) &&
        !(entry.category === 'unclassified' && entry.classification)) ? keywordVersion : null,
      competitors: competitor?.version ?? null,
      listing: listing?.version ?? null,
      advertising: ads?.version ?? null,
      images: image?.version ?? null,
    };
    const productRevision = [archive.artifactId ?? null, archive.versions[0]?.version ?? null, target.skus];
    const archiveChanged = snapshot => String(snapshot?.version ?? '') !== String(productRevision[1] ?? '') ||
      (snapshot?.artifactId != null && snapshot.artifactId !== productRevision[0]);
    const listingFactsChanged = listing && (archiveChanged(listing.evidence?.archive) ||
      target.skus.some(sku => !listing.document?.variants?.some(variant => variant.sku === sku.code)) ||
      listing.document?.variants?.length !== target.skus.length);
    const available = { keywords: assetVersions.keywords, listing: listingFactsChanged ? null : assetVersions.listing };
    const outdated = {
      competitors: competitor?.workbook &&
        (archiveChanged(competitor.archive) ||
          (competitor.skuCodes && !isDeepStrictEqual(competitor.skuCodes, target.skus.map(sku => sku.code)))),
      listing: listing && (listingFactsChanged || String(listing.evidence?.keywordRevision) !== String(keywords.revision)),
      advertising: ads && (archiveChanged(ads.archive) || String(ads.keywordRevision) !== String(keywords.revision)),
      images: image && (archiveChanged(image.archive) || image.listingVersion !== assetVersions.listing),
    };
    const saved = { listing, advertising: ads, images: image };
    // Preexisting reviews stay attached to the same saved version. Existing drafts still use their original input check.
    const legacyListingInputs = digest(['listing', [
      reviewFingerprint(keys, '', keywordVersion, digest(['keywords', []])),
      reviewFingerprint(keys, '', assetVersions.competitors, digest(['competitors', []])),
    ], ...productRevision]);
    const legacyListingReview = reviewFingerprint(keys, '', assetVersions.listing, legacyListingInputs);
    const stages = {};
    for (const [id, title, dependencies] of nodes) {
      const missing = dependencies.filter(key => !available[key]).map(key => stages[key].title);
      const prerequisites = dependencies.length ? ticketPrefix + digest([id, dependencies.map(key => available[key]), ...productRevision]) :
        digest([id, []]);
      const version = assetVersions[id];
      const stageSku = id === 'images' ? skuKey : '';
      const fingerprint = reviewFingerprint(keys, stageSku, version, prerequisites);
      const stored = saved[id]?.workflowPrerequisites;
      const latestInputs = stored?.startsWith(ticketPrefix);
      const oldInputs = stored ?? (id === 'listing' ? legacyListingInputs : digest([id, [legacyListingReview], ...productRevision]));
      const priorFingerprint = saved[id] && !latestInputs ? reviewFingerprint(keys, stageSku, version, oldInputs) : null;
      const stageReviews = reviews.filter(row => row.stage === id && row.sku_key === stageSku);
      const stamp = stageReviews.find(row => row.fingerprint === fingerprint) ?? stageReviews.find(row => row.fingerprint === priorFingerprint);
      const obsolete = version && (outdated[id] || (latestInputs && stored !== prerequisites));
      let status = 'ready';
      if (missing.length || (id === 'images' && !imageSku)) status = 'locked';
      else if (obsolete) status = 'stale';
      else if (stamp) status = stamp.decision;
      else if (version) status = 'review';
      stages[id] = { id, title, status, missing, fingerprint, prerequisites,
        pendingDraft: id === 'listing' && !!listingVersions?.candidate,
        ...(stamp && !obsolete && { note: stamp.note, reviewedAt: stamp.reviewed_at }) };
    }
    return { stages, legacyListingInputs };
  }

  async function read(scope) {
    return transaction(pool, async db => {
      await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const { stages } = await state(db, scope);
      return { stages };
    });
  }
  function requireOpen(stage) {
    if (!stage || stage.status === 'locked') {
      fail(stage?.missing.length ? '请先准备可用的' + stage.missing.join('、') + '。' : '请先选择图片 SKU。');
    }
    return stage;
  }
  return {
    read,
    async decide(scope, input, signal) {
      const { stage, fingerprint, decision } = input ?? {};
      const note = typeof input?.note === 'string' ? input.note.trim() : '';
      if (!nodes.some(([id]) => stage === id) || !['approved', 'returned'].includes(decision) ||
          typeof fingerprint !== 'string' || !/^[a-f0-9]{64}$/u.test(fingerprint) || note.length > 1000 ||
          (decision === 'returned' && !note)) fail('检验状态、版本或退回原因无效。', 400);
      return transaction(pool, async db => {
        signal?.throwIfAborted();
        const { stages } = await state(db, scope, { lock: true });
        const item = requireOpen(stages[stage]);
        if (item.pendingDraft) fail('请先保存当前 Listing 草稿，再检验。');
        if (item.fingerprint !== fingerprint || !['review', 'approved', 'returned'].includes(item.status)) {
          fail('产物或上游版本已变化，请刷新后检查当前版本。');
        }
        await db.query(`INSERT INTO amazon_quantity.workflow_reviews
          (workspace_id,product_id,country,stage,sku_key,fingerprint,decision,note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
          ON CONFLICT (workspace_id,product_id,country,stage,sku_key,fingerprint) DO UPDATE SET
          decision=excluded.decision,note=excluded.note,reviewed_at=now()
          WHERE (workflow_reviews.decision,workflow_reviews.note) IS DISTINCT FROM (excluded.decision,excluded.note)`,
        [scope.workspace, scope.product, scope.country, stage, stage === 'images' ? scope.sku : '', fingerprint, decision, note]);
        signal?.throwIfAborted();
        const { stages: updated } = await state(db, scope);
        return { stages: updated };
      });
    },
    async begin(scope, id) {
      const adjusted = id === 'images' ? scope : { ...scope, sku: null };
      const { stages } = await read(adjusted);
      const { prerequisites: fingerprint } = requireOpen(stages[id]);
      return {
        fingerprint,
        async verify(db) {
          const { stages: latest } = await state(db, adjusted);
          if (requireOpen(latest[id]).prerequisites !== fingerprint) fail('上游版本已变化，请重新生成。');
        },
      };
    },
    async checkListingSave(db, scope, draft) {
      const { stages, legacyListingInputs } = await state(db, { ...scope, sku: null });
      const item = requireOpen(stages.listing);
      if (draft.workflowPrerequisites && ![item.prerequisites, legacyListingInputs].includes(draft.workflowPrerequisites)) {
        fail('上游版本已变化，请重新生成 Listing。');
      }
    },
  };
}

export function workflowReviewHandler(review) {
  const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
  return async request => {
    const params = new URL(request.url).searchParams;
    const scope = Object.fromEntries(['workspace','product','country','sku'].map(key => [key, params.get(key)]));
    try {
      if (request.method === 'GET') return json(await review.read(scope));
      const raw = await request.text();
      if (Buffer.byteLength(raw) > 8192) return json({ error: '检验请求过大。' }, 413);
      let body;
      try { body = JSON.parse(raw); } catch { fail('检验请求格式无效。', 400); }
      return json(await review.decide(scope, body, request.signal));
    } catch (error) {
      if (error instanceof ListingContextError) return json({ error: error.message }, error.status);
      if (error instanceof QuantityError) return json({ error: error.message }, 409);
      return json({ error: '暂时无法读取或保存流程检验。' }, 503);
    }
  };
}
