// Browser built-in speech recognition (Chrome / Edge / Safari). Free and live.
import type { EngineHandlers, SpeechEngine } from './engine';

type SR = any;

export function webSpeechSupported(): boolean {
  return typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

export function createWebSpeechEngine(h: EngineHandlers): SpeechEngine {
  let rec: SR | null = null;
  let wanted = false;

  const start = (locale: string) => {
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) {
      h.onError('unsupported');
      return;
    }
    wanted = true;
    rec = new Ctor();
    rec.lang = locale;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (e: any) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = r[0].transcript;
        if (r.isFinal) {
          if (text.trim()) h.onFinal(text.trim());
        } else interim += text;
      }
      h.onInterim(interim.trim());
    };
    rec.onerror = (e: any) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture' || e.error === 'network') wanted = false;
      h.onError(e.error);
    };
    rec.onend = () => {
      // Chrome stops after a while of silence — keep going while the user wants to record.
      if (wanted) {
        try {
          rec.start();
          return;
        } catch {
          /* fall through */
        }
      }
      h.onInterim('');
      h.onStatus('idle');
    };
    rec.start();
    h.onStatus('listening');
  };

  const stop = () => {
    wanted = false;
    try {
      rec?.stop();
    } catch {
      /* ignore */
    }
  };

  return { start, stop };
}
