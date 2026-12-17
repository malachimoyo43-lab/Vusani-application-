import { API_BASE, buildAuthHeaders } from './api.ts';
import { getSettings, VoicePersona } from './settings.ts';
import { getTalkMode, TalkMode } from './talkMode.ts';

export const VOICE_PERSONA_OPTIONS: Array<{
  id: VoicePersona;
  label: string;
  description: string;
}> = [
  { id: 'Kore', label: 'Tendai (Warm Sister)', description: 'Warm, expressive & clear — great for Friend Mode' },
  { id: 'Puck', label: 'Takudzwa (Friendly Brother)', description: 'Upbeat, natural Harare entrepreneur vibe' },
  { id: 'Zephyr', label: 'Chiedza (Calm Coach)', description: 'Gentle, steady & encouraging mentor' },
  { id: 'Charon', label: 'Tatenda (Executive Mentor)', description: 'Deep, grounded voice for banks & investors' },
  { id: 'Fenrir', label: 'Simba (Energetic Partner)', description: 'Confident, motivating hustle energy' },
];

export type VoiceEngineUsed = 'opensource-kokoro-tts' | 'neural-studio-tts' | 'device-natural' | 'none';

interface SpeakOptions {
  voice?: VoicePersona;
  mode?: TalkMode;
  expressive?: boolean;
  force?: boolean;
  onStart?: (engine: VoiceEngineUsed) => void;
  onEnd?: () => void;
}

const audioClipCache = new Map<string, { audioBase64: string; mimeType: string; engine: VoiceEngineUsed }>();
let activeAudioEl: HTMLAudioElement | null = null;
let activeAbortCtrl: AbortController | null = null;
let speechSessionId = 0;

