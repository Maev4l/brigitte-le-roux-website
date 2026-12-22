import { ConverseCommand } from '@aws-sdk/client-bedrock-runtime';

const MAX_TOKENS = 8000;
const RETRIES = 2;
const RETRY_DELAY_MS = 800;
const CACHE = { cachePoint: { type: 'default' } };
const RETRYABLE = new Set([
  'ThrottlingException',
  'ServiceUnavailableException',
  'InternalServerException',
  'ModelTimeoutException',
  'ModelNotReadyException',
]);
const STOPS = { end_turn: 'end', stop_sequence: 'end', tool_use: 'tools', max_tokens: 'length' };

const toBedrock = (block) => {
  if (block.type === 'text') return { text: block.text };
  if (block.type === 'tool_use') return { toolUse: { toolUseId: block.id, name: block.name, input: block.input } };
  return {
    toolResult: {
      toolUseId: block.id,
      content: [{ text: block.content }],
      ...(block.error ? { status: 'error' } : {}),
    },
  };
};

const fromBedrock = (block) =>
  block.toolUse
    ? { type: 'tool_use', id: block.toolUse.toolUseId, name: block.toolUse.name, input: block.toolUse.input }
    : { type: 'text', text: block.text ?? '' };

const isRetryable = (error) => RETRYABLE.has(error?.name) || error?.$metadata?.httpStatusCode >= 500 || error?.$metadata?.httpStatusCode === 429;

// The only place that knows about Bedrock: callers use plain text, tool_use and tool_result blocks.
export const makeModel = ({ client, modelId, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) => {
  const send = async (command) => {
    for (let retry = 0; ; retry += 1) {
      try {
        return await client.send(command);
      } catch (error) {
        if (retry >= RETRIES || !isRetryable(error)) throw error;
        await sleep(RETRY_DELAY_MS * 2 ** retry);
      }
    }
  };

  const answer = async ({ system, tools, messages }) => {
    const converse = messages.map(({ role, content }) => ({ role, content: content.map(toBedrock) }));
    converse.at(-1).content.push(CACHE);
    const out = await send(
      new ConverseCommand({
        modelId,
        system: [{ text: system }, CACHE],
        toolConfig: {
          tools: [
            ...tools.map(({ name, description, schema }) => ({ toolSpec: { name, description, inputSchema: { json: schema } } })),
            CACHE,
          ],
        },
        messages: converse,
        inferenceConfig: { maxTokens: MAX_TOKENS },
      }),
    );
    const usage = out.usage ?? {};
    return {
      content: (out.output?.message?.content ?? []).map(fromBedrock),
      // Filtered, cut or malformed answers must not pass for a finished one.
      stop: STOPS[out.stopReason] ?? 'other',
      usage: {
        inputTokens: usage.inputTokens ?? 0,
        outputTokens: usage.outputTokens ?? 0,
        cacheReadTokens: usage.cacheReadInputTokens ?? 0,
        cacheWriteTokens: usage.cacheWriteInputTokens ?? 0,
      },
    };
  };

  return { answer };
};
