import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { ListingContextError, readListingTarget } from './listing-context.mjs';
import { renderListingHTML } from './listing-html.mjs';
import { validateSkillDescription } from './listing-writing-skill.mjs';
import { transaction } from './postgres-products.mjs';

const scopeWhere = 'WHERE workspace_id=$1 AND product_id=$2 AND sku_id IS NOT DISTINCT FROM $3::text AND country=$4';
const keys = ({ workspace, product, sku, country }) => [workspace, product, sku, country];
const isVersion = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(value);
const fail = (message, status = 400) => { throw new ListingContextError(message, status); };
const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });

export const listingFieldLimits = { titlePart1: 75, titlePart2: 125, bullet: 255, descriptionHtml: 2000, searchTerms: 250 };

function field(value, key, optional = false) {
  const limit = listingFieldLimits[key];
  if (typeof value !== 'string' || (!optional && !value.trim()) || value.includes('\0') ||
      (key === 'searchTerms' ? Buffer.byteLength(value) : [...value].length) > limit) {
    fail('请检查标题、五点、描述和 Search Terms 是否完整且在长度限制内。');
  }
  return value.trim();
}

function editDocument(original, variant, brand) {
  const [source, ...siblings] = original.variants;
  if (!variant || !Array.isArray(variant.bullets) || variant.bullets.length !== 5) fail('请填写五点描述。');
  const titlePart1 = field(variant.titlePart1, 'titlePart1');
  if (brand && !titlePart1.startsWith(brand.value + ' ')) fail('主标题须以已确认品牌开头。');
  const edited = {
    ...source, titlePart1,
    titlePart2: field(variant.titlePart2, 'titlePart2', true),
    bullets: variant.bullets.map((bullet, index) => {
      const text = field(bullet?.text, 'bullet');
      return text === source.bullets[index].text ? source.bullets[index] : { text };
    }),
    descriptionHtml: field(variant.descriptionHtml, 'descriptionHtml'),
    searchTerms: field(variant.searchTerms, 'searchTerms', true),
  };
  for (const [key, translation] of [['titlePart1', 'titleZh'], ['titlePart2', 'highlightsZh'], ['descriptionHtml', 'descriptionZh']]) {
    if (edited[key] !== source[key]) delete edited[translation];
  }
  if (original.writingSkill) validateSkillDescription(edited.descriptionHtml, edited.descriptionZh, 400);
  if (edited.searchTerms !== source.searchTerms) delete edited.termNotes;
  return { ...original, variants: [edited, ...siblings] };
}

function renderDraft(document, source) {
  const issues = (pending = []) => pending.map(issue => issue.text);
  const review = [{ label: document.variants[0].sku, items: issues(source.pending) }];
  if (source.familyEvidence) {
    review.unshift({ label: '父体', items: issues(source.familyEvidence.parent.pending) });
    source.familyEvidence.siblings.forEach((sibling, index) =>
      review.push({ label: document.variants[index + 1].sku, items: issues(sibling.pending) }));
  }
  return renderListingHTML({ ...document, review });
}

export async function readListingVersions(db, scope, target, lock = false) {
  const { rows: [row] } = await db.query(`
    SELECT candidate, current_version, previous_version FROM amazon_quantity.product_listings
    ${scopeWhere} ${lock ? 'FOR UPDATE' : ''}`, keys(scope));
  if (row || scope.sku !== null) return row;
  const active = target.skus.map(sku => sku.id);
  const codes = target.skus.map(sku => sku.code);
  const { rows } = await db.query(`
    SELECT candidate, current_version, previous_version FROM amazon_quantity.product_listings
    WHERE workspace_id=$1 AND product_id=$2 AND country=$3 AND sku_id=ANY($4::text[])`,
  [scope.workspace, scope.product, scope.country, active]);
  const complete = entry => {
    const variants = entry?.document?.variants;
    if (!Array.isArray(variants) || variants.length !== codes.length || (codes.length > 1 && !entry.document.parent)) return null;
    if (!codes.every(code => variants.some(variant => variant.sku === code))) return null;
    return entry;
  };
  const legacy = rows.map(item => ({
    candidate: complete(item.candidate), current_version: complete(item.current_version),
    previous_version: complete(item.previous_version),
  })).filter(item => item.candidate || item.current_version || item.previous_version);
  const timestamp = item => item.current_version?.savedAt ?? item.candidate?.generatedAt ?? item.previous_version?.savedAt ?? '';
  legacy.sort((a, b) => timestamp(b).localeCompare(timestamp(a)));
  return legacy[0];
}

