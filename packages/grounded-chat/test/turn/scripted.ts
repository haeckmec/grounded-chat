import { LlmProviderError, type ChatMessage, type LlmPort, type ToolCall } from '../../src/index.js';

export type ScriptedRound = { text?: string; calls?: ToolCall[]; tokens?: number } | LlmProviderError;

/** A port that plays scripted rounds in order, 5 characters at a time, and keeps what it was sent. */
export function createDummy(rounds: ScriptedRound[]): LlmPort & { requests: ChatMessage[][] } {
  let index = 0;
  const requests: ChatMessage[][] = [];
  return {
    requests,
    complete: async () => {
      throw new Error('the turn streams');
    },
    async *stream(messages) {
      requests.push(structuredClone(messages));
      const round = rounds[index++];
      if (!round) throw new Error('no scripted round left');
      if (round instanceof LlmProviderError) throw round;
      const text = round.text ?? '';
      for (let i = 0; i < text.length; i += 5) yield { type: 'text', text: text.slice(i, i + 5) };
      yield { type: 'done', turn: { reply: text || undefined, toolCalls: round.calls, tokensUsed: round.tokens } };
    },
  };
}
