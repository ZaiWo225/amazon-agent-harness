import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { commerceResponse, registerCommerceUI, DATA_PATH } from '../src/commerce-ui.mjs';

test('native panel pairs navigation and opens a workspace chat only after the target SKU is bound', async () => {
  let plugin;
  const states = [0, { enabled: false }, false];
  const React = { createElement: (type, props, ...children) => ({ type, props, children }),
    useState: () => [states.shift(), () => {}], useEffect: () => {},
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot() };
  vm.runInNewContext(readFileSync(new URL('../src/client.js', import.meta.url), 'utf8'), {
    URLSearchParams,
    window: { __ModuleLoader__: { load: ({ factory }) => { plugin = factory(name => {
      if (name === 'react-dom') return { createPortal() {} };
      assert.equal(name, 'react'); return React;
    }); } } },
  });
  const registrations = [];
  const notices = [];
  let onCommand;
  let commandResult = { ok: true, value: { result: { kind: 'success' } } };
  let selected = 'amazon-data';
  const navigation = [];
  const { signal } = new AbortController();
  const scope = { get: () => ({ input: { for: active => {
    assert.equal(active, scope);
    return { notify: (level, message) => notices.push([level, message]) };
  } } }) };
  plugin.apply({
    slots: { inject: (_name, callback) => callback(), register: (entry, component) => { registrations.push({ entry, component }); } },
    layout: { selectPanel: id => { selected = id; }, beginNavigation: () => signal }, effect: () => {},
    get: name => ({
      sessions: {
        list: { getSnapshot: () => ({ byId: {} }) },
        scope: sessionId => sessionId === 'editing-session' ? scope : undefined,
        create: ({ workspaceId }) => { navigation.push(workspaceId); return 'created-session'; },
      },
      workspaces: { initializeDefault: input => {
        assert.equal(input, signal);
        return { workspaceId: 'harness-workspace' };
      } },
      remote: { commands: { execute: (id, command, _attachments, input) => {
        assert.equal(input, signal);
        navigation.push([id, command]);
        return commandResult;
      } } },
      uiWorkspace: { openSession: id => navigation.push(id) },
    })[name],
    on: (event, handler) => {
      assert.equal(event, 'command/executed');
      onCommand = handler;
    },
  });
  const nav = registrations.find(x => x.entry.name === 'sidebar.panellist');
  const panel = registrations.find(x => x.entry.name === 'main');
  assert.equal(nav.entry.id, panel.entry.key);
  assert.equal(nav.entry.label, '数据管理');
  const props = panel.entry.inject();
  const rendered = panel.component(props);
  const frame = rendered.children.find(child => child?.type === 'iframe');
  assert.equal(frame.props.src, DATA_PATH);
  assert.equal(frame.props.sandbox.includes('allow-same-origin'), false);
  props.onBack();
  assert.equal(selected, null);
  assert.equal(registrations.filter(x => x.entry.name.startsWith('sidebar.brand')).length, 2);
  const workflow = registrations.find(x => x.entry.name === 'conversation.header.leading');
  const workflowProps = workflow.entry.inject();
  const workflowSelections = [];
  const unsubscribe = workflowProps.subscribe(() => workflowSelections.push(workflowProps.getChats()['editing-session'].product.id));
  workflowProps.onSession('editing-session');
  props.onWorkflow({ workspace_id: 'project', id: 'product' });
  assert.equal(selected, null);
  assert.equal(workflowProps.getChats()['editing-session'].product.id, 'product');
  assert.deepEqual(workflowSelections, ['product']);
  unsubscribe();
  await workflowProps.onTask('editing-session', { workspace_id: 'project', id: 'product' }, 'FR', 'keywords');
  workflowProps.onSession('fresh-session');
  assert.equal(workflowProps.getChats()['fresh-session'], undefined);
  assert.equal(workflowProps.getChats()['editing-session'].task.stage, 'keywords');
  onCommand('editing-session', 'other-command', { kind: 'success', text: 'unrelated' });
  onCommand('inactive-session', 'pack-quantity', { kind: 'success', text: 'other session' });
  onCommand('editing-session', 'pack-quantity', { kind: 'success', text: 'saved' });
  onCommand('editing-session', 'pack-quantity', { kind: 'error', text: 'stale' });
  assert.deepEqual(notices, [['info', 'saved'], ['error', 'stale']]);
  const open = () => props.onChat({ workspace_id: 'project', id: 'product' }, { id: 'sku' });
  await open();
  assert.deepEqual(navigation, ['harness-workspace', ['created-session', '/quantity-sku project product sku'], 'created-session']);
  commandResult = { ok: true, value: { result: { kind: 'error', text: 'scope conflict' } } };
  navigation.length = 0;
  await assert.rejects(open(), /scope conflict/);
  assert.deepEqual(navigation, ['harness-workspace', ['created-session', '/quantity-sku project product sku']]);
  const dock = registrations.find(x => x.entry.id === 'amazon-quantity-scope');
  const targetScope = { sessionId: 'sku-chat', workspaceName: 'Project', productName: 'Product', skuCode: 'TARGET' };
  states.push(targetScope, targetScope);
  assert.equal(dock.component(dock.entry.inject('sku-chat')).children[2].children[0], 'Project / Product / SKU TARGET');
  assert.equal(dock.component(dock.entry.inject('another-chat')), null);
  states.push({ sessionId: 'created-chat', catalogProduct: { name: 'New product', url: '/?amazonWorkspace=project&amazonProduct=product' } });
  const productContext = dock.component(dock.entry.inject('created-chat'));
  assert.equal(productContext.props.className, 'amazon-product-context');
  const created = productContext.children[0];
  assert.equal(created.props['aria-label'], '打开产品库商品');
  assert.equal(created.props['aria-description'], '对话入库商品，New product');
  created.props.onClick({ preventDefault() {} });
  assert.equal(selected, 'amazon-data');
  assert.deepEqual(JSON.parse(JSON.stringify(panel.entry.inject().initialProduct)), { workspace_id: 'project', id: 'product' });
});