export function createProductListingStore(pool, { review } = {}) {
  return {
    async recordCandidate(draft, signal, verify) {
      const candidate = { ...draft, generationId: randomUUID() };
      return transaction(pool, async db => {
        signal?.throwIfAborted();
        const target = await readListingTarget(db, candidate.scope, { lock: true });
        await verify?.(db);
        if (candidate.scope.sku === null) {
          const codes = target.skus.map(sku => sku.code);
          if (!isDeepStrictEqual(codes, candidate.document.variants.map(variant => variant.sku))) {
            fail('生成期间有效 SKU 已变化，请重新生成。', 409);
          }
        }
        const prior = candidate.scope.sku === null ? await readListingVersions(db, candidate.scope, target) : null;
        await db.query(`INSERT INTO amazon_quantity.product_listings
          (workspace_id,product_id,sku_id,country,candidate,current_version,previous_version)
          VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (workspace_id,product_id,sku_id,country)
          DO UPDATE SET candidate=excluded.candidate`,
        [...keys(candidate.scope), candidate, prior?.current_version ?? null, prior?.previous_version ?? null]);
        signal?.throwIfAborted();
        return candidate;
      });
    },
    async read(scope) {
      return transaction(pool, async db => {
        await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
        const target = await readListingTarget(db, scope);
        const row = await readListingVersions(db, scope, target);
        return { candidate: row?.candidate ?? null, current: row?.current_version ?? null, previous: row?.previous_version ?? null };
      });
    },
    async readForSku(scope) {
      return transaction(pool, async db => {
        await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
        const target = await readListingTarget(db, scope);
        const productScope = { ...scope, sku: null };
        const productTarget = await readListingTarget(db, productScope);
        const shared = await readListingVersions(db, productScope, productTarget);
        const current = shared?.current_version;
        if (current?.document.variants.some(variant => variant.sku === target.sku_code)) return { current };
        return { current: (await readListingVersions(db, scope, target))?.current_version ?? null };
      });
    },
    async edit(scope, { action, generationId, variant, expectedVersion, saveId }, signal) {
      if (!isVersion(generationId)) fail('请先生成或打开已保存的 Listing。');
      const saving = action === 'save';
      if (saving && (!isVersion(saveId) || !(expectedVersion === null || isVersion(expectedVersion)))) {
        fail('保存标识无效，请重新打开文案。');
      }
      return transaction(pool, async db => {
        const target = await readListingTarget(db, scope, { lock: saving });
        const row = await readListingVersions(db, scope, target, saving);
        const current = row?.current_version;
        const sources = [row?.candidate, current];
        if (!saving) sources.push(row?.previous_version);
        const source = sources.find(entry => entry?.generationId === generationId);
        if (!source) fail('该草稿已更新，请重新打开 Listing。', 409);
        if (saving) await review?.checkListingSave(db, scope, source);
        const brand = source.evidence.facts.find(fact => fact.id === 'product.brand');
        const document = editDocument(source.document, variant, brand);
        if (!saving) return { html: renderDraft(document, source) };
        if (current?.version === saveId) {
          if (current.generationId !== generationId || !isDeepStrictEqual(current.document, document)) {
            fail('该保存标识已用于另一份文案。', 409);
          }
          return current;
        }
        if ((current?.version ?? null) !== expectedVersion || row.previous_version?.version === saveId) {
          fail('文案已被其他窗口更新，请重新打开再保存。', 409);
        }
        if (current?.generationId === generationId && isDeepStrictEqual(current.document, document)) return current;
        const version = { ...source, scope, document, version: saveId, savedAt: new Date().toISOString() };
        signal?.throwIfAborted();
        const candidate = row.candidate?.generationId === generationId ? null : row.candidate;
        await db.query(`INSERT INTO amazon_quantity.product_listings
          (workspace_id,product_id,sku_id,country,candidate,current_version,previous_version)
          VALUES ($1,$2,$3,$4,$5,$6,$7)
          ON CONFLICT (workspace_id,product_id,sku_id,country) DO UPDATE SET
          candidate=excluded.candidate, current_version=excluded.current_version, previous_version=excluded.previous_version`,
        [...keys(scope), candidate, version, current ?? null]);
        signal?.throwIfAborted();
        return version;
      });
    },
  };
}

export function productListingsHandler(store) {
  return async request => {
    const params = new URL(request.url).searchParams;
    const scope = Object.fromEntries(['workspace', 'product', 'sku', 'country'].map(key => [key, params.get(key)]));
    try {
      if (request.method === 'GET') return json(await store.read(scope));
      const text = await request.text();
      if (Buffer.byteLength(text) > 24_000) return json({ error: '文案请求过大。' }, 413);
      let body;
      try { body = JSON.parse(text); } catch { fail('文案请求格式无效。'); }
      if (!body || !['save', 'preview'].includes(body.action)) fail('文案操作无效。');
      return json(await store.edit(scope, body, request.signal));
    } catch (error) {
      if (error instanceof ListingContextError) return json({ error: error.message }, error.status);
      return json({ error: '暂时无法读取或保存 Listing。' }, 503);
    }
  };
}
