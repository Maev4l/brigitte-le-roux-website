// Scripted stand-in for makeModel: each call returns the next step of the script.
export const say = (text) => ({ content: [{ type: 'text', text }], stop: 'end' });
export const use = (name, input = {}, id = `tool-${name}`) => ({
  content: [{ type: 'tool_use', id, name, input }],
  stop: 'tools',
});
export const modelError = () => Object.assign(new Error('the model is down'), { code: 'model' });

export const makeFakeModel = (script) => {
  const calls = [];
  return {
    calls,
    answer: async (request) => {
      calls.push(structuredClone(request));
      const step = script[calls.length - 1];
      if (step === undefined) throw modelError();
      const out = typeof step === 'function' ? await step(request, calls.length) : step;
      if (out instanceof Error) throw out;
      return { usage: { inputTokens: 10, outputTokens: 5 }, ...out };
    },
  };
};
