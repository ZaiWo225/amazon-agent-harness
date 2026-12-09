import { defineTool } from '@deepseek-ai/dsh-tools';
import { bindSession, createQuantityService, formatQuantityReceipt, QuantityError, readChatQuantity } from './quantity-rehearsal.mjs';
import { transaction } from './postgres-products.mjs';
import { boundPackProduct, createPackGroupService, findPackProduct, packProductLink, readPackGroups } from './product-quantity.mjs';
import { catalogChatDetailsTool, catalogChatTool, registerCatalogChatTools, requestedCatalogProduct } from './catalog-chat.mjs';
import { latestChatCatalogProduct } from './catalog-intake.mjs';
import { requestedCatalogDetails } from './catalog-chat-details.mjs';

export const quantityChatTools = ['amazon_read_pack_quantity', 'amazon_save_pack_quantity',
  'amazon_find_product_pack_groups', 'amazon_save_product_pack_group', catalogChatTool, catalogChatDetailsTool];
const explicitEdit = /^(?:请(?:帮我)?\s*)?(?:把|将)\s*(?:这个|当前)\s*SKU\s*的\s*每包(?:装)?数量\s*(?:改成|改为|设为|设置为)\s*([1-9][0-9]{0,3})\s*(?:个|件)?\s*[。！!]?$/iu;
const numeral = '(?:[1-9][0-9]{0,3}|[一二两三四五六七八九十])';
const prefix = '(?:请(?:帮我)?\\s*)?(?:把|将)\\s*(?:(?<product>[^\\r\\n，,。!！?？]{2,120}?)\\s*的\\s*)?';
const groupEdit = new RegExp('^' + prefix + '(?<from>' + numeral +
  ')\\s*(?:个|件|对)?\\s*装(?:的套装)?(?:的数量)?\\s*(?:由|从)?\\s*(?<repeated>' + numeral +
  ')?\\s*(?:个|件|对)?\\s*(?:改成|改为|调整为|设为)\\s*(?:从(?<repeatedAfter>' + numeral +
  ')\\s*(?:个|件|对)?\\s*改为\\s*)?(?<to>' + numeral + ')\\s*(?:个|件|对)?(?:装)?\\s*[。！!]?$', 'u');
const numeric = value => /^[0-9]+$/.test(value ?? '') ? Number(value) : ({ 一: 1, 二: 2, 两: 2, 三: 3,
  四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 })[value];

function humanText(message) {
  const [block] = message.content;
  if (message.source.kind === 'user' && message.content.length === 1 && block?.type === 'text') {
    return block.text.normalize('NFKC').trim();
  }
}

export function requestedPackGroup(message) {
  const match = groupEdit.exec(humanText(message) ?? '')?.groups;
  if (!match) return;
  const from = numeric(match.from);
  const to = numeric(match.to);
  if (from === to || from > 1000 || to > 1000 ||
      [match.repeated, match.repeatedAfter].some(value => value !== undefined && numeric(value) !== from)) return;
  const name = match.product?.trim();
  const product = /^(?:这个|该|当前)(?:产品|商品)$/.test(name ?? '') ? undefined : name;
  return { product, from, to };
}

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
      const savedProduct = await latestChatCatalogProduct(pool, sessionId);
      const catalogProduct = savedProduct && { name: savedProduct.name,
        url: packProductLink({ workspaceId: savedProduct.workspace_id, productId: savedProduct.id }) };
      let quantity;
      try { quantity = await readChatQuantity(pool, sessionId); }
      catch (error) { if (!(error instanceof QuantityError)) throw error; }
      if (quantity) {
        const { workspaceName, productName, skuCode } = quantity;
        return Response.json({ workspaceName, productName, skuCode, ...(catalogProduct && { catalogProduct }) }, { headers });
      }
      const product = await boundPackProduct(pool, sessionId);
      if (product || catalogProduct) return Response.json({
        ...(product && { productName: product.name, productUrl: packProductLink(product) }),
        ...(catalogProduct && { catalogProduct }),
      }, { headers });
      return new Response(null, { status: 404, headers });
    } catch {
      return new Response(null, { status: 503, headers });
    }
  };
}

