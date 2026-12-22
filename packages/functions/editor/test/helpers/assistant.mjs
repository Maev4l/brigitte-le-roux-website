import { makeAssistant } from '../../lib/assistant/loop.mjs';
import { makeFakeModel } from '../fakes/model.mjs';
import { setup } from './publisher.mjs';

export const setupAssistant = (script, options = {}) => {
  const s = setup(options);
  const model = makeFakeModel(script);
  const logs = [];
  const events = [];
  const assistant = makeAssistant({
    model,
    instructions: 'INSTRUCTIONS',
    publisher: s.publisher,
    store: s.store,
    uploads: s.uploads,
    siteFiles: s.siteFiles,
    now: () => new Date('2026-12-21T10:00:00Z'),
    log: (entry) => logs.push(entry),
  });
  const ask = async (text, { files = [] } = {}) => {
    await s.store.update((state) => ({
      ...state,
      messages: [...state.messages, { id: `m${state.messages.length + 1}`, from: 'user', text, files, failed: false }],
    }));
    return assistant.reply({ onEvent: (type, data) => events.push({ type, ...data }) });
  };
  return { ...s, model, logs, events, assistant, ask };
};

// The result the model got back for the tool it called last.
export const lastResult = (model) => {
  const message = model.calls.at(-1).messages.at(-1);
  const result = message.content.find((block) => block.type === 'tool_result');
  return { ...result, data: JSON.parse(result.content) };
};
