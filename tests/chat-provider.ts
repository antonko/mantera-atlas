import { vi } from 'vitest';

export type Call = { name: string; input: unknown };
type Step = string | Call | Call[];
export function chatProvider(...steps: Step[]) {
  vi.stubEnv('ATLAS_CHAT_BASE_URL', 'https://model.test/v1');
  vi.stubEnv('ATLAS_CHAT_MODEL', 'compatible-model');
  let index = 0;
  const provider = vi.fn(async (_url: unknown, _init: RequestInit) => {
    const next = steps[index++];
    if (next === undefined) throw new Error('UNEXPECTED_MODEL_STEP');
    const calls = typeof next === 'string' ? [] : [next].flat();
    return Response.json({
      id: 'fixture',
      created: 1,
      model: 'compatible-model',
      choices: [
        {
          index: 0,
          finish_reason: calls.length ? 'tool_calls' : 'stop',
          message: {
            role: 'assistant',
            content: typeof next === 'string' ? next : null,
            tool_calls: calls.length
              ? calls.map(({ name, input }, i) => ({
                  id: `call_${index}_${i}`,
                  type: 'function',
                  function: { name, arguments: JSON.stringify(input) },
                }))
              : undefined,
          },
        },
      ],
    });
  });
  vi.stubGlobal('fetch', provider);
  return provider;
}
