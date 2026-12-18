import { useCallback, useEffect, useRef, useState } from 'react';
import { tidyText } from './commands/parser';
import { INBOX, type Section } from './db';
import { addFragment, renameSection } from './actions';
import type { Settings } from './settings';
import { speechLocale } from './settings';
import type { SpeechEngine } from './speech/engine';
import { createWebSpeechEngine } from './speech/webSpeech';
import { createWhisperEngine } from './speech/whisper';
import { createMockEngine, mockEnabled } from './speech/mockEngine';
import { createNativeEngine, nativeSpeech } from './speech/nativeAndroid';

export type DictationStatus = 'idle' | 'listening' | 'transcribing';

interface Opts {
  bookId: string | null;
  sections: Section[];
  activeId: string;
  settings: Settings;
  onError: (msg: string) => void;
}

/** The chapter title box, when the user tapped it before speaking. */
function focusedTitle(): HTMLInputElement | null {
  const el = document.activeElement;
  return el instanceof HTMLInputElement && el.classList.contains('section-title') ? el : null;
}

export function useDictation(o: Opts) {
  const [status, setStatus] = useState<DictationStatus>('idle');
  const [interim, setInterim] = useState('');
  const engine = useRef<SpeechEngine | null>(null);

  // Ref so the (long-lived) engine callbacks always see current state.
  const ref = useRef(o);
  ref.current = o;

  const pendingParagraph = useRef(false);
  const chain = useRef<Promise<void>>(Promise.resolve());

  const handleFinal = useCallback((text: string) => {
    chain.current = chain.current.then(async () => {
      const { bookId, settings, activeId } = ref.current;
      if (!bookId) return;
      const title = focusedTitle();
      if (title && activeId !== INBOX) {
        // spoken while the title box is focused: it becomes the chapter title
        const t = tidyText(text, false);
        const clean = t.charAt(0).toLocaleUpperCase('id') + t.slice(1);
        title.value = clean;
        await renameSection(activeId, clean);
        return;
      }
      const clean = tidyText(text, settings.autoPunct);
      if (!clean) return;
      await addFragment({
        bookId,
        sectionId: activeId || INBOX,
        text: clean,
        lang: settings.lang,
        engine: mockEnabled() ? 'browser' : settings.engine,
        newParagraph: pendingParagraph.current ? true : undefined,
      });
      pendingParagraph.current = false;
    }).catch((e) => ref.current.onError(String(e?.message ?? e)));
  }, []);

  const stop = useCallback(() => {
    engine.current?.stop();
    engine.current = null;
  }, []);

  const start = useCallback(async () => {
    const { settings, onError } = ref.current;
    stop();
    pendingParagraph.current = true;
    const handlers = {
      onInterim: setInterim,
      onFinal: handleFinal,
      onStatus: setStatus,
      onError,
    };
    const e = mockEnabled()
      ? createMockEngine(handlers)
      : nativeSpeech()
        ? createNativeEngine(handlers)
        : settings.engine === 'whisper'
        ? createWhisperEngine(handlers, { apiKey: settings.openaiKey, model: settings.whisperModel })
        : createWebSpeechEngine(handlers);
    engine.current = e;
    await e.start(speechLocale(settings));
  }, [handleFinal, stop]);

  // restart with the new language / engine if they change while recording
  const { lang, engine: engineKind, arDialect } = o.settings;
  useEffect(() => {
    if (engine.current && status !== 'idle') void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, engineKind, arDialect]);

  useEffect(() => () => engine.current?.stop(), []);

  return { status, interim, start, stop, recording: status !== 'idle' };
}
