// Native Harness client module. Dependencies are supplied by its module table.
window.__ModuleLoader__.load({
  id: 'amazon-agent-harness-p0',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const panelId = 'amazon-data';
    function Mark({ size = 24 }) {
      return h('span', { style: { color: '#326957', fontSize: size, fontWeight: 650, letterSpacing: '-2px' } }, 'a/');
    }
    function Brand() {
      return h('span', { style: { fontSize: 15, fontWeight: 600, color: 'inherit', whiteSpace: 'nowrap' } }, 'Amazon 运营 Agent');
    }
    function DataIcon() {
      return h('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, 'aria-hidden': true },
        h('path', { d: 'M4 5h16v14H4z M4 10h16 M10 10v9' }));
    }
    const catalogPath = '/api/commerce/migrated-products';
    const archivePath = '/api/commerce/migrated-product-archive';
    const actionStyle = { color: '#326957', padding: '6px 10px', border: '1px solid #e0e6dc', borderRadius: 6, background: '#f8faf6', fontSize: 12 };
    const cellStyle = { padding: '10px 12px', borderBottom: '1px solid #e6e9e6', textAlign: 'left', overflowWrap: 'anywhere' };
    function QuantityScope({ sessionId }) {
      const [scope, setScope] = React.useState(null);
      React.useEffect(() => {
        if (!sessionId) return;
        const controller = new AbortController();
        const query = new URLSearchParams({ session: sessionId });
        fetch('/api/commerce/quantity-scope?' + query, { signal: controller.signal })
          .then(response => response.ok ? response.json() : null)
          .then(value => {
            if (!controller.signal.aborted) setScope(value && { sessionId, ...value });
          })
          .catch(() => { if (!controller.signal.aborted) setScope(null); });
        return () => controller.abort();
      }, [sessionId]);
      if (!scope || scope.sessionId !== sessionId) return null;
      return h('p', {
        role: 'status', 'aria-label': '当前对话 SKU',
        style: { margin: '0 0 8px', padding: '6px 10px', fontSize: 12, color: '#326957', overflowWrap: 'anywhere' },
      }, [scope.workspaceName, scope.productName, `SKU ${scope.skuCode}`].join(' / '));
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
            style: { ...actionStyle, fontWeight: position === index ? 650 : 400 },
            onClick: () => setIndex(position),
          }, `${position === 0 ? '当前版' : '上一版'} v${version.version}`))),
        h(ArchiveSnapshot, { key: versions[index].version, version: versions[index] }));
    }
    const keywordCategories = { unclassified: '未分类', core: '核心词', 'long-tail': '长尾词', competitor: '竞品词', negative: '否定词' };
    function KeywordLibrary({ product, country }) {
      const [library, setLibrary] = React.useState(null);
      const [source, setSource] = React.useState('');
      const [terms, setTerms] = React.useState('');
      const [filter, setFilter] = React.useState('');
      const [limit, setLimit] = React.useState(50);
      const [busy, setBusy] = React.useState(false);
      const [message, setMessage] = React.useState('');
      const retry = React.useRef(null);
      const endpoint = '/api/commerce/keywords?' + new URLSearchParams({ workspace: product.workspace_id, product: product.id, country });
      async function request(options) {
        const response = await fetch(endpoint, options);
        const value = await response.json();
        if (!response.ok) throw new Error(value.error ?? '关键词请求失败。');
        return value;
      }
      React.useEffect(() => {
        const controller = new AbortController();
        request({ signal: controller.signal }).then(value => {
          if (!controller.signal.aborted) setLibrary(value);
        }).catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
        return () => controller.abort();
      }, [endpoint]);
      async function save(edit) {
        const data = { ...edit, revision: library.revision };
        const fingerprint = JSON.stringify(data);
        if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, id: crypto.randomUUID() };
        setBusy(true);
        setMessage('');
        try {
          const result = await request({ method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ...data, operationId: retry.current.id }) });
          setLibrary(await request());
          retry.current = null;
          setMessage(edit.action === 'import' ? `新增 ${result.added} 条，跳过重复 ${result.duplicates} 条。` : '分类已保存。');
        } catch (error) {
          setMessage(error.message);
        } finally {
          setBusy(false);
        }
      }
      const entries = library?.entries.filter(entry => !filter || entry.category === filter) ?? [];
      return h('section', { 'aria-label': '站点关键词库' },
        h('p', { role: 'status' }, message || (library ? `共 ${library.entries.length} 条关键词` : '正在读取关键词…')),
        library && h(React.Fragment, null,
          h('form', { onSubmit: event => { event.preventDefault(); if (!busy) save({ action: 'import', source, text: terms }); } },
            h('label', null, '来源 ', h('input', { value: source, required: true, maxLength: 200, onChange: e => setSource(e.target.value) })),
            h('label', { style: { display: 'block' } }, '关键词（每行一条）',
              h('textarea', { rows: 5, value: terms, required: true, maxLength: 60000, style: { display: 'block', width: '100%' },
                onChange: e => setTerms(e.target.value) })),
            h('button', { type: 'submit', disabled: busy, style: actionStyle }, '导入关键词')),
          h('label', null, '筛选分类 ', h('select', { value: filter, onChange: e => { setFilter(e.target.value); setLimit(50); } },
            h('option', { value: '' }, '全部'), Object.entries(keywordCategories).map(([key, label]) => h('option', { key, value: key }, label)))),
          catalogTable([['关键词', row => row.term], ['来源', row => row.source.label + ' · 第 ' + row.source.line + ' 行'],
            ['分类', row => h('select', { value: row.category, disabled: busy, 'aria-label': '分类 ' + row.term,
              onChange: e => save({ action: 'classify', key: row.key, category: e.target.value }) },
            Object.entries(keywordCategories).map(([key, label]) => h('option', { key, value: key }, label)))]], entries.slice(0, limit), 'key'),
          limit < entries.length && h('button', { type: 'button', style: actionStyle, onClick: () => setLimit(limit + 50) }, '查看更多')));
    }
    function KeywordPanel({ product }) {
      const countries = ['DE', 'ES', 'FR', 'IT', 'UK'];
      const [country, setCountry] = React.useState(countries.includes(product.market) ? product.market : 'UK');
      return h(React.Fragment, null,
        h('label', null, '关键词站点 ', h('select', { value: country, onChange: e => setCountry(e.target.value) },
          countries.map(code => h('option', { key: code, value: code }, code)))),
        h(KeywordLibrary, { key: country, product, country }));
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
        h('button', { type: 'button', disabled: busy, style: actionStyle, onClick: download,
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
        command && h('button', { type: 'button', style: actionStyle, onClick: async () => {
          try { await navigator.clipboard.writeText(command); setCopied(true); }
          catch { setCopied(false); }
        } }, copied ? '已复制' : '复制聊天命令'),
        h('small', null, '把命令粘贴到聊天并发送。每个对话对应一个产品。'));
    }
    function MigratedCatalog({ listing, offset, setOffset, onChat }) {
      const [selected, setSelected] = React.useState(null);
      const [detail, setDetail] = React.useState(null);
      const [failure, setFailure] = React.useState('');
      const [editingSku, setEditingSku] = React.useState(null);
      const [archiveOpen, setArchiveOpen] = React.useState(false);
      const [keywordsOpen, setKeywordsOpen] = React.useState(false);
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
      const button = (text, action, key) => h('button', { key, type: 'button', style: actionStyle, onClick: action }, text);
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
          h('button', { type: 'button', style: actionStyle, disabled: chatPending, onClick: () => {
            setSelected(null);
            setDetail(null);
            setFailure('');
            setEditingSku(null);
            setArchiveOpen(false);
            setKeywordsOpen(false);
            setChatError('');
          } }, '返回产品列表'),
          h('h1', null, selected.name),
          failure ? h('p', { role: 'alert' }, failure) : detail ? h(React.Fragment, null,
            h('p', null, [detail.product.workspace_name, detail.product.brand, detail.product.market].filter(Boolean).join(' · ')),
            h('button', { type: 'button', style: actionStyle, 'aria-expanded': archiveOpen,
              onClick: () => setArchiveOpen(!archiveOpen) }, archiveOpen ? '关闭产品档案' : '查看产品档案'),
            archiveOpen && h(ArchivePanel, { key: detail.product.id, product: detail.product }),
            listing.quantityEditing && h('button', { type: 'button', style: actionStyle, 'aria-expanded': keywordsOpen,
              onClick: () => setKeywordsOpen(!keywordsOpen) }, keywordsOpen ? '关闭关键词库' : '打开关键词库'),
            keywordsOpen && h(KeywordPanel, { key: detail.product.id, product: detail.product }),
            detail.product.description && h('p', { style: { whiteSpace: 'pre-wrap' } }, detail.product.description),
            h('h2', null, 'SKU'),
            catalogTable([['编码', text('code')], ['名称', text('name')],
              ['每包装数量', text('pack_quantity')], ['规格原文', text('attributes')],
              ...(listing.quantityEditing ? [['包装数量操作', row => h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
                h('button', { type: 'button', style: actionStyle, disabled: chatPending, onClick: () => openQuantityChat(row) }, '在对话中修改数量'),
                button('生成修改命令', () => setEditingSku(row)))]] : [])],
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
    function DataPanel({ onBack, onChat }) {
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
        h('header', { style: { minHeight: 58, padding: '12px 24px', borderBottom: '1px solid #e6e9e6', display: 'flex', alignItems: 'center', gap: 12 } },
          h(DataIcon), h('strong', { style: { fontSize: 14 } }, '数据管理'),
          h('span', { style: { marginLeft: 'auto', fontSize: 11, color: '#626f65' } },
            demo ? '示例模式' : catalog?.enabled
              ? (catalog.listing.quantityEditing ? '演练库 · 可修改包装数量' : '迁移演练库 · 只读') : ''),
          catalog?.enabled && h('button', { type: 'button', onClick: () => setShowDemo(!showDemo), style: actionStyle },
            showDemo ? '查看迁移产品' : '查看示例文案'),
          h('button', { type: 'button', onClick: onBack, style: actionStyle }, '返回对话')),
        demo ? h('iframe', { title: '电商数据管理', src: '/commerce/data', sandbox: 'allow-scripts allow-forms allow-downloads', style: { border: 0, width: '100%', flex: '1 1 0', minHeight: 0 } })
          : catalog?.enabled ? h(MigratedCatalog, { listing: catalog.listing, offset, setOffset, onChat })
            : h('p', { role: catalog?.error ? 'alert' : 'status', style: { padding: '16px 24px' } },
              catalog?.error ?? '正在检查数据连接…'));
    }
    return {
      inject: ['slots', 'layout', 'sessions', 'workspaces', 'uiWorkspace', 'remote.commands'],
      apply(ctx) {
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
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock', id: 'amazon-quantity-scope', order: -10,
          inject: sessionId => ({ sessionId }),
        }, QuantityScope));
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: panelId, inject: () => ({ onBack: () => ctx.layout.selectPanel(null), onChat: openQuantityChat }),
        }, DataPanel));
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: panelId, label: '数据管理', order: -100,
        }, DataIcon));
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
