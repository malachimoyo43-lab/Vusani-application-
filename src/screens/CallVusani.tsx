import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  MessageCircle,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.tsx';
import { buildCallWelcomeLine, processCallUtterance, saveCallLog } from '../lib/callMemory.ts';
import { DecisionAnalysis } from '../lib/decisionHelper.ts';
import { addPlannerItem } from '../lib/planner.ts';
import { getSettings, requestAppPermission } from '../lib/settings.ts';
import { spendAiCredits } from '../lib/aiCredits.ts';
import { shareToWhatsApp } from '../lib/whatsapp.ts';
import { AppIcon } from '../components/AppIcon.tsx';
import { API_BASE, buildAuthHeaders } from '../lib/api.ts';
import { speakNaturally, stopSpeaking, VoiceEngineUsed } from '../lib/voice.ts';
import { buildPersonalizedPrompt } from '../lib/assistantMemory.ts';
import { getTalkMode } from '../lib/talkMode.ts';

export const CallVusaniScreen: React.FC = () => {
  const { profile, notify, refreshWorkspace } = useAuth();
  const navigate = useNavigate();

  const [callActive, setCallActive] = useState(false);
  const [status, setStatus] = useState<'idle' | 'listening' | 'thinking' | 'speaking'>('idle');
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngineUsed>('none');
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [showText, setShowText] = useState(true);
  const [seconds, setSeconds] = useState(0);
  const [transcript, setTranscript] = useState<Array<{ role: 'user' | 'vusani'; text: string }>>([]);
  const [typedInput, setTypedInput] = useState('');
  const [decisionCard, setDecisionCard] = useState<DecisionAnalysis | null>(null);
  const [loggedSalesCount, setLoggedSalesCount] = useState(0);
  const [callSummary, setCallSummary] = useState<{ points: string[]; durationSec: number } | null>(null);

  const recRef = useRef<any>(null);
  const timerRef = useRef<number | null>(null);
  const transcriptRef = useRef(transcript);
  transcriptRef.current = transcript;

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      try {
        recRef.current?.stop?.();
      } catch {
        // ignore
      }
      stopSpeaking();
    };
  }, []);

  const speakText = (text: string, onEnd?: () => void) => {
    const settings = getSettings();
    if (!speakerOn || !settings.voiceEnabled) {
      onEnd?.();
      return;
    }
    setStatus('thinking');
    speakNaturally(text, {
      mode: getTalkMode(),
      expressive: true,
      onStart: (engine) => {
        setVoiceEngine(engine);
        setStatus('speaking');
      },
      onEnd: () => {
        setStatus('idle');
        onEnd?.();
      },
    });
  };

  const startVoiceListen = () => {
    if (muted) return;
    stopSpeaking();
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setStatus('idle');
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = getSettings().voiceLanguage || 'en-US';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (e: any) => {
        const text = Array.from(e.results)
          .map((r: any) => r[0]?.transcript || '')
          .join(' ')
          .trim();
        if (text) {
          handleSpokenOrTyped(text);
        }
      };
      rec.onerror = () => setStatus('idle');
      rec.onend = () => {
        setStatus((prev) => (prev === 'listening' ? 'idle' : prev));
      };
      recRef.current = rec;
      setStatus('listening');
      rec.start();
    } catch {
      setStatus('idle');
    }
  };

  const handleStartCall = async () => {
    const perm = await requestAppPermission('microphone');
    if (perm === 'denied') {
      notify('Microphone is off — no problem! You can still talk by typing below.', 'info');
    }

    setCallActive(true);
    setCallSummary(null);
    setSeconds(0);
    setLoggedSalesCount(0);
    setDecisionCard(null);

    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => {
      setSeconds((s) => s + 1);
    }, 1000);

    const welcome = buildCallWelcomeLine();
    setTranscript([{ role: 'vusani', text: welcome }]);
    spendAiCredits(20, 'Call Vusani Voice Session');
    speakText(welcome, () => {
      if (perm === 'granted' && !muted) startVoiceListen();
      else setStatus('idle');
    });
  };

  const handleSpokenOrTyped = async (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setStatus('thinking');
    const historyBefore = transcriptRef.current.map((t) => ({
      role: t.role === 'user' ? ('user' as const) : ('assistant' as const),
      content: t.text,
    }));
    setTranscript((prev) => [...prev, { role: 'user', text: clean }]);

    const localResult = processCallUtterance(clean);
    let replyText = localResult.replyText;

    if (localResult.autoLoggedSale) {
      setLoggedSalesCount((c) => c + 1);
      refreshWorkspace();
      notify(`Logged $${localResult.autoLoggedSale.amount.toFixed(2)} sale to Finance!`, 'success');
    }
    if (localResult.decisionCard) {
      setDecisionCard(localResult.decisionCard);
    }

    // For normal conversation (when online and not forced offline), use real AI voice phrasing
    const settings = getSettings();
    const canGoOnline =
      !localResult.autoLoggedSale &&
      !localResult.decisionCard &&
      !localResult.plannerReadout &&
      !settings.alwaysOfflineMode &&
      settings.aiSourcePreference !== 'offline' &&
      (typeof navigator === 'undefined' || navigator.onLine !== false);

    if (canGoOnline) {
      try {
        const ctrl = new AbortController();
        const t = window.setTimeout(() => ctrl.abort(), 7500);
        const res = await fetch(`${API_BASE}/api/ai/call-reply`, {
          method: 'POST',
          credentials: 'include',
          headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
          signal: ctrl.signal,
          body: JSON.stringify({
            message: clean,
            history: historyBefore,
            customSystemPrompt: buildPersonalizedPrompt({
              talkMode: getTalkMode(),
              shortMode: true,
              friendChatMode: getTalkMode() === 'friend',
            }),
          }),
        });
        window.clearTimeout(t);
        if (res.ok) {
          const data = await res.json();
          if (data?.replyText) replyText = String(data.replyText);
        }
      } catch {
        // seamlessly keep instant offline brain answer
      }
    }

    setTranscript((prev) => [...prev, { role: 'vusani', text: replyText }]);
    speakText(replyText);
  };

  const handleEndCall = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    try {
      recRef.current?.stop?.();
    } catch {
      // ignore
    }
    stopSpeaking();
    setCallActive(false);
    setStatus('idle');
    setVoiceEngine('none');

    const mins = Math.max(1, Math.floor(seconds / 60));
    if (mins > 1) {
      spendAiCredits((mins - 1) * 20, `Call Vusani (${mins} mins)`);
    }

    const userLines = transcript.filter((t) => t.role === 'user').map((t) => t.text);
    const vusaniLines = transcript.filter((t) => t.role === 'vusani').map((t) => t.text);
    const summaryPoints = [
      `Call length: ${Math.floor(seconds / 60)}m ${seconds % 60}s`,
      loggedSalesCount > 0
        ? `Auto-logged ${loggedSalesCount} sale(s) straight into your Finance Ledger.`
        : `Talked about: ${userLines[0]?.slice(0, 80) || 'Business check-in & planning'}`,
      vusaniLines[vusaniLines.length - 1]?.slice(0, 140) || 'Keep tracking your sales daily!',
    ];

    saveCallLog({
      id: `call-${Date.now()}`,
      date: new Date().toISOString(),
      durationSec: seconds,
      transcript,
      summaryPoints,
      actionItems: userLines.slice(-2),
      loggedSalesCount,
    });
    setCallSummary({ points: summaryPoints, durationSec: seconds });
  };

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const voiceBadgeText =
    voiceEngine === 'opensource-kokoro-tts'
      ? '✨ Open-Source Neural Voice'
      : voiceEngine === 'neural-studio-tts'
        ? '✨ Natural Studio Voice'
        : voiceEngine === 'device-natural'
          ? '📱 Offline Device Voice'
          : '';

  return (
    <div className="max-w-2xl mx-auto rounded-3xl overflow-hidden bg-[#092A1A] text-[#F7F7F0] border border-[#0F5F2F] shadow-2xl">
      {/* Top Status */}
      <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between">
        <div>
          <p className="text-xs font-bold text-[#B7F36B]">VUSANI VOICE PARTNER</p>
          <h1 className="font-display text-xl font-bold">
            {callActive ? 'On Call with Vusani' : 'Call Vusani'}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-3 py-1 rounded-xl bg-white/10 font-mono-num text-xs font-semibold">
            {callActive ? formatTimer(seconds) : '20 credits / min'}
          </span>
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="px-3 py-1 rounded-xl border border-white/15 text-xs hover:bg-white/10"
          >
            Close
          </button>
        </div>
      </div>

      {/* Animated Call Circle */}
      <div className="px-6 py-8 flex flex-col items-center text-center">
        <div className="relative flex items-center justify-center">
          {callActive && (status === 'listening' || status === 'speaking') && (
            <div className="absolute w-36 h-36 rounded-full bg-[#B7F36B]/20 animate-ping" />
          )}
          <div className="relative w-28 h-28 rounded-full bg-[#0F5F2F] border-4 border-[#B7F36B] flex items-center justify-center shadow-lg">
            <AppIcon size={64} variant="dark" />
          </div>
        </div>

        <p className="mt-4 text-sm font-semibold text-[#B7F36B]">
          {!callActive
            ? `Ready to talk, ${profile?.displayName || 'Founder'}`
            : status === 'listening'
              ? '🎤 Listening to you...'
              : status === 'thinking'
                ? '💭 Preparing natural voice...'
                : status === 'speaking'
                  ? '🔊 Vusani is speaking...'
                  : '🟢 Connected — tap Mic or type below'}
        </p>

        {callActive && voiceBadgeText && (
          <span className="mt-2 px-3 py-0.5 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-white/85">
            {voiceBadgeText}
          </span>
        )}

        {/* Call Controls */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {!callActive ? (
            <button
              type="button"
              onClick={handleStartCall}
              className="px-7 py-3.5 rounded-2xl bg-[#B7F36B] text-[#092A1A] font-bold text-sm inline-flex items-center gap-2 shadow-lg hover:scale-[1.02] transition-transform"
            >
              <Phone className="w-4 h-4" />
              Start Voice Call
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  const nextMuted = !muted;
                  setMuted(nextMuted);
                  if (!nextMuted) startVoiceListen();
                  else recRef.current?.stop?.();
                }}
                className={`w-12 h-12 rounded-2xl flex items-center justify-center border ${
                  muted ? 'bg-red-500/20 border-red-400 text-red-200' : 'bg-white/10 border-white/20'
                }`}
                aria-label="Toggle mute"
              >
                {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={startVoiceListen}
                className="px-4 h-12 rounded-2xl bg-[#0F5F2F] border border-[#B7F36B]/40 text-[#B7F36B] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Mic className="w-4 h-4" />
                Tap to Speak
              </button>

              <button
                type="button"
                onClick={() => {
                  setSpeakerOn((prev) => {
                    const next = !prev;
                    if (!next) stopSpeaking();
                    return next;
                  });
                }}
                className="w-12 h-12 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center"
                aria-label="Toggle speaker"
              >
                {speakerOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={() => setShowText((s) => !s)}
                className="w-12 h-12 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center"
                aria-label="Toggle transcript text"
              >
                <FileText className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={handleEndCall}
                className="w-12 h-12 rounded-2xl bg-red-600 text-white flex items-center justify-center shadow-md"
                aria-label="End call"
              >
                <PhoneOff className="w-5 h-5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Live Decision Card during call */}
      {decisionCard && (
        <div className="mx-6 mb-4 rounded-2xl bg-white/10 border border-[#B7F36B]/30 p-4 text-left space-y-1.5">
          <p className="text-xs font-bold text-[#B7F36B]">{decisionCard.riskLabel}</p>
          <p className="text-xs text-white/90">{decisionCard.advice}</p>
          <p className="text-[11px] font-mono-num text-white/75">
            Cost: ${decisionCard.math.costUsd} ({decisionCard.math.costZig} ZiG) · Expected Profit: ${decisionCard.math.netProfitUsd.toFixed(2)}
          </p>
        </div>
      )}

      {/* Live Transcript & Fallback Chat Bar */}
      {showText && (
        <div className="bg-black/25 border-t border-white/10 p-5 space-y-4">
          <div className="max-h-60 overflow-y-auto space-y-2.5 text-xs">
            {transcript.length === 0 ? (
              <p className="text-white/60 text-center py-4">
                Try saying: &quot;I sold 5 chickens for 35 dollars&quot;, &quot;What is on My Day?&quot;, or &quot;Should I spend $50 on tomatoes?&quot;
              </p>
            ) : (
              transcript.map((line, i) => (
                <div
                  key={i}
                  className={`p-3 rounded-2xl ${
                    line.role === 'user' ? 'bg-[#0F5F2F] ml-8 text-white' : 'bg-white/10 mr-8 text-[#F7F7F0]'
                  }`}
                >
                  <span className="text-[10px] font-bold opacity-70 block mb-0.5">
                    {line.role === 'user' ? 'You' : 'Vusani'}
                  </span>
                  {line.text}
                </div>
              ))
            )}
          </div>

          {callActive && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!typedInput.trim()) return;
                handleSpokenOrTyped(typedInput);
                setTypedInput('');
              }}
              className="flex gap-2"
            >
              <input
                value={typedInput}
                onChange={(e) => setTypedInput(e.target.value)}
                placeholder="Or type while on call (works offline / if quiet)..."
                className="flex-1 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-xs text-white placeholder:text-white/50 focus:outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#B7F36B] text-[#092A1A] text-xs font-bold inline-flex items-center gap-1"
              >
                <Send className="w-3.5 h-3.5" />
                Send
              </button>
            </form>
          )}
        </div>
      )}

      {/* Post-Call Summary */}
      {callSummary && (
        <div className="p-6 bg-[#0F5F2F]/40 border-t border-white/10 space-y-3">
          <p className="text-xs font-bold text-[#B7F36B]">CALL SUMMARY</p>
          <ul className="space-y-1.5 text-xs">
            {callSummary.points.map((pt, i) => (
              <li key={i}>• {pt}</li>
            ))}
          </ul>
          <div className="pt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                addPlannerItem({
                  title: callSummary.points[1] || 'Follow up from Vusani Call',
                  time: '09:00',
                  date: new Date().toISOString().slice(0, 10),
                  type: 'Reminder',
                });
                notify('Saved Call Summary to My Day!', 'success');
              }}
              className="px-4 py-2 rounded-xl bg-[#B7F36B] text-[#092A1A] text-xs font-bold"
            >
              Save to My Day
            </button>
            <button
              type="button"
              onClick={() =>
                shareToWhatsApp(`📞 Vusani Call Summary:\n${callSummary.points.map((p) => `• ${p}`).join('\n')}`)
              }
              className="px-4 py-2 rounded-xl bg-white/15 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Send Summary to WhatsApp
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
