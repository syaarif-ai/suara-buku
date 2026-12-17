export interface EngineHandlers {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onStatus: (status: 'idle' | 'listening' | 'transcribing') => void;
  onError: (message: string) => void;
}

export interface SpeechEngine {
  start(locale: string): Promise<void> | void;
  stop(): void;
}

export type EngineFactory = (h: EngineHandlers) => SpeechEngine;
