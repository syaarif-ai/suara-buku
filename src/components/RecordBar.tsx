import { useMemo, useState } from 'react';
import { INBOX, type Section } from '../db';
import { flattenOutline, numbering } from '../outline';
import { commandHelp, kindLabel, type Strings } from '../i18n';
import type { Settings } from '../settings';
import type { DictationStatus } from '../useDictation';

interface Props {
  status: DictationStatus;
  interim: string;
  onStart: () => void;
  onStop: () => void;
  sections: Section[];
  activeId: string;
  onTarget: (id: string) => void;
  settings: Settings;
  update: (p: Partial<Settings>) => void;
  t: Strings;
}

export function RecordBar({ status, interim, onStart, onStop, sections, activeId, onTarget, settings, update, t }: Props) {
  const [help, setHelp] = useState(false);
  const flat = useMemo(() => flattenOutline(sections), [sections]);
  const nums = useMemo(() => numbering(sections), [sections]);
  const recording = status !== 'idle';
  const label = (s: Section) => `${kindLabel(t, s.kind)} ${nums.get(s.id)}${s.title ? ` · ${s.title}` : ''}`;
  const trigger = settings.lang === 'ar' ? settings.triggerAr : settings.triggerId;

  return (
    <footer className={`recordbar ${recording ? 'is-recording' : ''}`}>
      <button
        className="mic"
        onClick={recording ? onStop : onStart}
        aria-pressed={recording}
        aria-label={recording ? t.stop : t.record}
        data-testid="mic"
      >
        <span className="mic-ring" aria-hidden />
        {recording ? (
          <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden>
            <rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden>
            <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
            <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          </svg>
        )}
      </button>

      <div className="rb-main">
        <label className="target">
          <span className="target-label">{t.writingTo}</span>
          <select value={activeId} onChange={(e) => onTarget(e.target.value)} data-testid="target-select">
            <option value={INBOX}>{t.inbox}</option>
            {flat.map(({ section: s, depth }) => (
              <option key={s.id} value={s.id}>
                {'\u00a0\u00a0'.repeat(depth)}
                {label(s)}
              </option>
            ))}
          </select>
        </label>
        <div className="rb-status" dir="auto" aria-live="polite">
          {status === 'listening' && (interim ? <span className="live">{interim}</span> : <span className="muted">{t.listening}</span>)}
          {status === 'transcribing' && <span className="muted">{t.transcribing}</span>}
          {status === 'idle' && (
            <span className="muted">
              {t.commandsTitle}: <q>{trigger} …</q>
            </span>
          )}
        </div>
      </div>

      <div className="rb-controls">
        <div className="seg" role="group" aria-label={t.language}>
          <button className={settings.lang === 'id' ? 'on' : ''} onClick={() => update({ lang: 'id' })} data-testid="lang-id">
            ID
          </button>
          <button className={settings.lang === 'ar' ? 'on' : ''} onClick={() => update({ lang: 'ar' })} data-testid="lang-ar">
            عربي
          </button>
        </div>
        <div className="seg" role="group">
          <button className={settings.engine === 'browser' ? 'on' : ''} onClick={() => update({ engine: 'browser' })}>
            {t.engineBrowser}
          </button>
          <button className={settings.engine === 'whisper' ? 'on' : ''} onClick={() => update({ engine: 'whisper' })}>
            {t.engineWhisper}
          </button>
        </div>
        <button className="help-btn" onClick={() => setHelp((h) => !h)} aria-expanded={help} title={t.commandsTitle}>
          ?
        </button>
      </div>

      {help && (
        <div className="help-pop" role="dialog" aria-label={t.commandsTitle}>
          <h3>{t.commandsTitle}</h3>
          <table>
            <tbody>
              {commandHelp[settings.lang].map(([say, does]) => (
                <tr key={say}>
                  <td dir="auto">
                    <q>{say.replace(/^(perintah|أمر)/, trigger)}</q>
                  </td>
                  <td>{does}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </footer>
  );
}
