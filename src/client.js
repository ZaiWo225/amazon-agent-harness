// Native Harness client module. Dependencies are supplied by its module table.
window.__ModuleLoader__.load({
  id: 'amazon-agent-harness-p0',
  factory(require) {
    const React = require('react');
    const { createPortal } = require('react-dom');
    const h = React.createElement;
    const panelId = 'amazon-data';
    function Mark({ size = 24 }) {
      return h('span', { style: { color: 'light-dark(#526a59,#a7b8a7)', fontSize: size, fontWeight: 650, letterSpacing: '-2px' } }, 'a/');
    }
    function Brand() {
      return h('span', { style: { fontSize: 15, fontWeight: 600, color: 'inherit', whiteSpace: 'nowrap' } }, 'Amazon 运营 Agent');
    }
    function DataIcon() {
      return h('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6,
        'aria-hidden': true, 'data-amazon-catalog-icon': '' },
        h('path', { d: 'M4 5h16v14H4z M4 10h16 M10 10v9' }));
    }
    function installConversationEntry(layout) {
      const info = layout?.panelInfo;
      if (!info) return;
      const entry = document.createElement('button');
      entry.type = 'button';
      entry.title = '对话';
      entry.dataset.amazonConversationEntry = '';
      entry.setAttribute('aria-label', '对话');
      const glyph = document.createElement('span');
      glyph.textContent = '▢';
      glyph.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.textContent = '对话';
      entry.append(glyph, label);
      entry.onclick = () => layout.selectPanel(null);
      function place() {
        const data = document.querySelector('[data-slot="sidebar"] [data-amazon-catalog-icon]')?.closest('button');
        if (!data) return;
        const active = info.getSnapshot().activePanelId === null;
        const classes = [...data.classList].filter(name => active || !name.endsWith('_panelActive')).join(' ');
        if (entry.className !== classes) entry.className = classes;
        // Reuse the native row's sizing and expanded/collapsed label presentation.
        glyph.className = data.firstElementChild?.className ?? '';
        label.className = data.children[1]?.className ?? '';
        label.hidden = data.children.length < 2;
        if (entry.nextElementSibling !== data) data.before(entry);
        if (active) entry.setAttribute('aria-current', 'page');
        else entry.removeAttribute('aria-current');
      }
      const observer = new MutationObserver(place);
      observer.observe(document.body, { childList: true, subtree: true });
      const unsubscribe = info.subscribe(place);
      place();
      return () => { observer.disconnect(); unsubscribe(); entry.remove(); };
    }
    const catalogPath = '/api/commerce/migrated-products';
    const archivePath = '/api/commerce/migrated-product-archive';
    function productFromQuery(query) {
      const params = new URLSearchParams(query);
      const workspace_id = params.get('amazonWorkspace');
      const id = params.get('amazonProduct');
      if (workspace_id && id && workspace_id.length <= 200 && id.length <= 200) return { workspace_id, id };
      return null;
    }
    const actionCss = `
      .amazon-action {
        display: inline-flex; align-items: center; justify-content: center; gap: 7px;
        min-height: 34px; padding: 6px 12px; border-radius: 7px; border: 1px solid #c9d7ce;
        color: #255345; background: #f7faf7; font: inherit; font-size: 13px; cursor: pointer;
        transition: background-color 120ms ease, box-shadow 120ms ease, transform 120ms ease;
      }
      .amazon-action:hover:not(:disabled) { background: #e6f0e9; border-color: #719683; }
      .amazon-action:focus-visible { outline: 2px solid #347763; outline-offset: 3px; }
      .amazon-action:active:not(:disabled) {
        transform: translateY(2px); background: #cadfd1; box-shadow: inset 0 2px 3px #20463730;
      }
      .amazon-action[aria-expanded="true"], .amazon-action[aria-pressed="true"], .amazon-action--primary {
        color: #fff; background: #526a59; border-color: #526a59;
      }
      .amazon-action[aria-expanded="true"]:hover, .amazon-action--primary:hover:not(:disabled) {
        background: #425948; color: #fff;
      }
      .amazon-action[aria-expanded="true"]:active, .amazon-action--primary:active:not(:disabled) {
        background: #344938; color: #fff;
      }
      .amazon-action:disabled { opacity: .58; cursor: default; }
      .amazon-action[aria-busy="true"] { opacity: 1; cursor: progress; }
      .amazon-action[aria-busy="true"]::before {
        content: ''; width: 12px; height: 12px; border: 2px solid currentColor;
        border-right-color: transparent; border-radius: 50%; animation: amazon-action-spin .7s linear infinite;
      }
      @keyframes amazon-action-spin { to { transform: rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) {
        .amazon-action, .amazon-action[aria-busy="true"]::before { transition: none; animation: none; }
        .amazon-action:active:not(:disabled) { transform: none; }
      }
    `;
    const workflowScope = (product, country, sku) => ({
      workspace: product.workspace_id, product: product.id, country, ...(sku && { sku: sku.id }),
    });
    const productListingsPath = scope => '/api/commerce/product-listings?' + new URLSearchParams(scope);
    const cellStyle = { padding: '10px 12px', borderBottom: '1px solid #e6e9e6', textAlign: 'left', overflowWrap: 'anywhere' };
    function QuantityScope({ sessionId, onOpenProduct, sessionList }) {
      const [scope, setScope] = React.useState(null);
      const sessions = React.useSyncExternalStore(sessionList.subscribe, sessionList.getSnapshot);
      const session = sessions.byId[sessionId];
      const updatedAt = session?.running ? null : session?.updatedAt;
      React.useEffect(() => {
        if (!sessionId) return;
        const controller = new AbortController();
        const query = new URLSearchParams({ session: sessionId });
        let retry;
        async function refresh() {
          try {
            const response = await fetch('/api/commerce/quantity-scope?' + query, { signal: controller.signal });
            if (controller.signal.aborted) return;
            if (response.ok) {
              const value = await response.json();
              if (!controller.signal.aborted) setScope({ sessionId, ...value });
            } else if (response.status === 404) {
              setScope(null);
              retry = setTimeout(refresh, 2000);
            }
          } catch {
            if (!controller.signal.aborted) setScope(null);
          }
        }
        refresh();
        return () => { controller.abort(); clearTimeout(retry); };
      }, [sessionId, updatedAt]);
      if (!scope || scope.sessionId !== sessionId) return null;
      function productLink(name, url, label) {
        if (!url?.startsWith('/?amazonWorkspace=')) return null;
        return h('a', { className: 'amazon-product-context-link', href: url, 'aria-label': '打开产品库商品',
          'aria-description': label + '，' + name, title: '打开产品库商品 · ' + name,
          onClick: event => {
            event.preventDefault();
            onOpenProduct(url);
          } },
          h(DataIcon), h('span', { className: 'amazon-product-context-action' }, '产品库'),
          h('span', { className: 'amazon-product-context-name' }, name),
          h('svg', { viewBox: '0 0 16 16', width: 12, height: 12, fill: 'none', stroke: 'currentColor',
            strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
          h('path', { d: 'm6 4 4 4-4 4' })));
      }
      const intake = productLink(scope.catalogProduct?.name, scope.catalogProduct?.url, '对话入库商品');
      const current = scope.productUrl !== scope.catalogProduct?.url && productLink(scope.productName, scope.productUrl, '当前对话商品');
      const skuLabel = scope.skuCode && [scope.workspaceName, scope.productName, `SKU ${scope.skuCode}`].join(' / ');
      if (!intake && !current && !skuLabel) return null;
      return h('div', { className: 'amazon-product-context' }, intake, current,
        skuLabel && h('p', { className: 'amazon-product-context-sku', role: 'status', 'aria-label': '当前对话 SKU',
          title: skuLabel }, skuLabel));
    }
    function catalogTable(columns, rows, key) {
      const headers = columns.map(([label]) => h('th', { key: label, scope: 'col', style: cellStyle }, label));
      const body = rows.map(row => {
        const cells = columns.map(([label, render]) => h('td', { key: label, style: cellStyle }, render(row)));
        return h('tr', { key: row[key] }, cells);
      });
      return h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 13 } },
        h('thead', null, h('tr', null, headers)), h('tbody', null, body));
    }
    function ArchiveSnapshot({ version }) {
      if (version.content === null) return h('p', null, '该版原文超过在线查看上限。');
      let snapshot;
      try { snapshot = JSON.parse(version.content); }
      catch { return h('p', { role: 'alert' }, '档案原文无法读取。'); }
      const text = value => typeof value === 'string' || typeof value === 'number' ? String(value) : '—';
      const skus = Array.isArray(snapshot.skus)
        ? snapshot.skus.filter(row => row && typeof row === 'object').map((row, index) => ({ ...row, rowKey: index }))
        : [];
      const sources = Array.isArray(snapshot.source_manifest) ? snapshot.source_manifest : [];
      return h(React.Fragment, null,
        h('p', null, `保存时间 ${text(version.created_at)}`),
        skus.length ? catalogTable([
          ['SKU 编码', row => text(row.code ?? row.id)], ['名称', row => text(row.name)],
          ['档案中的每包装数量', row => text(row.pack_quantity)], ['规格', row => text(row.size)],
        ], skus, 'rowKey') : h('p', null, '此版未记录 SKU。'),
        h('details', { style: { marginTop: 12 } },
          h('summary', null, `档案原文 · ${sources.length} 条来源记录`),
          h('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, version.content)));
    }
    function ArchivePanel({ product }) {
      const [versions, setVersions] = React.useState(null);
      const [error, setError] = React.useState('');
      const [index, setIndex] = React.useState(0);
      React.useEffect(() => {
        const controller = new AbortController();
        const query = new URLSearchParams({ workspace: product.workspace_id, product: product.id });
        fetch(archivePath + '?' + query, { signal: controller.signal })
          .then(async response => {
            const value = await response.json();
            if (controller.signal.aborted) return;
            if (response.ok) setVersions(value.versions);
            else setError(value.error ?? '暂时无法读取档案。');
          })
          .catch(() => {
            if (!controller.signal.aborted) setError('暂时无法读取档案，请关闭后重新查看。');
          });
        return () => controller.abort();
      }, [product.workspace_id, product.id]);
      if (error) return h('p', { role: 'alert' }, error);
      if (!versions) return h('p', { role: 'status' }, '正在读取产品档案…');
      if (!versions.length) return h('p', { role: 'status' }, '还没有保存的产品档案。');
      return h('section', { 'aria-label': '产品档案内容', style: { maxWidth: 1100 } },
        h('div', { role: 'group', 'aria-label': '档案版本', style: { display: 'flex', gap: 8, marginTop: 12 } },
          versions.map((version, position) => h('button', {
            key: version.version, type: 'button', 'aria-pressed': position === index,
            className: 'amazon-action',
            onClick: () => setIndex(position),
          }, `${position === 0 ? '当前版' : '上一版'} v${version.version}`))),
        h(ArchiveSnapshot, { key: versions[index].version, version: versions[index] }));
    }
    function OperationGuide({ workflow }) {
      const [guide, setGuide] = React.useState(null);
      const [unavailable, setUnavailable] = React.useState(false);
      React.useEffect(() => {
        const controller = new AbortController();
        commerceRequest('/api/commerce/operation-guides', null, controller.signal).then(guides => {
          if (!controller.signal.aborted) setGuide(guides[workflow]);
        }).catch(() => { if (!controller.signal.aborted) setUnavailable(true); });
        return () => controller.abort();
      }, [workflow]);
      if (!guide) return unavailable ? h('p', null, '操作规则版本暂不可读。') : null;
      return h('details', null, h('summary', null, '操作指南 · 规则版本 ' + guide.release),
        h('p', null, guide.guide), h('ul', null, guide.documents.map(document =>
          h('li', { key: document.id },
            h('a', { href: '/api/commerce/operation-guides?' + new URLSearchParams({ workflow, document: document.id }),
              target: '_blank', rel: 'noopener noreferrer' }, document.source),
            ' · SHA-256 ' + document.sha256))));
    }
    const recordedRules = value => value?.ruleSet && h('p', null, '本记录规则版本 ' + value.ruleSet.release);
    const keywordCategories = { unclassified: '未分类', core: '核心词', 'long-tail': '长尾词', competitor: '竞品词', negative: '否定词' };
    function KeywordLibrary({ product, country, skus, onChange }) {
      const [library, setLibrary] = React.useState(null);
      const [file, setFile] = React.useState(null);
      const [filter, setFilter] = React.useState('');
      const [limit, setLimit] = React.useState(50);
      const [busy, setBusy] = React.useState(false);
      const [message, setMessage] = React.useState('');
      const [sku, setSku] = React.useState(skus[0]?.id ?? '');
      const retry = React.useRef(null);
      const lifetime = React.useRef(null);
      const endpoint = '/api/commerce/keywords?' + new URLSearchParams({ workspace: product.workspace_id, product: product.id, country });
      async function request(options) {
        const response = await fetch(endpoint, options);
        const value = await response.json();
        if (!response.ok) throw new Error(value.error ?? '关键词请求失败。');
        return value;
      }
      React.useEffect(() => {
        const controller = new AbortController();
        lifetime.current = controller.signal;
        request({ signal: controller.signal }).then(value => {
          if (!controller.signal.aborted) setLibrary(value);
        }).catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
        return () => controller.abort();
      }, [endpoint]);
      async function save(edit) {
        const signal = lifetime.current;
        const data = { ...edit, revision: library.revision };
        const fingerprint = JSON.stringify(data);
        if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, id: crypto.randomUUID() };
        setBusy(true);
        setMessage('');
        try {
          const result = await request({ signal, method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ...data, operationId: retry.current.id }) });
          const next = await request({ signal });
          if (signal.aborted) return;
          setLibrary(next);
          onChange();
          retry.current = null;
          setMessage(edit.action === 'skill-classify' ? `已按规则 ${result.ruleSet.release} 处理 ${result.processed} 条词。` :
            edit.action === 'import' ? `新增 ${result.added} 条，跳过重复 ${result.duplicates} 条。` : '分类已保存。');
        } catch (error) {
          if (!signal.aborted) setMessage(error.message);
        } finally {
          if (!signal.aborted) setBusy(false);
        }
      }
      const entries = library?.entries.filter(entry => !filter || entry.category === filter) ?? [];
      async function importFile(event) {
        event.preventDefault();
        if (!file || busy) return;
        setBusy(true);
        try {
          if (!/\.md$/iu.test(file.name) || file.size > 240000) throw new Error('请选择 UTF-8 编码的 .md 关键词文件。');
          const content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
          if (!lifetime.current.aborted) await save({ action: 'import', format: 'markdown', source: file.name, text: content });
        } catch (error) {
          if (!lifetime.current.aborted) setMessage(error instanceof TypeError ? '关键词文件须使用 UTF-8 编码。' : error.message);
        } finally {
          if (!lifetime.current.aborted) setBusy(false);
        }
      }
      return h('section', { 'aria-label': '站点关键词库' },
        h(OperationGuide, { workflow: 'keywords' }),
        h('p', { role: 'status' }, message || (library ? `共 ${library.entries.length} 条关键词` : '正在读取关键词…')),
        library && h(React.Fragment, null,
          h('form', { onSubmit: importFile, className: 'amazon-flow-file' },
            h('label', null, '关键词库文件（.md）', h('input', { type: 'file', accept: '.md', required: true,
              disabled: busy, onChange: e => setFile(e.target.files[0] ?? null) })),
            h('button', { type: 'submit', disabled: busy || !file, className: 'amazon-action amazon-action--primary' }, '导入关键词')),
          h('label', null, '分类依据 SKU ', h('select', { value: sku, disabled: busy, onChange: e => setSku(e.target.value) },
            skus.map(row => h('option', { value: row.id, key: row.id }, row.code)))),
          h('button', { type: 'button', className: 'amazon-action',
            disabled: busy || !sku || !library.entries.some(entry => entry.category === 'unclassified' && !entry.classification),
            onClick: () => save({ action: 'skill-classify', sku }) }, '按 Skill 分类未处理词'),
          h('label', null, '筛选分类 ', h('select', { value: filter, onChange: e => { setFilter(e.target.value); setLimit(50); } },
            h('option', { value: '' }, '全部'), Object.entries(keywordCategories).map(([key, label]) => h('option', { key, value: key }, label)))),
          catalogTable([['关键词', row => row.term], ['来源', row => row.source.label + ' · 第 ' + row.source.line + ' 行'],
            ['分类', row => h('select', { value: row.category, disabled: busy, 'aria-label': '分类 ' + row.term,
              onChange: e => save({ action: 'classify', key: row.key, category: e.target.value }) },
            Object.entries(keywordCategories).map(([key, label]) => h('option', { key, value: key }, label)))],
            ['分类说明', row => row.classification ? [row.classification.reason, row.classification.negativeMatch === 'phrase' ?
              '词组否定' : row.classification.negativeMatch === 'exact' ? '精准否定' : '', row.classification.ruleSet.release]
              .filter(Boolean).join(' · ') : '—']], entries.slice(0, limit), 'key'),
          limit < entries.length && h('button', { type: 'button', className: 'amazon-action', onClick: () => setLimit(limit + 50) }, '查看更多')));
    }
    function AttachmentDownload({ product, asset }) {
      const [busy, setBusy] = React.useState(false);
      const [message, setMessage] = React.useState('');
      async function download() {
        setBusy(true);
        setMessage('');
        try {
          const query = new URLSearchParams({ workspace: product.workspace_id, product: product.id, asset: asset.id });
          const response = await fetch('/api/commerce/migrated-attachment?' + query);
          if (!response.ok) {
            const details = await response.json().catch(() => ({}));
            setMessage(details.error ?? '暂时无法下载附件。');
            return;
          }
          const name = response.headers.get('content-disposition')?.split("filename*=UTF-8''")[1];
          if (!name) throw new Error('Missing attachment filename');
          const filename = decodeURIComponent(name);
          const url = URL.createObjectURL(await response.blob());
          const link = document.createElement('a');
          link.href = url;
          link.download = filename;
          document.body.append(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 30000);
        } catch {
          setMessage('暂时无法下载附件。');
        } finally {
          setBusy(false);
        }
      }
      return h(React.Fragment, null,
        h('button', { type: 'button', disabled: busy, className: 'amazon-action', onClick: download,
          'aria-label': '下载原件 ' + asset.filename }, busy ? '正在核对…' : '下载原件'),
        message && h('p', { role: 'alert' }, message));
    }
    function QuantityCommand({ product, sku }) {
      const [quantity, setQuantity] = React.useState(sku.pack_quantity ?? '');
      const [copied, setCopied] = React.useState(false);
      const valid = /^[1-9][0-9]{0,3}$/.test(quantity) && Number(quantity) <= 1000;
      const command = valid
        ? ['/pack-quantity', product.workspace_id, product.id, sku.id, sku.revision, quantity].join(' ')
        : '';
      return h('div', { style: { padding: '12px 0', display: 'grid', gap: 8 } },
        h('label', null, `${sku.code} 的新数量（每包装） `,
          h('input', { type: 'number', min: 1, max: 1000, step: 1, value: quantity,
            onChange: event => { setQuantity(event.target.value); setCopied(false); } })),
        command && h('input', { 'aria-label': '包装数量聊天命令', readOnly: true, value: command,
          onFocus: event => event.target.select(), style: { width: '100%' } }),
        command && h('button', { type: 'button', className: 'amazon-action', onClick: async () => {
          try { await navigator.clipboard.writeText(command); setCopied(true); }
          catch { setCopied(false); }
        } }, copied ? '已复制' : '复制聊天命令'),
        h('small', null, '把命令粘贴到聊天并发送。每个对话对应一个产品。'));
    }
    async function commerceRequest(path, body, signal) {
      const response = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body), signal } : { signal });
      if (response.ok) return response.json();
      const error = await response.json().catch(() => null);
      throw new Error(error?.error || '无法读取商品资料，请刷新登录后重试。');
    }

    function ListingEditor({ product, skus, country, allowed, onChange, initialVersion, onVersions, onView }) {
      const scope = workflowScope(product, country);
      const family = skus.length > 1;
      const query = '?' + new URLSearchParams(scope);
      const path = productListingsPath(scope);
      const [versions, setVersions] = React.useState(null);
      const [context, setContext] = React.useState(null);
      const [entry, setEntry] = React.useState(null);
      const [variant, setVariant] = React.useState(null);
      const [earlier, setEarlier] = React.useState(false);
      const [unbranded, setUnbranded] = React.useState(false);
      const [html, setHtml] = React.useState('');
      const [busy, setBusy] = React.useState(true);
      const [generating, setGenerating] = React.useState(false);
      const [message, setMessage] = React.useState('');
      const [error, setError] = React.useState('');
      const lifetime = React.useRef(null);
      const lastSave = React.useRef(null);

      function select(value, previous = false) {
        setEntry(value);
        setVariant(value?.document.variants[0] ?? null);
        setEarlier(previous);
        const viewedVersion = previous ? 'previous' : value?.version ? 'current' : 'candidate';
        onView(value ? viewedVersion : null);
        setHtml('');
      }
      React.useEffect(() => {
        const controller = new AbortController();
        lifetime.current = controller.signal;
        Promise.allSettled([commerceRequest(path, null, controller.signal),
          commerceRequest('/api/commerce/listing-context' + query, null, controller.signal)]).then(([stored, facts]) => {
          if (controller.signal.aborted) return;
          if (stored.status === 'fulfilled') {
            const state = stored.value;
            setVersions(state);
            onVersions({ data: state });
            const requested = state[initialVersion];
            select(requested ?? state.candidate ?? state.current, initialVersion === 'previous' && !!requested);
          } else {
            setError(stored.reason.message);
            onVersions({ error: stored.reason.message });
            return;
          }
          if (facts.status === 'fulfilled') setContext(facts.value);
          else setError(facts.reason.message);
        }).finally(() => {
          if (!controller.signal.aborted) setBusy(false);
        });
        return () => controller.abort();
      }, [path, initialVersion]);

      async function perform(action) {
        const signal = lifetime.current;
        setBusy(true);
        setError('');
        setMessage('');
        try {
          if (action === 'generate') {
            setGenerating(true);
            const draft = await commerceRequest('/api/commerce/listing-generate', { ...scope, unbranded }, signal);
            if (signal.aborted) return;
            const next = { ...versions, candidate: draft };
            setVersions(next);
            onVersions({ data: next });
            onChange();
            select(draft);
            setMessage(family ? '已生成父体与各子体的待审草稿。' : '已生成待审草稿。');
            const result = await commerceRequest(path, { action: 'preview', generationId: draft.generationId,
              variant: draft.document.variants[0] }, signal);
            if (!signal.aborted) setHtml(result.html);
          } else {
            const payload = { action: action === 'download' ? 'preview' : action, generationId: entry.generationId, variant };
            if (action === 'save') {
              payload.expectedVersion = versions.current?.version ?? null;
              const key = JSON.stringify(payload);
              if (lastSave.current?.key !== key) lastSave.current = { key, id: crypto.randomUUID() };
              payload.saveId = lastSave.current.id;
            }
            const result = await commerceRequest(path, payload, signal);
            if (signal.aborted) return;
            if (action === 'preview') {
              setHtml(result.html);
            } else if (action === 'download') {
              const url = URL.createObjectURL(new Blob([result.html], { type: 'text/html;charset=utf-8' }));
              const link = document.createElement('a');
              link.href = url;
              link.download = `Listing-${entry.document.parent ? 'Family' : variant.sku}-${country}.html`;
              link.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            } else {
              const previous = result.version === versions.current?.version ? versions.previous : versions.current;
              const candidate = versions.candidate?.generationId === result.generationId ? null : versions.candidate;
              const next = { current: result, previous, candidate };
              setVersions(next);
              onVersions({ data: next });
              select(result);
              setMessage('Listing 已保存。');
              onChange();
            }
          }
        } catch (failure) {
          if (!signal.aborted) setError(failure.message);
        } finally {
          if (!signal.aborted) {
            setBusy(false);
            setGenerating(false);
          }
        }
      }
      function update(key, value) {
        setVariant({ ...variant, [key]: value });
        setHtml('');
        setMessage('');
      }
      function field(label, value, onChange, rows = 2) {
        return h('label', { key: label, style: { display: 'grid', gap: 4 } }, label,
          h('textarea', { value, rows, readOnly: earlier, disabled: busy,
            onChange: event => onChange(event.target.value),
            style: { width: '100%', boxSizing: 'border-box', border: '1px solid #d2ddd4', borderRadius: 6, padding: 8 } }));
      }
      const action = (label, onClick, disabled = false) => h('button',
        { type: 'button', className: 'amazon-action', onClick, disabled: busy || disabled }, label);
      const missingBrand = context?.pending.some(issue => issue.kind === 'brand');
      const evidence = entry?.evidence;
      const referenceFieldNames = { title: '主标题', highlights: '亮点段', description: '商品描述' };
      return h('div', { style: { maxWidth: 760, display: 'grid', gap: 12 } },
        !earlier && missingBrand && h('label', null, h('input', { type: 'checkbox', checked: unbranded, disabled: busy,
          onChange: event => setUnbranded(event.target.checked) }), '已确认无品牌，允许按无品牌写作'),
        family && h('p', { style: { margin: 0 } }, '这套文案包含父体及 ' + skus.length + ' 个子体。'),
        !earlier && h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
          h('button', { type: 'button', className: 'amazon-action amazon-action--primary', 'aria-busy': generating,
            onClick: () => perform('generate'), disabled: !allowed || busy || !context || (missingBrand && !unbranded) || skus.length > 12 },
          generating ? '正在生成 Listing…' : family ? '生成整款 Listing' : '生成 Listing 草稿')),
        busy && h('p', { role: 'status' }, generating ? '请保持页面打开，生成完成后可预览和保存。' : '正在处理 Listing…'),
        skus.length > 12 && h('p', null, '当前整款生成最多支持 12 个子体。'),
        error && h('p', { role: 'alert' }, error),
        message && h('p', { role: 'status' }, message),
        recordedRules(entry),
        html && h('iframe', { title: 'Listing 预览', sandbox: 'allow-scripts', srcDoc: html,
          style: { width: '100%', minHeight: 530, border: '1px solid #d2ddd4', borderRadius: 6 } }),
        variant && h('div', { style: { display: 'grid', gap: 10 } },
          h('h3', null, earlier ? '上一版 Listing' : entry.version ? '已保存 Listing' : '待审 Listing 草稿'),
          entry.document.parent && h('p', null,
            (earlier ? '下方显示首个子体 ' : '下方可调整首个子体 ') + variant.sku + ' 的文案。整款预览可审阅和复制全部文案。'),
          field('主标题', variant.titlePart1, value => update('titlePart1', value)),
          field('亮点段', variant.titlePart2, value => update('titlePart2', value)),
          ...variant.bullets.map((bullet, index) => field('卖点 ' + (index + 1), bullet.text,
            value => update('bullets', variant.bullets.map((item, i) => i === index ? { text: value } : item)))),
          field('商品描述', variant.descriptionHtml, value => update('descriptionHtml', value), 6),
          field('Search Terms', variant.searchTerms, value => update('searchTerms', value)),
          h('div', { style: { display: 'flex', gap: 8 } },
            action('预览 Listing', () => perform('preview')),
            action('下载 HTML', () => perform('download')),
            !earlier && action('保存 Listing', () => perform('save'), !allowed))),
        (entry?.pending ?? context?.pending)?.length > 0 && h('details', { open: true },
          h('summary', null, '待确认项'),
          h('ul', null, (entry?.pending ?? context.pending).map(({ text }, index) => h('li', { key: index }, text)))),
        evidence && h('details', null, h('summary', null, '生成时引用的商品事实和关键词'),
          h('ul', null,
            ...evidence.facts.map(fact => h('li', { key: fact.id }, [fact.label, String(fact.value),
              ...((fact.source.evidence ?? []).map(ref => [ref.filename ?? ref.assetId, ref.locator].filter(Boolean).join(' / '))),
              fact.source.version && '档案 v' + fact.source.version, fact.source.revision && '数量修订 ' + fact.source.revision,
            ].filter(Boolean).join(' · '))),
            ...evidence.keywords.map(keyword => h('li', { key: 'keyword-' + keyword.key },
              [keyword.term, keyword.source.label, keyword.source.locator ?? keyword.source.line].filter(Boolean).join(' · '))))),
        evidence?.competitorReferences?.length > 0 && h('details', null, h('summary', null, '生成时参考的竞品结论'),
          h('ul', null, evidence.competitorReferences.map(reference => h('li', { key: reference.id + ':' + reference.field },
            h('strong', null, (referenceFieldNames[reference.field] ?? '卖点 ' + reference.field.slice(-1)) + ' · ' + reference.dimension),
            ' · ', h('a', { href: reference.url, target: '_blank', rel: 'noopener noreferrer' }, reference.asin),
            h('blockquote', null, reference.quote), h('p', null, reference.action),
            h('small', null, '竞品报告版本 ' + reference.version))))));
    }

    function CompetitorReport({ report, country }) {
      const currency = country === 'UK' ? '£' : '€';
      const labels = { advantage: '优势', weakness: '弱势', opportunity: '差异化机会' };
      const sources = new Map(report.sources.map(source => [source.asin, source]));
      const facts = new Map(report.facts.map(fact => [fact.id, fact]));
      const link = asin => h('a', { href: sources.get(asin).url, target: '_blank', rel: 'noopener noreferrer' }, asin);
      return h('div', null,
        h('h3', null, '竞品对照'),
        h('ul', null, report.competitors.map(item => {
          const source = sources.get(item.asin);
          return h('li', { key: item.asin }, link(item.asin), ' · ' + item.tier + ' · ' + item.positioning,
            (source.price !== null || source.quantity !== null) && h('p', null, [
              source.price !== null && '价格 ' + currency + source.price,
              source.quantity && '每包 ' + source.quantity,
              source.unitPrice !== null && '单件 ' + currency + source.unitPrice,
            ].filter(Boolean).join(' · ')),
            h('blockquote', null, item.quote), h('p', null, item.action),
            h('details', null, h('summary', null, '查看录入证据'), h('p', { style: { whiteSpace: 'pre-wrap' } }, source.evidence)));
        })),
        h('h3', null, '优势、弱势与差异化机会'),
        h('ul', null, report.findings.map((item, index) => h('li', { key: index },
          h('strong', null, labels[item.kind] + ' · ' + item.dimension), ' · ', link(item.asin),
          h('p', null, item.comparison), h('blockquote', null, item.quote),
          item.factIds.length > 0 && h('p', null, '我方事实 · ' + item.factIds.map(id => {
            const fact = facts.get(id);
            const source = fact.source.version ? '档案 v' + fact.source.version : '数量修订 ' + fact.source.revision;
            return fact.label + ' ' + String(fact.value) + '（' + source + '）';
          }).join(' / ')), h('p', null, item.action)))),
        report.gaps.length > 0 && h('details', { open: true }, h('summary', null, '待补证据'),
          h('ul', null, report.gaps.map((gap, index) => h('li', { key: index }, gap)))));
    }

    function fileAsBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
        reader.onerror = () => reject(new Error('无法读取选择的 Excel 文件。'));
        reader.readAsDataURL(file);
      });
    }
    function CompetitorEditor({ product, country, onChange }) {
      const query = '?' + new URLSearchParams(workflowScope(product, country));
      const path = '/api/commerce/competitor-analysis' + query;
      const [file, setFile] = React.useState(null);
      const [report, setReport] = React.useState(null);
      const [busy, setBusy] = React.useState(true);
      const [loadingFailed, setLoadingFailed] = React.useState(false);
      const [generating, setGenerating] = React.useState(false);
      const [error, setError] = React.useState('');
      const [message, setMessage] = React.useState('');
      const lifetime = React.useRef(null);
      const lastRequest = React.useRef(null);
      React.useEffect(() => {
        const controller = new AbortController();
        lifetime.current = controller.signal;
        commerceRequest(path, null, controller.signal).then(({ report }) => {
          if (!controller.signal.aborted) setReport(report);
        }).catch(failure => {
          if (controller.signal.aborted) return;
          setLoadingFailed(true);
          setError(failure.message);
        }).finally(() => {
          if (!controller.signal.aborted) setBusy(false);
        });
        return () => controller.abort();
      }, [path]);
      async function generate(event) {
        event.preventDefault();
        if (!file || busy) return;
        const expectedVersion = report?.version ?? null;
        if (lastRequest.current?.file !== file || lastRequest.current?.expectedVersion !== expectedVersion) {
          lastRequest.current = { file, expectedVersion, id: crypto.randomUUID() };
        }
        setBusy(true);
        setGenerating(true);
        setError('');
        setMessage('');
        const signal = lifetime.current;
        try {
          if (!/\.xlsx$/iu.test(file.name) || file.size > 16 * 1024 * 1024) {
            throw new Error('请选择 16 MB 以内的 .xlsx 竞品数据文件。');
          }
          const workbook = await fileAsBase64(file);
          if (signal.aborted) return;
          const result = await commerceRequest(path, { workbook, filename: file.name, expectedVersion,
            operationId: lastRequest.current.id }, signal);
          if (signal.aborted) return;
          setReport(result.report);
          setMessage('分析结果已保存，可下载 Excel 或进行人工检验。');
          onChange();
        } catch (failure) {
          if (!signal.aborted) setError(failure.message);
        } finally {
          if (!signal.aborted) {
            setBusy(false);
            setGenerating(false);
          }
        }
      }
      return h('div', { style: { display: 'grid', gap: 10 } },
        h('form', { onSubmit: generate, className: 'amazon-flow-file' },
          h('label', null, '竞品数据文件（.xlsx）', h('input', { type: 'file', accept: '.xlsx', required: true,
            disabled: busy, onChange: event => setFile(event.target.files[0] ?? null) })),
          h('button', { type: 'submit', disabled: busy || loadingFailed || !file, className: 'amazon-action amazon-action--primary',
            'aria-busy': generating }, generating ? '正在分析 Excel…' : '按 Skill 生成结果 Excel')),
        error && h('p', { role: 'alert' }, error),
        message && h('p', { role: 'status' }, message),
        report?.workbook && h('div', { className: 'amazon-flow-file' },
          h('span', null, report.workbook.filename + ' · ' + report.workbook.rows + ' 条竞品'),
          h('a', { className: 'amazon-action', href: path + '&download=' + encodeURIComponent(report.version),
            download: true }, '下载竞品分析结果.xlsx')),
        report && !report.workbook && h('p', null, '已载入历史报告。上传 .xlsx 可生成新的 Excel 结果。'),
        recordedRules(report),
        report && h('details', { open: !report.workbook },
          h('summary', null, '查看分析明细'), h(CompetitorReport, { report, country })));
    }

    function AdvertisingReport({ report }) {
      const sourceText = source => [source?.label, source?.locator ?? source?.line].filter(Boolean).join(' · ');
      return h('div', null,
        h('h3', null, '广告活动与广告组'),
        h('p', null, '词库修订 ' + report.keywordRevision +
          (report.listingVersion ? ' · 已参考保存的 Listing' : '') + (report.competitorVersion ? ' · 已参考竞品报告' : '')),
        report.campaigns.map(campaign => h('section', { key: campaign.type + campaign.name },
          h('h4', null, campaign.name),
          h('ul', null, campaign.groups.map((group, index) => h('li', { key: index },
            h('strong', null, group.intent), h('p', null, group.reason),
            h('ul', null, group.targets.map(target => h('li', { key: target.id ?? target.asin ?? target.match },
              target.term ?? (target.asin && h('a', { href: target.url, target: '_blank', rel: 'noopener noreferrer' }, target.asin)),
              ' · ' + target.match, target.source && ' · ' + sourceText(target.source),
              target.quote && h('blockquote', null, target.quote), target.reason && h('p', null, target.reason))))))))),
        h('h3', null, '否定词'),
        report.negatives.length > 0 ? h('ul', null, report.negatives.map(term => h('li', { key: term.key },
          [term.term, term.match, sourceText(term.source)].filter(Boolean).join(' · ')))) : h('p', null, '该站点暂无已标记的否定词。'),
        report.excluded.length > 0 && h('details', null, h('summary', null, '与否定词冲突的投放词'),
          h('ul', null, report.excluded.map(term => h('li', { key: term.key }, term.term + ' · 否定词 ' + term.negativeTerm)))),
        h('details', null, h('summary', null, '自动与类目定向取舍'),
          h('ul', null, report.autoDecisions.map(decision => h('li', { key: decision.match },
            decision.match + ' · ' + (decision.status === 'test' ? '初步测试' : '暂缓') + ' · ' + decision.reason))),
          h('p', null, report.categoryDecision)),
        report.omittedKeywordCount > 0 && h('p', null, '本轮另有 ' + report.omittedKeywordCount + ' 个词未进入模型输入。'),
        h('details', { open: true }, h('summary', null, '投放前待核实'),
          h('ul', null, report.gaps.map((gap, index) => h('li', { key: index }, gap)))));
    }

    function ImagePlanReport({ report }) {
      const [copied, setCopied] = React.useState('');
      const facts = new Map(report.facts.map(fact => [fact.id, fact]));
      const references = new Map(report.competitorRefs.map(reference => [reference.id, reference]));
      async function copy(image) {
        try {
          await navigator.clipboard.writeText(image.prompt + '\n\nNegative prompt\n' + image.negativePrompt);
          setCopied(image.id);
        } catch {
          setCopied('failed');
        }
      }
      const label = (title, value) => h('p', null, h('strong', null, title + ' '), value);
      const list = (items, render = item => item) => h('ul', null,
        items.map((item, index) => h('li', { key: index }, render(item))));
      function card(image, index, name) {
        return h('details', { key: image.id, open: image.id === 'main-1', style: { padding: '8px 0', borderBottom: '1px solid #e0e6dc' } },
          h('summary', null, name + ' ' + (index + 1) + ' · ' + image.title),
          label('买家问题', image.question), label('场景', image.scene), label('镜头与构图', image.shot),
          image.mapping && label('参考范围', image.mapping),
          image.difference && label('视觉表达', image.difference),
          image.layoutSize && label('设计画幅', image.layoutSize),
          label('视觉顺序', image.visualOrder), label('前后图衔接', image.transition),
          h('strong', null, '素材需求'), list(image.assets),
          h('strong', null, '叠加文案'), image.overlay.length ? list(image.overlay) : h('p', null, '无叠加文案'),
          image.overlayZh?.length > 0 && label('中文对照', image.overlayZh.join(' · ')),
          image.contentTitle && label('A+ 标题', image.contentTitle),
          image.contentBody && label('A+ 正文', image.contentBody),
          image.altText && label('替代文本', image.altText),
          image.factIds.length > 0 && h('details', null, h('summary', null, '本图引用的商品事实'), list(image.factIds, id => {
            const fact = facts.get(id);
            return [fact.label, String(fact.value), fact.source.version && '档案 v' + fact.source.version,
              fact.source.revision && '数量修订 ' + fact.source.revision].filter(Boolean).join(' · ');
          })),
          image.referenceIds.length > 0 && h('details', null, h('summary', null, '本图参考的竞品证据'),
            list(image.referenceIds, id => {
              const reference = references.get(id);
              return h(React.Fragment, null, h('a', { href: reference.url, target: '_blank', rel: 'noopener noreferrer' },
                reference.asin), ' · ' + reference.quote);
            })),
          h('h4', null, '生图提示词'), h('p', { lang: 'en', style: { overflowWrap: 'anywhere' } }, image.prompt),
          h('h4', null, '负面提示词'), h('p', { lang: 'en', style: { overflowWrap: 'anywhere' } }, image.negativePrompt),
          h('button', { type: 'button', className: 'amazon-action', onClick: () => copy(image),
            'aria-label': '复制' + name + ' ' + (index + 1) + '提示词' }, '复制本图提示词'),
          copied === image.id && h('span', { role: 'status' }, ' 已复制'));
      }
      return h('div', null,
        h('h3', null, '逐图内容和提示词'),
        h('p', null, report.summary),
        report.visualDirection && label('整套视觉方向', report.visualDirection),
        h('p', null, '叠加文案语言 ' + report.overlayLanguage + ' · 词库修订 ' + report.keywordRevision +
          (report.listingVersion ? ' · 已参考保存的 Listing' : '') + (report.competitorVersion ? ' · 已参考竞品报告' : '')),
        h('h4', null, '主图'), card(report.main, 0, '主图'),
        h('h4', null, '副图'), report.gallery.map((image, index) => card(image, index, '副图')),
        h('h4', null, 'A+ 模块'), report.aplus.map((image, index) => card(image, index, 'A+')),
        copied === 'failed' && h('p', { role: 'alert' }, '剪贴板不可用，可以选取提示词文本复制。'),
        h('details', { open: true }, h('summary', null, '制作前待核实'), list(report.gaps)));
    }

    const reportTools = {
      advertising: {
        path: 'ad-architecture', label: '广告架构', optionsKey: 'negativeMatch', optionLabel: '词库否定词匹配',
        initial: 'exact', choices: [['exact', '精准否定'], ['phrase', '词组否定']], View: AdvertisingReport,
      },
      images: {
        path: 'image-plan', label: '图片规划', optionsKey: 'galleryCount', optionLabel: '副图数量',
        initial: 6, choices: Array.from({ length: 8 }, (_, index) => [index + 1, String(index + 1)]), View: ImagePlanReport,
      },
    };
    function SavedReportEditor({ product, sku, country, workflow, allowed, onChange }) {
      const config = reportTools[workflow];
      const path = '/api/commerce/' + config.path + '?' + new URLSearchParams(workflowScope(product, country, sku));
      const [report, setReport] = React.useState(null);
      const [option, setOption] = React.useState(config.initial);
      const [aplusCount, setAplusCount] = React.useState(7);
      const [busy, setBusy] = React.useState(true);
      const [ready, setReady] = React.useState(false);
      const [generating, setGenerating] = React.useState(false);
      const [error, setError] = React.useState('');
      const [message, setMessage] = React.useState('');
      const lifetime = React.useRef(null);
      const lastRequest = React.useRef(null);
      React.useEffect(() => {
        const controller = new AbortController();
        lifetime.current = controller.signal;
        commerceRequest(path, null, controller.signal).then(result => {
          if (controller.signal.aborted) return;
          setReport(result.report);
          setReady(true);
          if (result.report) {
            setOption(result.report[config.optionsKey] ?? config.initial);
            setAplusCount(result.report.aplusCount ?? 7);
          }
        }).catch(failure => {
          if (!controller.signal.aborted) setError(failure.message);
        }).finally(() => {
          if (!controller.signal.aborted) setBusy(false);
        });
        return () => controller.abort();
      }, [path]);
      async function generate() {
        const expectedVersion = report?.version ?? null;
        const imageOptions = workflow === 'images' ? { aplusCount } : {};
        const key = JSON.stringify([expectedVersion, option, imageOptions]);
        if (lastRequest.current?.key !== key) lastRequest.current = { key, id: crypto.randomUUID() };
        const signal = lifetime.current;
        setBusy(true);
        setGenerating(true);
        setError('');
        setMessage('');
        try {
          const result = await commerceRequest(path, { expectedVersion, [config.optionsKey]: option, ...imageOptions,
            operationId: lastRequest.current.id }, signal);
          if (signal.aborted) return;
          setReport(result.report);
          setMessage(config.label + '已保存。');
          onChange();
        } catch (failure) {
          if (!signal.aborted) setError(failure.message);
        } finally {
          if (!signal.aborted) {
            setBusy(false);
            setGenerating(false);
          }
        }
      }
      return h('div', { style: { maxWidth: 760, display: 'grid', gap: 12 } },
        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
          h('label', null, config.optionLabel + ' ', h('select', { value: option, disabled: busy,
            onChange: event => setOption(config.choices[event.target.selectedIndex][0]) },
          config.choices.map(([value, label]) => h('option', { key: value, value }, label)))),
          workflow === 'images' && h('label', null, 'A+ 图数量 ', h('select', { value: aplusCount, disabled: busy,
            onChange: event => setAplusCount(Number(event.target.value)) },
          [4, 5, 6, 7].map(value => h('option', { key: value, value }, String(value))))),
          h('button', { type: 'button', className: 'amazon-action amazon-action--primary', disabled: !allowed || busy || !ready,
            'aria-busy': generating, onClick: generate }, generating ? '正在生成' + config.label + '…' : '生成并保存' + config.label)),
        busy && h('p', { role: 'status' }, '正在处理' + config.label + '…'),
        error && h('p', { role: 'alert' }, error),
        message && h('p', { role: 'status' }, message),
        workflow === 'advertising' && report?.scope?.sku &&
          h('p', null, '已载入历史子体方案。重新生成可保存为整款共用方案。'),
        recordedRules(report),
        report && h(config.View, { report }));
    }

    const productWorkflows = {
      keywords: ['关键词库', KeywordLibrary],
      listing: ['整款 Listing', ListingEditor],
      competitors: ['竞品分析', CompetitorEditor],
      advertising: ['广告架构', SavedReportEditor],
      images: ['图片规划', SavedReportEditor],
    };
    const flowStages = ['keywords', 'competitors', 'listing', 'advertising', 'images'];
    const workflowCountries = { UK: '英国', DE: '德国', FR: '法国', IT: '意大利', ES: '西班牙' };
    const flowInput = {
      keywords: '导入 .md', competitors: '导入 .xlsx', listing: '使用站点关键词',
      advertising: '使用站点关键词', images: '使用已保存 Listing',
    };
    const flowIcons = {
      keywords: 'M4 4h8l8 8-8 8-8-8zM8 8h.01',
      competitors: 'M3 20h18M5 16v-5h3v5M10.5 16V6h3v10M16 16V9h3v7',
      listing: 'M6 3h8l5 5v13H6zM14 3v5h5M9 12h7M9 16h7',
      advertising: 'M4 9h5l9-4v14l-9-4H4zM8 15l2 5h2l-1-4M21 9l1-2m-1 8 1 2',
      images: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4m-5-7h.01',
    };
    const flowStatus = {
      ready: '待产出', review: '待人工检验', approved: '已通过', returned: '待修改',
      locked: '待解锁', stale: '需重新生成',
    };
    const cardStatus = { ...flowStatus, approved: '已完成', draft: '待保存草稿' };
    const flowCriteria = {
      keywords: '核对站点、关键词相关性和分类。',
      competitors: '核对原表行号、数据证据和分析结论。',
      listing: '核对已保存的标题、卖点、描述及 SKU 对应关系。',
      advertising: '核对词组、匹配方式、否定词和投放范围。',
      images: '核对所选 SKU 的卖点、画面表达、张数及合规要求。',
    };
    const flowCss = `
      [data-conversation-content]:has(.amazon-chat-flow-host:not(:empty)) div:has(>span>[data-slot="conversation.hero.brand.mark"]){display:none}
      [data-content-phase="hero"]:has(.amazon-chat-flow-host:not(:empty))>[data-conversation-scroll]{justify-content:safe center}
      [data-phase]:has(.amazon-chat-flow-host:not(:empty)){background:light-dark(#f4efe8,#20211e)}
      [data-phase]:has(.amazon-chat-flow-host:not(:empty)) [data-composer-card]{
        background:light-dark(#faf7f1,#272a25);border-color:light-dark(#e3d9cc,#474b42);border-radius:18px}
      [data-phase]:has(.amazon-chat-flow-host:not(:empty)) [data-composer-card] button[aria-label="发送消息"]:not(:disabled){
        background:#526a59;color:#fff}
      [data-amazon-conversation-entry][aria-current="page"]{
        background:light-dark(#ebe8df,var(--dsw-alias-interactive-bg-hover))}
      [data-conversation-content]:has(>.amazon-chat-flow-host:not(:empty)){container:amazon-chat / inline-size}
      @container amazon-chat (max-width:1010px){
        [data-conversation-content]>[data-conversation-scroll]:has(~.amazon-chat-flow-host:not(:empty)){
          --flow-scroll-inset:var(--amazon-flow-clearance,0px);scroll-padding-block-start:var(--flow-scroll-inset)}
        [data-conversation-content]>[data-conversation-scroll]:has(~.amazon-chat-flow-host:not(:empty))::before{
          content:'';flex:0 0 var(--flow-scroll-inset)}
      }
      .amazon-chat-flow-host,.amazon-chat-task-host{flex:none;min-width:0}
      .amazon-chat-flow-host,.amazon-chat-task-host{container-type:inline-size}
      [data-conversation-content]>.amazon-chat-flow-host{
        position:absolute;inset-block-start:22px;inset-inline-end:17px;width:64px;z-index:2;pointer-events:none}
      .amazon-flow,.amazon-chat-task-host,.amazon-product-context{--flow-ink:light-dark(#26312a,#efefe9);--flow-muted:light-dark(#59645a,#bac0b6);
        --flow-line:light-dark(#dfd8ce,#474b42);--flow-surface:light-dark(#faf7f1,#2c2e29);
        --flow-accent:light-dark(#34523e,#a3d5b2);--flow-tint:light-dark(#e4ece3,#293b2b);
        --flow-amber:light-dark(#784617,#f4bd84);color:var(--flow-ink);
        font-family:Inter,"Segoe UI","Microsoft YaHei UI",sans-serif}
      .amazon-product-context{
        box-sizing:border-box;width:min(calc(100% - 2 * var(--dsh-composer-side-clearance,16px)),var(--dsh-composer-card-max-width,820px));
        margin-inline:auto;display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;min-width:0}
      .amazon-product-context-link,.amazon-product-context-sku{
        margin:0;box-sizing:border-box;max-width:100%;min-width:0;min-height:28px;padding:3px 9px;border-radius:8px;
        border:1px solid var(--flow-line);background:var(--flow-surface);font-size:12px;line-height:18px;color:var(--flow-accent)}
      .amazon-product-context-link{
        display:inline-flex;align-items:center;gap:7px;text-decoration:none;transition:background-color 160ms ease,border-color 160ms ease}
      .amazon-product-context-link:hover{background:var(--flow-tint);border-color:light-dark(#acbbac,#608369)}
      .amazon-product-context-link:focus-visible{outline:2px solid var(--flow-accent);outline-offset:2px}
      .amazon-product-context-link>svg{flex:none;width:14px;height:14px}
      .amazon-product-context-link>svg:last-child{width:12px;height:12px}
      .amazon-product-context-action{flex:none;font-weight:600}
      .amazon-product-context-name,.amazon-product-context-sku{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--flow-muted)}
      .amazon-flow{margin:0 auto;padding:12px 12px 16px;max-width:844px;box-sizing:border-box}
      [data-conversation-content]>.amazon-chat-flow-host .amazon-flow{padding:0;margin:0}
      .amazon-chat-task-host:not(:empty){width:min(calc(100% - 28px),820px);margin:12px auto;box-sizing:border-box}
      .amazon-flow-title{margin:0;text-align:center;font-size:clamp(24px,4.5cqi,34px);font-weight:600;letter-spacing:-.025em}
      .amazon-flow-scope,.amazon-review-actions,.amazon-flow-file{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .amazon-flow-scope{justify-content:center;margin:11px 0 17px}
      .amazon-flow-scope label{font-size:12px;color:var(--flow-muted);min-width:0}
      .amazon-flow-scope select,.amazon-flow-editor select{margin-left:6px;color:var(--flow-ink);background:var(--flow-surface);
        border:1px solid var(--flow-line);padding:5px 9px;border-radius:8px;max-width:min(250px,57vw)}
      .amazon-flow-scope select{border-radius:999px}
      .amazon-scope-actions{display:flex;align-items:center;justify-content:flex-end;gap:7px;margin-bottom:7px}
      .amazon-scope-actions .amazon-action{flex:none}
      .amazon-flow-context{position:relative;width:fit-content;min-width:0;max-width:100%}
      .amazon-flow-context>summary{color:var(--flow-muted);background:var(--flow-surface);border:1px solid var(--flow-line);
        border-radius:999px;padding:3px 9px;font-size:12px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .amazon-flow-context-panel{position:absolute;inset-inline-end:0;z-index:3;box-sizing:border-box;width:min(400px,100cqi);margin-top:4px;
        background:var(--flow-surface);border:1px solid var(--flow-line);border-radius:9px;padding:12px;box-shadow:0 5px 18px #282a241c}
      .amazon-flow-context-panel .amazon-flow-scope{justify-content:flex-start;margin:0}
      .amazon-flow-versions,.amazon-flow-editor{min-width:0;padding:10px;border:1px solid var(--flow-line);
        border-radius:10px;background:var(--flow-surface)}
      .amazon-flow-versions{margin-top:10px}
      .amazon-flow-versions h3{margin:0;font-size:14px;font-weight:650}
      .amazon-flow-cards{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:center;gap:14px;
        max-width:716px;margin-inline:auto}
      .amazon-flow-node{display:grid;grid-template-columns:minmax(0,1fr);justify-items:center;align-content:center;gap:5px;
        flex:0 0 min(132px,calc((100% - 56px)/5));aspect-ratio:1;min-width:0;padding:7px 5px;box-sizing:border-box;
        color:var(--flow-ink);background:var(--flow-surface);border:1px solid light-dark(#fffcf6,#474b42);border-radius:12px;
        box-shadow:inset 0 0 0 1px var(--flow-line),0 5px 13px #6d5f441c;text-align:center;font:inherit;cursor:pointer;
        transition:background-color 220ms ease,border-color 220ms ease,color 220ms ease}
      .amazon-flow-icon{width:24px;height:24px;color:var(--flow-accent);margin-bottom:3px}
      .amazon-flow-node:disabled{cursor:default}
      .amazon-flow-node:hover:not(:disabled){border-color:light-dark(#a7b8a7,#9b9e91)}
      .amazon-flow-node[aria-pressed="true"]{border-color:light-dark(#6b7f6e,#b7baad)}
      .amazon-flow-node:focus-visible,.amazon-flow-context>summary:focus-visible{outline:2px solid var(--flow-ink);outline-offset:2px}
      .amazon-flow-node strong{font-size:14px;font-weight:650;line-height:1.25;overflow-wrap:anywhere}
      .amazon-flow-node small,.amazon-flow-versions small{color:var(--flow-muted);font-size:12px}
      .amazon-flow-state{font-size:11px;font-weight:600;color:var(--flow-muted);overflow-wrap:anywhere}
      .amazon-flow-node[data-status="approved"]{color:var(--flow-accent);background:var(--flow-tint);
        border-color:light-dark(#a7b8a7,#608369);box-shadow:0 4px 10px #53645220}
      .amazon-flow-node[data-status="approved"] .amazon-flow-state{color:inherit}
      .amazon-flow-node:is([data-status="draft"],[data-status="review"],[data-status="returned"],[data-status="stale"]) .amazon-flow-state{color:var(--flow-amber)}
      .amazon-flow-editor{padding:12px 14px;max-height:min(52dvh,560px);overflow:auto;overscroll-behavior:contain}
      .amazon-chat-intake-host:not(:empty)+.amazon-chat-task-host{display:none}
      .amazon-intake-form{display:grid;gap:10px}
      .amazon-intake-fields,.amazon-intake-sku-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,155px),1fr));gap:8px}
      .amazon-intake-input{display:grid;gap:4px;min-width:0;font-size:13px}
      .amazon-intake-input :is(input,select,textarea){box-sizing:border-box;width:100%;min-width:0;margin:0;color:var(--flow-ink);
        background:var(--flow-surface);border:1px solid var(--flow-line);border-radius:7px;padding:6px 8px;font:inherit}
      .amazon-intake-input textarea{resize:vertical}
      .amazon-intake-row{min-width:0;margin:0;border:1px solid var(--flow-line);border-radius:9px;padding:8px}
      .amazon-intake-row legend{padding:0 4px}
      .amazon-intake-sources{padding-left:0;list-style:none}
      .amazon-intake-sources li{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:6px 0;border-bottom:1px solid var(--flow-line)}
      .amazon-intake-sources span{overflow-wrap:anywhere}
      [data-content-phase="hero"] .amazon-flow-editor{
        max-height:min(52dvh,560px,max(140px,calc(var(--dsh-conversation-viewport-height,100dvh)
          - var(--dsh-composer-height,190px) - var(--flow-scroll-inset,0px) - 57px)))}
      .amazon-flow-editor>header{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px}
      .amazon-flow-editor h3{margin:0;font-weight:650}
      .amazon-flow-editor p{margin-block:5px 8px}
      .amazon-flow-versions p{margin:5px 0 0;color:var(--flow-muted);font-size:12px}
      .amazon-flow-versions .amazon-action{display:flex;justify-content:flex-start;width:100%;min-height:30px;margin-top:5px;
        padding:4px 7px;font-size:12px;text-align:left;background:var(--flow-surface);color:var(--flow-ink);border-color:var(--flow-line)}
      .amazon-flow-versions .amazon-action:hover:not(:disabled),.amazon-flow-versions .amazon-action[aria-pressed="true"]{
        background:var(--flow-tint);color:var(--flow-accent);border-color:#9db4a3}
      .amazon-flow-file{margin:8px 0}
      .amazon-flow-file input{display:block;max-width:100%;margin-top:4px}
      .amazon-review{background:var(--flow-surface);border-left:3px solid var(--flow-accent);padding:12px;margin:14px 0;max-width:760px}
      .amazon-review p{margin:0 0 8px}
      .amazon-review textarea{display:block;margin:4px 0 10px;width:100%;box-sizing:border-box}
      .amazon-review-actions{justify-content:flex-start}
      [data-conversation-content]>.amazon-chat-flow-host .amazon-flow-cards{display:grid;grid-template-columns:minmax(0,1fr);justify-items:center;gap:9px}
      [data-conversation-content]>.amazon-chat-flow-host .amazon-flow-node{
        position:relative;width:42px;gap:0;padding:0;margin-block-end:16px;border:1px solid var(--flow-line);
        border-radius:50%;corner-shape:round;box-shadow:none;pointer-events:auto;overflow:visible}
      [data-conversation-content]>.amazon-chat-flow-host .amazon-flow-node:disabled .amazon-flow-icon{color:var(--flow-muted)}
      [data-conversation-content]>.amazon-chat-flow-host .amazon-flow-node:hover:not(:disabled),
      [data-conversation-content]>.amazon-chat-flow-host .amazon-flow-node[aria-pressed="true"]{
        background:light-dark(#eeeae0,#373c32);border-color:light-dark(#8b9d8d,#9eae9f)}
      [data-conversation-content]>.amazon-chat-flow-host .amazon-flow-node[data-status="approved"]{
        margin-block-end:27px;background:var(--flow-tint);border-color:light-dark(#a7b8a7,#608369)}
      [data-conversation-content]>.amazon-chat-flow-host .amazon-flow-node:is([data-status="draft"],[data-status="review"],[data-status="stale"],[data-status="returned"])::after{
        content:'';position:absolute;inset:1px 1px auto auto;width:6px;height:6px;background:var(--flow-amber);
        border:1px solid var(--flow-surface);border-radius:50%}
      [data-conversation-content]>.amazon-chat-flow-host .amazon-flow-icon{width:18px;height:18px;margin:0}
      [data-conversation-content]>.amazon-chat-flow-host .amazon-flow-node :is(strong,.amazon-flow-state){
        position:absolute;inset-block-start:calc(100% + 3px);left:50%;transform:translateX(-50%);
        white-space:nowrap;font-size:11px;font-weight:550;line-height:13px;color:var(--flow-muted)}
      [data-conversation-content]>.amazon-chat-flow-host .amazon-flow-node[aria-pressed="true"] strong{color:var(--flow-accent);font-weight:650}
      [data-conversation-content]>.amazon-chat-flow-host .amazon-flow-node :is(small,.amazon-flow-state){display:none}
      [data-conversation-content]>.amazon-chat-flow-host .amazon-flow-node[data-status="approved"] .amazon-flow-state{
        display:block;inset-block-start:calc(100% + 15px);font-size:10px;color:var(--flow-accent)}
      .amazon-task-chats{display:grid;gap:4px;padding:9px 8px;border-bottom:1px solid #d7e2d9;max-height:30vh;overflow:auto}
      .amazon-task-chats h2{font-size:12px;margin:0;color:var(--dsw-alias-label-secondary)}
      .amazon-task-chats button{min-width:0;text-align:left;padding:5px 8px;
        border:0;border-radius:6px;background:transparent;color:inherit;cursor:pointer;font:inherit}
      .amazon-task-chats button span,.amazon-task-chats button small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .amazon-task-chats button small{color:var(--dsw-alias-label-secondary)}
      .amazon-task-chats button:hover,.amazon-task-chats button[aria-current="page"]{background:var(--dsw-alias-interactive-bg-hover)}
      [data-sidebar-collapsed] .amazon-task-chats{display:none}
      @container (max-width:680px){
        .amazon-flow-cards{gap:8px}
        .amazon-flow-node{flex-basis:min(132px,calc((100% - 16px)/3));padding:4px}
        .amazon-flow-node strong{font-size:13px}
        .amazon-flow-node small{font-size:11px}
        .amazon-flow-icon{width:19px;height:19px;margin-bottom:0}
      }
      @container amazon-chat (max-width:760px){
        [data-conversation-content]>[data-conversation-scroll]:has(~.amazon-chat-flow-host:not(:empty)){
          margin-block-start:var(--amazon-flow-clearance,76px);scroll-padding-block-start:0}
        [data-conversation-content]>[data-conversation-scroll]:has(~.amazon-chat-flow-host:not(:empty))::before{display:none}
        [data-conversation-content]>.amazon-chat-flow-host{width:min(252px,calc(100% - 20px));inset-block-start:12px;inset-inline-end:10px}
        [data-conversation-content]>.amazon-chat-flow-host .amazon-flow-cards{
          grid-template-columns:repeat(5,minmax(0,1fr));align-items:start;gap:4px}
        [data-conversation-content]>.amazon-chat-flow-host .amazon-flow-node{width:38px}
        [data-conversation-content]>.amazon-chat-flow-host .amazon-flow-node strong{font-size:10px}
      }
      @container amazon-chat (760px < width <= 1010px){
        [data-conversation-content]>[data-conversation-scroll]:has(~.amazon-chat-flow-host:not(:empty))>.amazon-chat-task-host:not(:empty){
          max-width:calc(100% - 102px);margin-inline-start:14px;margin-inline-end:auto}
      }
      @media(prefers-reduced-motion:reduce){.amazon-flow-node,.amazon-product-context-link{transition:none}}
    `;
    function WorkflowTasks({ stages, active, onSelect, disabled, compact, emptyStatus = '读取中' }) {
      return h('nav', { className: 'amazon-flow-tasks', 'aria-label': '站点任务' },
        h('div', { className: 'amazon-flow-cards' }, flowStages.map(id => {
          const stage = stages?.[id];
          const status = stage?.pendingDraft ? 'draft' : stage?.status;
          const waiting = status === 'locked' && stage.missing?.length ? '待' + stage.missing.join('、') : null;
          const fullStatus = waiting ?? cardStatus[status] ?? emptyStatus;
          return h('button', { key: id, type: 'button', className: 'amazon-flow-node', 'aria-pressed': active === id,
            'data-stage': id, 'data-status': status,
            title: compact ? productWorkflows[id][0] + ' · ' + fullStatus : undefined,
            'aria-label': compact ? productWorkflows[id][0] + '，' + fullStatus : undefined,
            disabled: disabled || !stage || (status === 'locked' && !stage.fingerprint),
            onClick: () => onSelect(id) },
          h('svg', { className: 'amazon-flow-icon', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
            strokeWidth: 1.65, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
          h('path', { d: flowIcons[id] })),
          h('strong', null, compact && id === 'listing' ? 'Listing' : productWorkflows[id][0]),
          !compact && h('small', null, flowInput[id]),
          (!compact || status === 'approved') && h('span', { className: 'amazon-flow-state' }, fullStatus));
        })));
    }

    function workflowCardBounds(board) {
      return new Map(Array.from(board.querySelectorAll('[data-stage]'),
        card => [card.dataset.stage, card.getBoundingClientRect()]));
    }

    function animateWorkflowCards(board, previous) {
      if (!previous || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return [];
      const animations = [];
      for (const card of board.querySelectorAll('[data-stage]')) {
        const from = previous.get(card.dataset.stage);
        const to = card.getBoundingClientRect();
        if (!from || !to.width || !to.height) continue;
        const transform = `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})`;
        animations.push(card.animate([
          { transform, transformOrigin: 'top left', borderRadius: '12px' },
          { transform: 'none', transformOrigin: 'top left', borderRadius: '50%' },
        ], { duration: 260, easing: 'cubic-bezier(.2,.75,.25,1)' }));
      }
      return animations;
    }
    function ListingVersions({ snapshot, countryName, view, disabled, onSelect }) {
      const versions = [['candidate', '打开待审草稿'], ['current', '打开当前版'], ['previous', '打开上一版']];
      return h('aside', { className: 'amazon-flow-versions', 'aria-label': 'Listing 版本' },
        h('h3', null, 'Listing 版本'),
        h('small', null, countryName),
        !snapshot && h('p', { role: 'status' }, '正在读取版本…'),
        snapshot?.error && h('p', { role: 'alert' }, snapshot.error),
        snapshot?.data && !snapshot.data.current && !snapshot.data.candidate && !snapshot.data.previous &&
          h('p', null, '本站点尚无 Listing。'),
        snapshot?.data && versions.map(([kind, label]) => {
          const entry = snapshot.data[kind];
          return entry && h('button', { key: kind, type: 'button', className: 'amazon-action',
            'data-listing-version': kind, 'aria-pressed': view === kind,
            disabled, onClick: () => onSelect(kind) }, label);
        }));
    }
    function WorkflowReview({ stage, busy, onDecision }) {
      const [note, setNote] = React.useState(stage.note ?? '');
      return h('section', { className: 'amazon-review', 'aria-label': '人工检验' },
        h('p', null, h('strong', null, '人工检验'), ' · ', flowStatus[stage.status]),
        h('p', null, flowCriteria[stage.id]),
        stage.reviewedAt && h('p', null, '最近检验 ' + new Date(stage.reviewedAt).toLocaleString('zh-CN')),
        h('label', null, '检验备注', h('textarea', {
          value: note, maxLength: 1000, rows: 2, onChange: e => setNote(e.target.value),
          placeholder: '退回时填写修改原因',
        })),
        h('div', { className: 'amazon-review-actions' },
          h('button', { type: 'button', className: 'amazon-action amazon-action--primary', disabled: busy,
            onClick: () => onDecision('approved', note) }, '检验通过'),
          h('button', { type: 'button', className: 'amazon-action', disabled: busy || !note.trim(),
            onClick: () => onDecision('returned', note) }, '退回修改')));
    }

    const intakePath = '/api/commerce/catalog-intake';
    const emptyIntakeSku = { code: '', name: '', size: '', color: '', packQuantity: '' };

    function useIntakeRequest() {
      const controller = React.useRef(null);
      const [busy, setBusy] = React.useState(false);
      const [failure, setFailure] = React.useState('');
      React.useEffect(() => () => controller.current?.abort(), []);
      async function run(action, done) {
        if (controller.current) return;
        const request = new AbortController();
        controller.current = request;
        setBusy(true);
        setFailure('');
        try {
          const result = await action(request.signal);
          if (!request.signal.aborted) done(result);
        } catch (error) {
          if (!request.signal.aborted) setFailure(error.message);
        } finally {
          controller.current = null;
          if (!request.signal.aborted) setBusy(false);
        }
      }
      return { busy, failure, setFailure, run };
    }

    async function uploadIntakeFile(path, file, headers, signal) {
      const response = await fetch(path, { method: 'POST', headers, body: file, signal });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) throw new Error(data?.error || '文件上传失败，请重试。');
      return data;
    }

    function CatalogIntake({ session, onClose, onSaved, onCreate, onUse }) {
      const heading = React.useRef(null);
      const intakeSession = React.useRef(session);
      const requestId = React.useRef(null);
      const { busy, failure, setFailure, run } = useIntakeRequest();
      const [bundleEnabled, setBundleEnabled] = React.useState(false);
      const [kind, setKind] = React.useState('create');
      const [name, setName] = React.useState('');
      const [bundle, setBundle] = React.useState(null);
      const [preview, setPreview] = React.useState(null);
      const [saved, setSaved] = React.useState(null);

      React.useEffect(() => {
        const config = new AbortController();
        heading.current?.focus();
        commerceRequest(intakePath, null, config.signal)
          .then(value => setBundleEnabled(value.bundleEnabled))
          .catch(error => { if (!config.signal.aborted) setFailure(error.message); });
        return () => config.abort();
      }, []);

      function submit(event) {
        event.preventDefault();
        intakeSession.current ??= session ?? ('session-' + crypto.randomUUID());
        const sessionId = intakeSession.current;
        if (kind === 'create') {
          requestId.current ??= crypto.randomUUID();
          run(signal => commerceRequest(intakePath, { action: 'create', session: sessionId, name,
            requestId: requestId.current }, signal), result => onCreate(result.products[0]));
          return;
        }
        const headers = { 'content-type': 'application/zip', 'x-amazon-intake-session': sessionId };
        if (preview) headers['x-amazon-intake-approval'] = preview.approval;
        run(signal => uploadIntakeFile(intakePath + '-bundle', bundle, headers, signal), result => {
          if (preview) {
            setSaved(result);
            onSaved(result.products);
          } else {
            setPreview(result);
          }
        });
      }

      return h('section', { className: 'amazon-flow-editor', 'aria-label': '添加商品' },
        h('header', null, h('h3', { tabIndex: -1, ref: heading }, '添加商品'),
          h('button', { type: 'button', className: 'amazon-action', disabled: busy, onClick: onClose }, '关闭添加商品')),
        failure && h('p', { role: 'alert' }, failure),
        saved ? h(React.Fragment, null,
          h('p', { role: 'status' }, '已入库 ' + saved.products.length + ' 件商品。'),
          h('ul', null, saved.products.map(item => h('li', { key: item.id }, item.name, ' ',
            h('button', { type: 'button', className: 'amazon-action', onClick: () => onUse(item) }, '在此聊天运营'))))) :
          h('form', { className: 'amazon-intake-form', onSubmit: submit },
            !preview && h('div', { className: 'amazon-review-actions', role: 'group', 'aria-label': '录入方式' },
              [['create', '新建商品'], ['bundle', '上传商品包']].map(([id, label]) => h('button', {
                key: id, type: 'button', className: 'amazon-action', 'aria-pressed': kind === id,
                disabled: busy || (id === 'bundle' && !bundleEnabled),
                onClick: () => { setKind(id); setFailure(''); },
              }, label))),
            kind === 'create' ? h(React.Fragment, null,
              h('label', { className: 'amazon-intake-input' }, '商品名称（选填）', h('input', {
                value: name, maxLength: 180, disabled: busy, placeholder: '未命名商品',
                onChange: event => { requestId.current = null; setName(event.target.value); },
              })),
              h('p', null, '创建后可以在这里上传资料，随时补充站点和 SKU。')) :
              preview ? h(React.Fragment, null,
                h('p', { role: 'status' }, preview.preview.products.length + ' 件商品，' + preview.preview.attachments + ' 份附件'),
                h('ul', null, preview.preview.products.map(item => h('li', { key: item.id },
                  [item.name, item.market, item.brand, item.skuCodes.join('、')].filter(Boolean).join(' · '))))) :
                h('label', { className: 'amazon-intake-input' }, '已校验的 v5 商品包（.zip，最多 32 MB）',
                  h('input', { type: 'file', accept: '.zip', disabled: busy, onChange: event => setBundle(event.target.files[0] ?? null) })),
            h('div', { className: 'amazon-review-actions' },
              preview && h('button', { type: 'button', className: 'amazon-action', disabled: busy,
                onClick: () => { setPreview(null); setFailure(''); } }, '返回编辑'),
              h('button', { type: 'submit', className: 'amazon-action amazon-action--primary', 'aria-busy': busy,
                disabled: busy || (kind === 'bundle' && !bundle) },
              kind === 'create' ? '创建空白商品' : preview ? '确认入库' : '预览入库资料'))));
    }

    function CatalogDraftEditor({ session, entry, onClose, onChanged, created }) {
      const { product, skus, sources } = entry;
      const heading = React.useRef(null);
      const intakeSession = React.useRef(session);
      const fileInput = React.useRef(null);
      const requestId = React.useRef(null);
      const { busy, failure, setFailure, run } = useIntakeRequest();
      const [file, setFile] = React.useState(null);
      const [edit, setEdit] = React.useState(null);
      const [notice, setNotice] = React.useState(created ? '商品已创建。' : '');
      const scope = { workspace: product.workspace_id, product: product.id };

      React.useEffect(() => { heading.current?.focus(); }, []);

      function editField(field, value) {
        requestId.current = null;
        setEdit(current => ({ ...current, [field]: value }));
      }
      function editSku(index, field, value) {
        editField('skus', edit.skus.map((sku, row) => row === index ? { ...sku, [field]: value } : sku));
      }
      function updateSku(id, field, value) {
        requestId.current = null;
        setEdit(current => ({ ...current, skuUpdates: { ...current.skuUpdates,
          [id]: { ...current.skuUpdates[id], id, [field]: value } } }));
      }
      function field(label, value, onChange, options = {}) {
        const { multiline, ...props } = options;
        return h('label', { className: 'amazon-intake-input' }, label, h(multiline ? 'textarea' : 'input', {
          value, disabled: busy, onChange: event => onChange(event.target.value), ...props,
        }));
      }
      function upload(event) {
        event.preventDefault();
        if (!file) return;
        setNotice('');
        const query = new URLSearchParams({ ...scope, name: file.name });
        run(signal => uploadIntakeFile('/api/commerce/catalog-product-source?' + query, file,
          { 'content-type': 'application/octet-stream' }, signal), result => {
          setNotice(result.replay ? '该资料已保存在此商品。' : '已保存 ' + result.filename);
          setFile(null);
          if (fileInput.current) fileInput.current.value = '';
          onChanged();
        });
      }
      function save(event) {
        event.preventDefault();
        setNotice('');
        requestId.current ??= crypto.randomUUID();
        intakeSession.current ??= session ?? ('session-' + crypto.randomUUID());
        run(signal => commerceRequest(intakePath, { ...scope, action: 'update', session: intakeSession.current,
          requestId: requestId.current, revision: edit.revision,
          details: { ...edit, skuUpdates: Object.values(edit.skuUpdates) } }, signal), result => {
          setEdit(null);
          requestId.current = null;
          setNotice('商品资料已保存。');
          onChanged(result.products[0]);
        });
      }

      function existingSku(sku) {
        let fields;
        try { fields = JSON.parse(sku.attributes); } catch { /* the server retains the original values */ }
        const changed = edit.skuUpdates[sku.id];
        return h('details', { className: 'amazon-intake-row', key: sku.id },
          h('summary', null, sku.code + ' · 补充规格'),
          h('div', { className: 'amazon-intake-sku-fields' },
            field('SKU 名称（选填）', changed?.name ?? sku.name, value => updateSku(sku.id, 'name', value), { maxLength: 180 }),
            field('规格（选填）', changed?.size ?? fields?.size ?? '', value => updateSku(sku.id, 'size', value), { maxLength: 150 }),
            field('颜色（选填）', changed?.color ?? fields?.color ?? '', value => updateSku(sku.id, 'color', value), { maxLength: 100 }),
            sku.pack_quantity == null && field('每包装数量（选填）', changed?.packQuantity ?? '',
              value => updateSku(sku.id, 'packQuantity', value), { type: 'number', min: 1, max: 1000 })));
      }

      return h('section', { className: 'amazon-flow-editor', 'aria-label': '补充商品资料' },
        h('header', null, h('h3', { tabIndex: -1, ref: heading }, product.name),
          h('button', { type: 'button', className: 'amazon-action', disabled: busy, onClick: onClose }, '关闭商品资料')),
        notice && h('p', { role: 'status' }, notice),
        failure && h('p', { role: 'alert' }, failure),
        h('form', { className: 'amazon-intake-form', onSubmit: upload },
          h('label', { className: 'amazon-intake-input' }, '来源文件（单个最多 20 MB）',
            h('input', { ref: fileInput, type: 'file', disabled: busy, onChange: event => setFile(event.target.files[0] ?? null) })),
          h('div', { className: 'amazon-review-actions' },
            h('button', { type: 'submit', className: 'amazon-action amazon-action--primary', disabled: busy || !file }, '上传资料'),
            !edit && h('button', { type: 'button', className: 'amazon-action', disabled: busy, onClick: () => {
              setFailure('');
              setEdit({ name: product.name, brand: product.brand ?? '', market: product.market ?? '',
                description: product.description ?? '', revision: product.intake_revision, skus: [], skuUpdates: {} });
            } }, '填写已核对的资料'))),
        sources.length > 0 && h('ul', { className: 'amazon-intake-sources' },
          sources.map(asset => h('li', { key: asset.id },
            h('span', null, asset.filename), h(AttachmentDownload, { product, asset })))),
        edit && h('form', { className: 'amazon-intake-form', onSubmit: save },
          h('div', { className: 'amazon-intake-fields' },
            field('商品名称', edit.name, value => editField('name', value), { maxLength: 180 }),
            field('品牌（选填）', edit.brand, value => editField('brand', value), { maxLength: 120 }),
            h('label', { className: 'amazon-intake-input' }, '站点（选填）', h('select', {
              'aria-label': '站点（选填）', disabled: busy, value: edit.market, onChange: event => editField('market', event.target.value),
            }, h('option', { value: '' }, '暂不选择'), Object.entries(workflowCountries)
              .map(([code, name]) => h('option', { key: code, value: code }, name + ' ' + code))))),
          field('商品描述（选填）', edit.description, value => editField('description', value), { multiline: true, rows: 2, maxLength: 4000 }),
          skus.map(existingSku),
          edit.skus.map((sku, i) => h('fieldset', { key: i, className: 'amazon-intake-row' },
            h('legend', null, '新增 SKU ' + (i + 1)),
            h('div', { className: 'amazon-intake-sku-fields' },
              field('SKU 编号', sku.code, value => editSku(i, 'code', value), { required: true, maxLength: 80 }),
              field('SKU 名称（选填）', sku.name, value => editSku(i, 'name', value), { maxLength: 180 }),
              field('规格（选填）', sku.size, value => editSku(i, 'size', value), { maxLength: 150 }),
              field('颜色（选填）', sku.color, value => editSku(i, 'color', value), { maxLength: 100 }),
              field('每包装数量（选填）', sku.packQuantity, value => editSku(i, 'packQuantity', value), { type: 'number', min: 1, max: 1000 })),
            h('button', { type: 'button', className: 'amazon-action', disabled: busy,
              onClick: () => editField('skus', edit.skus.filter((_, row) => row !== i)) }, '移除此 SKU'))),
          h('div', { className: 'amazon-review-actions' },
            skus.length + edit.skus.length < 100 && h('button', { type: 'button', className: 'amazon-action', disabled: busy,
              onClick: () => editField('skus', [...edit.skus, { ...emptyIntakeSku }]) }, '添加 SKU'),
            h('button', { type: 'button', className: 'amazon-action', disabled: busy,
              onClick: () => { setEdit(null); requestId.current = null; setFailure(''); } }, '取消编辑'),
            h('button', { type: 'submit', className: 'amazon-action amazon-action--primary', disabled: busy }, '保存商品资料'))));
    }

    function ProductWorkflow({ product, skus, picker, addProduct, onTask, task, running, editorHost }) {
      const defaultMarket = Object.keys(workflowCountries).find(site => product.market === site || product.market === workflowCountries[site]);
      const [country, setCountry] = React.useState(task?.country ?? defaultMarket ?? 'UK');
      const [skuId, setSkuId] = React.useState(skus[0].id);
      const [active, setActive] = React.useState(task?.stage ?? null);
      const [result, setResult] = React.useState(null);
      const [listingResult, setListingResult] = React.useState(null);
      const [versionRequest, setVersionRequest] = React.useState(null);
      const [listingView, setListingView] = React.useState(null);
      const [failure, setFailure] = React.useState('');
      const [feedback, setFeedback] = React.useState('');
      const [saving, setSaving] = React.useState(false);
      const [reload, setReload] = React.useState(0);
      const editorHeading = React.useRef(null);
      const contextMenu = React.useRef(null);
      const sku = skus.find(row => row.id === skuId) ?? skus[0];
      const path = '/api/commerce/workflow-review?' + new URLSearchParams(workflowScope(product, country, sku));
      const listingPath = productListingsPath(workflowScope(product, country));
      const currentPath = React.useRef(null);
      currentPath.current = path;
      const refresh = () => setReload(value => value + 1);
      React.useEffect(() => {
        const controller = new AbortController();
        setFailure('');
        commerceRequest(path, null, controller.signal).then(data => {
          if (!controller.signal.aborted) setResult({ path, data });
        }).catch(error => {
          if (!controller.signal.aborted) {
            setFailure(error.message);
            setResult(null);
          }
        });
        window.addEventListener('focus', refresh);
        return () => { controller.abort(); window.removeEventListener('focus', refresh); };
      }, [path, reload]);
      const listingOpen = active === 'listing';
      React.useEffect(() => {
        if (listingOpen) return;
        const controller = new AbortController();
        commerceRequest(listingPath, null, controller.signal).then(data => {
          if (!controller.signal.aborted) setListingResult({ path: listingPath, data });
        }).catch(error => {
          if (!controller.signal.aborted) setListingResult({ path: listingPath, error: error.message });
        });
        return () => controller.abort();
      }, [listingPath, listingOpen, reload]);
      const stages = result?.path === path ? result.data.stages : null;
      const stage = stages?.[active];
      const [title, Editor] = productWorkflows[active] ?? [];
      const countryName = workflowCountries[country] + ' ' + country;
      const viewingPrevious = listingOpen && listingView === 'previous';

      function focusEditor() {
        if (contextMenu.current) contextMenu.current.open = false;
        requestAnimationFrame(() => editorHeading.current?.focus());
      }
      function selectStage(id) {
        if (active === id && !viewingPrevious) return;
        onTask(country, id);
        setActive(id);
        setVersionRequest(null);
        setListingView(null);
        setFeedback('');
        focusEditor();
      }
      function openListingVersion(kind) {
        if (listingOpen && listingView === kind) {
          focusEditor();
          return;
        }
        onTask(country, 'listing');
        setActive('listing');
        setVersionRequest(request => ({ kind, sequence: (request?.sequence ?? 0) + 1 }));
        setListingView(kind);
        setFeedback('');
        focusEditor();
      }
      function switchCountry(code) {
        if (code === country) return;
        if (task) onTask(code, null);
        setCountry(code);
        setActive(null);
        setVersionRequest(null);
        setListingView(null);
        setFeedback('');
        setFailure('');
      }
      async function decide(decision, note) {
        setSaving(true);
        setFailure('');
        setFeedback('');
        try {
          const data = await commerceRequest(path, { stage: active, fingerprint: stage.fingerprint, decision, note });
          if (path !== currentPath.current) return;
          setResult({ path, data });
          refresh();
          setFeedback(title + (decision === 'approved' ? '已通过检验。' : '已退回修改。'));
        } catch (error) {
          if (path === currentPath.current) {
            setFailure(error.message);
            refresh();
          }
        } finally {
          setSaving(false);
        }
      }
      const editor = Editor && h('section', { id: 'amazon-product-workflow', className: 'amazon-flow-editor', 'aria-label': title },
        h('header', null, h('h3', { tabIndex: -1, ref: editorHeading }, title),
          h('button', { type: 'button', className: 'amazon-action', disabled: saving,
            onClick: () => { setActive(null); setFeedback(''); } }, '关闭详情')),
        feedback && h('p', { role: 'status' }, feedback),
        active !== 'keywords' && h(OperationGuide, { workflow: active }),
        active === 'images' && h('label', null, '图片 SKU', h('select', {
          value: sku.id, disabled: saving, onChange: e => { setSkuId(e.target.value); setFeedback(''); },
        }, skus.map(row => h('option', { key: row.id, value: row.id }, row.code)))),
        stage?.status === 'locked' && h('p', null, '请先准备可用的' + stage.missing.join('、') + '。'),
        stage?.status === 'stale' && h('p', null, '当前产物的上游版本已变化，请重新生成后检验。'),
        viewingPrevious && h('p', null, '上一版为只读，可在版本区打开当前版。'),
        h(Editor, { key: active + ':' + country + (active === 'images' ? ':' + sku.id : '') +
            (listingOpen && versionRequest ? ':' + versionRequest.sequence : ''),
          product, sku: active === 'images' ? sku : undefined, skus, country, workflow: active,
          allowed: !!stage && stage.status !== 'locked', onChange: refresh,
          ...(listingOpen && {
            initialVersion: versionRequest?.kind, onView: setListingView,
            onVersions: snapshot => setListingResult({ path: listingPath, ...snapshot }),
          }) }),
        stage?.pendingDraft && !viewingPrevious && h('p', null, '先保存当前 Listing 草稿，再进行检验。'),
        stage && !viewingPrevious && !stage.pendingDraft && ['review', 'approved', 'returned'].includes(stage.status) &&
          h(WorkflowReview, { key: active + stage.fingerprint + stage.status, stage, busy: saving, onDecision: decide }));
      const scope = h('div', { className: 'amazon-flow-scope' }, picker,
        h('label', null, '站点', h('select', { value: country, disabled: saving,
          onChange: event => switchCountry(event.target.value) },
        Object.entries(workflowCountries).map(([code, name]) => h('option', { key: code, value: code, 'data-market': code }, name + ' ' + code)))),
        !running && addProduct);
      const failureNotice = failure && h('p', { role: 'alert' }, failure);
      const context = running && h('div', { className: 'amazon-scope-actions' },
        h('details', { className: 'amazon-flow-context', ref: contextMenu },
          h('summary', null, product.name + ' · ' + countryName),
          h('div', { className: 'amazon-flow-context-panel' }, scope,
            h(ListingVersions, { snapshot: listingResult?.path === listingPath ? listingResult : null, countryName,
              view: listingOpen ? listingView : null, disabled: saving, onSelect: openListingVersion }))),
        addProduct);
      return h(React.Fragment, null,
        !running && h(React.Fragment, null, h('h2', { className: 'amazon-flow-title' }, '运营流程'), scope, failureNotice),
        h(WorkflowTasks, { stages, active, onSelect: selectStage, disabled: saving, compact: running }),
        editorHost && (running || editor) && createPortal(h(React.Fragment, null, context, running && failureNotice, editor), editorHost));
    }

    function catalogKey(product) {
      return JSON.stringify([product.workspace_id, product.id]);
    }

    function mergeCatalogProducts(previous, added) {
      const byKey = new Map((previous ?? []).map(item => [catalogKey(item), item]));
      for (const item of added) byKey.set(catalogKey(item), item);
      return [...byKey.values()];
    }

    function ChatWorkflow({ getChats, subscribe, onSelect, onTask, onSession, openTaskChat, bindNewChat, sessionList, workspaceList }) {
      const marker = React.useRef(null);
      const launchBounds = React.useRef(null);
      const nativeSession = React.useRef(null);
      const [seats, setSeats] = React.useState(null);
      const [catalog, setCatalog] = React.useState(null);
      const [detail, setDetail] = React.useState(null);
      const [detailRevision, setDetailRevision] = React.useState(0);
      const [error, setError] = React.useState('');
      const [nextOffset, setNextOffset] = React.useState(null);
      const [offset, setOffset] = React.useState(0);
      const [session, setSession] = React.useState(null);
      const [intakeFor, setIntakeFor] = React.useState(undefined);
      const [intakeEnabled, setIntakeEnabled] = React.useState(false);
      const chats = React.useSyncExternalStore(subscribe, getChats);
      const sessions = React.useSyncExternalStore(sessionList.subscribe, sessionList.getSnapshot);
      const workspaces = React.useSyncExternalStore(workspaceList.subscribe, workspaceList.getSnapshot);
      const sessionSummary = sessions.byId[session];
      const catalogUpdatedAt = sessionSummary?.running ? null : sessionSummary?.updatedAt;
      const chat = chats[session ?? ''];
      const selected = chat?.product;
      const chosen = selected ? catalogKey(selected) : '';
      // A native chat can render its active shell while a blank session is still loading.
      const running = !!chat?.task || (session !== null && sessions.byId[session]?.blank === false);
      React.useLayoutEffect(() => {
        const root = marker.current?.closest('[data-phase]');
        if (!root) return;
        const board = document.createElement('div');
        board.className = 'amazon-chat-flow-host';
        const editor = document.createElement('div');
        editor.className = 'amazon-chat-task-host';
        const intake = document.createElement('div');
        intake.className = 'amazon-chat-task-host amazon-chat-intake-host';
        const sidebar = document.createElement('div');
        function sync() {
          const body = root.querySelector('[data-conversation-content]');
          const id = body?.dataset.conversationSession ?? null;
          const phase = body?.dataset.contentPhase ?? 'hero';
          nativeSession.current = id;
          setSession(id);
          if (id) setIntakeFor(current => {
            if (current?.session === null) return { ...current, session: id };
            return current?.session === id ? current : undefined;
          });
          onSession(id, phase);
          const sidebarWorkspace = document.querySelector('[data-slot="sidebar.workspaces"]');
          if (sidebarWorkspace && sidebar.nextElementSibling !== sidebarWorkspace) sidebarWorkspace.before(sidebar);
        }
        const observer = new MutationObserver(sync);
        observer.observe(root, { childList: true, subtree: true, attributes: true,
          attributeFilter: ['data-conversation-session', 'data-content-phase'] });
        const nativeSidebar = document.querySelector('[data-slot="sidebar"]');
        if (nativeSidebar) observer.observe(nativeSidebar, { childList: true, subtree: true });
        sync();
        setSeats({ board, editor, intake, sidebar, root });
        return () => { observer.disconnect(); board.remove(); editor.remove(); intake.remove(); sidebar.remove(); };
      }, []);
      React.useLayoutEffect(() => {
        if (!seats) return;
        const { board, editor, intake, root } = seats;
        let anchoredBody;
        let movement = [];
        const updateClearance = () => {
          if (anchoredBody) anchoredBody.style.setProperty('--amazon-flow-clearance', (board.offsetHeight + 24) + 'px');
        };
        const resize = new ResizeObserver(updateClearance);
        function place() {
          const body = root.querySelector('[data-conversation-content]');
          const scroll = body?.querySelector('[data-conversation-scroll]');
          if (!scroll) return;
          const composer = scroll.querySelector('[data-composer-seat]');
          const target = running ? body : scroll;
          const leavingLauncher = running && board.parentElement === scroll;
          const previous = launchBounds.current ?? (leavingLauncher ? workflowCardBounds(board) : null);
          if (board.parentElement !== target) {
            if (running) target.append(board);
            else if (composer?.parentElement === scroll) composer.before(board);
            else scroll.prepend(board);
          }
          if (composer?.parentElement === scroll) {
            if (editor.nextElementSibling !== composer) composer.before(editor);
            if (intake.nextElementSibling !== editor) editor.before(intake);
            if (!running && board.nextElementSibling !== intake) intake.before(board);
          }
          if (!running) return;
          if (anchoredBody !== body) {
            anchoredBody?.style.removeProperty('--amazon-flow-clearance');
            anchoredBody = body;
            resize.observe(board);
            updateClearance();
          }
          launchBounds.current = null;
          if (previous) movement = animateWorkflowCards(board, previous);
        }
        const observer = new MutationObserver(place);
        observer.observe(root, { childList: true, subtree: true });
        place();
        return () => {
          observer.disconnect();
          resize.disconnect();
          for (const animation of movement) animation.cancel();
          anchoredBody?.style.removeProperty('--amazon-flow-clearance');
        };
      }, [seats, running]);
      const enabled = !!catalog;
      React.useEffect(() => {
        if (enabled) return bindNewChat(setError);
      }, [enabled]);
      React.useEffect(() => {
        const controller = new AbortController();
        fetch(catalogPath + '?offset=' + offset, { signal: controller.signal })
          .then(response => {
            if (response.status === 404) return null;
            if (!response.ok) throw new Error('无法加载运营商品。');
            return response.json();
          })
          .then(value => {
            if (!value?.quantityEditing || controller.signal.aborted) return;
            setIntakeEnabled(value.catalogIntake === true);
            setNextOffset(value.nextOffset);
            setCatalog(previous => mergeCatalogProducts(previous, value.products));
          })
          .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
        return () => controller.abort();
      }, [offset, catalogUpdatedAt]);
      React.useEffect(() => {
        setError('');
        if (!chosen) return;
        const [workspace, product] = JSON.parse(chosen);
        const controller = new AbortController();
        commerceRequest(catalogPath + '?' + new URLSearchParams({ workspace, product }), null, controller.signal)
          .then(value => { if (!controller.signal.aborted) setDetail(value); })
          .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
        return () => controller.abort();
      }, [chosen, detailRevision, catalogUpdatedAt]);
      const items = catalog ?? [];
      const products = selected && !items.some(item => catalogKey(item) === chosen) ? [selected, ...items] : items;
      const picker = h(React.Fragment, null,
        h('label', null, '商品', h('select', { value: chosen, onChange: event => {
          setError('');
          setDetail(null);
          setIntakeFor(undefined);
          onSelect(session, products.find(item => catalogKey(item) === event.target.value) ?? null);
        } }, h('option', { value: '' }, '选择商品'),
        products.map(product => h('option', { key: catalogKey(product), value: catalogKey(product) }, product.name)))),
        nextOffset !== null && h('button', { type: 'button', className: 'amazon-action',
          disabled: offset === nextOffset, onClick: () => setOffset(nextOffset) }, '加载更多商品'));
      const current = detail && catalogKey(detail.product) === chosen ? detail : null;
      const activeIntake = intakeFor?.session === session ? intakeFor : null;
      const canSupplement = current?.product.intake_revision != null;
      const addProduct = intakeEnabled && h(React.Fragment, null,
        h('button', { type: 'button', className: 'amazon-action', disabled: !!activeIntake,
          onClick: () => setIntakeFor({ session }) }, '添加商品'),
        canSupplement && h('button', { type: 'button', className: 'amazon-action', disabled: !!activeIntake,
          onClick: () => setIntakeFor({ session, target: chosen }) }, '补充商品资料'));
      const scopePlaceholder = h(React.Fragment, null, h('div', { className: 'amazon-flow-scope' }, picker, addProduct),
        chosen && !error && h('p', { role: 'status' }, current ? '添加 SKU 后即可开始运营任务。' : '正在读取商品…'));
      const errorNotice = error && h('p', { role: 'alert' }, error);
      const closeIntake = () => setIntakeFor(undefined);
      const mergeProducts = added => setCatalog(previous => mergeCatalogProducts(previous, added));
      const intake = seats && activeIntake && createPortal(activeIntake.target ? (
        canSupplement && activeIntake.target === chosen && h(CatalogDraftEditor, { key: chosen, session,
          entry: current, created: activeIntake.created, onClose: closeIntake,
          onChanged: updated => {
            if (updated) {
              mergeProducts([updated]);
              onSelect(session, updated);
            }
            setDetailRevision(value => value + 1);
          },
        })) : h(CatalogIntake, { session, onClose: closeIntake, onSaved: mergeProducts,
        onCreate: item => {
          const targetSession = session ?? nativeSession.current;
          mergeProducts([item]);
          setDetail(null);
          onSelect(targetSession, item);
          setIntakeFor({ session: targetSession, target: catalogKey(item), created: true });
        },
        onUse: item => {
          setDetail(null);
          onSelect(session ?? nativeSession.current, item);
          closeIntake();
        },
      }), seats.intake);
      const board = seats && (catalog || error) && createPortal(
        h('section', { className: 'amazon-flow', 'aria-label': '产品运营流程', 'data-placement': running ? 'side' : 'center' },
          h('style', null, actionCss + flowCss),
          current?.skus.length ? h(ProductWorkflow, { key: JSON.stringify([session, chosen]), product: current.product,
            skus: current.skus, picker, addProduct, task: chat?.task, running, editorHost: seats.editor,
            onTask: (country, stage) => {
              if (!running) launchBounds.current = workflowCardBounds(seats.board);
              onTask(session, current.product, country, stage).catch(failure => {
                launchBounds.current = null;
                setError(failure.message);
              });
            } }) :
            h(React.Fragment, null,
              !running && h(React.Fragment, null, h('h2', { className: 'amazon-flow-title' }, '运营流程'), scopePlaceholder),
              h(WorkflowTasks, { disabled: true, compact: running,
                emptyStatus: chosen ? current ? '无可用 SKU' : '读取中' : '待选商品' }),
              running && createPortal(scopePlaceholder, seats.editor)),
          running && errorNotice ? createPortal(errorNotice, seats.editor) : errorNotice), seats.board);
      const taskChats = Object.entries(chats).filter(([id, entry]) => id && entry.task && entry.product &&
        (sessions.byId[id] || !entry.task.hasConversation) && !workspaces.archivedSessionIds.includes(id)).reverse();
      const nav = seats && enabled && taskChats.length > 0 && createPortal(
        h('nav', { className: 'amazon-task-chats', 'aria-label': '任务聊天' }, h('h2', null, '任务聊天'),
          taskChats.map(([id, entry]) => h('button', { key: id, type: 'button', 'aria-current': id === session ? 'page' : undefined,
            title: entry.product.name, onClick: () => openTaskChat(id).catch(failure => setError(failure.message)) },
          h('span', null, [workflowCountries[entry.task.country], productWorkflows[entry.task.stage]?.[0] ?? '运营流程'].join(' / ')),
          h('small', null, entry.product.name)))), seats.sidebar);
      return h(React.Fragment, null, h('span', { ref: marker, hidden: true }), board, nav, intake);
    }

    function MigratedCatalog({ listing, offset, setOffset, onChat, onWorkflow, initialProduct }) {
      const [selected, setSelected] = React.useState(initialProduct ?? null);
      const [detail, setDetail] = React.useState(null);
      const [failure, setFailure] = React.useState('');
      const [editingSku, setEditingSku] = React.useState(null);
      const [archiveOpen, setArchiveOpen] = React.useState(false);
      const [chatPending, setChatPending] = React.useState(false);
      const [chatError, setChatError] = React.useState('');
      React.useEffect(() => {
        if (!selected) return;
        const controller = new AbortController();
        const query = new URLSearchParams({ product: selected.id, workspace: selected.workspace_id });
        fetch(catalogPath + '?' + query, { signal: controller.signal })
          .then(async response => {
            if (!response.ok) throw new Error('读不到此产品，请返回列表重试。');
            const value = await response.json();
            if (!controller.signal.aborted) setDetail(value);
          })
          .catch(error => { if (!controller.signal.aborted) setFailure(error.message); });
        return () => controller.abort();
      }, [selected]);
      const button = (text, action, key) => h('button', { key, type: 'button', className: 'amazon-action', onClick: action }, text);
      const text = key => row => row[key] ?? '—';
      async function openQuantityChat(sku) {
        setChatPending(true);
        setChatError('');
        try {
          await onChat(detail.product, sku);
        } catch (error) {
          setChatError(error.message);
        } finally {
          setChatPending(false);
        }
      }
      let content;
      if (selected) {
        content = h(React.Fragment, null,
          h('button', { type: 'button', className: 'amazon-action', disabled: chatPending, onClick: () => {
            setSelected(null);
            setDetail(null);
            setFailure('');
            setEditingSku(null);
            setArchiveOpen(false);
            setChatError('');
          } }, '返回产品列表'),
          h('h1', null, detail?.product.name ?? selected.name ?? '商品详情'),
          failure ? h('p', { role: 'alert' }, failure) : detail ? h(React.Fragment, null,
            h('p', null, [detail.product.workspace_name, detail.product.brand, detail.product.market].filter(Boolean).join(' · ')),
            h('button', { type: 'button', className: 'amazon-action', 'aria-expanded': archiveOpen,
              onClick: () => setArchiveOpen(!archiveOpen) }, archiveOpen ? '关闭产品档案' : '查看产品档案'),
            archiveOpen && h(ArchivePanel, { key: detail.product.id, product: detail.product }),
            detail.product.description && h('p', { style: { whiteSpace: 'pre-wrap' } }, detail.product.description),
            listing.quantityEditing && (detail.skus.length > 0 || detail.product.intake_revision != null) &&
              h('button', { type: 'button', className: 'amazon-action', style: { marginLeft: 8 },
                onClick: () => onWorkflow(detail.product) }, detail.skus.length > 0 ? '在对话中运营' : '在对话中打开'),
            h('h2', null, 'SKU'),
            catalogTable([['编码', text('code')], ['名称', text('name')],
              ['每包装数量', text('pack_quantity')], ['规格原文', text('attributes')],
              ...(listing.quantityEditing ? [['包装数量操作', row => h('details', null,
                h('summary', { className: 'amazon-action', 'aria-label': row.code + ' 数量操作' }, '数量操作'),
                h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 } },
                  h('button', { type: 'button', className: 'amazon-action', disabled: chatPending, onClick: () => openQuantityChat(row) }, '在对话中修改数量'),
                  button('生成修改命令', () => setEditingSku(row))))]] : [])],
            detail.skus, 'id'),
            chatError && h('p', { role: 'alert' }, chatError),
            editingSku && h(QuantityCommand, { key: editingSku.id, product: detail.product, sku: editingSku }),
            h('h2', null, '项目来源'),
            catalogTable([['文件名', text('filename')], ['类型', text('mime_type')], ['字节数', text('size')],
              ...(detail.attachments ? [['原件', asset => h(AttachmentDownload, { asset, product: detail.product })]] : [])],
            detail.sources, 'id'),
            detail.truncated && h('p', null, 'SKU 和来源各最多显示 100 条。'))
            : h('p', { role: 'status' }, '正在读取产品…'));
      } else {
        content = h(React.Fragment, null, h('h1', null, '迁移产品库'),
          listing.products.length ? catalogTable([
            ['产品', row => button(row.name, () => setSelected(row))],
            ['项目', text('workspace_name')], ['品牌', text('brand')], ['站点', text('market')],
          ], listing.products, 'id') : h('p', null, '此页没有产品。'),
          h('div', { style: { display: 'flex', gap: 8, marginTop: 12 } },
            offset > 0 && button('上一页', () => setOffset(offset - 50)),
            listing.nextOffset !== null && button('下一页', () => setOffset(listing.nextOffset))));
      }
      return h('div', { style: { padding: '12px 24px 28px', overflow: 'auto', minHeight: 0 } }, content);
    }
    function DataPanel({ onBack, onChat, onWorkflow, initialProduct }) {
      const [offset, setOffset] = React.useState(0);
      const [catalog, setCatalog] = React.useState(null);
      const [showDemo, setShowDemo] = React.useState(false);
      React.useEffect(() => {
        const controller = new AbortController();
        setCatalog(null);
        fetch(catalogPath + '?offset=' + offset, { signal: controller.signal })
          .then(async response => {
            if (response.status === 404) return { enabled: false };
            if (!response.ok) return { error: '无法加载迁移产品库。' };
            return { enabled: true, listing: await response.json() };
          })
          .then(value => { if (!controller.signal.aborted) setCatalog(value); })
          .catch(() => { if (!controller.signal.aborted) setCatalog({ error: '无法连接数据服务。' }); });
        return () => controller.abort();
      }, [offset]);
      const demo = catalog?.enabled === false || showDemo;
      return h('section', { style: { height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', background: '#fff', color: '#232925' } },
        h('style', null, actionCss),
        h('header', { style: { minHeight: 58, padding: '12px 24px', borderBottom: '1px solid #e6e9e6', display: 'flex', alignItems: 'center', gap: 12 } },
          h(DataIcon), h('strong', { style: { fontSize: 14 } }, '数据管理'),
          h('span', { style: { marginLeft: 'auto', fontSize: 11, color: '#626f65' } },
            demo ? '示例模式' : catalog?.enabled
              ? (catalog.listing.quantityEditing ? '演练库 · 可修改包装数量' : '迁移演练库 · 只读') : ''),
          catalog?.enabled && h('button', { type: 'button', onClick: () => setShowDemo(!showDemo), className: 'amazon-action' },
            showDemo ? '查看迁移产品' : '查看示例文案'),
          h('button', { type: 'button', onClick: onBack, className: 'amazon-action' }, '返回对话')),
        demo ? h('iframe', { title: '电商数据管理', src: '/commerce/data', sandbox: 'allow-scripts allow-forms allow-downloads', style: { border: 0, width: '100%', flex: '1 1 0', minHeight: 0 } })
          : catalog?.enabled ? h(MigratedCatalog, { listing: catalog.listing, offset, setOffset, onChat, onWorkflow, initialProduct })
            : h('p', { role: catalog?.error ? 'alert' : 'status', style: { padding: '16px 24px' } },
              catalog?.error ?? '正在检查数据连接…'));
    }
    return {
      inject: ['slots', 'layout', 'sessions', 'workspaces', 'uiWorkspace', 'remote.commands'],
      apply(ctx) {
        let requestedProduct = null;
        let workflowSession = null;
        const taskChatKey = 'amazon-workbench.task-chats';
        let workflowChats = {};
        try {
          workflowChats = Object.fromEntries(Object.entries(JSON.parse(window.localStorage.getItem(taskChatKey) ?? '{}'))
            .filter(([id, entry]) => /^session-[a-f0-9-]+$/u.test(id) && entry?.product));
        } catch {
          // The workbench can still keep the current browser's task state in memory.
        }
        const workflowListeners = new Set();
        const getChats = () => workflowChats;
        const listSource = service => ({
          subscribe: listener => ctx.get(service).list.subscribe(listener),
          getSnapshot: () => ctx.get(service).list.getSnapshot(),
        });
        const sessionList = listSource('sessions');
        const workspaceList = listSource('workspaces');
        function subscribe(listener) {
          workflowListeners.add(listener);
          return () => workflowListeners.delete(listener);
        }
        function updateChat(id, entry) {
          const { product, task } = entry;
          const selection = product && { workspace_id: product.workspace_id, id: product.id, name: product.name };
          workflowChats = { ...workflowChats, [id ?? '']: { product: selection, task } };
          for (const listener of workflowListeners) listener();
          try {
            const saved = Object.entries(workflowChats).filter(([key, value]) => key && value.product);
            window.localStorage.setItem(taskChatKey, JSON.stringify(Object.fromEntries(saved)));
          } catch {
            // Storage can be disabled by the browser.
          }
        }
        function selectWorkflowProduct(id, product) {
          const previous = workflowChats[id ?? ''];
          const same = product && previous?.product && catalogKey(product) === catalogKey(previous.product);
          const task = previous?.task;
          updateChat(id, { product, task: task && (same ? task : { ...task, stage: null }) });
        }
        function openChat(id) { ctx.get('uiWorkspace').openSession(id); }
        function bindSession(id, phase) {
          if (!id) return;
          if (id !== workflowSession) {
            workflowSession = id;
            const { '': pending, ...bound } = workflowChats;
            if (pending?.product && !bound[id]) {
              workflowChats = bound;
              updateChat(id, pending);
            }
          }
          const entry = workflowChats[id];
          if (phase === 'active' && entry?.task && !entry.task.hasConversation) {
            updateChat(id, { ...entry, task: { ...entry.task, hasConversation: true } });
          }
        }
        async function createFreshChat(beforeOpen) {
          const signal = ctx.layout.beginNavigation();
          const workspaces = ctx.get('workspaces');
          const current = workspaces.list.getSnapshot().items.find(workspace => workspace.sessionIds.includes(workflowSession));
          const workspace = current ?? await workspaces.initializeDefault(signal);
          if (signal.aborted) return;
          if (!workspace) throw new Error('请先在 Harness 中初始化默认工作区。');
          const id = await ctx.get('sessions').create({ workspaceId: workspace.workspaceId });
          if (signal.aborted) return;
          beforeOpen?.(id);
          openChat(id);
        }
        async function rememberTask(id, product, country, stage) {
          const summary = sessionList.getSnapshot()?.byId[id];
          const hasConversation = workflowChats[id]?.task?.hasConversation || summary?.blank === false;
          const entry = { product, task: { country, stage, hasConversation } };
          if (id) updateChat(id, entry);
          else await createFreshChat(created => updateChat(created, entry));
        }
        async function openTaskChat(id) {
          if (workspaceList.getSnapshot().archivedSessionIds.includes(id)) return;
          if (sessionList.getSnapshot().byId[id]) {
            openChat(id);
            return;
          }
          const entry = workflowChats[id];
          if (!entry?.task || entry.task.hasConversation) return;
          // Harness may discard a blank Session at restart. Its task can be restored without a transcript.
          await createFreshChat(created => {
            const { [id]: _discarded, ...otherChats } = workflowChats;
            workflowChats = otherChats;
            updateChat(created, entry);
          });
        }
        function bindNewChat(onError) {
          function onClick(event) {
            const button = event.target.closest?.('[data-slot="sidebar"] button');
            // Harness reuses a blank session. A blank workbench session may already contain a selected task.
            if (!button || ![...button.classList].some(name => name.endsWith('_newSession') || name.endsWith('_brand'))) return;
            if (event.target.closest('[data-copy-version]')) return;
            const list = ctx.get('sessions').list.getSnapshot();
            const archived = ctx.get('workspaces').list.getSnapshot().archivedSessionIds;
            if (!Object.entries(workflowChats).some(([id, entry]) => entry.task && list.byId[id]?.blank && !archived.includes(id))) return;
            event.preventDefault();
            event.stopPropagation();
            createFreshChat().catch(failure => onError(failure.message));
          }
          document.addEventListener('click', onClick, true);
          return () => document.removeEventListener('click', onClick, true);
        }
        function openWorkflow(product) {
          selectWorkflowProduct(workflowSession, product);
          ctx.layout.selectPanel(null);
        }
        function openProduct(href) {
          const product = productFromQuery(href.slice(2));
          if (!product) return;
          requestedProduct = product;
          ctx.layout.selectPanel(panelId);
        }
        async function openQuantityChat(product, sku) {
          const signal = ctx.layout.beginNavigation();
          const workspace = await ctx.get('workspaces').initializeDefault(signal);
          if (signal.aborted) return;
          if (!workspace) throw new Error('请先在 Harness 中初始化默认工作区。');
          const sessionId = await ctx.get('sessions').create({ workspaceId: workspace.workspaceId });
          if (signal.aborted) return;
          const command = ['/quantity-sku', product.workspace_id, product.id, sku.id].join(' ');
          const response = await ctx.get('remote').commands.execute(sessionId, command, [], signal);
          if (signal.aborted) return;
          const result = response.ok && response.value?.result;
          if (!result) throw new Error('无法打开 SKU 对话，请重试。');
          if (result.kind === 'error') throw new Error(result.text);
          ctx.get('uiWorkspace').openSession(sessionId);
        }
        ctx.on('command/executed', (sessionId, name, result) => {
          if (name !== 'pack-quantity' || !result.text) return;
          const scope = ctx.get('sessions').scope(sessionId);
          const conversation = scope?.get('conversation');
          conversation?.input.for(scope).notify(result.kind === 'error' ? 'error' : 'info', result.text);
        });
        ctx.effect(() => {
          const receive = async event => {
            const frame = document.querySelector('iframe[title="电商数据管理"]');
            if (!frame || event.source !== frame.contentWindow || event.origin !== 'null') return;
            const message = event.data;
            if (message?.type !== 'listing-request' || !Number.isSafeInteger(message.requestId)) return;
            let reply;
            try {
              if (!['read', 'save', 'download'].includes(message.body?.action) || !['uk', 'de'].includes(message.body.id)) throw new Error('无效的 Listing 操作');
              const isDownload = message.body.action === 'download';
              const body = JSON.stringify({ ...message.body, action: isDownload ? 'read' : message.body.action });
              if (body.length > 100000) throw new Error('文案过大');
              const response = await fetch('/api/commerce/listing', {
                method: 'POST', headers: { 'content-type': 'application/json' }, body,
              });
              const result = await response.json();
              if (!response.ok) throw new Error(result.error || '无法读取保存状态，请刷新登录后重试');
              if (isDownload) {
                if (!result.entry) throw new Error('该版本不存在，请先保存 HTML');
                if (result.entry.hash !== message.body.hash) throw new Error('保存版本已变化，请关闭并重新预览后下载');
                const url = URL.createObjectURL(new Blob([result.entry.html], { type: 'text/html;charset=utf-8' }));
                const link = document.createElement('a');
                link.href = url;
                link.download = `Listing-DEMO-GY-20-${message.body.id.toUpperCase()}${message.body.previous ? '-previous' : ''}.html`;
                document.body.append(link);
                link.click();
                link.remove();
                setTimeout(() => URL.revokeObjectURL(url), 30000);
              }
              reply = { result };
            } catch (error) { reply = { error: error.message }; }
            frame.contentWindow.postMessage({ type: 'listing-result', requestId: message.requestId, ...reply }, '*');
          };
          window.addEventListener('message', receive);
          return () => window.removeEventListener('message', receive);
        });
        ctx.slots.inject('sidebar.brand.mark', () => ctx.slots.register({ name: 'sidebar.brand.mark' }, Mark));
        ctx.slots.inject('sidebar.brand.name', () => ctx.slots.register({ name: 'sidebar.brand.name' }, Brand));
        ctx.slots.inject('conversation.hero.brand.mark', () => ctx.slots.register({ name: 'conversation.hero.brand.mark' }, Mark));
        ctx.slots.inject('conversation.header.leading', () => ctx.slots.register({
          name: 'conversation.header.leading',
          inject: () => ({ getChats, subscribe, onSelect: selectWorkflowProduct, onTask: rememberTask, openTaskChat, bindNewChat,
            onSession: bindSession, sessionList, workspaceList }),
        }, ChatWorkflow));
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock', id: 'amazon-quantity-scope', order: -10,
          inject: sessionId => ({ sessionId, onOpenProduct: openProduct, sessionList }),
        }, QuantityScope));
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: panelId, inject: () => ({
            onBack: () => { requestedProduct = null; ctx.layout.selectPanel(null); },
            onChat: openQuantityChat, onWorkflow: openWorkflow, initialProduct: requestedProduct,
          }),
        }, DataPanel));
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: panelId, label: '数据管理', order: -100,
        }, DataIcon));
        ctx.effect(() => installConversationEntry(ctx.layout));
        // This pinned Harness version hardcodes its title suffix; no public title setting exists.
        ctx.effect(() => {
          const update = () => {
            if (document.title.includes('DeepSeek Harness')) document.title = document.title.replaceAll('DeepSeek Harness', 'Amazon 运营 Agent');
          };
          update();
          const observer = new MutationObserver(update);
          observer.observe(document.querySelector('title'), { childList: true, subtree: true, characterData: true });
          return () => observer.disconnect();
        });
      },
    };
  },
});
