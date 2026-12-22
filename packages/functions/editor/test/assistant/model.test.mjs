import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeModel } from '../../lib/assistant/model.mjs';

const reply = (content, stopReason = 'end_turn') => ({
  output: { message: { role: 'assistant', content } },
  stopReason,
  usage: { inputTokens: 100, outputTokens: 20, cacheReadInputTokens: 60, cacheWriteInputTokens: 5 },
});

const makeClient = (...steps) => {
  const sent = [];
  return {
    sent,
    send: async (command) => {
      sent.push(command.input);
      const step = steps[sent.length - 1];
      if (step instanceof Error) throw step;
      return step;
    },
  };
};

const tools = [{ name: 'search', description: 'Search.', schema: { type: 'object', properties: { query: { type: 'string' } } } }];
const messages = [{ role: 'user', content: [{ type: 'text', text: 'Bonjour' }] }];
const request = { system: 'Instructions', tools, messages };
const named = (name) => Object.assign(new Error(name), { name });
const model = (client) => makeModel({ client, modelId: 'model-1', sleep: async () => {} });

test('asks for 8000 tokens with the instructions, the actions and the last message cached', async () => {
  const client = makeClient(reply([{ text: 'Bonjour' }]));
  await model(client).answer(request);
  const [sent] = client.sent;
  assert.equal(sent.modelId, 'model-1');
  assert.equal(sent.inferenceConfig.maxTokens, 8000);
  assert.deepEqual(sent.system, [{ text: 'Instructions' }, { cachePoint: { type: 'default' } }]);
  assert.equal(sent.toolConfig.tools[0].toolSpec.name, 'search');
  assert.deepEqual(sent.toolConfig.tools[0].toolSpec.inputSchema, { json: tools[0].schema });
  assert.deepEqual(sent.toolConfig.tools.at(-1), { cachePoint: { type: 'default' } });
  assert.deepEqual(sent.messages[0].content, [{ text: 'Bonjour' }, { cachePoint: { type: 'default' } }]);
});

test('does not change the messages it is given', async () => {
  const client = makeClient(reply([{ text: 'Bonjour' }]));
  await model(client).answer(request);
  assert.deepEqual(messages, [{ role: 'user', content: [{ type: 'text', text: 'Bonjour' }] }]);
});

test('turns tool uses and results into the neutral shape and back', async () => {
  const client = makeClient(reply([{ text: 'Je cherche.' }, { toolUse: { toolUseId: 'a', name: 'search', input: { query: 'x' } } }], 'tool_use'));
  const history = [
    ...messages,
    { role: 'assistant', content: [{ type: 'tool_use', id: 'z', name: 'search', input: {} }] },
    { role: 'user', content: [{ type: 'tool_result', id: 'z', content: 'rien', error: true }] },
  ];
  const out = await model(client).answer({ ...request, messages: history });
  const [, assistant, user] = client.sent[0].messages;
  assert.deepEqual(assistant.content, [{ toolUse: { toolUseId: 'z', name: 'search', input: {} } }]);
  assert.deepEqual(user.content[0], { toolResult: { toolUseId: 'z', content: [{ text: 'rien' }], status: 'error' } });
  assert.deepEqual(out.content, [
    { type: 'text', text: 'Je cherche.' },
    { type: 'tool_use', id: 'a', name: 'search', input: { query: 'x' } },
  ]);
  assert.equal(out.stop, 'tools');
});

test('maps the stop reasons and the token counts', async () => {
  const end = await model(makeClient(reply([{ text: 'a' }]))).answer(request);
  assert.equal(end.stop, 'end');
  assert.deepEqual(end.usage, { inputTokens: 100, outputTokens: 20, cacheReadTokens: 60, cacheWriteTokens: 5 });
  const length = await model(makeClient(reply([{ text: 'a' }], 'max_tokens'))).answer(request);
  assert.equal(length.stop, 'length');
  for (const reason of ['guardrail_intervened', 'content_filtered', 'model_context_window_exceeded']) {
    const other = await model(makeClient(reply([{ text: 'a' }], reason))).answer(request);
    assert.notEqual(other.stop, 'end', reason);
  }
});

test('tries again twice for throttling and server errors', async () => {
  const client = makeClient(named('ThrottlingException'), named('InternalServerException'), reply([{ text: 'ok' }]));
  const out = await model(client).answer(request);
  assert.equal(out.content[0].text, 'ok');
  assert.equal(client.sent.length, 3);
});

test('gives up after two retries', async () => {
  const client = makeClient(named('ThrottlingException'), named('ThrottlingException'), named('ThrottlingException'));
  await assert.rejects(model(client).answer(request), { name: 'ThrottlingException' });
  assert.equal(client.sent.length, 3);
});

test('does not retry other errors', async () => {
  const client = makeClient(named('ValidationException'));
  await assert.rejects(model(client).answer(request), { name: 'ValidationException' });
  assert.equal(client.sent.length, 1);
});
