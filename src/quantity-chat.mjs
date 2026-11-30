import { defineTool } from '@deepseek-ai/dsh-tools';
import { createQuantityService, formatQuantityReceipt, QuantityError, readChatQuantity } from './quantity-rehearsal.mjs';

export const quantityChatTools = ['amazon_read_pack_quantity', 'amazon_save_pack_quantity'];
const explicitEdit = /^(?:请(?:帮我)?\s*)?(?:把|将)\s*(?:这个|当前)\s*SKU\s*的\s*每包(?:装)?数量\s*(?:改成|改为|设为|设置为)\s*([1-9][0-9]{0,3})\s*(?:个|件)?\s*[。！!]?$/iu;

export function requestedQuantity(message) {
  if (message.source.kind !== 'user' || message.content.length !== 1) return;
  const [block] = message.content;
  if (block.type !== 'text') return;
  const quantity = Number(explicitEdit.exec(block.text.normalize('NFKC').trim())?.[1]);
  if (quantity >= 1 && quantity <= 1000) return quantity;
}

export function quantityScopeResponse(pool) {
  const headers = { 'cache-control': 'no-store' };
  return async request => {
    const sessionId = new URL(request.url).searchParams.get('session');
    if (!sessionId || !/^[a-zA-Z0-9_-]{1,240}$/.test(sessionId)) return new Response(null, { status: 400, headers });
    try {
      const { workspaceName, productName, skuCode } = await readChatQuantity(pool, sessionId);
      return Response.json({ workspaceName, productName, skuCode }, { headers });
    } catch (error) {
      const status = error instanceof QuantityError ? 404 : 503;
      return new Response(null, { status, headers });
    }
  };
}

export function registerQuantityChat(ctx, pool) {
  const [readTool, saveTool] = quantityChatTools;
  const turns = new Map();
  const save = createQuantityService(pool);
  const output = {
    schema: { type: 'string' },
    render: (_args, value) => [{ type: 'text', text: value }],
  };

  ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/start') {
      turns.set(session.id, { humanMessages: 0 });
    } else if (event.type === 'user/message' && event.data.source.kind === 'user') {
      const turn = turns.get(session.id);
      if (!turn) return;
      turn.humanMessages++;
      turn.authorizedQuantity = turn.humanMessages === 1 ? requestedQuantity(event.data) : undefined;
    } else if (event.type === 'turn/end') {
      turns.delete(session.id);
    }
  });
  ctx.on('session/disposed', session => turns.delete(session.id));
  ctx.effect(() => () => turns.clear());
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'amazon-quantity-chat',
    order: 900,
    text: '在 Amazon 包装数量演练对话中，用户问当前 SKU 的每包装数量时，调用 amazon_read_pack_quantity。用户明确要求把当前 SKU 的每包装数量改为指定整数时，先调用读取工具，再把读取结果中的 revision 和用户指定的 quantity 传给 amazon_save_pack_quantity。每个对话只能处理产品页已绑定的 SKU。用户要处理其他 SKU 时，请引导他在对应产品页点击「在对话中修改数量」进入新对话。只查询、讨论、询问可行性或含糊时请勿写入。写入工具返回收据后，按收据转述数量、修订和档案版本。工具报错时如实报告。',
  }));

  ctx.tools.register(defineTool({
    name: readTool,
    description: '读取已由产品页绑定的当前 SKU 每包装数量和 revision。修改前必须在同一轮调用一次。',
    parameters: {},
    output,
    async execute(_args, { agent, signal }) {
      const sessionId = agent?.session.id;
      const turn = turns.get(sessionId);
      if (!turn) throw new QuantityError('当前没有活动对话。');
      signal.throwIfAborted();
      const sku = turn.sku ?? await readChatQuantity(pool, sessionId);
      signal.throwIfAborted();
      turn.sku = sku;
      return JSON.stringify({ quantity: sku.quantity, revision: sku.revision });
    },
  }));

  ctx.tools.register(defineTool({
    name: saveTool,
    description: '保存当前 SKU 的新每包装数量。只接受用户本轮明确指定的整数和本轮读取工具返回的 revision。',
    parameters: {
      quantity: { type: 'number', required: true },
      expectedRevision: { type: 'string', required: true },
    },
    output,
    presentCall: () => ({ card: 'generic', title: '保存每包装数量', kind: 'edit' }),
    presentResult(_args, result) {
      const [receipt] = result.content;
      if (!result.isError && receipt?.type === 'text') return { card: 'generic', title: receipt.text };
    },
    async execute({ quantity, expectedRevision }, { agent, signal }) {
      const sessionId = agent?.session.id;
      const turn = turns.get(sessionId);
      if (turn?.authorizedQuantity === undefined || turn.authorizedQuantity !== quantity) {
        throw new QuantityError('当前消息没有明确授权这个数量。请说明：把这个 SKU 的每包装数量改成指定整数。');
      }
      const sku = turn.sku;
      if (!sku || sku.revision !== expectedRevision) {
        throw new QuantityError('需要使用本轮读取工具返回的数量修订号。');
      }
      const { workspaceId, productId, skuId, revision } = sku;
      try {
        const result = await save(sessionId, [workspaceId, productId, skuId, revision, quantity].join(' '), signal);
        return formatQuantityReceipt(result, false);
      } catch (error) {
        if (error instanceof QuantityError) throw error;
        throw new QuantityError('本次保存未收到确认，请重新查询当前 SKU 数量。');
      }
    },
  }));
}