export function prepareTextForSpeech(raw: string): string {
  return String(raw || '')
    .replace(/[*_`#>~|]/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'link')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/\bZiG\b/g, 'Zig')
    .replace(/\bZIMRA\b/g, 'Zimra')
    .replace(/\bPBC\b/g, 'P B C')
    .replace(/\$(\d+(?:\.\d{1,2})?)/g, '$1 dollars')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stopSpeaking(): void {
  speechSessionId += 1;
  if (activeAbortCtrl) {
    try {
      activeAbortCtrl.abort();
    } catch {
      // ignore
    }
    activeAbortCtrl = null;
  }
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
      activeAudioEl.src = '';
    } catch {
      // ignore
    }
    activeAudioEl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

function getBestDeviceVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (voices.length === 0) return null;

  const englishVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const pool = englishVoices.length > 0 ? englishVoices : voices;

  const scoreVoice = (v: SpeechSynthesisVoice): number => {
    const name = v.name.toLowerCase();
    let score = 0;
    if (/espeak|eloquence|pico/.test(name)) score -= 100;
    if (/natural|neural|online|wavenet|studio/.test(name)) score += 60;
    if (/google/.test(name)) score += 35;
    if (/samantha|karen|daniel|serena|tessa|ava|allison|aria|jenny|guy|ryan|libby/.test(name)) score += 30;
    if (v.lang.toLowerCase().includes('za') || v.lang.toLowerCase().includes('gb')) score += 15;
    if (!v.localService) score += 10;
    return score;
  };

  return [...pool].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] || null;
}

function speakWithDeviceFallback(
  cleanText: string,
  rate: number,
  sessionId: number,
  onStart?: (engine: VoiceEngineUsed) => void,
  onEnd?: () => void
) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onEnd?.();
    return;
  }
  try {
    window.speechSynthesis.cancel();
    // Split long replies into natural sentences so Android WebView doesn't cut off mid-sentence
    const sentences = cleanText
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);

    const chunks = sentences.length > 0 ? sentences : [cleanText.slice(0, 400)];
    const preferredVoice = getBestDeviceVoice();
    const settings = getSettings();
    let idx = 0;
    let started = false;

    const speakNext = () => {
      if (sessionId !== speechSessionId) {
        onEnd?.();
        return;
      }
      if (idx >= chunks.length) {
        onEnd?.();
        return;
      }
      const utter = new SpeechSynthesisUtterance(chunks[idx]);
      idx += 1;
      utter.lang = preferredVoice?.lang || settings.voiceLanguage || 'en-ZA';
      utter.rate = Math.max(0.85, Math.min(1.25, rate * 0.96));
      utter.pitch = 1.0;
      if (preferredVoice) utter.voice = preferredVoice;
      utter.onstart = () => {
        if (!started) {
          started = true;
          onStart?.('device-natural');
        }
      };
      utter.onend = () => speakNext();
      utter.onerror = () => onEnd?.();
      window.speechSynthesis.speak(utter);
    };

    speakNext();
  } catch {
    onEnd?.();
  }
}

export async function speakNaturally(rawText: string, opts: SpeakOptions = {}): Promise<void> {
  const settings = getSettings();
  if (!opts.force && !settings.voiceEnabled) {
    opts.onEnd?.();
    return;
  }

  const clean = prepareTextForSpeech(rawText);
  if (!clean) {
    opts.onEnd?.();
    return;
  }

  stopSpeaking();
  const mySession = speechSessionId;
  const mode = opts.mode || getTalkMode();
  const persona = opts.voice || settings.voicePersona || 'Kore';
  const rate = Number(settings.voiceSpeed || 1.0);
  const canTryServer = !settings.alwaysOfflineMode && (typeof navigator === 'undefined' || navigator.onLine !== false);

  if (canTryServer) {
    const cacheKey = `${persona}:${mode}:${clean.slice(0, 400)}`;
    const cached = audioClipCache.get(cacheKey);
    const playClip = async (clip: { audioBase64: string; mimeType: string; engine: VoiceEngineUsed }) => {
      if (mySession !== speechSessionId) return;
      const audio = new Audio(`data:${clip.mimeType};base64,${clip.audioBase64}`);
      audio.playbackRate = Math.max(0.75, Math.min(1.4, rate));
      activeAudioEl = audio;
      audio.onended = () => {
        if (activeAudioEl === audio) activeAudioEl = null;
        if (mySession === speechSessionId) opts.onEnd?.();
      };
      audio.onerror = () => {
        if (activeAudioEl === audio) activeAudioEl = null;
        if (mySession === speechSessionId) {
          speakWithDeviceFallback(clean, rate, mySession, opts.onStart, opts.onEnd);
        }
      };
      opts.onStart?.(clip.engine);
      await audio.play();
    };

    if (cached) {
      try {
        await playClip(cached);
        return;
      } catch {
        // fallback below
      }
    }

    try {
      const ctrl = new AbortController();
      activeAbortCtrl = ctrl;
      const timer = window.setTimeout(() => ctrl.abort(), 9500);

      const style =
        mode === 'friend'
          ? 'Warm, natural, relaxed human Zimbabwean-English friend speaking clearly with real human tone and natural pauses'
          : 'Articulate, warm, confident executive business advisor speaking naturally with steady cadence';

      const res = await fetch(`${API_BASE}/api/ai/tts`, {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        signal: ctrl.signal,
        body: JSON.stringify({
          text: clean.slice(0, 850),
          voice: persona,
          style,
          language: settings.voiceLanguage || 'en-US',
          expressive: opts.expressive ?? mode === 'friend',
        }),
      });
      window.clearTimeout(timer);
      if (activeAbortCtrl === ctrl) activeAbortCtrl = null;

      if (mySession !== speechSessionId) return;

      if (res.ok) {
        const data = await res.json();
        if (data?.audioBase64) {
          const engine: VoiceEngineUsed = String(data.engine || '').includes('opensource')
            ? 'opensource-kokoro-tts'
            : 'neural-studio-tts';
          const clip = {
            audioBase64: String(data.audioBase64),
            mimeType: String(data.mimeType || 'audio/wav'),
            engine,
          };
          if (audioClipCache.size >= 25) {
            const oldestKey = audioClipCache.keys().next().value;
            if (oldestKey) audioClipCache.delete(oldestKey);
          }
          audioClipCache.set(cacheKey, clip);
          await playClip(clip);
          return;
        }
      }
    } catch {
      // Fall through gracefully to offline natural device voice
    }
  }

  if (mySession !== speechSessionId) return;
  speakWithDeviceFallback(clean, rate, mySession, opts.onStart, opts.onEnd);
}
