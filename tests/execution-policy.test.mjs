import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Context } from '@deepseek-ai/cordis';
import SystemPrompt from '@deepseek-ai/dsh-system-prompt';
import Tools from '@deepseek-ai/dsh-tools';
import { installExecutionPolicy } from '../src/execution-policy.mjs';

test('Cordis unload removes the execution guard and budget hooks', async () => {
  const root = new Context();
  const prompts = await root.plugin(SystemPrompt);
  const tools = await root.plugin(Tools);
  const plugin = await root.plugin({
    inject: ['tools'],
    apply: ctx => installExecutionPolicy(ctx, ['amazon_read'], { requestLimit: 2 }),
  });
  try {
    assert.equal(root.tools.checkGuards({ name: 'amazon_read' }), undefined);
    assert.match(root.tools.checkGuards({ name: 'pwsh' }), /只允许电商工具/);
    const call = () => Array.fromAsync(root.waterfall('llm/stream',
      Object.freeze({ sessionId: 'session' }), async function* () { yield 'ok'; }));
    root.emit('session/event', { id: 'session' }, { type: 'turn/start' });
    assert.deepEqual(await call(), ['ok']);
    assert.deepEqual(await call(), ['ok']);
    await assert.rejects(call(), /模型请求上限/);
    root.emit('session/event', { id: 'session' }, { type: 'turn/end' });
    root.emit('session/event', { id: 'session' }, { type: 'turn/start' });
    assert.deepEqual(await call(), ['ok']);
  } finally {
    await plugin.dispose();
    assert.equal(root.tools.checkGuards({ name: 'pwsh' }), undefined);
    await tools.dispose();
    await prompts.dispose();
  }
});
