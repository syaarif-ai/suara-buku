import { useCallback, useEffect, useRef, useState } from 'react';
import { parseUtterance, tidyText, type Command } from './commands/parser';
import { INBOX, type Section } from './db';
import { addFragment, addSection, deleteFragment } from './actions';
import { findNth, parentForNew } from './outline';
import type { Settings } from './settings';
import { speechLocale } from './settings';
import type { SpeechEngine } from './speech/engine';
import { createWebSpeechEngine } from './speech/webSpeech';
import { createWhisperEngine } from './speech/whisper';
import { createMockEngine, mockEnabled } from './speech/mockEngine';

export type DictationStatus = 'idle' | 'listening' | 'transcribing';

export interface CommandEvent {
  command: Command;
  ok: boolean;
  section?: Section;
}

interface Opts {
  bookId: string | null;
  sections: Section[];
  activeId: string;
  setActiveId: (id: string) => void;
  settings: Settings;
  onCommand: (e: CommandEvent) => void;
  onError: (msg: string) => void;
}

export function useDictation(o: Opts) {
  const [status, setStatus] = useState<DictationStatus>('idle');
  const [interim, setInterim] = useState('');
  const engine = useRef<SpeechEngine | null>(null);

  // Refs so the (long-lived) engine callbacks always see current state.
  const ref = useRef(o);
  ref.current = o;
  const active = useRef(o.activeId);
  useEffect(() => {
    active.current = o.activeId;
  }, [o.activeId]);
  const sections = useRef(o.sections);
  useEffect(() => {
    sections.current = o.sections;
  }, [o.sections]);

  const pendingParagraph = useRef(false);
  const history = useRef<string[]>([]);
  const chain = useRef<Promise<void>>(Promise.resolve());

  const go = (id: string) => {
    active.current = id;
    pendingParagraph.current = false;
    ref.current.setActiveId(id);
  };

  const runCommand = async (command: Command) => {
    const { bookId, onCommand } = ref.current;
    if (!bookId) return;
    const secs = sections.current;
    switch (command.type) {
      case 'goto': {
        const s = findNth(secs, command.kind, command.number, active.current === INBOX ? null : active.current);
        if (s) go(s.id);
        onCommand({ command, ok: !!s, section: s });
        break;
      }
      case 'gotoId': {
        const s = secs.find((x) => x.id === command.sectionId);
        if (s) go(s.id);
        onCommand({ command, ok: !!s, section: s });
        break;
      }
      case 'create': {
        const parent = parentForNew(secs, active.current === INBOX ? null : active.current, command.kind);
        if (parent === null) {
          onCommand({ command, ok: false });
          break;
        }
        const s = await addSection(bookId, command.kind, tidyText(command.title, false), parent ?? null);
        sections.current = [...secs, s];
        go(s.id);
        onCommand({ command, ok: true, section: s });
        break;
      }
      case 'newParagraph':
        pendingParagraph.current = true;
        onCommand({ command, ok: true });
        break;
      case 'deleteLast': {
        const id = history.current.pop();
        if (id) await deleteFragment(id);
        onCommand({ command, ok: !!id });
        break;
      }
      case 'inbox':
        go(INBOX);
        onCommand({ command, ok: true });
        break;
      case 'stop':
        stop();
        onCommand({ command, ok: true });
        break;
    }
  };

  const handleFinal = useCallback((text: string) => {
    chain.current = chain.current.then(async () => {
      const { bookId, settings } = ref.current;
      if (!bookId) return;
      const segments = parseUtterance(text, {
        triggers: [settings.triggerId, settings.triggerAr],
        sections: sections.current.map((s) => ({ id: s.id, title: s.title, kind: s.kind })),
      });
      for (const seg of segments) {
        if (seg.type === 'command') {
          await runCommand(seg.command);
          continue;
        }
        const clean = tidyText(seg.text, settings.autoPunct);
        if (!clean) continue;
        const f = await addFragment({
          bookId,
          sectionId: active.current || INBOX,
          text: clean,
          lang: settings.lang,
          engine: mockEnabled() ? 'browser' : settings.engine,
          newParagraph: pendingParagraph.current ? true : undefined,
        });
        pendingParagraph.current = false;
        history.current.push(f.id);
        if (history.current.length > 50) history.current.shift();
      }
    }).catch((e) => ref.current.onError(String(e?.message ?? e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stop = useCallback(() => {
    engine.current?.stop();
    engine.current = null;
  }, []);

  const start = useCallback(async () => {
    const { settings, onError } = ref.current;
    stop();
    const handlers = {
      onInterim: setInterim,
      onFinal: handleFinal,
      onStatus: setStatus,
      onError,
    };
    const e = mockEnabled()
      ? createMockEngine(handlers)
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