test('workflow exposes five sites and keeps historical Listing review separate from the current version', () => {
  let plugin;
  const registrations = [];
  let states = [];
  const React = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: initial => [states.length ? states.shift() : initial, () => {}],
    useSyncExternalStore: (_subscribe, get) => get(),
    useRef: current => ({ current }),
    useLayoutEffect: () => {},
    useEffect: () => {},
  };
  vm.runInNewContext(readFileSync(new URL('../src/client.js', import.meta.url), 'utf8'), {
    URLSearchParams,
    window: { __ModuleLoader__: { load: ({ factory }) => {
      plugin = factory(name => name === 'react-dom' ? { createPortal: node => node } : React);
    } } },
  });
  plugin.apply({
    slots: { inject: (_name, callback) => callback(), register: (entry, component) => { registrations.push({ entry, component }); } },
    effect: () => {},
    on: () => {},
  });
  const product = { workspace_id: 'project', id: 'product', name: 'Fixture' };
  const sku = { id: 'child', code: 'FIXTURE' };
  const workflow = registrations.find(item => item.entry.name === 'conversation.header.leading');
  const source = snapshot => ({ getSnapshot: () => snapshot, subscribe: () => {} });
  const renderChat = ({ blank, task } = {}) => {
    states = [{ board: {}, editor: {}, sidebar: {} }, [product], { product, skus: [sku] }, 0, '', null, 0, 'test'];
    return workflow.component({ getChats: () => ({ test: { product, task } }),
      subscribe: () => {}, onSelect: () => {}, sessionList: source({ byId: { test: { blank } } }),
      workspaceList: source({ archivedSessionIds: [] }) });
  };
  const children = function* renderNodes(node) {
    if (Array.isArray(node)) {
      for (const child of node) yield* renderNodes(child);
    } else if (node?.type) {
      yield node;
      yield* renderNodes(node.children);
    }
  };
  function placement(chat) {
    return [...children(chat)].find(node => node.props?.['data-placement']).props['data-placement'];
  }
  assert.equal(placement(renderChat({ blank: true })), 'center');
  assert.equal(placement(renderChat({ blank: false })), 'side');
  const taskChat = renderChat({ blank: true, task: { country: 'FR', stage: 'listing' } });
  assert.equal(placement(taskChat), 'side');
  const productWorkflow = [...children(taskChat)].find(node => node.type?.name === 'ProductWorkflow');
  assert.ok(productWorkflow);
  const scope = 'workspace=project&product=product&country=FR';
  const stage = { id: 'listing', status: 'review', fingerprint: 'fixture-fingerprint' };
  const versions = { current: { version: 'current' }, previous: { version: 'previous' } };
  const render = (view, versionSite, currentStage = stage) => {
    states = [
      'FR', 'child', 'listing',
      { path: '/api/commerce/workflow-review?' + scope + '&sku=child', data: { stages: { listing: currentStage } } },
      { path: '/api/commerce/product-listings?' + scope.replace('FR', versionSite), data: versions },
      { kind: view, sequence: 1 }, view, '', '', false, 0,
    ];
    return [...children(productWorkflow.type(productWorkflow.props))];
  };
  const history = render('previous', 'FR');
  assert.deepEqual(history.filter(node => node.props?.['data-market']).map(node => node.props['data-market']),
    ['UK', 'DE', 'FR', 'IT', 'ES']);
  assert.equal(history.find(node => node.type?.name === 'ListingEditor').props.initialVersion, 'previous');
  assert.equal(history.some(node => node.type?.name === 'WorkflowReview'), false);
  const rail = history.find(node => node.type?.name === 'ListingVersions');
  const previous = [...children(rail.type(rail.props))].find(node => node.props?.['data-listing-version'] === 'previous');
  assert.equal(previous.props['aria-pressed'], true);
  assert.equal(render('current', 'FR').some(node => node.type?.name === 'WorkflowReview'), true);
  assert.equal(render('current', 'UK').find(node => node.type?.name === 'ListingVersions').props.snapshot, null);
  const listingCard = currentStage => {
    const tasks = render('current', 'FR', currentStage).find(node => node.type?.name === 'WorkflowTasks');
    return [...children(tasks.type(tasks.props))].find(node => node.props?.['data-stage'] === 'listing');
  };
  const completed = listingCard({ ...stage, status: 'approved' });
  assert.equal(completed.props['data-status'], 'approved');
  assert.equal(completed.children.find(child => child.props?.className === 'amazon-flow-state').children[0], '已完成');
  const draft = listingCard({ ...stage, status: 'approved', pendingDraft: true });
  assert.equal(draft.props['data-status'], 'draft');
  assert.equal(draft.children.some(child => child?.props?.className === 'amazon-flow-state'), false);
  assert.equal(draft.props['aria-label'], '整款 Listing，待保存草稿');
  assert.equal(draft.props.title, '整款 Listing · 待保存草稿');
});

