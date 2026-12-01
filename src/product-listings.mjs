import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { ListingContextError, readListingTarget } from './listing-context.mjs';
import { renderListingHTML } from './listing-html.mjs';
import { validateSkillDescription } from './listing-writing-skill.mjs';
import { transaction } from './postgres-products.mjs';

const scopeWhere = 'WHERE workspace_id=$1 AND product_id=$2 AND sku_id=$3 AND country=$4';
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

async function versions(db, scope, lock = false) {
  const { rows: [row] } = await db.query(`
    SELECT candidate, current_version, previous_version FROM amazon_quantity.product_listings
    ${scopeWhere} ${lock ? 'FOR UPDATE' : ''}`, keys(scope));
  return row;
}

export function createProductListingStore(pool) {
  return {
    async recordCandidate(draft, signal) {
      const candidate = { ...draft, generationId: randomUUID() };
      return transaction(pool, async db => {
        signal?.throwIfAborted();
        await readListingTarget(db, candidate.scope, { lock: true });
        await db.query(`INSERT INTO amazon_quantity.product_listings (workspace_id,product_id,sku_id,country,candidate)
          VALUES ($1,$2,$3,$4,$5) ON CONFLICT (workspace_id,product_id,sku_id,country)
          DO UPDATE SET candidate=excluded.candidate`, [...keys(candidate.scope), candidate]);
        signal?.throwIfAborted();
        return candidate;
      });
    },
    async read(scope) {
      return transaction(pool, async db => {
        await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
        await readListingTarget(db, scope);
        const row = await versions(db, scope);
        return { candidate: row?.candidate ?? null, current: row?.current_version ?? null, previous: row?.previous_version ?? null };
      });
    },
    async edit(scope, { action, generationId, variant, expectedVersion, saveId }, signal) {
      if (!isVersion(generationId)) fail('请先生成或打开已保存的 Listing。');
      const saving = action === 'save';
      if (saving && (!isVersion(saveId) || !(expectedVersion === null || isVersion(expectedVersion)))) {
        fail('保存标识无效，请重新打开文案。');
      }
      return transaction(pool, async db => {
        await readListingTarget(db, scope, { lock: saving });
        const row = await versions(db, scope, saving);
        const current = row?.current_version;
        const sources = [row?.candidate, current];
        if (!saving) sources.push(row?.previous_version);
        const source = sources.find(entry => entry?.generationId === generationId);
        if (!source) fail('该草稿已更新，请重新打开 Listing。', 409);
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
        const version = { ...source, document, version: saveId, savedAt: new Date().toISOString() };
        signal?.throwIfAborted();
        await db.query(`UPDATE amazon_quantity.product_listings
          SET previous_version = current_version, current_version = $5,
            candidate = CASE WHEN candidate->>'generationId' = $6 THEN NULL ELSE candidate END
          ${scopeWhere}`, [...keys(scope), version, generationId]);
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
