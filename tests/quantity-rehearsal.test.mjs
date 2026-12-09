import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { importLegacy } from '../scripts/legacy-data.mjs';
import { appendLocalProductBundle } from '../scripts/append-local-product-bundle.mjs';
import { archiveHandler, createMigratedCatalog } from '../src/migrated-catalog.mjs';
import { openPostgres } from '../src/postgres-products.mjs';
import { createQuantityService, initializeQuantityRehearsal, parseQuantityCommand, quantitySchema,
  registerQuantityCommand } from '../src/quantity-rehearsal.mjs';
import { quantityChatTools, quantityScopeResponse, registerQuantityChat, requestedPackGroup, requestedQuantity } from '../src/quantity-chat.mjs';
import { createPackGroupService, findPackProduct, readPackGroups } from '../src/product-quantity.mjs';
import { initialQuantityArchiveId } from '../src/quantity-archive.mjs';
import { attachmentHandler, catalogAttachmentResponse, openMigratedAttachments } from '../src/migrated-attachments.mjs';
import { createKeywordLibrary } from '../src/keyword-library.mjs';
import { createKeywordClassifier } from '../src/keyword-skill.mjs';
import { loadAmazonRules } from '../src/amazon-rules.mjs';
import { listingContextHandler } from '../src/listing-context.mjs';
import { createListingGenerator, listingGenerationHandler } from '../src/listing-generation.mjs';
import { harnessTextCompletion } from '../src/harness-completion.mjs';
import { createProductListingStore } from '../src/product-listings.mjs';
import { createCompetitorAnalysis, competitorAnalysisHandler } from '../src/competitor-analysis.mjs';
import { competitorWorkbook } from './fixtures/competitor-workbook.mjs';
import { readCompetitorWorkbook } from '../src/competitor-workbook.mjs';
import { createAdArchitecture } from '../src/ad-architecture.mjs';
import { createImagePlanning } from '../src/image-planning.mjs';
import { skuWorkflowHandler } from '../src/sku-workflow-reports.mjs';
import { createWorkflowReview, workflowReviewHandler } from '../src/workflow-review.mjs';
import { catalogIntakeHandler, createCatalogIntake } from '../src/catalog-intake.mjs';
import { catalogChatDetailsTool, catalogChatTool, requestedCatalogProduct } from '../src/catalog-chat.mjs';
import { groundedCatalogDetails, requestedCatalogDetails } from '../src/catalog-chat-details.mjs';
import { createNewProductBundle, createQuantityFixture, zipProductBundle } from './fixtures/quantity-legacy.mjs';

const legacyApp = process.env.AMAZON_MIGRATION_TEST_LEGACY_APP;
const dbUrl = process.env.AMAZON_P1_TEST_DATABASE_URL;
const message = (text, kind = 'user') => ({ source: { kind }, content: [{ type: 'text', text }] });

test('catalog chat distinguishes named creation commands from discussion and other product changes', () => {
  for (const [text, name] of [
    ['增加一个斜坡垫产品。', '斜坡垫'], ['新建商品：Alu Ramp A1', 'Alu Ramp A1'],
    ['请帮我添加一款叫「折叠坡道产品」的商品', '折叠坡道产品'], ['我要添加一个新产品叫开放式货架', '开放式货架'],
    ['新增一款门锁到产品库', '门锁'],
  ]) assert.equal(requestedCatalogProduct(message(text)), name);

  for (const text of ['增加一个斜坡垫产品的话，可以创建新产品。', '能不能增加一个斜坡垫产品？', '增加一个斜坡垫产品好吗',
    '增加一个产品', '增加一个某某产品', '新建两个斜坡垫产品', '不要增加一个斜坡垫产品', '新增一个 SKU 编号 X',
    '增加一个斜坡垫或门锁产品', '增加一个斜坡垫产品和门锁', '“增加一个斜坡垫产品”', '请修改门锁的包装数量',
    '添加一个任务', '添加一个文档', '新建一个叫测试的文件', '增加一个斜坡垫产品后告诉我']) {
    assert.equal(requestedCatalogProduct(message(text)), undefined, text);
  }
  assert.equal(requestedCatalogProduct(message('新增一个斜坡垫产品', 'runtime-context')), undefined);
  const attached = message('新增一个斜坡垫产品');
  attached.content.push({ type: 'image' });
  assert.equal(requestedCatalogProduct(attached), undefined);
});

test('catalog chat checks field values against the current user text and each SKU', () => {
  const facts = requestedCatalogDetails(message('给「斜坡垫」补充资料：品牌是 Nova，英国站，SKU A-1，规格为 20 cm，每包两件，SKU B-2，颜色是绿色。'));
  assert.equal(facts.target, '斜坡垫');
  const details = { brand: 'Nova', market: 'UK', skus: [{ code: 'A-1', size: '20 cm', packQuantity: 2 }, { code: 'B-2', color: '绿色' }] };
  assert.deepEqual(groundedCatalogDetails(facts, details), { fields: { brand: 'Nova', market: 'UK' }, skus: details.skus });
  assert.throws(() => groundedCatalogDetails(facts, { brand: 'Other' }), /没有明确提供品牌/);
  assert.throws(() => groundedCatalogDetails(facts, { skus: [{ code: 'B-2', size: '20 cm' }] }), /没有明确提供SKU 规格/);
  assert.throws(() => groundedCatalogDetails(facts, { skus: [{ code: 'C-3' }] }), /SKU 编号/);
  assert.throws(() => groundedCatalogDetails(facts, { market: 'FR' }), /唯一的站点/);
  const competitor = requestedCatalogDetails(message('补充资料：品牌是 Nova，竞品品牌是 Other。'));
  assert.throws(() => groundedCatalogDetails(competitor, { brand: 'Other' }), /没有明确提供品牌/);
  for (const text of ['可以给斜坡垫补充资料吗？', '补充资料：品牌是 Nova，先不要写入', '补充资料：商品：另外一个，品牌是 Nova',
    '补充资料：另一个商品名，品牌是 Nova', '补充资料：参考品牌是 Nova', 'SKU A-1']) {
    assert.equal(requestedCatalogDetails(message(text)), undefined);
  }
  assert.ok(requestedCatalogDetails(message('品牌是 Nova，站点是英国。')));
  assert.ok(requestedCatalogDetails(message('补充资料：SKU A-1。')));
  assert.equal(requestedCatalogDetails(message('品牌是 Nova。', 'runtime-context')), undefined);
});

test('chat authorization requires a single unambiguous human instruction for the current SKU', () => {
  assert.equal(requestedQuantity(message('把这个 SKU 的每包装数量改成 4')), 4);
  assert.equal(requestedQuantity(message('请将当前 SKU 的每包数量设为４件！')), 4);
  for (const text of ['这个 SKU 的每包装数量是多少？', '能把这个 SKU 的每包装数量改成 4 吗？',
    '不要把这个 SKU 的每包装数量改成 4', '把这个 SKU 的每包装数量改成 4，再改另一个 SKU',
    '“把这个 SKU 的每包装数量改成 4”', '把这个 SKU 的每包装数量改成 1001']) {
    assert.equal(requestedQuantity(message(text)), undefined, text);
  }
  assert.equal(requestedQuantity(message('把这个 SKU 的每包装数量改成 4', 'runtime-context')), undefined);
  const attachment = message('把这个 SKU 的每包装数量改成 4');
  attachment.content.push({ type: 'image' });
  assert.equal(requestedQuantity(attachment), undefined);
});

test('quantity command accepts only a scoped target, revision and integer quantity', () => {
  assert.deepEqual(parseQuantityCommand(' w p s 0 3 '), {
    workspaceId: 'w', productId: 'p', skuId: 's', revision: '0', quantity: 3,
  });
  for (const input of ['w p s 0 0', 'w p s 0 1001', 'w p s 0 1.5', 'w p s -1 3', 'w p s 9223372036854775807 3',
    'w p s 0 3 extra', 'w p s 0\n3']) assert.throws(() => parseQuantityCommand(input));
});

test('group edits require an explicit current group and destination in the human message', () => {
  assert.deepEqual(requestedPackGroup(message('将两个装的套装的数量改为从两个改为三个。')), { product: undefined, from: 2, to: 3 });
  assert.deepEqual(requestedPackGroup(message('把铝合金门锁的2对装从2对改为3对。')), { product: '铝合金门锁', from: 2, to: 3 });
  for (const text of ['铝合金这个产品要从2改到3', '能把2件装改为3件装吗？', '把2件装从4件改为3件',
    '把2个装改为3个装，再改4个装', '不要把2件装改为3件']) {
    assert.equal(requestedPackGroup(message(text)), undefined, text);
  }
  assert.equal(requestedPackGroup(message('把2对装改成3对装', 'runtime-context')), undefined);
});

