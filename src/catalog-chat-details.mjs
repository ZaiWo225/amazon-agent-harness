const editRequest = /^(?:(?:请(?:帮我)?|帮我|麻烦你?|我想|我要)\s*)?(?:(?:给|为)\s*(?<target>[^，,。；;\n]{1,180}?)\s*(?:的\s*)?)?(?:补充|补录|录入|保存|更新|添加)\s*(?:一下|下)?\s*(?:(?:产品|商品)\s*)?(?:资料|信息|参数|规格)\s*[:：，,]?\s*/u;
const declaredFacts = /^(?:(?:这款|这个|该|当前|本)(?:商品|产品)?(?:的)?[，,\s]*)?(?:(?:品牌|站点|市场|商品介绍|商品描述|产品描述|描述|SKU(?:编号|编码)?)(?=\s|[:：=]|是|为|改为|改成|更新|设为)|(?:是\s*)?(?:英国|德国|法国|意大利|西班牙)站(?=$|[，,。；;\s]))/iu;
const noWrite = /[?？]|不要|别保存|别写|不入库|暂不|先不|只(?:想|是)?(?:讨论|了解)|举例|例如|假设|如果|候选|参考品牌|待确认|不确定|可能是|写入之前|是否|能不能|怎么|如何|\b(?:do not|don't|without saving)\b/iu;
const skuHeading = /(?:^|[\s，,、；;。:：])SKU\s*(?:(?:编号|编码|代码)\s*)?(?:[:：=是为]\s*)?[「“"]?([A-Z0-9][A-Z0-9._/-]{0,79})/giu;
const markets = {
  UK: ['UK', '英国', '英国站', '英国站点'], DE: ['DE', '德国', '德国站', '德国站点'],
  FR: ['FR', '法国', '法国站', '法国站点'], IT: ['IT', '意大利', '意大利站', '意大利站点'],
  ES: ['ES', '西班牙', '西班牙站', '西班牙站点'],
};
const quantityWords = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const statementStart = '(?:^|[\\s，,、；;。:：])(?:(?:这款|这个|该|当前|本)(?:商品|产品)?(?:的)?\\s*)?';

export function requestedCatalogDetails(message) {
  const [block] = message.content;
  if (message.source.kind !== 'user' || message.content.length !== 1 || block?.type !== 'text') return;
  const raw = block.text.normalize('NFKC').trim();
  if (!raw || raw.length > 8000 || noWrite.test(raw)) return;
  const edit = editRequest.exec(raw);
  const text = edit ? raw.slice(edit[0].length).trim() : raw;
  const target = edit?.groups.target?.trim().replace(/^「(.+)」$|^“(.+)”$|^"(.+)"$/u, '$1$2$3');
  if (!text || /(?:^|[，,；;]\s*)(?:给|为)[^，,；;]+(?:商品|产品)|(?:^|[，,；;]\s*)(?:商品|产品)(?:名称)?\s*[:=]/u.test(text)) return;
  if (!target && !declaredFacts.test(text)) return;
  if (!edit && /^SKU\b/iu.test(text) && !/规格|尺寸|颜色|名称|每包/u.test(text)) return;
  return { text, target: /^(?:这款|这个|该|当前|本)(?:产品|商品)?$/u.test(target ?? '') ? undefined : target };
}

function statedValue(text, label, value, units = '') {
  const literal = RegExp.escape(String(value).normalize('NFKC').trim());
  const regex = new RegExp(`${statementStart}(?:${label})\\s*(?:更新为|改成|改为|设为|是|为|[:=])?\\s*[「“"]?${literal}${units}(?=$|[\\s，,、；;。！!」”"])`, 'iu');
  return regex.test(text);
}

function checkedValue(text, label, value, displayName = label) {
  if (typeof value !== 'string' || !value.trim() || !statedValue(text, label, value)) {
    throw new Error('用户本轮没有明确提供' + displayName + '，无法保存该值。');
  }
  return value.trim();
}

function marketValue(text, code) {
  const found = Object.keys(markets).filter(key => markets[key].some(value => statedValue(text, '站点|市场', value) ||
    (value.endsWith('站') && new RegExp(`${statementStart}(?:是\\s*)?${RegExp.escape(value)}(?=$|[\\s，,、；;。！!」”"])`, 'u').test(text))));
  if (found.length !== 1 || found[0] !== code) throw new Error('用户本轮没有明确提供唯一的站点。');
  return code;
}

function statedQuantity(text, count) {
  if (!Number.isInteger(count) || count < 1 || count > 1000) throw new Error('每包装数量须为 1–1000 的整数。');
  const values = [count];
  if (quantityWords[count]) values.push(quantityWords[count]);
  if (count === 2) values.push('两');
  if (!values.some(value => statedValue(text, '每包装数量|每包数量|每包装包含|每包包含|每包装|每包', value, '\\s*[件个只对套盒]?'))) {
    throw new Error('该 SKU 的每包装数量需要来自用户本轮原话。');
  }
  return count;
}

export function groundedCatalogDetails({ text }, proposed) {
  const fields = {};
  if (proposed.brand !== undefined) fields.brand = checkedValue(text, '品牌', proposed.brand);
  if (proposed.description !== undefined) fields.description = checkedValue(text, '商品描述|产品描述|描述|商品介绍|产品介绍', proposed.description, '商品描述');
  if (proposed.market !== undefined) fields.market = marketValue(text, proposed.market);

  const matching = [...text.matchAll(skuHeading)];
  if (!Array.isArray(proposed.skus ?? []) || proposed.skus?.length > 100) throw new Error('请分批提供 SKU 资料。');
  const skus = (proposed.skus ?? []).map(row => {
    const index = matching.findIndex(match => match[1] === row.code?.normalize('NFKC'));
    if (index < 0) throw new Error('SKU 编号需要来自用户本轮原话。');
    const start = matching[index].index + matching[index][0].length;
    const skuFacts = text.slice(start, matching[index + 1]?.index);
    const saved = { code: row.code };
    if (row.name !== undefined) saved.name = checkedValue(skuFacts, 'SKU名称|SKU 名称|款式名|名称', row.name, 'SKU 名称');
    if (row.size !== undefined) saved.size = checkedValue(skuFacts, '尺寸|规格', row.size, 'SKU 规格');
    if (row.color !== undefined) saved.color = checkedValue(skuFacts, '颜色', row.color);
    if (row.packQuantity !== undefined) saved.packQuantity = statedQuantity(skuFacts, row.packQuantity);
    return saved;
  });
  if (!Object.keys(fields).length && !skus.length) throw new Error('请在聊天中给出要保存的商品资料。');
  return { fields, skus };
}
