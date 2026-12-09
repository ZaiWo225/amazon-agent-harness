import { createHash } from 'node:crypto';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { groundedCatalogDetails } from './catalog-chat-details.mjs';

export const catalogChatTool = 'amazon_create_catalog_product';
export const catalogChatDetailsTool = 'amazon_save_catalog_product_details';

const command = /^(?:(?:请(?:帮我)?|帮我|麻烦(?:你)?|我想(?:请你)?|我要|给我)\s*)?(?:新建|新增|创建|添加|增加|建立|录入)\s*(?<target>.+)$/u;
const classifier = /^(?:一个|一件|一款|个|件|款)\s*/u;
const labeledName = /^(?:新?(?:产品|商品)\s*[:：]|(?:新?(?:产品|商品)\s*)?(?:名为|叫做|叫|名称(?:是|为)))\s*/u;
const quotedName = /^(?:「([^」]+)」|“([^”]+)”|"([^"]+)")(?:\s*(?:的\s*)?(?:产品|商品))?$/u;
const catalogDestination = /\s*(?:到|进|至)\s*(?:商品库|产品库)$/u;

export function requestedCatalogProduct(message) {
  const [block] = message.content;
  if (message.source.kind !== 'user' || message.content.length !== 1 || block?.type !== 'text') return;
  const text = block.text.trim();
  if (/[\r\n，,；;?？]|的话|怎么|如何|能否|能不能|是否|好不好|行不行|不要|不用|并且|以及|或者|然后|顺便|告诉我|再(?:建|加|创建|新增)|(?:产品|商品)\s*[和与及]/u.test(text)) return;
  const match = command.exec(text.replace(/[。！!]+$/u, ''))?.groups;
  if (!match) return;
  const inCatalog = catalogDestination.test(match.target);
  const target = match.target.replace(classifier, '').replace(/(?:\s*(?:到|进|至)\s*(?:商品库|产品库|数据库)|\s*入库)$/u, '').trim();
  if (!inCatalog && !/(?:产品|商品)$/u.test(target) && !/^(?:新?)(?:产品|商品)/u.test(target)) return;
  const named = labeledName.test(target);
  const label = target.replace(labeledName, '');
  const quoted = quotedName.exec(label);
  if (!named && !quoted && !inCatalog && !/(?:产品|商品)$/u.test(label)) return;
  const unquoted = named ? label.replace(/的(?:产品|商品)$/u, '') : label.replace(/(?:产品|商品)$/u, '');
  const name = (quoted ? quoted.slice(1).find(part => part !== undefined) : unquoted).trim();
  if (!name || name.length > 180 || !name.isWellFormed() ||
      /[\x00-\x1f\x7f，,。！!：:「」“”"《》]/u.test(name) ||
      /^(?:(?:这|那|该|当前|此|某|某某|新的?|一个|未命名|空白)?(?:产品|商品)?|SKU)$/iu.test(name) ||
      /^(?:[0-9０-９两二三四五六七八九十多几]+\s*[个款件]|产品的|商品的|SKU\b|ASIN\b)/iu.test(name) ||
      /(?:吗|可以)$/u.test(name) || (!quoted && /或|(?:和|与)\s*(?:一个|一款|一件)/u.test(name))) return;
  return name;
}

function operationId(tool, sessionId, messageSeq) {
  const digest = createHash('sha256').update(JSON.stringify([tool, sessionId, messageSeq])).digest('hex');
  return digest.slice(0, 32).replace(/^(........)(....)(....)(....)(............)$/u, '$1-$2-$3-$4-$5');
}

export function registerCatalogChatTools(ctx, intake, turns) {
  const output = { schema: { type: 'string' }, render: (_args, text) => [{ type: 'text', text }] };
  ctx.tools.register(defineTool({
    name: catalogChatTool,
    description: '按本轮用户明确指定的名称创建一条空白商品。工具从用户原话读取名称，无需传参。提问、假设或名称不明确时没有创建授权。',
    parameters: {},
    output,
    presentCall: () => ({ card: 'generic', title: '创建空白商品', kind: 'edit' }),
    presentResult(_args, result) {
      const [receipt] = result.content;
      if (!result.isError && receipt?.type === 'text') {
        const { created, name } = JSON.parse(receipt.text);
        return { card: 'generic', title: (created ? '已创建空白商品 ' : '已找到同名商品 ') + name };
      }
    },
    async execute(_args, { agent, signal }) {
      const sessionId = agent?.session.id;
      const authorized = turns.get(sessionId)?.catalogCreate;
      if (!authorized) throw new Error('本轮没有明确的创建指令和商品名称。请说「增加一个斜坡垫产品」。');
      const { products: [product], created } = await intake.createFromChat(sessionId, authorized.name,
        operationId(catalogChatTool, sessionId, authorized.seq), signal);
      return JSON.stringify({ name: product.name, created });
    },
  }));
  ctx.tools.register(defineTool({
    name: catalogChatDetailsTool,
    description: '保存本轮用户明示的商品资料。商品以用户原话点名或该聊天最近入库的商品为准。只传资料中有的字段。多个 SKU 各自填写。',
    parameters: {
      brand: { type: 'string', description: '用户说出的品牌原文' },
      market: { type: 'string', enum: ['UK', 'DE', 'FR', 'IT', 'ES'], description: '用户明确指定的站点' },
      description: { type: 'string', description: '用户给出的完整描述原文' },
      skus: { type: 'array', items: { type: 'object', additionalProperties: false, properties: {
        code: { type: 'string', required: true }, name: { type: 'string' }, size: { type: 'string' },
        color: { type: 'string' }, packQuantity: { type: 'integer', description: '该 SKU 明确给出的每包装数量' },
      } } },
    },
    output,
    presentCall: () => ({ card: 'generic', title: '保存商品资料', kind: 'edit' }),
    async execute(args, { agent, signal }) {
      const sessionId = agent?.session.id;
      const authorized = turns.get(sessionId)?.catalogDetails;
      if (!authorized) throw new Error('本轮没有明确提供要入库的商品资料。');
      const details = groundedCatalogDetails(authorized, args);
      const { products: [product], changed } = await intake.updateFromChat(sessionId, authorized.target, details,
        operationId(catalogChatDetailsTool, sessionId, authorized.seq), signal);
      return JSON.stringify({ name: product.name, changed, ...details });
    },
  }));
}