test('migrated quantity, archive and catalog remain consistent through conflict, rollback and replay',
  { skip: !legacyApp || !dbUrl }, async () => {
    const root = await mkdtemp(join(tmpdir(), 'amazon-quantity-'));
    const database = 'amazon_quantity_test_' + randomBytes(5).toString('hex');
    const admin = openPostgres(dbUrl);
    const url = new URL(dbUrl);
    url.pathname = '/' + database;
    let created = false;
    let pool;
    try {
      const bundle = await createQuantityFixture(root, legacyApp);
      await admin.query(`CREATE DATABASE ${database}`);
      created = true;
      pool = openPostgres(url.href);
      const { stagingSchema } = await importLegacy(pool, bundle);
      await initializeQuantityRehearsal(pool, stagingSchema);
      await checkKeywords(pool);
      await checkListingContext(pool);
      await checkCompetitorAnalysis(pool);
      await checkListingGeneration(pool);
      await checkAdArchitecture(pool);
      await checkImagePlanning(pool);
      await checkAttachmentDownload(pool, bundle, stagingSchema);
      const save = createQuantityService(pool);
      await assert.rejects(save('session', 'w2 p s 1 3'), /不属于/);
      const [saved, duplicate] = await Promise.all([save('session', 'w p s 1 3'), save('session', 'w p s 1 3')]);
      assert.equal(saved.operationId, duplicate.operationId);
      assert.equal([saved, duplicate].filter(receipt => receipt.replay).length, 1);
      assert.equal(saved.quantity, 3);
      assert.equal(saved.version, '4');
      assert.equal(saved.revision, '2');
      await assert.rejects(save('session', 'w p s 1 5'), /修订已变化/);
      await assert.rejects(save('session', 'w2 p2 s2 1 3'), /绑定其他产品/);
      const unchanged = await save('session', 'w p s 2 3');
      assert.equal(unchanged.version, '4');
      assert.equal(unchanged.changed, false);
      assert.equal(unchanged.archiveChanged, false);
      let abortChecks = 0;
      await assert.rejects(save('session', 'w p s 2 4', {
        throwIfAborted() { if (++abortChecks === 2) throw Error('test cancelled before commit'); },
      }), /before commit/);
      const catalog = createMigratedCatalog(pool, quantitySchema);
      const { skus } = await catalog.detail('w', 'p');
      assert.deepEqual(skus.map(sku => [sku.id, sku.pack_quantity, sku.revision]), [['s', '3', '2'], ['other', '9', '4']]);
      const { rows: versions } = await pool.query("SELECT version, content FROM amazon_quantity.artifact_versions WHERE artifact_id = 'a' ORDER BY version");
      assert.deepEqual(versions.map(row => row.version), ['2', '3', '4']);
      assert.equal(versions[1].content, 'non-structured artifact text');
      const archive = JSON.parse(versions[2].content);
      assert.deepEqual(archive.skus, [{ id: 's', pack_quantity: 3, size: 'legacy' }, { id: 'other', pack_quantity: 9 }]);
      assert.deepEqual(archive.source_manifest, [{ evidence: 'preserved' }]);
      await checkArchiveCatalog(catalog, createMigratedCatalog(pool, stagingSchema), versions);
      assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM amazon_quantity.archive_edit_receipts')).rows[0].n, 3);
      await pool.query('ALTER TABLE amazon_quantity.artifacts ALTER COLUMN legacy_row_order DROP IDENTITY');
      await pool.end();
      pool = openPostgres(url.href);
      await initializeQuantityRehearsal(pool, stagingSchema);
      assert.deepEqual(await createQuantityService(pool)('session', 'w p s 1 3'), { ...saved, replay: true });
      assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM amazon_quantity.quantity_receipts')).rows[0].n, 2);
      assert.equal((await importLegacy(pool, bundle)).replay, true);
      await checkChat(pool);
      await checkInitialArchive(pool);
      await checkPartialArchive(pool);
      assert.equal((await importLegacy(pool, bundle)).replay, true);
      await checkListingFamily(pool);
      await checkPinnedKeywordClassification(pool);
      await checkSharedOperations(pool);
      await checkWorkflowReview(pool);
      await checkWorkflowFiles(pool);
      await checkLocalCatalogAppend(pool, root, bundle, stagingSchema);
      await checkPackGroup(pool);
      await checkCatalogIntake(pool, root, stagingSchema);
      await checkDraftIntake(pool);
      await checkCatalogChat(pool);
    } finally {
      if (pool) await pool.end();
      try {
        if (created) await admin.query(`DROP DATABASE ${database}`);
      } finally {
        await admin.end();
        await rm(root, { recursive: true });
      }
    }
  });

async function checkPinnedKeywordClassification(pool) {
  const { byWorkflow } = await loadAmazonRules();
  const rule = byWorkflow.keywords;
  const scope = { workspace: 'w2', product: 'p2', country: 'FR' };
  let calls = 0;
  const classifier = createKeywordClassifier(pool, async (system, raw) => {
    calls++;
    assert.match(system, /Amazon Keyword Ad Classifier/u);
    const input = JSON.parse(raw);
    assert.equal(input.country, 'FR');
    assert.equal(input.sku, 'TARGET');
    assert.deepEqual(input.keywords.map(entry => entry.term), ['chargeur ordinateur']);
    return { raw: JSON.stringify({ entries: [{ id: 'k1', category: 'negative', negativeMatch: 'phrase',
      reason: '与商品无关' }] }), model: { name: 'test' } };
  }, rule);
  const lib = createKeywordLibrary(pool, { classifier, rule });
  const importReceipt = await lib.save(scope, { action: 'import', operationId: randomUUID(), revision: 0,
    source: '合成词库', text: 'pot extérieur\nB0SYNTH001\nchargeur ordinateur' });
  const manual = await lib.save(scope, { action: 'classify', operationId: randomUUID(), revision: importReceipt.revision,
    key: 'pot extérieur', category: 'core' });
  const request = { action: 'skill-classify', operationId: randomUUID(), revision: manual.revision, sku: 's2' };
  const classified = await lib.save(scope, request);
  assert.deepEqual(await lib.save(scope, request), classified);
  assert.equal(calls, 1);
  assert.equal(classified.processed, 2);
  assert.deepEqual(classified.ruleSet, rule.stamp);
  const saved = await lib.read(scope);
  assert.equal(saved.entries[0].classification, undefined);
  assert.equal(saved.entries[1].category, 'competitor');
  assert.equal(saved.entries[2].classification.negativeMatch, 'phrase');
  assert.equal(saved.entries[2].source.label, '合成词库');
  await assert.rejects(lib.save(scope, { ...request, operationId: randomUUID() }), { status: 409 });
}

async function checkListingContext(pool) {
  const library = createKeywordLibrary(pool);
  const uk = { workspace: 'w2', product: 'p2', country: 'UK' };
  await library.save(uk, { action: 'classify', key: 'replacement filter', category: 'negative',
    operationId: randomUUID(), revision: 2 });
  const route = listingContextHandler(pool);
  const read = (workspace, product, sku, country) => route(
    new Request('http://localhost/api/commerce/listing-context?' + new URLSearchParams({ workspace, product, sku, country })),
  );
  const response = await read('w2', 'p2', 's2', 'UK');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const context = await response.json();
  assert.deepEqual(context.scope, { workspace: 'w2', product: 'p2', sku: 's2', country: 'UK' });
  assert.deepEqual(context.archive, { kind: 'archive', artifactId: 'a2', version: '1' });
  assert.deepEqual(context.facts.map(({ value }) => value), ['Example Brand', 'M', 'green', 'Aluminium', 5]);
  assert.deepEqual(context.facts[3].source.evidence, [
    { assetId: 'manual', locator: 'line 2', quote: 'Aluminium', filename: 'specification.txt' },
  ]);
  assert.equal(context.facts[4].source.revision, '1');
  assert.deepEqual(context.pending.filter(issue => issue.text === 'Confirm compatibility'),
    [{ kind: 'missing', text: 'Confirm compatibility' }]);
  assert.ok(!JSON.stringify(context).includes('Another variant conflict'));
  assert.ok(context.keywords.some(entry => entry.term === 'legacy UK term' && entry.source.locator === 'line 4'));
  assert.deepEqual(context.keywords.map(entry => entry.term), ['legacy UK term', 'water filter']);
  assert.equal(context.keywordRevision, 3);
  const german = await (await read('w2', 'p2', 's2', 'DE')).json();
  assert.deepEqual(german.keywords.map(entry => entry.term), ['Manueller Begriff']);
  const missing = await (await read('w', 'p3', 'unknown', 'UK')).json();
  assert.deepEqual(missing.facts, []);
  assert.equal(missing.pending.length, 3);
  assert.equal((await read('w', 'p2', 's2', 'UK')).status, 404);
  assert.equal((await read('w2', 'p2', 's', 'UK')).status, 404);
  assert.equal((await read('w', 'p3', 'hidden', 'UK')).status, 404);
  assert.equal((await read('w2', 'p2', 's2', 'US')).status, 400);
}

async function checkListingGeneration(pool) {
  const output = {
    title: 'Example Brand Aluminium Product', highlights: 'Green water filter, size M',
    bullets: ['Aluminium construction', 'Green finish', 'Size M', 'Pack of five', 'See specifications'],
    description: 'Aluminium product in green, size M. Five items per pack.',
    searchTerms: 'water filter legacy legacy', factIds: ['product.brand', 'common_facts[0]', 'sku.pack_quantity'],
    keywordKeys: ['water filter', 'legacy uk term'], competitorRefs: [{ id: 'c1', field: 'bullet4' }],
    pending: ['核实适用场景。'],
  };
  let result = output;
  const calls = [];
  const complete = harnessTextCompletion({
    agentDefaultModel: { currentSelection: () => ({ provider: 'test', model: 'test-model' }) },
    llm: {
      async prepareCall({ provider, model, ...controls }, signal, configure) {
        assert.equal(signal.aborted, false);
        const modelInfo = { reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } };
        const config = { provider, model, ...configure(controls, modelInfo) };
        assert.equal(config.reasoningEffort, 'low');
        assert.equal(configure({ ...controls, reasoningEffort: 'high' }, modelInfo).reasoningEffort, 'high');
        assert.equal(configure(controls, {}).reasoningEffort, undefined);
        return { config, async *stream(request) {
          calls.push(request);
          yield { type: 'text-delta', text: JSON.stringify(result) };
          yield { type: 'finish', reason: { kind: 'stop' } };
        } };
      },
    },
  });
  const competitors = createCompetitorAnalysis(pool);
  const route = listingGenerationHandler(createListingGenerator(pool, complete, { readCompetitors: competitors.read }));
  const makeRequest = body => new Request('http://localhost/api/commerce/listing-generate',
    { method: 'POST', body: JSON.stringify(body) });
  const scope = { workspace: 'w2', product: 'p2', sku: 's2', country: 'UK' };
  const res = await route(makeRequest(scope));
  assert.equal(res.status, 200);
  const draft = await res.json();
  assert.equal(draft.document.variants[0].titlePart1, output.title);
  assert.equal(draft.document.variants[0].searchTerms, 'legacy');
  assert.equal(draft.evidence.facts[1].source.evidence[0].locator, 'line 2');
  assert.equal(draft.evidence.keywords[0].source.label, 'Test batch');
  const competitorReport = await competitors.read(scope);
  assert.deepEqual(draft.evidence.competitorReferences, [{
    id: 'c1', field: 'bullet4', asin: 'B0SYNTH001', url: 'https://www.amazon.co.uk/dp/B0SYNTH001',
    quote: 'Plastic pot, box of four.', dimension: '数量', action: '在 Listing 和副图突出五件装',
    version: competitorReport.version,
  }]);
  assert.ok(draft.pending.some(({ text }) => text === 'Confirm compatibility'));
  assert.ok(draft.pending.some(({ text }) => text === '核实适用场景。'));
  assert.deepEqual(draft.model, { provider: 'test', name: 'test-model' });
  const prompt = JSON.parse(calls[0].messages[0].content[0].text);
  assert.deepEqual(prompt.keywords.map(keyword => keyword.term), ['water filter', 'legacy UK term']);
  assert.deepEqual(prompt.competitorRefs, [{ id: 'c1', dimension: '数量', action: '在 Listing 和副图突出五件装' }]);
  assert.equal(calls[0].tools, undefined);
  for (const privateValue of ['quote', 'assetId', 'Unconfirmed description', 'Ten years']) {
    assert.ok(!JSON.stringify(prompt).includes(privateValue));
  }
  assert.equal((await route(makeRequest({ ...scope, workspace: 'w' }))).status, 404);
  assert.equal((await route(makeRequest({ workspace: 'w', product: 'p', sku: 's', country: 'UK' }))).status, 409);
  assert.equal(calls.length, 1);
  result = { ...output, searchTerms: 'unlisted phrase' };
  assert.equal((await route(makeRequest(scope))).status, 502);
  result = { ...output, factIds: ['product.brand', 'other-sku'] };
  assert.equal((await route(makeRequest(scope))).status, 502);
  result = { ...output, competitorRefs: [{ id: 'c2', field: 'bullet4' }] };
  assert.equal((await route(makeRequest(scope))).status, 502);
  result = { ...output, competitorRefs: [{ id: 'c1', field: 'searchTerms' }] };
  assert.equal((await route(makeRequest(scope))).status, 502);
  result = { ...output, description: 'Compare with B0SYNTH001.' };
  assert.equal((await route(makeRequest(scope))).status, 502);
  result = { ...output, description: 'Please check the pending details before purchase.' };
  assert.equal((await route(makeRequest(scope))).status, 502);
  result = { ...output, competitorRefs: [] };
  const stale = createListingGenerator(pool, complete, {
    readCompetitors: async () => ({ ...competitorReport,
      facts: competitorReport.facts.map(fact => fact.id === 'sku.pack_quantity' ? { ...fact, value: 4 } : fact) }),
  });
  assert.deepEqual((await stale(scope)).evidence.competitorReferences, []);
  assert.deepEqual(JSON.parse(calls.at(-1).messages[0].content[0].text).competitorRefs, []);
  result = { ...output, searchTerms: '', factIds: ['sku.pack_quantity'], keywordKeys: [], competitorRefs: [], title: 'Synthetic Product' };
  const unbranded = await route(makeRequest({ workspace: 'w', product: 'p', sku: 's', country: 'UK', unbranded: true }));
  assert.equal(unbranded.status, 200);
  assert.equal((await unbranded.json()).unbranded, true);
  await checkListingVersions(pool, draft);
}

