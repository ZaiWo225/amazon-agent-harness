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
import { createImagePlanning, loadImagePlanningRules } from './image-planning.mjs';
import { skuWorkflowHandler } from './sku-workflow-reports.mjs';
import { createProductListingStore, productListingsHandler } from './product-listings.mjs';
import { loadListingWritingSkill } from './listing-writing-skill.mjs';

export const name = 'amazon-p0-synthetic';
export const inject = ['tools', 'webServer', 'connection', 'commands', 'systemPrompt', 'llm', 'agentDefaultModel'];
export async function apply(ctx) {
  if (process.env.AMAZON_QUANTITY_DATABASE_URL) {
    const pool = openPostgres(process.env.AMAZON_QUANTITY_DATABASE_URL);
    ctx.effect(() => () => pool.end());
    pool.on('error', () => console.error('amazon-quantity: PostgreSQL idle connection lost'));
    await initializeQuantityRehearsal(pool, process.env.AMAZON_QUANTITY_SOURCE_SCHEMA);
    await registerCommerceUI(ctx, pool);
    registerQuantityCommand(ctx, pool);
    registerQuantityChat(ctx, pool);
    const listings = createProductListingStore(pool);
    const competitors = createCompetitorAnalysis(pool, harnessTextCompletion(ctx, { maxTokens: 10_000 }));
    const writingSkill = process.env.AMAZON_LISTING_SKILL_FILE &&
      await loadListingWritingSkill(process.env.AMAZON_LISTING_SKILL_FILE, process.env.AMAZON_LISTING_SKILL_TERMS_FILE);
    const complete = harnessTextCompletion(ctx, writingSkill ? {
      maxTokens: 12_000, maxOutputBytes: 32_000, timeoutMs: 120_000, direct: true,
    } : undefined);
    const generateListing = createListingGenerator(pool, complete, { readCompetitors: competitors.read, writingSkill });
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/competitor-analysis', methods: ['GET', 'POST'], requestBody: 'buffered',
      fetch: competitorAnalysisHandler(competitors),
    }));
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/ad-architecture', methods: ['GET', 'POST'], requestBody: 'buffered',
      fetch: skuWorkflowHandler(createAdArchitecture(pool, harnessTextCompletion(ctx, { maxTokens: 10_000 }), {
        readCompetitors: competitors.read, readListing: listings.read,
      }), '暂时无法读取或生成广告架构。'),
    }));
    const imageRules = (process.env.AMAZON_IMAGE_PLANNING_RULES || process.env.AMAZON_IMAGE_PROMPT_RULES) &&
      await loadImagePlanningRules(process.env.AMAZON_IMAGE_PLANNING_RULES, process.env.AMAZON_IMAGE_PROMPT_RULES);
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/image-plan', methods: ['GET', 'POST'], requestBody: 'buffered',
      fetch: skuWorkflowHandler(createImagePlanning(pool, harnessTextCompletion(ctx, {
        maxTokens: 16_000, maxOutputBytes: 48_000, timeoutMs: 120_000, direct: Boolean(imageRules),
      }), {
        readCompetitors: competitors.read, readListing: listings.read, rules: imageRules, writingSkill,
      }), '暂时无法读取或生成图片方案。'),
    }));
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/keywords', methods: ['GET', 'POST'], requestBody: 'buffered',
      fetch: keywordLibraryHandler(createKeywordLibrary(pool)),
    }));
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/listing-context', methods: ['GET'], requestBody: 'buffered',
      fetch: listingContextHandler(pool),
    }));
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/commerce/listing-generate', methods: ['POST'], requestBody: 'buffered',
      fetch: listingGenerationHandler(async (scope, options) =>
        listings.recordCandidate(await generateListing(scope, options), options.signal)),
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
