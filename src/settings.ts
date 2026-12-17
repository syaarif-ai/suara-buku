import { useCallback, useEffect, useState } from 'react';
import type { EngineKind, Lang } from './db';
import { DEFAULT_TRIGGERS } from './commands/parser';

export interface Settings {
  lang: Lang;
  arDialect: string;
  engine: EngineKind;
  openaiKey: string;
  whisperModel: string;
  triggerId: string;
  triggerAr: string;
  autoPunct: boolean;
  bookId: string | null;
}

export const DEFAULT_SETTINGS: Settings = {
  lang: 'id',
  arDialect: 'ar-SA',
  engine: 'browser',
  openaiKey: '',
  whisperModel: 'whisper-1',
  triggerId: DEFAULT_TRIGGERS.id,
  triggerAr: DEFAULT_TRIGGERS.ar,
  autoPunct: true,
  bookId: null,
};

const KEY = 'suara-buku:settings';

function load(): Settings {
  try {
    // engine locked to the free browser engine: Whisper needs a paid API key, too complex for the intended users
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), engine: 'browser' };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(load);
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(settings));
  }, [settings]);
  const update = useCallback((patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch })), []);
  return [settings, update] as const;
}

export function speechLocale(s: Settings) {
  return s.lang === 'ar' ? s.arDialect : 'id-ID';
}