async function checkListingFamily(pool) {
  await pool.query(`INSERT INTO amazon_quantity.skus (legacy_row_order, id, product_id, code, name, attributes)
    SELECT max(legacy_row_order) + 1, 'family-sibling', 'p2', 'OTHER', 'Sibling', '{}' FROM amazon_quantity.skus`);
  const calls = [];
  const generate = createListingGenerator(pool, async (_system, input) => {
    const prompt = JSON.parse(input);
    calls.push(prompt);
    return { model: { name: 'test' }, raw: JSON.stringify({
      title: 'Example Brand Aluminium Product' + (prompt.sku ? ' ' + prompt.sku : ''),
      highlights: 'Flexible use', bullets: ['One', 'Two', 'Three', 'Four', 'Five'],
      description: 'An aluminium product.\n\nSecond paragraph.', searchTerms: '',
      zh: { title: '标题', highlights: '亮点', bullets: ['一', '二', '三', '四', '五'], description: '描述' },
      factIds: ['product.brand', 'common_facts[0]'], keywordKeys: [], pending: ['待补充资料'],
    }) };
  });
  const scope = { workspace: 'w2', product: 'p2', sku: 'family-sibling', country: 'UK' };
  await assert.rejects(generate({ ...scope, workspace: 'w' }, { family: true }), { status: 404 });
  const draft = await generate(scope, { family: true });
  assert.deepEqual(calls.map(call => [call.role, call.sku]), [['parent', null], ['child', 'OTHER'], ['child', 'TARGET']]);
  assert.deepEqual(calls[0].facts.map(fact => fact.id), ['product.brand', 'common_facts[0]']);
  assert.equal(calls[0].keywords.length, 0);
  assert.ok(calls[1].facts.some(fact => fact.value === '90 cm'));
  assert.ok(calls[2].facts.some(fact => fact.value === 'M'));
  assert.ok(!calls[2].facts.some(fact => fact.value === '90 cm'));
  const store = createProductListingStore(pool);
  const before = await store.read({ ...scope, sku: 's2' });
  const candidate = await store.recordCandidate(draft);
  const [primary, sibling] = draft.document.variants;
  const edit = { generationId: candidate.generationId, variant: { ...primary, titlePart1: 'Example Brand Edited' } };
  const { html } = await store.edit(scope, { ...edit, action: 'preview' });
  assert.match(html, /父体通用标题与文案/);
  assert.match(html, /子体 · TARGET/);
  assert.match(html, /上架前待确认/);
  const saved = await store.edit(scope, { ...edit, action: 'save', saveId: randomUUID(), expectedVersion: null });
  assert.equal(saved.document.variants[0].titleZh, undefined);
  assert.equal(saved.document.variants[0].highlightsZh, '亮点');
  assert.deepEqual(saved.document.variants[1], sibling);
  assert.deepEqual(saved.document.parent, draft.document.parent);
  assert.deepEqual(await store.read({ ...scope, sku: 's2' }), before);
}

