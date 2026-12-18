// Android app: the phone's own speech recognizer through KatabaPlugin, which restarts it natively after each pause.
import type { PluginListenerHandle } from '@capacitor/core';
import { Kataba, isNative } from '../native';
import type { EngineHandlers, SpeechEngine } from './engine';

export const nativeSpeech = isNative;

// One set of listeners for the whole app: a restart (language change) must not deliver a sentence twice.
let subs: PluginListenerHandle[] = [];

export function createNativeEngine(h: EngineHandlers): SpeechEngine {
  const drop = () => {
    subs.forEach((s) => void s.remove());
    subs = [];
  };

  const start = async (locale: string) => {
    drop();
    subs = await Promise.all([
      Kataba.addListener('speechPartial', (d) => h.onInterim(d.text)),
      Kataba.addListener('speechFinal', (d) => {
        h.onInterim('');
        h.onFinal(d.text);
      }),
      Kataba.addListener('speechError', (d) => h.onError(d.code)),
      Kataba.addListener('speechState', (d) => {
        if (d.listening) return h.onStatus('listening');
        h.onInterim('');
        h.onStatus('idle');
        drop();
      }),
    ]);
    try {
      await Kataba.startDictation({ language: locale });
    } catch (e: any) {
      drop();
      h.onError(String(e?.message ?? e));
    }
  };

  // listeners stay until the plugin reports "stopped", so the last sentence still arrives
  const stop = () => void Kataba.stopDictation();

  return { start, stop };
}
