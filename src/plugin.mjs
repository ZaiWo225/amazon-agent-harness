import { defineTool } from '@deepseek-ai/dsh-tools';
import { createProbeStore } from './probe-store.mjs';
import { resolve } from 'node:path';
import { registerCommerceUI } from './commerce-ui.mjs';
import { registerPostgresTools } from './postgres-tools.mjs';
import { openPostgres } from './postgres-products.mjs';
import { initializeQuantityRehearsal, registerQuantityCommand } from './quantity-rehearsal.mjs';
import { quantityScopeResponse, registerQuantityChat } from './quantity-chat.mjs';
import { createKeywordLibrary, keywordLibraryHandler } from './keyword-library.mjs';
import { listingContextHandler } from './listing-context.mjs';
import { createListingGenerator, listingGenerationHandler } from './listing-generation.mjs';
import { harnessTextCompletion } from './harness-completion.mjs';
import { competitorAnalysisHandler, createCompetitorAnalysis } from './competitor-analysis.mjs';
import { createAdArchitecture } from './ad-architecture.mjs';
import { createImagePlanning } from './image-planning.mjs';
import { skuWorkflowHandler } from './sku-workflow-reports.mjs';
import { createProductListingStore, productListingsHandler } from './product-listings.mjs';
import { createListingWritingSkill } from './listing-writing-skill.mjs';
import { loadAmazonRules } from './amazon-rules.mjs';
import { createKeywordClassifier } from './keyword-skill.mjs';
import { createWorkflowReview, workflowReviewHandler } from './workflow-review.mjs';
import { registerCatalogIntake } from './catalog-intake.mjs';

