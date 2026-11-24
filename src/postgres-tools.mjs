import { defineTool } from '@deepseek-ai/dsh-tools';
import { createProductService, initializePilot, openPostgres, pilotScope } from './postgres-products.mjs';

export async function registerPostgresTools(ctx, connectionString) {
  const pool = openPostgres(connectionString);
  ctx.effect(() => () => pool.end());
  pool.on('error', () => console.error('amazon-p1: PostgreSQL idle connection lost'));
  await initializePilot(pool);
  const products = createProductService(pool);
  const output = {
    schema: { type: 'string' },
    render: (_args, value) => [{ type: 'text', text: value }],
  };
  ctx.tools.register(defineTool({
    name: 'amazon_p1_read',
    description: 'Read only the isolated P1 synthetic product from PostgreSQL, including SKU revision.',
    parameters: {},
    output,
    async execute() {
      return JSON.stringify(await products.read(pilotScope));
    },
  }));
  ctx.tools.register(defineTool({
    name: 'amazon_p1_update_quantity',
    description: 'Save the synthetic SKU quantity after an explicit user request. Read its revision first; reuse the operation ID with identical parameters on retry.',
    parameters: {
      skuId: { type: 'string', required: true },
      operationId: { type: 'string', required: true },
      quantity: { type: 'number', required: true },
      expectedRevision: { type: 'number', required: true },
    },
    output,
    async execute(args, execution) {
      return JSON.stringify(await products.updateQuantity(pilotScope, args, execution.signal));
    },
  }));
}
