import { LlmProviderError, streamTurn, type LlmPort } from './port.js';

/**
 * One port over several: asks the first and moves to the next when a provider is rate limited (429)
 * or overloaded (503). Any other error stays an error, since another model would hide a bug. A stream
 * only moves on before its first text: after that, a second model would repeat what the reader saw.
 */
export function fallbackLlm(ports: readonly [LlmPort, ...LlmPort[]], onFallback?: (error: LlmProviderError, next: number) => void): LlmPort {
  const movesOn = (error: unknown, index: number): error is LlmProviderError => {
    if (!(error instanceof LlmProviderError) || (error.status !== 429 && error.status !== 503) || index + 1 >= ports.length) return false;
    onFallback?.(error, index + 1);
    return true;
  };
  return {
    async complete(messages, tools, opts) {
      for (let index = 0; ; index++) {
        try {
          return await ports[index]!.complete(messages, tools, opts);
        } catch (error) {
          if (!movesOn(error, index)) throw error;
        }
      }
    },
    async *stream(messages, tools, opts) {
      for (let index = 0; ; index++) {
        let started = false;
        try {
          for await (const event of streamTurn(ports[index]!, messages, tools, opts)) {
            started = true;
            yield event;
          }
          return;
        } catch (error) {
          if (started || !movesOn(error, index)) throw error;
        }
      }
    },
  };
}