export const name = 'amazon-p0-synthetic';
export const inject = ['tools', 'webServer', 'connection', 'commands', 'systemPrompt', 'llm', 'agentDefaultModel'];
export async function apply(ctx) {
  if (process.env.AMAZON_QUANTITY_DATABASE_URL) {
    const { documents, byWorkflow } = await loadAmazonRules();
    const ruleGuides = Object.fromEntries(Object.entries(byWorkflow).map(([key, { title, guide, stamp }]) =>
      [key, { title, guide, ...stamp }]));
    const pool = openPostgres(process.env.AMAZON_QUANTITY_DATABASE_URL);
    ctx.effect(() => () => pool.end());
    pool.on('error', () => console.error('amazon-quantity: PostgreSQL idle connection lost'));
    await initializeQuantityRehearsal(pool, process.env.AMAZON_QUANTITY_SOURCE_SCHEMA);
    await registerCommerceUI(ctx, pool);
    const intake = registerCatalogIntake(ctx, pool, {
      catalogBundle: process.env.AMAZON_LEGACY_BUNDLE_DIR,
      seedSchema: process.env.AMAZON_QUANTITY_SOURCE_SCHEMA,
    });
    registerQuantityCommand(ctx, pool);
    registerQuantityChat(ctx, pool, intake);
    const review = createWorkflowReview(pool);
    const listings = createProductListingStore(pool, { review });
    const competitors = createCompetitorAnalysis(pool, harnessTextCompletion(ctx, { maxTokens: 10_000, direct: true }),
      { rule: byWorkflow.competitors });
    const writingSkill = await createListingWritingSkill(byWorkflow.listing, process.env.AMAZON_LISTING_SKILL_TERMS_FILE);
    const complete = harnessTextCompletion(ctx, {
      maxTokens: 12_000, maxOutputBytes: 32_000, timeoutMs: 120_000, direct: true,
    });
    const classifier = createKeywordClassifier(pool,
      harnessTextCompletion(ctx, { maxTokens: 10_000, direct: true }), byWorkflow.keywords);
    const readProductCompetitors = scope => competitors.read({ ...scope, sku: null });
    const generateListing = createListingGenerator(pool, complete, { readCompetitors: readProductCompetitors, writingSkill });
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/workflow-review', methods: ['GET', 'POST'], requestBody: 'buffered',
      fetch: workflowReviewHandler(review),
    }));
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/operation-guides', methods: ['GET'], requestBody: 'buffered',
      fetch: request => {
        const params = new URL(request.url).searchParams;
        const headers = { 'cache-control': 'no-store' };
        if (!params.has('document')) return Response.json(ruleGuides, { headers });
        const document = byWorkflow[params.get('workflow')]?.stamp?.documents.find(item => item.id === params.get('document'));
        if (!document) return Response.json({ error: '此操作没有该规则文件。' }, { status: 404, headers });
        return new Response(documents[document.id].text, { headers: { ...headers, 'content-type': 'text/plain; charset=utf-8',
          'x-content-type-options': 'nosniff' } });
      },
    }));
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/competitor-analysis', methods: ['GET', 'POST'], requestBody: 'buffered',
      fetch: competitorAnalysisHandler(competitors),
    }));
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/ad-architecture', methods: ['GET', 'POST'], requestBody: 'buffered',
      fetch: skuWorkflowHandler(createAdArchitecture(pool, harnessTextCompletion(ctx, { maxTokens: 10_000, direct: true }), {
        readCompetitors: readProductCompetitors, readListing: listings.read, rule: byWorkflow.advertising, review,
      }), '暂时无法读取或生成广告架构。'),
    }));
    const imageRules = { planning: documents.imagePlanning.text, prompt: documents.imagePrompt.text,
      hashes: { planning: documents.imagePlanning.sha256, prompt: documents.imagePrompt.sha256 },
      stamp: byWorkflow.images.stamp };
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/image-plan', methods: ['GET', 'POST'], requestBody: 'buffered',
      fetch: skuWorkflowHandler(createImagePlanning(pool, harnessTextCompletion(ctx, {
        maxTokens: 16_000, maxOutputBytes: 48_000, timeoutMs: 120_000, direct: true,
      }), {
        readCompetitors: readProductCompetitors, readListing: listings.readForSku, rules: imageRules, writingSkill, review,
      }), '暂时无法读取或生成图片方案。'),
    }));
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/keywords', methods: ['GET', 'POST'], requestBody: 'buffered',
      fetch: keywordLibraryHandler(createKeywordLibrary(pool, { classifier, rule: byWorkflow.keywords })),
    }));
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/listing-context', methods: ['GET'], requestBody: 'buffered',
      fetch: listingContextHandler(pool),
    }));
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/listing-generate', methods: ['POST'], requestBody: 'buffered',
      fetch: listingGenerationHandler(async (scope, options) => {
        const ticket = await review.begin(scope, 'listing');
        const draft = await generateListing(scope, options);
        return listings.recordCandidate({ ...draft, workflowPrerequisites: ticket.fingerprint }, options.signal, ticket.verify);
      }),
    }));
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/product-listings', methods: ['GET', 'POST'], requestBody: 'buffered',
      fetch: productListingsHandler(listings),
    }));
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/quantity-scope', methods: ['GET'], requestBody: 'buffered',
      fetch: quantityScopeResponse(pool),
    }));
    console.info('amazon-quantity: rehearsal catalog, commands and chat tools loaded');
    return;
  }
  await registerCommerceUI(ctx);
  if (process.env.AMAZON_P1_DATABASE_URL) {
    await registerPostgresTools(ctx, process.env.AMAZON_P1_DATABASE_URL);
    console.info('amazon-p1: PostgreSQL synthetic tools loaded');
    return;
  }
  const store = createProbeStore(resolve(import.meta.dirname, '../data/probe'));
  const output = {
    schema: { type: 'string' },
    render: (_args, value) => [{ type: 'text', text: value }],
  };
  ctx.tools.register(defineTool({
    name: 'amazon_p0_read', description: 'Read the isolated synthetic P0 SKU. No real product data.',
    parameters: {}, output,
    async execute() { return JSON.stringify(store.read()); },
  }));
  ctx.tools.register(defineTool({
    name: 'amazon_p0_update', description: 'Update isolated synthetic quantity only when the user explicitly requests it. Read current revision first. Reuse operationId for retries.',
    parameters: {
      operationId: { type: 'string', required: true },
      quantity: { type: 'number', required: true },
      expectedRevision: { type: 'number', required: true },
    }, output,
    async execute(args) { return JSON.stringify(store.update(args)); },
  }));
  console.info('amazon-p0: synthetic tools loaded');
  ctx.effect(() => () => console.info('amazon-p0: plugin disposed'));
}
