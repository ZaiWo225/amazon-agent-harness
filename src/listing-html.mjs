const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => entities[char]);
const length = value => Array.from(String(value ?? '')).length;
const bytes = value => Buffer.byteLength(String(value ?? ''));

function renderField(label, value, translation, count = value ? length(value) + ' 字符' : '') {
  return `<div class="field"><div class="frow"><span class="flabel">${escape(label)}</span>
${value ? '<button type="button" data-copy>复制</button>' : ''}</div>
<div class="copy-value">${escape(value || '未填写')}</div>
${translation ? `<div class="zh" lang="zh-CN">${escape(translation)}</div>` : ''}
${count ? `<div class="meta">${escape(count)}</div>` : ''}</div>`;
}

function renderCopy(variant, listing, parent = false) {
  const description = String(variant.descriptionHtml ?? '');
  const safeHTML = value => escape(value).replace(/&lt;(\/?)(b|strong|br|p|ul|ol|li|h3|h4)\s*\/?&gt;/gi,
    (_match, closing, tag) => '<' + closing + tag.toLowerCase() + '>');
  const paragraphs = description.split('<br><br>');
  const translatedParagraphs = (variant.descriptionZh ?? '').split('<br><br>');
  const bilingual = paragraphs.map((paragraph, index) => `<div class="desc-pair"><div lang="en-GB">${safeHTML(paragraph)}</div>
<div class="zh" lang="zh-CN">${safeHTML(translatedParagraphs[index])}</div></div>`).join('');
  const descriptionFields = listing.plainText
    ? renderField('Product Description', description, variant.descriptionZh)
    : renderField('HTML 源码', description, listing.writingSkill ? '' : variant.descriptionZh,
      listing.writingSkill ? `含标签 ${length(description)} 字符 · 去标签 ${length(description.replace(/<[^>]*>/g, ''))} 字符` : undefined) +
      '<h4>渲染预览</h4><div class="rendered">' + (listing.writingSkill ? bilingual : safeHTML(description)) + '</div>';
  const bullets = variant.bullets ?? [];
  const allBullets = listing.writingSkill ? renderField('整组五点', bullets.map(bullet => bullet.text).join('\n'), '', '') : '';
  const termsNotes = (variant.termNotes ?? []).map(({ word, zh, supplemental }) =>
    `${escape(word)}（${escape(zh)}${supplemental ? ' · 补充词' : ''}）`).join(' · ');
  return `<div class="card">
<h3>标题与亮点</h3>
${renderField('Item Name', variant.titlePart1, variant.titleZh)}
${renderField('Item Highlights', variant.titlePart2, variant.highlightsZh)}
<h3>五点描述</h3>
${allBullets}
${bullets.map((bullet, index) => renderField('Bullet ' + (index + 1), bullet.text, bullet.translation)).join('')}
<h3>商品描述</h3>
${descriptionFields}
${parent ? '' : '<h3>后台搜索词</h3>' + renderField('Search Terms', variant.searchTerms, '', 'UTF-8 ' + bytes(variant.searchTerms) + ' 字节') +
  (termsNotes ? '<p class="zh">' + termsNotes + '</p>' : '')}
</div>`;
}

