import { ListingContextError } from './listing-context.mjs';

function structuredCallControls(controls, model) {
  if (controls.reasoningEffort !== undefined || !model.reasoning?.efforts.some(effort => effort.id === 'low')) {
    return controls;
  }
  return { ...controls, reasoningEffort: 'low' };
}

export function harnessTextCompletion(ctx, {
  maxTokens = 6_000, maxOutputBytes = 24_000, timeoutMs = 90_000, direct = false,
} = {}) {
  return async (system, input, requestSignal) => {
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = requestSignal ? AbortSignal.any([requestSignal, deadline]) : deadline;
    let raw = '';
    let finish;
    try {
      const selection = ctx.agentDefaultModel.currentSelection();
      const call = await ctx.llm.prepareCall({ ...selection, maxTokens }, signal, (controls, model) => {
        if (direct && model.reasoning?.efforts.some(effort => effort.id === 'off')) {
          return { ...controls, reasoningEffort: 'off' };
        }
        return structuredCallControls(controls, model);
      });
      for await (const chunk of call.stream({ ...call.config, signal, system,
        messages: [{ role: 'user', content: [{ type: 'text', text: input }] }],
      })) {
        if (chunk.type === 'text-delta') raw += chunk.text;
        if (chunk.type === 'finish') finish = chunk.reason.kind;
        if (Buffer.byteLength(raw) > maxOutputBytes) throw new ListingContextError('模型返回的结果过大。', 502);
      }
      signal.throwIfAborted();
      if (finish === 'max-tokens') throw new ListingContextError('模型达到输出上限，请减少资料后重试。', 502);
      if (finish !== 'stop') throw new ListingContextError('模型未完成生成，请检查模型配置后重试。', 502);
      return { raw, model: { provider: call.config.provider, name: call.config.model } };
    } catch (error) {
      if (signal.aborted) throw new ListingContextError('模型请求已取消或超时。', 504);
      if (error instanceof ListingContextError) throw error;
      throw new ListingContextError('无法调用 Harness 模型，请检查当前模型配置。', 502);
    }
  };
}
