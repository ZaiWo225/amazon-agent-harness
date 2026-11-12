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
    function DataPanel({ onBack }) {
      return h('section', { style: { height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', background: '#fff', color: '#232925' } },
        h('header', { style: { minHeight: 58, padding: '12px 24px', borderBottom: '1px solid #e6e9e6', display: 'flex', alignItems: 'center', gap: 12 } },
          h(DataIcon), h('strong', { style: { fontSize: 14 } }, '数据管理'),
          h('span', { style: { marginLeft: 'auto', fontSize: 11, color: '#899287' } }, '示例模式 · 尚未连接产品库'),
          h('button', { type: 'button', onClick: onBack, style: { color: '#326957', padding: '6px 10px', border: '1px solid #e0e6dc', borderRadius: 6, background: '#f8faf6', fontSize: 12 } }, '返回对话')),
        h('iframe', { title: '电商数据管理', src: '/commerce/data', sandbox: 'allow-scripts allow-forms allow-downloads', style: { border: 0, width: '100%', flex: '1 1 0', minHeight: 0 } }));
    }
    return {
      inject: ['slots', 'layout'],
      apply(ctx) {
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
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: panelId, inject: () => ({ onBack: () => ctx.layout.selectPanel(null) }),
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