/** Create a standalone HTML report from structured Listing fields. */
export function renderListingHTML(listing) {
  const variants = Array.isArray(listing.variants) ? listing.variants : [];
  const site = listing.site || '未指定站点';
  const product = listing.productName || '未命名产品';
  const navigation = [
    ...(listing.parent ? ['<a href="#parent">父体</a>'] : []),
    ...variants.map((variant, index) => `<a href="#sku-${index}">${escape(variant.sku)}</a>`),
  ].join('');
  const parent = listing.parent || listing.parentTitle ?
    `<section id="parent"><h2>父体通用标题与文案</h2>
${listing.parent ? renderCopy(listing.parent, listing, true) : renderField('Item Name', listing.parentTitle)}</section>` : '';
  const sections = variants.map((variant, index) => `<section id="sku-${index}">
<div class="colorhead"><h2>${listing.parent ? '子体 · ' : ''}${escape(variant.sku || '未指定 SKU')}</h2>
<span>${escape([variant.color, variant.size].filter(Boolean).join(' · '))}</span></div>
${renderCopy(variant, listing)}</section>`).join('');
  const checks = (listing.review ?? []).filter(group => group.items.length).map(group =>
    `<h3>${escape(group.label)}</h3><ul>${group.items.map(item => `<li>${escape(item)}</li>`).join('')}</ul>`).join('');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${escape(product)} · ${escape(site)} Listing</title><style>
:root{--brand:#ff9900;--navy:#232f3e;--line:#e5e9f0;--sub:#687280}*{box-sizing:border-box}body{margin:0;background:#f6f8fb;color:#1a1a1a;font:14px/1.7 'Segoe UI','Microsoft YaHei',sans-serif}.wrap{max-width:1100px;margin:auto;padding:26px 20px 65px}.hero{background:linear-gradient(135deg,#232f3e,#1a3a5f);color:white;padding:26px 28px;border-radius:16px}.hero h1{font-size:24px;margin:0 0 8px}.hero p{margin:0;color:#ced9e7}.badges{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px}.badge{border:1px solid #ffffff44;border-radius:20px;padding:3px 12px;font-size:12px}.sec{display:flex;gap:10px;align-items:center;margin:35px 0 16px;font-size:20px}.n{background:var(--brand);color:#fff;border-radius:8px;width:30px;height:30px;display:inline-grid;place-items:center;font-size:15px}.card{background:white;border:1px solid var(--line);border-radius:14px;padding:20px 22px;margin-bottom:18px}.desc,.meta,small{color:var(--sub);font-size:12px}.meta{margin-top:8px}.field{background:#fafaf6;border:1px dashed var(--line);padding:12px 15px;border-radius:10px;margin:12px 0}.frow{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:7px}.flabel{font-size:12px;font-weight:650;color:var(--navy);background:#eef2f9;padding:1px 8px;border-radius:6px}button{background:var(--navy);color:white;border:0;border-radius:7px;padding:5px 13px;font-size:12px;cursor:pointer}button:hover{background:var(--brand);color:#111}.copy-value{white-space:pre-wrap;overflow-wrap:anywhere}.zh{background:#fff8e6;color:#8a6d2b;padding:7px 10px;border-radius:6px;font-size:13px;margin-top:8px}.bullet{border-left:4px solid var(--brand);padding:12px 14px;margin:12px 0;border-radius:7px;background:#fdfefe}h3{font-size:16px;color:var(--navy);margin:24px 0 10px}h4{font-size:14px;margin:17px 0 8px}.note{background:#f4f6fb;padding:12px 15px;white-space:pre-wrap;border:1px solid var(--line);border-radius:8px}.source-wrap{background:#0f172a;color:#d6e4ff;border-radius:10px;padding:14px 18px}.source-wrap pre{font:12px/1.8 Consolas,monospace;margin:0}.rendered{border:1px solid var(--line);border-radius:10px;padding:18px 22px;overflow-wrap:anywhere}.terms{background:#f4fdf7;border:1px solid #cfeedb;border-radius:10px;padding:14px 16px}.terms .copy-value{font-family:Consolas,monospace}.colorhead{display:flex;align-items:center;gap:12px;flex-wrap:wrap;border-bottom:2px solid var(--line);margin:26px 0 14px}.colorhead h2{font-size:18px}table{width:100%;border-collapse:collapse;font-size:13px}td,th{border:1px solid var(--line);padding:9px 11px;text-align:left;overflow-wrap:anywhere}th{background:#f0f4f9}.links{display:flex;gap:8px;flex-wrap:wrap}.links a{color:#35577a;background:#edf1f7;padding:4px 9px;border-radius:5px;text-decoration:none}footer{font-size:12px;color:var(--sub);margin-top:32px}@media(max-width:600px){.wrap{padding:14px 12px}.hero{padding:20px}.hero h1{font-size:20px}.card{padding:16px 14px}}
.desc-pair{display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:10px 0;border-bottom:1px solid var(--line)}.desc-pair .zh{margin:0}@media(max-width:640px){.desc-pair{grid-template-columns:1fr}}</style></head><body><main class="wrap">
<header class="hero"><h1>${escape(product)} — ${escape(site)} Listing</h1><p>${escape(listing.language || '')} · ${variants.length} 个 SKU${listing.demo ? ' · 示例文案' : ''}</p></header>
<h2 class="sec">产品概述与变体结构</h2>
<div class="card">${listing.overview ? `<p>${escape(listing.overview)}</p>` : ''}
<table><thead><tr><th>SKU</th><th>颜色</th><th>尺寸</th></tr></thead><tbody>
${variants.map(v => `<tr><td>${escape(v.sku)}</td><td>${escape(v.color || '—')}</td><td>${escape(v.size || '—')}</td></tr>`).join('')}
</tbody></table></div>
<nav class="links" aria-label="跳转到文案">${navigation}</nav>
${parent}${sections}
${checks ? `<section class="card"><h2>上架前待确认</h2>${checks}</section>` : ''}
<footer>长度统计只展示文本计数，不代表已通过平台合规审核。${escape(listing.note || '')}</footer>
</main><script>
document.addEventListener('click', async function (event) {
  const button = event.target.closest('[data-copy]');
  if (!button) return;
  const field = button.closest('.field').querySelector('.copy-value');
  try {
    await navigator.clipboard.writeText(field.textContent);
    button.textContent = '已复制';
  } catch {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(field);
    selection.removeAllRanges();
    selection.addRange(range);
    button.textContent = document.execCommand('copy') ? '已复制' : '已选中，请按 Ctrl+C';
  }
});
</script></body></html>`;
}
