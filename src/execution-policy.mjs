import { performance } from 'node:perf_hooks';
import { quantityChatTools } from './quantity-chat.mjs';

export const name = 'amazon-execution-policy';
export const inject = ['tools', 'llm', 'sessions', 'agents'];

export function apply(ctx) {
  const tools = process.env.AMAZON_QUANTITY_DATABASE_URL ? quantityChatTools : process.env.AMAZON_P1_DATABASE_URL
    ? ['amazon_p1_read', 'amazon_p1_update_quantity']
    : ['amazon_p0_read', 'amazon_p0_update'];
  installExecutionPolicy(ctx, tools);
}

export function installExecutionPolicy(ctx, toolNames, limits = {}) {
  const allowed = new Set(toolNames);
  const turns = new Map();
  const agents = new Map();
  const requestLimit = limits.requestLimit ?? 8;
  const requestMs = limits.requestMs ?? 90_000;
  const turnMs = limits.turnMs ?? 240_000;
  ctx.tools.guard(({ name, agent }) => {
    if (!allowed.has(name)) return '此运行配置只允许电商工具。';
    const turn = turns.get(agent?.session?.id);
    if (turn && performance.now() >= turn.deadline) return '任务已超时。';
  });
  ctx.on('tools/pre-execute', (execution, next) => {
    if (!allowed.has(execution.name)) return Promise.resolve({ kind: 'deny', reason: '此运行配置只允许电商工具。' });
    return next();
  }, { prepend: true });
  ctx.on('agent/created', ({ agent }) => {
    agents.set(agent.session.id, agent);
  });
  ctx.on('agent/disposed', ({ agent }) => {
    if (agents.get(agent.session.id) === agent) agents.delete(agent.session.id);
  });
  function endTurn(id) {
    clearTimeout(turns.get(id)?.timer);
    turns.delete(id);
  }
  ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/start') {
      endTurn(session.id);
      const timer = setTimeout(() => {
        agents.get(session.id)?.cancel({ kind: 'hook', reason: '任务已超时。' }, { keepInbox: true });
      }, turnMs);
      timer.unref();
      turns.set(session.id, { count: 0, deadline: performance.now() + turnMs, timer });
    } else if (event.type === 'turn/end') {
      endTurn(session.id);
    }
  });
  ctx.on('session/disposed', (session) => { endTurn(session.id); });
  ctx.effect(() => () => {
    for (const id of turns.keys()) endTurn(id);
    agents.clear();
  });
  ctx.on('agent/request', async (_event, next) => {
    const config = await next();
    return { ...config, maxTokens: Math.min(config.maxTokens ?? 12_000, 12_000) };
  });
  ctx.on('llm/stream', async function* (options, next) {
    const turn = turns.get(options.sessionId);
    const remaining = turn ? turn.deadline - performance.now() : requestMs;
    if (remaining <= 0) throw new Error('任务已超时。');
    if (turn && ++turn.count > requestLimit) throw new Error('已达到每轮模型请求上限。');
    const agent = agents.get(options.sessionId);
    const timer = agent && setTimeout(() => {
      agent.cancel({ kind: 'hook', reason: '模型请求已超时。' }, { keepInbox: true });
    }, Math.min(requestMs, remaining));
    timer?.unref();
    try {
      yield* next();
    } finally {
      clearTimeout(timer);
    }
  }, { prepend: true });
}