async function checkListingVersions(pool, draft) {
  const store = createProductListingStore(pool);
  const { scope } = draft;
  const first = await store.recordCandidate(draft);
  const save = { action: 'save', generationId: first.generationId, expectedVersion: null, saveId: randomUUID(),
    variant: { ...draft.document.variants[0], sku: 'OTHER', titlePart1: 'Example Brand First Title' } };
  const wrongSite = { ...scope, country: 'DE' };
  await assert.rejects(store.edit(wrongSite, save), /草稿已更新/);
  await assert.rejects(store.edit({ ...scope, sku: 's' }, save), /找不到/);
  const preview = await store.edit(scope, { ...save, action: 'preview',
    variant: { ...save.variant, descriptionHtml: '<img src=x onerror=alert(1)>' } });
  assert.ok(preview.html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.equal((await store.read(scope)).current, null);
  const [left, right] = await Promise.all([store.edit(scope, save), store.edit(scope, save)]);
  assert.deepEqual(left, right);
  assert.equal(left.document.variants[0].sku, 'TARGET');
  assert.deepEqual(left.evidence, draft.evidence);
  await assert.rejects(store.edit(scope, { ...save, variant: { ...save.variant, titlePart1: 'Example Brand Invalid Retry' } }), /保存标识/);
  const second = await store.edit(scope, { ...save, saveId: randomUUID(), expectedVersion: left.version,
    variant: { ...save.variant, titlePart1: 'Example Brand Second Title' } });
  await assert.rejects(store.edit(scope, { ...save, saveId: randomUUID() }), /其他窗口/);
  const next = await store.recordCandidate(draft);
  const reopened = createProductListingStore(pool);
  assert.deepEqual(await reopened.read(scope), { candidate: next, current: second, previous: left });
  await assert.rejects(reopened.edit(scope, { ...save, generationId: next.generationId, saveId: randomUUID(),
    expectedVersion: second.version }, { throwIfAborted() { throw new Error('cancel save'); } }), /cancel save/);
  assert.deepEqual(await reopened.read(scope), { candidate: next, current: second, previous: left });
  const third = await reopened.edit(scope, { ...save, generationId: next.generationId, saveId: randomUUID(),
    expectedVersion: second.version });
  assert.deepEqual(await reopened.read(scope), { candidate: null, current: third, previous: second });
  assert.deepEqual(await reopened.read(wrongSite), { candidate: null, current: null, previous: null });
}

async function checkSharedOperations(pool) {
  const scope = { workspace: 'w2', product: 'p2', sku: null, country: 'UK' };
  const firstSku = { ...scope, sku: 'family-sibling' };
  const secondSku = { ...scope, sku: 's2' };
  const listings = createProductListingStore(pool);
  const legacy = (await listings.read(firstSku)).current;
  const otherListing = (await listings.read(secondSku)).current;
  assert.equal((await listings.read(scope)).current.version, legacy.version);
  await assert.rejects(listings.read({ ...scope, workspace: 'w' }), { status: 404 });
  const generate = createListingGenerator(pool, async (_system, input) => {
    const { sku } = JSON.parse(input);
    return { model: { name: 'test' }, raw: JSON.stringify({
      title: 'Example Brand Aluminium Planter' + (sku ? ' ' + sku : ''),
      highlights: 'Indoor planter', bullets: ['One', 'Two', 'Three', 'Four', 'Five'],
      description: 'An aluminium planter.', searchTerms: '', factIds: ['product.brand', 'common_facts[0]'], keywordKeys: [], pending: [],
      zh: { title: '花盆', highlights: '室内用', bullets: ['一', '二', '三', '四', '五'], description: '室内铝质花盆' },
    }) };
  });
  const route = listingGenerationHandler(async (target, options) => listings.recordCandidate(await generate(target, options)));
  const response = await route(new Request('http://localhost/api/commerce/listing-generate', {
    method: 'POST', body: JSON.stringify({ workspace: scope.workspace, product: scope.product, country: scope.country }),
  }));
  const candidate = await response.json();
  assert.equal(response.status, 200, candidate.error);
  assert.equal(candidate.scope.sku, null);
  assert.deepEqual(candidate.document.variants.map(item => item.sku), ['OTHER', 'TARGET']);
  assert.ok(candidate.document.parent);
  const save = { action: 'save', saveId: randomUUID(), generationId: candidate.generationId,
    expectedVersion: legacy.version, variant: candidate.document.variants[0] };
  const [saved, replay] = await Promise.all([listings.edit(scope, save), listings.edit(scope, save)]);
  assert.deepEqual(saved, replay);
  assert.equal((await listings.read(scope)).previous.version, legacy.version);
  assert.equal((await listings.read(firstSku)).current.version, legacy.version);
  assert.equal((await listings.read(secondSku)).current.version, otherListing.version);
  assert.equal((await listings.readForSku(secondSku)).current.version, saved.version);
  assert.equal((await listings.read({ ...scope, country: 'DE' })).current, null);

  const quote = 'Indoor aluminium flower container.';
  const competitors = createCompetitorAnalysis(pool, async (_system, input) => {
    const payload = JSON.parse(input);
    assert.deepEqual(payload.skuCodes, ['OTHER', 'TARGET']);
    assert.ok(payload.facts.some(fact => fact.value === 'Aluminium'));
    assert.ok(!payload.facts.some(fact => fact.id.startsWith('sku') || fact.value === '90 cm'));
    return { model: { name: 'test' }, raw: JSON.stringify({
      competitors: [{ asin: 'B0SYNTH001', tier: 'A', positioning: '同类', quote, action: '对照共用说明' }],
      findings: [{ asin: 'B0SYNTH001', kind: 'opportunity', dimension: '材质', comparison: '均为铝质',
        quote, action: '说明材质', factIds: ['common_facts[0]'] }],
      gaps: [],
    }) };
  });
  const legacyCompetitor = await competitors.read(secondSku);
  assert.equal((await competitors.read(scope)).version, legacyCompetitor.version);
  const report = await competitors.generate(scope, {
    operationId: randomUUID(), expectedVersion: legacyCompetitor.version,
    sources: [{ url: 'https://www.amazon.co.uk/dp/B0SYNTH001', evidence: quote }],
  });
  assert.deepEqual(await competitors.readForSku(firstSku), JSON.parse(JSON.stringify(report)));
  assert.deepEqual(await competitors.readForSku(secondSku), JSON.parse(JSON.stringify(report)));
  assert.deepEqual(await competitors.read(secondSku), legacyCompetitor);

  const ads = createAdArchitecture(pool, async (_system, input) => {
    const payload = JSON.parse(input);
    assert.deepEqual(payload.skuCodes, ['OTHER', 'TARGET']);
    assert.equal(payload.listing.title, saved.document.parent.titlePart1);
    assert.equal(payload.productTargets[0].quote, quote);
    return { model: { name: 'test' }, raw: JSON.stringify({ groups: [], productTargets: [], gaps: [] }) };
  }, { readCompetitors: competitors.read, readListing: listings.read });
  const legacyAds = await ads.read(secondSku);
  assert.equal((await ads.read(scope)).version, legacyAds.version);
  const request = { operationId: randomUUID(), expectedVersion: legacyAds.version };
  const plan = await ads.generate(scope, request);
  assert.deepEqual(await ads.generate(scope, request), JSON.parse(JSON.stringify(plan)));
  assert.equal(plan.listingVersion, saved.version);
  assert.equal(plan.competitorVersion, report.version);
  assert.equal((await ads.read(secondSku)).version, legacyAds.version);
  assert.equal(await ads.read({ ...scope, country: 'DE' }), null);
  await assert.rejects(ads.generate(scope, { ...request, operationId: randomUUID() }), { status: 409 });
  const { rows } = await pool.query(`
    SELECT (SELECT count(*)::int FROM amazon_quantity.product_listings WHERE sku_id IS NULL) AS listings,
      (SELECT count(*)::int FROM amazon_quantity.competitor_analysis WHERE sku_id IS NULL) AS competitors,
      (SELECT count(*)::int FROM amazon_quantity.sku_workflow_reports WHERE sku_id IS NULL) AS ads`);
  assert.deepEqual(rows[0], { listings: 1, competitors: 1, ads: 1 });
}

async function checkWorkflowReview(pool) {
  const scope = { workspace: 'w2', product: 'p2', country: 'UK', sku: 's2' };
  const review = createWorkflowReview(pool);
  const handler = workflowReviewHandler(review);
  const url = 'http://localhost/workflow?' + new URLSearchParams(scope);
  const statuses = async target => (await review.read(target ?? scope)).stages;
  const decide = (stage, fingerprint, decision = 'approved', note) =>
    handler(new Request(url, { method: 'POST', body: JSON.stringify({ stage, fingerprint, decision, note }) }));

  let stages = await statuses();
  assert.equal(stages.keywords.status, 'review');
  assert.equal(stages.competitors.status, 'review');
  assert.equal(stages.listing.status, 'review');
  assert.equal(stages.advertising.status, 'review');
  assert.notEqual(stages.images.status, 'locked');
  const empty = { ...scope, country: 'IT' };
  const initial = await statuses(empty);
  assert.deepEqual(initial.listing.missing, ['关键词库']);
  assert.deepEqual(initial.advertising.missing, ['关键词库']);
  assert.deepEqual(initial.images.missing, ['整款 Listing']);
  assert.equal(initial.competitors.status, 'ready');
  await assert.rejects(review.begin(empty, 'images'), { status: 409 });
  let modelCalls = 0;
  const images = createImagePlanning(pool, async () => { modelCalls++; }, { review });
  await assert.rejects(images.generate(empty, { operationId: randomUUID(), expectedVersion: null }), { status: 409 });
  assert.equal(modelCalls, 0);

  assert.equal((await decide('listing', stages.listing.fingerprint)).status, 200);
  stages = await statuses();
  assert.equal(stages.advertising.status, 'review');
  assert.notEqual(stages.images.status, 'locked');
  assert.equal(stages.competitors.status, 'review');
  assert.equal((await statuses(empty)).listing.status, 'locked');
  await assert.rejects(statuses({ ...scope, workspace: 'w' }), { status: 404 });
  await assert.rejects(statuses({ ...scope, sku: 's' }), { status: 404 });

  const ticket = await review.begin(scope, 'images');
  const adTicket = await review.begin(scope, 'advertising');
  const listingTicket = await review.begin(scope, 'listing');
  const previousListing = stages.listing.fingerprint;
  const keywords = createKeywordLibrary(pool);
  const before = await keywords.read(scope);
  await keywords.save(scope, { action: 'import', revision: before.revision, operationId: randomUUID(),
    source: 'Workflow version fixture', text: 'indoor metal pot stand' });
  stages = await statuses();
  assert.equal(stages.keywords.status, 'review');
  assert.equal(stages.listing.status, 'stale');
  assert.equal(stages.advertising.status, 'stale');
  assert.notEqual(stages.images.status, 'locked');
  await ticket.verify(pool);
  await assert.rejects(adTicket.verify(pool), { status: 409 });
  await assert.rejects(listingTicket.verify(pool), { status: 409 });
  assert.equal((await decide('listing', previousListing)).status, 409);
  assert.equal((await decide('competitors', stages.competitors.fingerprint, 'returned')).status, 400);
  assert.equal((await decide('competitors', stages.competitors.fingerprint, 'returned', '来源需要更新')).status, 200);
  stages = await statuses();
  assert.equal(stages.competitors.note, '来源需要更新');
  assert.equal(stages.listing.status, 'stale');
  assert.equal(stages.advertising.status, 'stale');
}

async function checkLocalCatalogAppend(pool, root, seedBundle, stagingSchema) {
  const into = join(root, 'shared-catalog');
  await mkdir(into);
  await cp(seedBundle, join(into, 'bundle'), { recursive: true });
  const before = await createProductListingStore(pool).read({ workspace: 'w2', product: 'p2', sku: null, country: 'UK' });
  const incoming = await createNewProductBundle(root, legacyApp, { dir: 'incoming-catalog', name: 'Additional product' });
  const results = await Promise.all([appendLocalProductBundle(pool, into, incoming, stagingSchema),
    appendLocalProductBundle(pool, into, incoming, stagingSchema)]);
  assert.deepEqual(results.map(result => result.replay).sort(), [false, true]);
  const conflicting = await createNewProductBundle(root, legacyApp, { dir: 'conflicting-catalog', name: 'Conflicting replacement' });
  await assert.rejects(appendLocalProductBundle(pool, into, conflicting, stagingSchema), { code: '23505' });
  await initializeQuantityRehearsal(pool, stagingSchema);
  const catalog = createMigratedCatalog(pool, quantitySchema);
  assert.equal((await catalog.detail('append-w', 'append-p')).product.name, 'Additional product');
  assert.deepEqual(await createProductListingStore(pool).read({ workspace: 'w2', product: 'p2', sku: null, country: 'UK' }), before);
  const manifest = JSON.parse(await readFile(join(into, 'bundle', 'manifest.json'), 'utf8'));
  const download = await openMigratedAttachments(join(into, 'bundle'), manifest.sqlite.sha256);
  const asset = await catalog.attachment('append-w', 'append-p', 'append-a');
  assert.equal(await (await download(asset)).text(), 'New catalog source');
}

async function checkCatalogIntake(pool, root, seedSchema) {
  const catalog = createMigratedCatalog(pool, quantitySchema);
  const catalogBundle = join(root, 'shared-catalog', 'bundle');
  const intake = createCatalogIntake(pool, { catalogBundle, seedSchema });
  const session = 'session-a1';
  const original = await catalog.detail('w2', 'p2');
  const count = async () => (await pool.query('SELECT count(*)::int AS n FROM amazon_quantity.products')).rows[0].n;
  const before = await count();
  const manual = { name: 'Chat manual product', market: 'FR', skus: [
    { code: 'CHAT-2', size: 'Small', packQuantity: '2' }, { code: 'CHAT-UNKNOWN' },
  ] };
  await assert.rejects(intake.manual(session, { ...manual, skus: [{ code: 'BAD', packQuantity: '3.5' }] }), { status: 400 });
  const pending = await intake.manual(session, manual);
  assert.equal(pending.preview.skus[1].packQuantity, null);
  assert.equal(await count(), before);
  await assert.rejects(intake.manual('session-b2', manual, pending.approval), { status: 409 });
  await assert.rejects(intake.manual(session, { ...manual, name: 'Different product' }, pending.approval), { status: 409 });
  const results = await Promise.all([intake.manual(session, manual, pending.approval), intake.manual(session, manual, pending.approval)]);
  const [saved] = results[0].products;
  assert.deepEqual(results.map(item => item.replay).sort(), [false, true]);
  assert.deepEqual(results[1].products, results[0].products);
  assert.equal(await count(), before + 1);
  const detail = await catalog.detail(saved.workspace_id, saved.id);
  assert.deepEqual(detail.skus.map(sku => [sku.code, sku.pack_quantity]), [['CHAT-2', '2'], ['CHAT-UNKNOWN', null]]);
  assert.deepEqual((await catalog.archive(saved.workspace_id, saved.id)).versions.map(version => version.version), ['1']);
  const restarted = createCatalogIntake(pool, { catalogBundle, seedSchema });
  assert.equal((await restarted.manual(session, manual, pending.approval)).replay, true);
  const abandoned = await intake.manual(session, manual);
  await assert.rejects(restarted.manual(session, manual, abandoned.approval), { status: 409 });

  const incoming = await createNewProductBundle(root, legacyApp, { dir: 'chat-incoming', name: 'Chat bundle product', prefix: 'chat-bundle' });
  const bytes = await zipProductBundle(incoming);
  const upload = await intake.bundle(session, bytes);
  assert.equal(upload.preview.attachments, 1);
  assert.deepEqual(upload.preview.products[0].skuCodes, ['EXTRA']);
  assert.equal(await count(), before + 1);
  const unrelated = await createNewProductBundle(root, legacyApp, {
    dir: 'outside-chat', name: 'Outside workspace fixture', prefix: 'unrelated', unrelatedTrash: 'p2',
  });
  await assert.rejects(intake.bundle(session, await zipProductBundle(unrelated)), { status: 400 });
  const committed = await intake.bundle(session, bytes, upload.approval);
  assert.equal(committed.products[0].name, 'Chat bundle product');
  assert.equal((await restarted.bundle(session, bytes, upload.approval)).replay, true);
  assert.equal(await count(), before + 2);
  const manifest = JSON.parse(await readFile(join(catalogBundle, 'manifest.json'), 'utf8'));
  const download = await openMigratedAttachments(catalogBundle, manifest.sqlite.sha256);
  const asset = await catalog.attachment('chat-bundle-w', 'chat-bundle-p', 'chat-bundle-a');
  assert.equal(await (await download(asset)).text(), 'New catalog source');
  assert.deepEqual(await catalog.detail('w2', 'p2'), original);
}

async function checkDraftIntake(pool) {
  const catalog = createMigratedCatalog(pool, quantitySchema);
  const intake = createCatalogIntake(pool);
  const session = 'session-d123';
  const create = { action: 'create', requestId: randomUUID() };
  const [first, duplicate] = await Promise.all([intake.changeDraft(session, create), intake.changeDraft(session, create)]);
  const [product] = first.products;
  assert.equal(duplicate.products[0].id, product.id);
  assert.equal(Number(first.replay) + Number(duplicate.replay), 1);
  const restarted = createCatalogIntake(pool);
  assert.equal((await restarted.changeDraft(session, create)).products[0].id, product.id);
  await assert.rejects(restarted.changeDraft('session-ca11', create), { status: 409 });
  const scope = { workspace: product.workspace_id, product: product.id };
  const detail = () => catalog.detail(scope.workspace, scope.product);
  const archive = () => catalog.archive(scope.workspace, scope.product);
  const empty = await detail();
  assert.deepEqual([empty.product.name, empty.product.market, empty.product.intake_revision], ['未命名商品', '', 0]);
  assert.equal(empty.attachments, true);
  assert.equal((await catalog.detail('w2', 'p2')).attachments, undefined);
  assert.deepEqual([empty.skus, empty.sources, (await archive()).versions], [[], [], []]);
  assert.ok((await catalog.list(0)).products.some(row => row.id === product.id));

  const content = 'Synthetic specification\n20 cm';
  const sourceUrl = new URL('http://localhost/api/commerce/catalog-product-source');
  sourceUrl.search = new URLSearchParams({ ...scope, name: '商品规格.txt' });
  const upload = () => catalogIntakeHandler(restarted, 'source')(new Request(sourceUrl, { method: 'POST', body: content }));
  const uploads = await Promise.all([upload(), upload()]);
  assert.deepEqual(uploads.map(response => response.status), [200, 200]);
  const [asset, replay] = await Promise.all(uploads.map(response => response.json()));
  assert.equal(asset.id, replay.id);
  assert.equal(Number(asset.replay) + Number(replay.replay), 1);
  await assert.rejects(restarted.upload({ ...scope, workspace: 'w' }, 'wrong.txt', Buffer.from('wrong')), { status: 404 });
  let abortChecks = 0;
  await assert.rejects(restarted.upload(scope, 'cancelled.txt', Buffer.from('rolled back'), {
    throwIfAborted() { if (++abortChecks === 2) throw Error('cancel before commit'); },
  }), /cancel before commit/);
  assert.deepEqual((await detail()).sources.map(row => row.id), [asset.id]);
  const owned = await catalog.attachment(scope.workspace, scope.product, asset.id);
  const { rows: [stored] } = await pool.query('SELECT content FROM amazon_quantity.catalog_source_uploads WHERE asset_id=$1', [asset.id]);
  assert.equal(await catalogAttachmentResponse(owned, stored.content).text(), content);
  assert.equal(await catalog.attachment('w', scope.product, asset.id), undefined);

  const update = { ...scope, action: 'update', requestId: randomUUID(), revision: 0,
    details: { name: 'Progressive intake', brand: 'Synthetic', description: 'A checked fact.' } };
  await intake.changeDraft(session, update);
  assert.equal((await detail()).product.market, '');
  assert.equal((await detail()).skus.length, 0);
  await assert.rejects(intake.changeDraft(session, { ...update, requestId: randomUUID() }), { status: 409 });
  await assert.rejects(intake.changeDraft(session, { ...update, workspace: 'w', requestId: randomUUID() }), { status: 404 });
  const addSku = { ...update, requestId: randomUUID(), revision: 1,
    details: { market: 'UK', skus: [{ code: 'PROG-001', size: '20 cm' }] } };
  await intake.changeDraft(session, addSku);
  const final = await detail();
  assert.equal(final.product.id, product.id);
  assert.equal(final.product.brand, 'Synthetic');
  assert.equal(final.product.intake_revision, 2);
  assert.deepEqual(final.skus.map(row => [row.code, row.pack_quantity]), [['PROG-001', null]]);
  const versions = (await archive()).versions;
  assert.deepEqual(versions.map(version => version.version), ['3', '2']);
  const head = JSON.parse(versions[0].content);
  assert.equal(head.source_manifest[0].asset_id, asset.id);
  assert.equal(head.product.field_confirmations.brand.source, 'user');
  assert.equal(head.skus[0].manual_confirmation.source, 'user');
  assert.equal(await intake.changeDraft(session, addSku).then(result => result.replay), true);
  const skuId = final.skus[0].id;
  const supplement = { ...addSku, requestId: randomUUID(), revision: 2,
    details: { skuUpdates: [{ id: skuId, color: 'Green', packQuantity: 2 }] } };
  await intake.changeDraft(session, supplement);
  const edit = patch => intake.changeDraft(session, { ...supplement, requestId: randomUUID(), revision: 3,
    details: { skuUpdates: [patch] } });
  await assert.rejects(edit({ id: 's', color: 'Wrong SKU' }), { status: 404 });
  await assert.rejects(edit({ id: skuId, color: 'Rolled back', packQuantity: 3 }), { status: 409 });
  const after = (await detail()).skus[0];
  assert.deepEqual(JSON.parse(after.attributes), { size: '20 cm', color: 'Green' });
  assert.equal(after.pack_quantity, '2');
  const archiveRevised = (await archive()).versions.map(version => JSON.parse(version.content));
  assert.deepEqual(archiveRevised.map(doc => [doc.skus.length, doc.skus[0].color]), [[1, 'Green'], [1, '']]);
  assert.equal(archiveRevised[0].source_manifest[0].asset_id, asset.id);
}

async function checkCatalogChat(pool) {
  const catalog = createMigratedCatalog(pool, quantitySchema);
  const count = async () => (await catalog.list(0)).products.length;
  const initialCount = await count();
  const session = { id: 'session-ec123' };
  const signal = new AbortController().signal;
  function openRuntime() {
    const hooks = new Map();
    const tools = new Map();
    registerQuantityChat({ effect() {}, on: (name, callback) => hooks.set(name, callback),
      tools: { register: tool => tools.set(tool.name, tool) } }, pool, createCatalogIntake(pool));
    return {
      dispatch: (type, data, seq) => hooks.get('session/event')(session, { type, data, seq }),
      create: async params => JSON.parse(await tools.get(catalogChatTool).execute(params ?? {}, { agent: { session }, signal })),
      supplement: async params => JSON.parse(await tools.get(catalogChatDetailsTool).execute(params, { agent: { session }, signal })),
    };
  }
  const chat = openRuntime();
  chat.dispatch('turn/start');
  chat.dispatch('user/message', message('增加一个测试斜坡垫产品吗？'), 1);
  await assert.rejects(chat.create(), /没有明确的创建指令/);
  chat.dispatch('turn/end');
  chat.dispatch('turn/start');
  chat.dispatch('user/message', message('增加一个测试斜坡垫产品。'), 2);
  chat.dispatch('user/message', message('先等等。'), 3);
  await assert.rejects(chat.create(), /没有明确的创建指令/);
  assert.equal(await count(), initialCount);

  const request = message('增加一个 Ramp Chat 体验样品产品。');
  chat.dispatch('turn/start');
  chat.dispatch('user/message', request, 4);
  const [saved, retry] = await Promise.all([chat.create({ name: 'Other product' }), chat.create()]);
  assert.deepEqual(saved, retry);
  assert.equal(saved.created, true);
  assert.equal(saved.name, 'Ramp Chat 体验样品');
  const answer = await quantityScopeResponse(pool)(new Request('http://localhost/?session=' + session.id));
  const { catalogProduct: entry } = await answer.json();
  assert.equal(entry.name, saved.name);
  const query = new URL(entry.url, 'http://localhost').searchParams;
  const detail = () => catalog.detail(query.get('amazonWorkspace'), query.get('amazonProduct'));
  const record = await detail();
  assert.equal(record.product.intake_revision, 0);
  assert.equal(record.skus.length, 0);
  assert.equal(record.product.market, '');
  chat.dispatch('turn/end');
  await assert.rejects(chat.create(), /没有明确的创建指令/);

  const restarted = openRuntime();
  restarted.dispatch('turn/start');
  restarted.dispatch('user/message', request, 4);
  assert.deepEqual(await restarted.create(), saved);
  restarted.dispatch('turn/start');
  restarted.dispatch('user/message', message('创建商品：Ｒａｍｐ Ｃｈａｔ 体验样品'), 5);
  assert.deepEqual(await restarted.create(), { ...saved, created: false });
  assert.equal(await count(), initialCount + 1);

  restarted.dispatch('turn/start');
  restarted.dispatch('user/message', message('补充资料：品牌是 Nova，站点是德国，SKU R-1，规格 20 cm，每包两件。'), 6);
  const fields = { brand: 'Nova', market: 'DE', skus: [{ code: 'R-1', size: '20 cm', packQuantity: 2 }] };
  await assert.rejects(restarted.supplement({ ...fields, brand: 'Invented' }), /没有明确提供品牌/);
  assert.equal((await detail()).skus.length, 0);
  const updated = await restarted.supplement(fields);
  assert.equal(updated.changed, true);
  assert.deepEqual(await restarted.supplement(fields), updated);
  const withSku = await detail();
  assert.deepEqual([withSku.product.id, withSku.product.brand, withSku.product.market, withSku.skus[0].pack_quantity],
    [record.product.id, 'Nova', 'DE', '2']);
  restarted.dispatch('turn/start');
  restarted.dispatch('user/message', message('给「Ramp Chat 体验样品」补充资料：SKU R-1，颜色是绿色。'), 7);
  await restarted.supplement({ skus: [{ code: 'R-1', color: '绿色' }] });
  const final = await detail();
  assert.deepEqual([final.skus[0].id, final.skus[0].pack_quantity, JSON.parse(final.skus[0].attributes).color],
    [withSku.skus[0].id, '2', '绿色']);
}

async function checkPackGroup(pool) {
  await pool.query(`INSERT INTO amazon_quantity.skus (legacy_row_order,id,product_id,code,name,attributes)
    SELECT max(legacy_row_order)+n, 'append-s'||n, 'append-p', 'EXTRA-'||n, 'Group SKU', '{}'
    FROM amazon_quantity.skus CROSS JOIN generate_series(2,3) n GROUP BY n`);
  await pool.query(`INSERT INTO amazon_quantity.agent_facts (sku_id,pack_quantity,revision,source)
    VALUES ('append-s',2,1,'seed'),('append-s2',2,1,'seed'),('append-s3',4,1,'seed')`);
  const product = await findPackProduct(pool, 'Additional product');
  const groups = (await readPackGroups(pool, product)).groups;
  assert.deepEqual(groups.map(g => [g.quantity,g.skus.length]), [[2,2],[4,1]]);
  const service = createPackGroupService(pool);
  const request = { from: 2, to: 3, snapshot: groups[0].snapshot };
  await assert.rejects(service('group', product, { ...request, snapshot: '0'.repeat(64) }), /已变化/);
  let calls = 0;
  await assert.rejects(service('group', product, request, {
    throwIfAborted() { if (++calls === 2) throw Error('cancel group save'); },
  }), /cancel group save/);
  assert.deepEqual((await readPackGroups(pool, product)).groups, groups);
  const results = await Promise.all([service('group', product, request), service('group', product, request)]);
  assert.equal(results.filter(v => v.replay).length, 1);
  assert.equal(results[0].operationId, results[1].operationId);
  assert.deepEqual(results[0].skus, ['EXTRA','EXTRA-2']);
  assert.match(results[0].productUrl, /amazonProduct=append-p/);
  assert.deepEqual((await readPackGroups(pool, product)).groups.map(g => [g.quantity,g.skus.length]), [[3,2],[4,1]]);
  const { versions } = await createMigratedCatalog(pool, quantitySchema).archive('append-w', 'append-p');
  const archive = JSON.parse(versions[0].content);
  assert.equal(archive.skus.filter(sku => sku.pack_contents_pending).length, 2);
  assert.equal(archive.skus.find(sku => sku.code === 'EXTRA-3').pack_quantity, 4);
  const route = listingContextHandler(pool);
  const response = await route(new Request('http://localhost/api/commerce/listing-context?workspace=append-w&product=append-p&sku=append-s&country=DE'));
  assert.ok((await response.json()).pending.some(issue => issue.kind === 'packaging-review'));
}

async function checkCompetitorAnalysis(pool) {
  const quote = 'Plastic pot, box of four.';
  let response = {
    competitors: [{ asin: 'B0SYNTH001', tier: 'A（直接）', positioning: '同品类 4 件装', quote, action: '对照 Listing 的包装表达' }],
    findings: [{ asin: 'B0SYNTH001', kind: 'advantage', dimension: '数量', comparison: '我方每包五件', quote,
      factIds: ['sku.pack_quantity'], action: '在 Listing 和副图突出五件装' }],
    gaps: ['我方价格待核实'],
  };
  let modelCalls = 0;
  let modelInput;
  const service = createCompetitorAnalysis(pool, async (_system, input) => {
    modelInput = JSON.parse(input);
    modelCalls++;
    return { raw: JSON.stringify(response), model: { provider: 'test', name: 'analysis-test' } };
  });
  const route = competitorAnalysisHandler(service);
  const scope = { workspace: 'w2', product: 'p2', sku: 's2', country: 'UK' };
  const path = 'http://localhost/api/commerce/competitor-analysis?';
  const call = (scope, body) => route(new Request(path + new URLSearchParams(scope),
    body ? { method: 'POST', body: JSON.stringify(body) } : undefined));
  const payload = { operationId: randomUUID(), expectedVersion: null, sources: [
    { url: 'https://www.amazon.co.uk/dp/B0SYNTH001?ref=example', evidence: quote, price: '12.00', quantity: '4' },
  ] };
  const first = await call(scope, payload);
  assert.equal(first.status, 200);
  const { report } = await first.json();
  assert.equal(report.competitors[0].tier, 'A');
  assert.equal(report.sources[0].unitPrice, 3);
  assert.equal(report.sources[0].url, 'https://www.amazon.co.uk/dp/B0SYNTH001');
  assert.equal(report.findings[0].quote, quote);
  assert.equal(report.facts.find(fact => fact.id === report.findings[0].factIds[0]).value, 5);
  assert.equal(modelInput.sources[0].unitPrice, 3);
  assert.ok(!JSON.stringify(modelInput).includes('specification.txt'));
  assert.deepEqual((await (await call(scope, payload)).json()).report, report);
  assert.equal(modelCalls, 1);
  assert.equal((await call({ ...scope, country: 'DE' }, payload)).status, 400);
  assert.equal((await call({ ...scope, workspace: 'w' }, payload)).status, 404);
  assert.equal((await call(scope, { ...payload, operationId: randomUUID() })).status, 409);
  assert.equal((await call(scope, { ...payload, sources: [{ ...payload.sources[0], evidence: 'Different evidence' }] })).status, 409);
  const update = { ...payload, expectedVersion: report.version, operationId: randomUUID() };
  response = { ...response, findings: [{ ...response.findings[0], quote: 'Unobserved evidence' }] };
  assert.equal((await call(scope, update)).status, 502);
  response = { ...response, findings: [{ ...response.findings[0], quote, factIds: ['other.sku'] }] };
  assert.equal((await call(scope, update)).status, 502);
  assert.deepEqual((await (await call(scope)).json()).report, report);
  assert.equal((await (await call({ ...scope, country: 'DE' })).json()).report, null);
}

async function checkWorkflowFiles(pool) {
  const scope = { workspace: 'w2', product: 'p2', country: 'UK' };
  const library = createKeywordLibrary(pool);
  const state = await library.read(scope);
  await library.save(scope, { action: 'import', format: 'markdown', revision: state.revision,
    operationId: randomUUID(), source: 'keywords.md',
    text: '精准核心词\n- **markdown core term**\n## 否定词\n`markdown negative term`\n~~~\nnot a keyword\n~~~' });
  const imported = (await library.read(scope)).entries.filter(item => item.source.label === 'keywords.md');
  assert.deepEqual(imported.map(item => [item.term, item.category, item.source.line]),
    [['markdown core term', 'core', 2], ['markdown negative term', 'negative', 4]]);

  const asins = Array.from({ length: 7 }, (_, index) => 'B0SYNTH00' + (index + 1));
  let calls = 0;
  const service = createCompetitorAnalysis(pool, async (system, input) => {
    assert.match(system, /工作表与原始行号/);
    calls++;
    const { sources } = JSON.parse(input);
    const quote = 'Pot, box of four';
    return { model: { provider: 'test', name: 'xlsx-fixture' }, raw: JSON.stringify({
      competitors: sources.map(({ asin }) => ({ asin, tier: '待核实', quote, positioning: '同品类，规格待核实',
        action: '按原表核对', remark: '与我方直接对标待核实。', conclusion: '原表列出每包四件。' })),
      findings: [{ asin: sources[0].asin, kind: 'opportunity', dimension: '包装', comparison: '我方售价待核实',
        quote, factIds: [], action: '确认价格' }], gaps: ['我方售价待核实'],
    }) };
  });
  const route = competitorAnalysisHandler(service);
  const current = await service.read({ ...scope, sku: null });
  const operationId = randomUUID();
  const payload = { operationId, expectedVersion: current?.version ?? null, filename: 'source.xlsx',
    workbook: competitorWorkbook(asins).toString('base64') };
  const request = (params, init) => new Request('http://localhost/?' + new URLSearchParams(params), init);
  const post = () => route(request(scope, { method: 'POST', body: JSON.stringify(payload) }));
  const result = await post();
  assert.equal(result.status, 200, JSON.stringify(await result.clone().json()));
  const { report } = await result.json();
  assert.equal(report.workbook.rows, 7);
  assert.equal(report.competitors.length, 7);
  assert.deepEqual((await (await post()).json()).report, report);
  assert.equal(calls, 2);
  const download = await route(request({ ...scope, download: operationId }));
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-disposition'), /attachment/);
  assert.deepEqual(readCompetitorWorkbook(Buffer.from(await download.arrayBuffer()), 'UK', 'amazon.co.uk')
    .sources.map(source => source.asin), asins);
  assert.equal((await route(request({ ...scope, country: 'DE', download: operationId }))).status, 404);
  assert.equal((await route(request({ ...scope, workspace: 'w', download: operationId }))).status, 404);
  assert.equal((await route(request({ ...scope, download: randomUUID() }))).status, 404);
}

async function checkAdArchitecture(pool) {
  const scope = { workspace: 'w2', product: 'p2', sku: 's2', country: 'UK' };
  const library = createKeywordLibrary(pool);
  await library.save(scope, { action: 'import', revision: 3, operationId: randomUUID(),
    source: 'Ad conflict fixture', text: 'Replacement filter inserts' });
  let output;
  let calls = 0;
  const competitors = createCompetitorAnalysis(pool);
  const listing = createProductListingStore(pool);
  const service = createAdArchitecture(pool, async (_system, input) => {
    calls++;
    const context = JSON.parse(input);
    assert.equal(context.listing.title, 'Example Brand First Title');
    assert.deepEqual(context.keywords.map(item => item.term), ['water filter', 'legacy UK term']);
    assert.equal(context.productTargets[0].asin, 'B0SYNTH001');
    assert.ok(!input.includes('specification.txt'));
    return { raw: JSON.stringify(output ?? {
      groups: [{ role: 'control', intent: '核心意图', reason: '核心词', keywordIds: ['k1'] },
        { role: 'expansion', intent: '长尾意图', reason: '扩展词', keywordIds: ['k1', 'k2'] }],
      productTargets: [{ asin: 'B0SYNTH001', reason: '直接竞品' }], gaps: ['预算待确认'],
    }), model: { provider: 'test', name: 'ad-test' } };
  }, { readCompetitors: competitors.read, readListing: listing.read });
  const route = skuWorkflowHandler(service, '无法生成广告架构。');
  const call = (target, body) => route(new Request('http://localhost/' + '?' + new URLSearchParams(target),
    body ? { method: 'POST', body: JSON.stringify(body) } : undefined));
  const payload = { operationId: randomUUID(), expectedVersion: null, negativeMatch: 'phrase' };
  const response = await call(scope, payload);
  assert.equal(response.status, 200);
  const { report } = await response.json();
  assert.equal(report.keywordRevision, 4);
  assert.equal(report.campaigns[0].groups[0].targets[0].match, 'exact');
  assert.equal(report.campaigns[1].groups[0].targets[0].match, 'phrase');
  assert.equal(report.campaigns[0].groups[0].targets[0].source.label, 'Test batch');
  assert.equal(report.negatives[0].match, 'negative-phrase');
  assert.equal(report.excluded[0].term, 'Replacement filter inserts');
  const targeting = report.campaigns.find(campaign => campaign.type === 'manual-product');
  assert.equal(targeting.groups[0].targets[0].url, 'https://www.amazon.co.uk/dp/B0SYNTH001');
  assert.deepEqual((await (await call(scope, payload)).json()).report, report);
  assert.equal(calls, 1);
  assert.equal((await call(scope, { ...payload, negativeMatch: 'exact' })).status, 409);
  assert.equal((await call({ ...scope, sku: 's' }, payload)).status, 404);
  output = { groups: [{ role: 'control', intent: '测试', reason: '测试', keywordIds: ['unknown'] }], productTargets: [], gaps: [] };
  assert.equal((await call(scope, { ...payload, operationId: randomUUID(), expectedVersion: report.version })).status, 502);
  assert.deepEqual((await (await call(scope)).json()).report, report);
  assert.equal((await (await call({ ...scope, country: 'DE' })).json()).report, null);
}

async function checkImagePlanning(pool) {
  const scope = { workspace: 'w2', product: 'p2', sku: 's2', country: 'UK' };
  const competitors = createCompetitorAnalysis(pool);
  const listings = createProductListingStore(pool);
  const image = {
    title: '五件装内容', question: '包装内有几件？', scene: '台面俯拍', shot: '保留商品外形',
    visualOrder: '先看商品再看数量', transition: '上一图识别商品，下一图核实尺寸',
    assets: ['五件装实拍'], overlay: ['Pack of five'], prompt: 'Photograph the approved five-piece set on a clean tabletop.',
    factIds: ['sku.pack_quantity'], referenceIds: ['c1'],
  };
  let modelResult = {
    summary: '买家需核实数量和外观', gallery: [image, image], aplus: Array(7).fill(image), gaps: ['无尺寸数据'],
  };
  let calls = 0;
  const service = createImagePlanning(pool, async (_system, text) => {
    const input = JSON.parse(text);
    calls++;
    assert.equal(input.galleryCount, 2);
    assert.equal(input.overlayLanguage, 'English (UK)');
    assert.equal(input.listing.title, 'Example Brand First Title');
    assert.ok(input.competitorRefs[0].quote.includes('Plastic pot'));
    assert.ok(!text.includes('specification.txt'));
    return { raw: JSON.stringify(modelResult), model: { provider: 'test', name: 'image-test' } };
  }, { readCompetitors: competitors.read, readListing: listings.read });
  const route = skuWorkflowHandler(service, '无法生成图片规划。');
  const call = (target, body) => route(new Request('http://localhost/?' + new URLSearchParams(target),
    body ? { method: 'POST', body: JSON.stringify(body) } : undefined));
  const payload = { operationId: randomUUID(), expectedVersion: null, galleryCount: 2 };
  const response = await call(scope, payload);
  assert.equal(response.status, 200);
  const { report } = await response.json();
  assert.equal(report.gallery.length, 2);
  assert.equal(report.aplus.length, 7);
  assert.match(report.main.prompt, /exactly 5 sellable units/);
  assert.deepEqual(report.main.overlay, []);
  assert.equal(report.gallery[0].negativePrompt.includes('garbled text'), true);
  assert.equal(report.competitorRefs[0].url, 'https://www.amazon.co.uk/dp/B0SYNTH001');
  assert.deepEqual((await (await call(scope, payload)).json()).report, report);
  assert.equal(calls, 1);
  assert.equal((await call(scope, { ...payload, galleryCount: 9 })).status, 400);
  assert.equal((await call(scope, { ...payload, galleryCount: 1 })).status, 409);
  const next = { ...payload, operationId: randomUUID(), expectedVersion: report.version };
  modelResult = { ...modelResult, gallery: [image] };
  assert.equal((await call(scope, next)).status, 502);
  modelResult = { ...modelResult, gallery: [image, { ...image, factIds: ['wrong-sku'] }] };
  assert.equal((await call(scope, next)).status, 502);
  modelResult = { ...modelResult, gallery: [image, { ...image, factIds: [] }] };
  assert.equal((await call(scope, next)).status, 502);
  assert.deepEqual((await (await call(scope)).json()).report, report);
  assert.equal((await (await call({ ...scope, country: 'DE' })).json()).report, null);
  assert.equal((await call({ ...scope, sku: 's' })).status, 404);

  const detailedImage = { ...image, mapping: '暂无竞品原图', difference: '以实拍细节展示结构', layoutSize: '1:1',
    overlayZh: ['五件装'], negativePrompt: 'fake duplicate parts',
    contentTitle: 'Pack contents', contentBody: 'Check the five-piece pack before choosing.', altText: 'Five pieces on a table' };
  const advanced = createImagePlanning(pool, async (system, text) => {
    assert.match(system, /planning rule[\s\S]*prompt rule/);
    const input = JSON.parse(text);
    assert.equal(input.aplusCount, 5);
    return { model: { provider: 'test' }, raw: JSON.stringify({
      summary: '购买时核对数量', visualDirection: '浅色背景与真实实拍', gallery: [detailedImage, detailedImage],
      aplus: Array(5).fill(detailedImage), gaps: [],
    }) };
  }, { readCompetitors: competitors.read, readListing: listings.read,
    rules: { planning: 'planning rule', prompt: 'prompt rule', hashes: { planning: 'p', prompt: 't' } } });
  await assert.rejects(advanced.generate(scope, { ...next, aplusCount: 3 }), { status: 400 });
  const current = await advanced.generate(scope, { ...next, aplusCount: 5 });
  assert.equal(current.aplus.length, 5);
  assert.equal(current.aplus[0].contentTitle, 'Pack contents');
  assert.equal(current.gallery[0].negativePrompt.endsWith('fake duplicate parts'), true);
  assert.deepEqual(current.ruleHashes, { planning: 'p', prompt: 't' });
}

async function checkKeywords(pool) {
  const library = createKeywordLibrary(pool);
  const scope = { workspace: 'w2', product: 'p2', country: 'UK' };
  const german = { ...scope, country: 'DE' };
  assert.equal((await library.read(german)).entries.length, 1);
  assert.equal((await library.read(scope)).entries[0].source.locator, 'line 4');
  await assert.rejects(library.read({ ...scope, workspace: 'w' }), /找不到/);
  const edit = { action: 'import', revision: 0, operationId: randomUUID(), source: 'Test batch',
    text: 'water filter\nWater   Filter\nＷａｔｅｒ filter\nlegacy UK term\nreplacement filter' };
  const results = await Promise.all([library.save(scope, edit), library.save(scope, edit)]);
  assert.deepEqual(results, Array(2).fill({ revision: 1, total: 3, added: 2, duplicates: 3 }));
  await assert.rejects(library.save(scope, { ...edit, text: 'different payload' }), /另一项/);
  await assert.rejects(library.save(scope, { ...edit, operationId: randomUUID() }), /已更新/);
  await library.save(scope, { action: 'classify', key: 'water filter', category: 'core',
    operationId: randomUUID(), revision: 1 });
  assert.deepEqual((await library.read(scope)).entries.map(item => [item.term, item.category]),
    [['legacy UK term', 'unclassified'], ['water filter', 'core'], ['replacement filter', 'unclassified']]);
  assert.equal((await library.read(german)).revision, 0);
}

async function checkAttachmentDownload(pool, bundle, stagingSchema) {
  const { rows: [marker] } = await pool.query('SELECT sha256 FROM amazon_quantity.import_source');
  await assert.rejects(openMigratedAttachments(bundle, '0'.repeat(64)), /does not match/);
  const download = await openMigratedAttachments(bundle, marker.sha256);
  const path = join(bundle, 'files', 'synthetic-partial-spec.txt');
  const bytes = await readFile(path);
  const request = (workspace, product, asset = 'partial-source') =>
    new Request('http://localhost/?' + new URLSearchParams({ workspace, product, asset }));
  for (const schema of [quantitySchema, stagingSchema]) {
    const run = attachmentHandler(createMigratedCatalog(pool, schema), download);
    assert.equal((await run(request('w2', 'p2'))).status, 404);
    assert.equal((await run(request('w2', 'p4'))).status, 404);
    assert.equal((await run(request('w', 'p4', '../synthetic-partial-spec.txt'))).status, 404);
    const response = await run(request('w', 'p4'));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/octet-stream');
    assert.match(response.headers.get('content-disposition'), /^attachment;/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
    const corrupted = Buffer.from(bytes);
    corrupted[0] ^= 1;
    try {
      await writeFile(path, corrupted);
      assert.equal((await run(request('w', 'p4'))).status, 409);
    } finally {
      await writeFile(path, bytes);
    }
  }
}

async function checkInitialArchive(pool) {
  const save = createQuantityService(pool);
  const artifactId = initialQuantityArchiveId('p3');
  const request = 'w p3 new 1 7';
  const day = '2026-11-30';
  const snapshot = async () => (await pool.query(`
    SELECT (SELECT count(*)::int FROM amazon_quantity.artifacts WHERE id = $1) AS archives,
      (SELECT count(*)::int FROM amazon_quantity.artifact_versions WHERE artifact_id = $1) AS versions,
      (SELECT count(*)::int FROM amazon_quantity.quantity_receipts WHERE result->>'productId' = 'p3') AS receipts,
      (SELECT count(*)::int FROM amazon_quantity.tasks WHERE request LIKE '%"productId":"p3"%') AS tasks,
      (SELECT count(*)::int FROM amazon_quantity.archive_edit_receipts WHERE artifact_id = $1) AS archive_receipts,
      (SELECT pack_quantity::int FROM amazon_quantity.agent_facts WHERE sku_id = 'new') AS quantity,
      (SELECT revision::int FROM amazon_quantity.agent_facts WHERE sku_id = 'new') AS revision`, [artifactId])).rows[0];
  const baseline = { archives: 0, versions: 0, receipts: 0, tasks: 0, archive_receipts: 0, quantity: 2, revision: 1 };
  assert.deepEqual(await snapshot(), baseline);
  await assert.rejects(save('initial', 'w p3 new 0 7'), /修订已变化/);
  await assert.rejects(save('initial', 'w p3 hidden 0 7'), /回收站/);
  let abortChecks = 0;
  await assert.rejects(save('initial', request, {
    throwIfAborted() { if (++abortChecks === 2) throw new Error('cancelled after creating archive and receipts'); },
  }), /cancelled after creating archive/);
  assert.deepEqual(await snapshot(), baseline);
  await pool.query(`
    INSERT INTO amazon_quantity.management_trash
      (id, workspace_id, kind, entity_id, title, deleted_at, legacy_row_order)
    VALUES ('missing-archive-trash','w','artifact',$1,'Trashed archive',$2,2)`, [artifactId, day]);
  await assert.rejects(save('initial', request), /档案在回收站/);
  const deletedArchive = await archiveHandler(createMigratedCatalog(pool, quantitySchema))(
    new Request('http://localhost/?workspace=w&product=p3'));
  assert.equal(deletedArchive.status, 409);
  await pool.query("DELETE FROM amazon_quantity.management_trash WHERE id = 'missing-archive-trash'");
  await pool.query(`
    INSERT INTO amazon_quantity.artifacts (id, workspace_id, title, created_at) VALUES ($1,'w','Unusable archive',$2)`, [artifactId, day]);
  await assert.rejects(save('initial', request), /异常或冲突/);
  assert.deepEqual(await snapshot(), { ...baseline, archives: 1 });
  await pool.query('DELETE FROM amazon_quantity.artifacts WHERE id = $1', [artifactId]);

  const [a, b] = await Promise.all([save('initial', request), save('initial', request)]);
  assert.equal(a.operationId, b.operationId);
  assert.equal([a, b].filter(result => result.replay).length, 1);
  assert.ok(a.archiveCreated && b.archiveCreated);
  assert.deepEqual(await snapshot(), {
    archives: 1, versions: 1, receipts: 1, tasks: 1, archive_receipts: 1, quantity: 7, revision: 2,
  });
  const { rows: [initial] } = await pool.query(`
    SELECT a.legacy_row_order, v.version, v.content, r.task_id
    FROM amazon_quantity.artifacts a JOIN amazon_quantity.artifact_versions v ON v.artifact_id = a.id
    JOIN amazon_quantity.archive_edit_receipts r ON r.version_id = v.id WHERE a.id = $1`, [artifactId]);
  assert.ok(Number(initial.legacy_row_order) > 2);
  assert.equal(initial.version, '1');
  assert.equal(initial.task_id, 'quantity-' + a.operationId);
  const archive = JSON.parse(initial.content);
  assert.deepEqual(archive.product, { name: 'Unarchived product', brand: '', market: '', description: '' });
  assert.equal(archive.schema, 'product-intake/v1');
  assert.equal(archive.product_id, 'p3');
  assert.deepEqual(archive.skus.map(s => [s.id, s.pack_quantity]), [['new', 7], ['unknown', null]]);
  assert.equal(archive.skus[0].size, 'L');
  assert.deepEqual(archive.skus[0].accessories, ['clip']);
  assert.equal(archive.skus[1].attributes, 'original specs');
  assert.deepEqual(archive.source_manifest, []);
  assert.equal(archive.manual_history[0].operation_id, a.operationId);
  const catalog = await createMigratedCatalog(pool, quantitySchema).detail('w', 'p3');
  assert.deepEqual(catalog.skus.map(s => [s.id, s.pack_quantity]), [['new', '7'], ['unknown', null]]);
}

async function checkArchiveCatalog(catalog, staging, stored) {
  const get = archiveHandler(catalog);
  const request = query => new Request('http://localhost/?' + query);
  assert.equal((await get(request('workspace=w'))).status, 400);
  assert.equal((await get(request('workspace=w2&product=p'))).status, 404);
  const missing = await get(request('workspace=w&product=p3'));
  assert.equal(missing.status, 200);
  assert.deepEqual(await missing.json(), { versions: [] });
  const result = await get(request('workspace=w&product=p'));
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  const { versions } = await result.json();
  assert.deepEqual(versions.map(version => version.version), ['4', '2']);
  for (const version of versions) {
    assert.equal(version.content, stored.find(row => row.version === version.version).content);
  }
  assert.deepEqual(versions.map(version => JSON.parse(version.content).skus[0].pack_quantity), [3, 2]);
  assert.deepEqual((await staging.archive('w', 'p')).versions.map(version => version.version), ['2', '1']);
}

async function checkPartialArchive(pool) {
  const save = createQuantityService(pool);
  const request = 'w p4 omitted 7 6';
  const versions = async () => (await pool.query(
    "SELECT id, version, content FROM amazon_quantity.artifact_versions WHERE artifact_id = 'ap' ORDER BY version")).rows;
  const live = async () => (await createMigratedCatalog(pool, quantitySchema).detail('w', 'p4')).skus
    .map(row => [row.id, row.pack_quantity, row.revision]);
  const writes = async () => (await pool.query(`
    SELECT (SELECT count(*)::int FROM amazon_quantity.quantity_receipts WHERE result->>'productId' = 'p4') AS receipts,
      (SELECT count(*)::int FROM amazon_quantity.tasks WHERE request LIKE '%"productId":"p4"%') AS tasks,
      (SELECT count(*)::int FROM amazon_quantity.archive_edit_receipts WHERE artifact_id = 'ap') AS archive_receipts`)).rows[0];
  const before = await live();
  const [old] = await versions();
  const oldDoc = JSON.parse(old.content);
  assert.deepEqual(oldDoc.skus.map(sku => sku.id), ['kept']);
  await assert.rejects(save('partial', 'w p4 omitted 6 6'), /修订已变化/);
  let abortChecks = 0;
  await assert.rejects(save('partial', request, {
    throwIfAborted() { if (++abortChecks === 2) throw new Error('cancelled after appending target SKU'); },
  }), /cancelled after appending target SKU/);
  assert.deepEqual(await live(), before);
  assert.deepEqual(await versions(), [old]);
  assert.deepEqual(await writes(), { receipts: 0, tasks: 0, archive_receipts: 0 });

  try {
    for (const entries of [
      [{ id: 'another-id', code: 'ADD' }],
      [{ id: 'omitted', code: 'ADD' }, { id: 'omitted', code: 'DUPLICATE' }],
    ]) {
      await pool.query('UPDATE amazon_quantity.artifact_versions SET content = $2 WHERE id = $1',
        [old.id, JSON.stringify({ ...oldDoc, skus: [...oldDoc.skus, ...entries] })]);
      await assert.rejects(save('partial', request), /SKU 标识有冲突/);
    }
  } finally {
    await pool.query('UPDATE amazon_quantity.artifact_versions SET content = $2 WHERE id = $1', [old.id, old.content]);
  }
  assert.deepEqual(await live(), before);
  assert.deepEqual(await writes(), { receipts: 0, tasks: 0, archive_receipts: 0 });

  const [a, b] = await Promise.all([save('partial', request), save('partial', request)]);
  assert.equal(a.operationId, b.operationId);
  assert.equal([a, b].filter(result => result.replay).length, 1);
  assert.ok(a.skuAddedToArchive && b.skuAddedToArchive);
  assert.equal(a.archiveCreated, false);
  assert.deepEqual(await writes(), { receipts: 1, tasks: 1, archive_receipts: 1 });
  const [previous, newVersion] = await versions();
  assert.deepEqual(previous, old);
  assert.equal(newVersion.version, '2');
  const newDoc = JSON.parse(newVersion.content);
  const added = { id: 'omitted', product_id: 'p4', code: 'ADD', name: 'Target missing from archive',
    attributes: '{"size":"M","color":"green","accessories":["clip"]}',
    size: 'M', color: 'green', accessories: ['clip'], pack_quantity: 6 };
  assert.deepEqual(newDoc, { ...oldDoc, skus: [...oldDoc.skus, added],
    manual_history: [...oldDoc.manual_history, { operation_id: a.operationId, source: 'user_request',
      at: newDoc.manual_history[1].at, modules: ['sku'] }] });
  assert.deepEqual(await live(), [['kept', '12', '1'], ['omitted', '6', '8'], ['untouched', null, '0']]);
  const followup = await save('partial', 'w p4 omitted 8 7');
  assert.equal(followup.skuAddedToArchive, false);
  const retained = await versions();
  assert.deepEqual(retained.map(item => item.version), ['2', '3']);
  assert.deepEqual(JSON.parse(retained[1].content).skus.map(sku => sku.id), ['kept', 'omitted']);
}

async function checkChat(pool) {
  const commands = new Map();
  const tools = new Map();
  const hooks = new Map();
  const ctx = {
    effect() {},
    on: (name, handler) => hooks.set(name, handler),
    commands: { register: command => commands.set(command.name, command.handler) },
    tools: { register: tool => tools.set(tool.name, tool) },
  };
  registerQuantityCommand(ctx, pool);
  registerQuantityChat(ctx, pool, createCatalogIntake(pool));
  const chat = id => {
    const session = { id };
    const execution = { agent: { session }, signal: new AbortController().signal };
    return {
      select: rawInput => commands.get('quantity-sku')({ ...execution, rawInput }),
      read: () => tools.get(quantityChatTools[0]).execute({}, execution),
      save: (quantity, expectedRevision = '2') => tools.get(quantityChatTools[1]).execute({ quantity, expectedRevision }, execution),
      event: (type, data) => hooks.get('session/event')(session, { type, data }),
    };
  };
  const scope = id => quantityScopeResponse(pool)(new Request('http://localhost/?session=' + encodeURIComponent(id)));
  const { select, read, save, event } = chat('chat');
  assert.equal((await scope('unbound')).status, 404);
  assert.equal((await scope('invalid/id')).status, 400);
  assert.equal((await select('w2 p s')).kind, 'error');
  assert.equal((await select('w p s')).kind, 'success');
  assert.equal((await select('w p other')).kind, 'error');
  assert.equal((await select('w2 p2 s2')).kind, 'error');
  const display = await scope('chat');
  assert.equal(display.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await display.json(), { workspaceName: 'Workshop', productName: 'Product', skuCode: 'TARGET' });
  await assert.rejects(createQuantityService(pool)('chat', 'w p other 4 10'), /绑定的 SKU/);
  event('turn/start');
  event('user/message', message('这个 SKU 的每包装数量是多少？'));
  assert.deepEqual(JSON.parse(await read()), { quantity: 3, revision: '2' });
  await assert.rejects(save(4), /没有明确授权/);
  event('turn/end');
  event('turn/start');
  event('user/message', message('把这个 SKU 的每包装数量改成 4'));
  event('user/message', message('不要修改'));
  await assert.rejects(save(4), /没有明确授权/);
  event('turn/end');
  event('turn/start');
  event('user/message', message('把这个 SKU 的每包装数量改成 4'));
  await assert.rejects(save(4), /本轮读取/);
  await read();
  await assert.rejects(save(4, '1'), /本轮读取/);
  await assert.rejects(save(5), /没有明确授权/);
  assert.match(await save(4), /已保存.*3 → 4.*档案 v5/);
  assert.match(await save(4), /已找回原保存收据/);
  event('turn/end');
  await assert.rejects(save(4), /没有明确授权/);
  const catalog = createMigratedCatalog(pool, quantitySchema);
  const result = await catalog.detail('w', 'p');
  assert.deepEqual(result.skus.map(sku => [sku.id, sku.pack_quantity]), [['s', '4'], ['other', '9']]);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM amazon_quantity.quantity_receipts')).rows[0].n, 3);

  const sibling = chat('sibling');
  const cross = chat('cross');
  assert.equal((await sibling.select('w p other')).kind, 'success');
  assert.equal((await cross.select('w2 p2 s2')).kind, 'success');
  assert.deepEqual(await (await scope('cross')).json(), { workspaceName: 'Other', productName: 'Other product', skuCode: 'TARGET' });
  for (const [target, next] of [[sibling, 10], [cross, 6]]) {
    target.event('turn/start');
    target.event('user/message', message('把这个 SKU 的每包装数量改成 ' + next));
  }
  assert.deepEqual(JSON.parse(await sibling.read()), { quantity: 9, revision: '4' });
  assert.deepEqual(JSON.parse(await cross.read()), { quantity: 5, revision: '1' });
  const [savedSibling, savedCross] = await Promise.all([sibling.save(10, '4'), cross.save(6, '1')]);
  assert.match(savedSibling, /9 → 10.*档案 v6/);
  assert.match(savedCross, /5 → 6.*档案 v2/);
  const p1 = await catalog.detail('w', 'p');
  const p2 = await catalog.detail('w2', 'p2');
  assert.deepEqual(p1.skus.map(sku => [sku.id, sku.pack_quantity]), [['s', '4'], ['other', '10']]);
  assert.deepEqual(p2.skus.map(sku => [sku.id, sku.pack_quantity]), [['s2', '6']]);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM amazon_quantity.quantity_receipts')).rows[0].n, 5);
}
