// Test engine: open the app with ?mock and call window.__say('text') to "speak".
import type { EngineHandlers, SpeechEngine } from './engine';

export const mockEnabled = () => typeof location !== 'undefined' && new URLSearchParams(location.search).has('mock');

export function createMockEngine(h: EngineHandlers): SpeechEngine {
  return {
    start() {
      (window as any).__say = (text: string) => h.onFinal(text);
      (window as any).__interim = (text: string) => h.onInterim(text);
      h.onStatus('listening');
    },
    stop() {
      delete (window as any).__say;
      h.onInterim('');
      h.onStatus('idle');
    },
  };
}