export function registerQuantityChat(ctx, pool, intake) {
  const [readTool, saveTool, findGroupTool, saveGroupTool] = quantityChatTools;
  const turns = new Map();
  const save = createQuantityService(pool);
  const saveGroup = createPackGroupService(pool);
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
      turn.authorizedGroup = turn.humanMessages === 1 ? requestedPackGroup(event.data) : undefined;
      turn.humanText = turn.humanMessages === 1 ? humanText(event.data) : undefined;
      const name = turn.humanMessages === 1 && Number.isSafeInteger(event.seq) && requestedCatalogProduct(event.data);
      turn.catalogCreate = name ? { name, seq: event.seq } : undefined;
      const details = !name && turn.humanMessages === 1 && Number.isSafeInteger(event.seq) && requestedCatalogDetails(event.data);
      turn.catalogDetails = details ? { ...details, seq: event.seq } : undefined;
    } else if (event.type === 'turn/end') {
      turns.delete(session.id);
    }
  });
  ctx.on('session/disposed', session => turns.delete(session.id));
  ctx.effect(() => () => turns.clear());
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'amazon-quantity-chat',
    order: 900,
    text: [
      '用户本轮明确说「增加一个斜坡垫产品」「新建商品：折叠坡道」等指令并给出商品名称时，直接调用 amazon_create_catalog_product，无需确认或转去填写表单。根据工具结果用一句话说明创建成功或已有同名记录，可提醒用户点击输入框上方的「打开产品库商品」。只有提问、假设或名称不清楚时先说明或问名称。也可以用「添加商品」创建未命名商品，或用「上传商品包」预览并导入已校验 v5 ZIP。资料可在原商品稍后补充。',
      '用户明确提供商品资料，例如「补充资料：品牌是 Nova，站点是德国，SKU R-1，规格 20 cm，每包 2 件」，直接调用 amazon_save_catalog_product_details。商品以用户说的「给某商品补充资料」或本聊天最近入库商品为准。只提交本轮原话明确给出的字段，名称、描述、规格和颜色用原话，站点转为 UK/DE/FR/IT/ES，数量用整数。用户明确说「补充资料：SKU R-1」时，可只添加编号。只在工具成功后说明保存了什么，若目标或资料无法核对，按工具提示请用户明确。',
      '用户在普通对话中要求查询某商品包装分组、商品 SKU 或询问两装与四装时，调用 amazon_find_product_pack_groups。用用户原话里的商品名称或简称，沿用本对话商品时省略 product。列出相应数量和 SKU 编码，可让用户点击输入框旁的「打开产品库商品」。',
      '用户提到具体商品但只说“从2改到3”时，先用原话中可唯一匹配的商品名称或简称查询实际包装组，再询问是否指改该组的每包装数量。只查询或讨论时不写入。',
      '用户明确要求把原包装数量组改为新数量，例如「把铝合金门锁的2对装改成3对装」或查询后「将两个装的套装的数量改为从两个改为三个」，先在同一轮查询，再调用 amazon_save_product_pack_group，传入原话指定的 from、to 和匹配分组的 snapshot。保存后报告 SKU、档案版本，并提示核对包装配件，其他组保留原数量。',
      '当当前对话绑定单 SKU，查询用 amazon_read_pack_quantity。明确指定单 SKU 数量时先读后保存并核对收据。批量操作需要普通商品对话。工具报错时如实报告。',
    ].join('\n'),
  }));
  registerCatalogChatTools(ctx, intake, turns);

  ctx.tools.register(defineTool({
    name: findGroupTool,
    description: '在当前工作台查找商品及其包装数量分组，返回每组 SKU 和可点击产品链接。',
    parameters: { product: { type: 'string' } },
    output,
    async execute({ product }, { agent, signal }) {
      const sessionId = agent?.session.id;
      const turn = turns.get(sessionId);
      if (!turn?.humanText) throw new QuantityError('请在对话中说明要查询的商品。');
      signal.throwIfAborted();
      const named = turn.authorizedGroup?.product ?? product;
      const result = await transaction(pool, async db => {
        const bound = await boundPackProduct(db, sessionId);
        const target = named ? await findPackProduct(db, named) : bound;
        if (!target) throw new QuantityError('请先在对话里指明商品，例如「查询铝合金门锁的包装规格」。');
        const explicit = named && turn.humanText.toLowerCase().includes(named.normalize('NFKC').trim().toLowerCase());
        if (explicit && (!bound || bound.productId === target.productId)) await bindSession(db, sessionId, target);
        if (turn.authorizedGroup && !(explicit && turn.authorizedGroup.product) && bound?.productId !== target.productId) {
          throw new QuantityError('请明确指定商品，或先查询该商品的包装分组。');
        }
        signal.throwIfAborted();
        return readPackGroups(db, target);
      });
      turn.packGroups = result;
      const groups = result.groups.map(({ quantity, skus, snapshot }) => ({
        quantity, skuCodes: skus.map(sku => sku.code), snapshot,
      }));
      return JSON.stringify({ name: result.name, groups, productUrl: packProductLink(result) });
    },
  }));

  ctx.tools.register(defineTool({
    name: saveGroupTool,
    description: '按用户本轮明确授权，将同一商品的一组原包装数量原子更新为新数量。',
    parameters: {
      from: { type: 'number', required: true }, to: { type: 'number', required: true },
      snapshot: { type: 'string', required: true },
    },
    output,
    presentCall: () => ({ card: 'generic', title: '保存商品包装分组', kind: 'edit' }),
    async execute({ from, to, snapshot }, { agent, signal }) {
      const sessionId = agent?.session.id;
      const turn = turns.get(sessionId);
      const auth = turn?.authorizedGroup;
      const product = turn?.packGroups;
      if (!auth || auth.from !== from || auth.to !== to || !product ||
          !product.groups.some(group => group.quantity === from && group.snapshot === snapshot)) {
        throw new QuantityError('请明确指定要改的包装组和目标数量，并先在本轮读取该组 SKU。');
      }
      if (auth.product) {
        const named = await findPackProduct(pool, auth.product);
        if (named.productId !== product.productId || named.workspaceId !== product.workspaceId) {
          throw new QuantityError('商品与本轮指令不一致。');
        }
      }
      return JSON.stringify(await saveGroup(sessionId, product, { from, to, snapshot }, signal));
    },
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