test('demo asset has a static restricted route, explicit sample notice and valid script; disposal unregisters it', async () => {
  let route, api, disposed = false;
  const cleanups = [];
  await registerCommerceUI({
    webServer: { register: entry => { route = entry; return () => { disposed = true; }; } },
    connection: { fetch: { register: entry => { api = entry; return () => {}; } } },
    effect: effect => { cleanups.push(effect()); },
  });
  assert.equal(route.kind, 'exact');
  assert.equal(route.path, DATA_PATH);
  const response = await commerceResponse();
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(response.headers.get('content-security-policy'), /default-src 'none'/);
  const html = await response.text();
  assert.match(html, /未写入真实产品库/);
  new vm.Script(html.split('<script>')[1].split('</script>')[0]);
  assert.equal(api.path, '/api/commerce/listing');
  assert.deepEqual(api.methods, ['POST']);
  cleanups.forEach(cleanup => cleanup());
  assert.equal(disposed, true);
});

test('message bridge rejects other frames and binds downloads to the previewed hash', async () => {
  let plugin, receive, calls = 0;
  const frameWindow = { postMessage() {} };
  const frame = { contentWindow: frameWindow };
  const context = {
    window: {
      __ModuleLoader__: { load: ({ factory }) => { plugin = factory(() => ({ createElement() {} })); } },
      addEventListener: (_name, handler) => { receive = handler; }, removeEventListener() {},
    },
    document: { querySelector: selector => selector.startsWith('iframe') ? frame : {}, title: '' },
    MutationObserver: class { observe() {} disconnect() {} },
    fetch: async () => { calls++; return { ok: true, json: async () => ({ entry: { hash: 'new' } }) }; },
    Number, JSON, Error,
  };
  vm.runInNewContext(readFileSync(new URL('../src/client.js', import.meta.url), 'utf8'), context);
  plugin.apply({ slots: { inject() {} }, effect: effect => effect(), on() {} });
  const data = { type: 'listing-request', requestId: 1, body: { action: 'download', id: 'uk', hash: 'old' } };
  await receive({ source: {}, origin: 'null', data });
  assert.equal(calls, 0);
  let reply;
  frameWindow.postMessage = message => { reply = message; };
  await receive({ source: frameWindow, origin: 'null', data });
  assert.equal(calls, 1);
  assert.match(reply.error, /版本已变化/);
});
