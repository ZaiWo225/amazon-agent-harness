// The opaque-origin demo frame talks only to its authenticated native parent.
const listingRequests = new Map();
let listingRequestId = 0;
const listingHashes = new Map();
window.addEventListener('message', event => {
  if (event.source !== parent || event.data?.type !== 'listing-result') return;
  const pending = listingRequests.get(event.data.requestId);
  if (!pending) return;
  listingRequests.delete(event.data.requestId);
  clearTimeout(pending.timer);
  if (event.data.error) pending.reject(new Error(event.data.error));
  else pending.resolve(event.data.result);
});
function listingRequest(body) {
  return new Promise((resolve, reject) => {
    const requestId = ++listingRequestId;
    const timer = setTimeout(() => {
      listingRequests.delete(requestId);
      reject(new Error('服务器未响应，请检查服务后重试'));
    }, 15000);
    listingRequests.set(requestId, { resolve, reject, timer });
    parent.postMessage({ type: 'listing-request', requestId, body }, '*');
  });
}
function listingDocument() {
  const form = document.querySelector('#listing-form');
  if (!form.reportValidity()) throw new Error('请先填写完整文案');
  const values = new FormData(form);
  const record = listings.find(item => item.id === listingId);
  return {
    demo: true, productName: product.name, site: listingId.toUpperCase(), language: record.language,
    overview: product.description, parentTitle: '',
    variants: [{ sku: skus[0][0], color: skus[0][1], size: skus[0][2],
      titlePart1: values.get('headline'), titlePart2: '',
      bullets: record.bullets.map((_, i) => ({ text: values.get('bullet' + i) })),
      descriptionHtml: values.get('description'), searchTerms: values.get('terms') }],
  };
}
function showSavedListing(result, id, previous) {
  const old = document.querySelector('#html-preview');
  if (old) old.remove();
  const entry = result.entry;
  if (!entry) return toast(previous ? '暂无上一版 HTML' : '尚未保存 HTML，请先点击“保存 HTML”');
  const dialog = document.createElement('dialog');
  dialog.id = 'html-preview';
  dialog.style.cssText = 'width:min(1120px,95vw);height:90vh;border:1px solid #ddd;border-radius:12px;padding:16px';
  const bar = document.createElement('div');
  bar.style.cssText = 'display:flex;align-items:center;gap:16px;margin-bottom:12px';
  const label = document.createElement('strong');
  label.textContent = `${previous ? '上一版' : '当前版'} HTML · ${new Date(entry.savedAt).toLocaleString()}`;
  const download = document.createElement('a');
  download.href = '#';
  download.onclick = async event => {
    event.preventDefault();
    try { await listingRequest({ action: 'download', id, previous, hash: entry.hash }); }
    catch (error) { toast(error.message); }
  };
  download.textContent = '下载 HTML';
  const close = document.createElement('button');
  close.textContent = '关闭预览';
  close.onclick = () => dialog.close();
  bar.append(label, download, close);
  const frame = document.createElement('iframe');
  frame.title = '已保存 Listing HTML';
  frame.sandbox = '';
  frame.srcdoc = entry.html;
  frame.style.cssText = 'width:100%;height:calc(100% - 55px);border:0';
  dialog.append(bar, frame);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-html-action]');
  if (!button) return;
  const id = listingId;
  button.disabled = true;
  try {
    const action = button.dataset.htmlAction;
    if (action === 'save') {
      // Do not fetch a fresh revision here: an editor must preserve its original snapshot.
      if (!listingHashes.has(id)) throw new Error('正在读取保存状态，请稍后重试');
      const result = await listingRequest({ action: 'save', id, document: listingDocument(), expectedHash: listingHashes.get(id) });
      listingHashes.set(id, result.currentHash);
      toast('完整 HTML 已保存到项目 data/listings；保留当前版和上一版');
      showSavedListing(result, id, false);
    } else {
      const result = await listingRequest({ action: 'read', id, previous: action === 'previous' });
      showSavedListing(result, id, action === 'previous');
    }
  } catch (error) { toast(error.message); }
  finally { button.disabled = false; }
});
// Read the revision when opening an editor; persistence is independent of demo draft state.
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-listing]');
  if (!button) return;
  const id = button.dataset.listing;
  listingHashes.delete(id);
  try {
    const result = await listingRequest({ action: 'read', id });
    listingHashes.set(id, result.currentHash);
    if (listingId !== id || view !== 'listing-detail' || !result.entry) return;
    const saved = result.entry.document.variants[0];
    const form = document.querySelector('#listing-form');
    // Never replace edits typed while the read was in flight.
    if (form.dataset.dirty === 'true') return;
    form.elements.headline.value = saved.titlePart1;
    saved.bullets.forEach((bullet, i) => { form.elements['bullet' + i].value = bullet.text; });
    form.elements.description.value = saved.descriptionHtml;
    form.elements.terms.value = saved.searchTerms;
  } catch (error) { toast(error.message); }
});
document.addEventListener('input', event => {
  const form = event.target.closest('#listing-form');
  if (form) form.dataset.dirty = 'true';
});
