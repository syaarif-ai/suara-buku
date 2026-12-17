// OpenAI Whisper engine: records the microphone, cuts the audio at pauses
// (or every MAX_SEGMENT_MS), and sends each piece to the transcription API.
import type { EngineHandlers, SpeechEngine } from './engine';

const SILENCE_MS = 1400; // pause length that ends a piece
const MIN_SPEECH_MS = 600; // ignore pieces with less speech than this
const MAX_SEGMENT_MS = 45_000;
const SILENCE_RMS = 0.015;

export interface WhisperOptions {
  apiKey: string;
  model: string;
}

function pickMime() {
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return types.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) ?? '';
}

export function createWhisperEngine(h: EngineHandlers, opts: WhisperOptions): SpeechEngine {
  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let recorder: MediaRecorder | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let running = false;
  let queue: Promise<void> = Promise.resolve();
  let pending = 0;

  async function transcribe(blob: Blob, lang: string) {
    pending++;
    h.onStatus('transcribing');
    h.onInterim('…');
    try {
      const ext = blob.type.includes('mp4') ? 'mp4' : blob.type.includes('ogg') ? 'ogg' : 'webm';
      const form = new FormData();
      form.append('file', blob, `audio.${ext}`);
      form.append('model', opts.model || 'whisper-1');
      form.append('language', lang);
      const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${opts.apiKey}` },
        body: form,
      });
      if (!res.ok) {
        const msg = await res.text().catch(() => '');
        throw new Error(`Whisper ${res.status}: ${msg.slice(0, 200)}`);
      }
      const data = await res.json();
      const text = String(data.text ?? '').trim();
      if (text) h.onFinal(text);
    } catch (e: any) {
      h.onError(e?.message ?? String(e));
    } finally {
      pending--;
      h.onInterim('');
      h.onStatus(running ? 'listening' : pending ? 'transcribing' : 'idle');
    }
  }

  async function start(locale: string) {
    if (!opts.apiKey) {
      h.onError('no-key');
      return;
    }
    const lang = locale.slice(0, 2); // id | ar
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      h.onError('not-allowed');
      return;
    }
    running = true;
    audioCtx = new AudioContext();
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048;
    audioCtx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const mimeType = pickMime();

    let chunks: Blob[] = [];
    let segStart = 0;
    let lastVoice = 0;
    let speechMs = 0;
    let lastTick = 0;

    const begin = () => {
      chunks = [];
      speechMs = 0;
      segStart = lastVoice = lastTick = performance.now();
      recorder = new MediaRecorder(stream!, mimeType ? { mimeType } : undefined);
      const local = chunks;
      const hadSpeech = () => speechMs >= MIN_SPEECH_MS;
      let keep = false;
      recorder.ondataavailable = (e) => e.data.size && local.push(e.data);
      recorder.onstop = () => {
        if (keep) {
          const blob = new Blob(local, { type: recorder?.mimeType || mimeType || 'audio/webm' });
          queue = queue.then(() => transcribe(blob, lang));
        }
      };
      (recorder as any)._finish = () => {
        keep = hadSpeech();
        recorder!.stop();
      };
      recorder.start(1000);
    };

    const cut = () => {
      (recorder as any)?._finish?.();
      if (running) begin();
    };

    const tick = () => {
      if (!running) return;
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      const now = performance.now();
      if (rms > SILENCE_RMS) {
        speechMs += now - lastTick;
        lastVoice = now;
        h.onInterim('🎙');
      }
      lastTick = now;
      const silentFor = now - lastVoice;
      if ((speechMs >= MIN_SPEECH_MS && silentFor > SILENCE_MS) || now - segStart > MAX_SEGMENT_MS) cut();
      else if (speechMs < MIN_SPEECH_MS && now - segStart > MAX_SEGMENT_MS / 3) cut(); // drop long silence
    };

    begin();
    h.onStatus('listening');
    // a timer (not requestAnimationFrame) so it keeps working when the tab is in the background
    timer = setInterval(tick, 100);
  }

  function stop() {
    if (!running) return;
    running = false;
    clearInterval(timer);
    (recorder as any)?._finish?.();
    stream?.getTracks().forEach((t) => t.stop());
    audioCtx?.close();
    h.onInterim('');
    if (!pending) h.onStatus('idle');
  }

  return { start, stop };
}
