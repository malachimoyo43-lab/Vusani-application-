import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  FileText,
  MessageCircle,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Send,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { buildCallWelcomeLine, processCallUtterance, saveCallLog } from '../lib/callMemory.ts';
import { DecisionAnalysis } from '../lib/decisionHelper.ts';
import { addPlannerItem } from '../lib/planner.ts';
import { getSettings, requestAppPermission } from '../lib/settings.ts';
import { getAiCreditsState, spendAiCredits, subscribeAiCredits } from '../lib/aiCredits.ts';
import { shareToWhatsApp } from '../lib/whatsapp.ts';
import { API_BASE, buildAuthHeaders } from '../lib/api.ts';
import { speakNaturally, stopSpeaking } from '../lib/voice.ts';
import { buildPersonalizedPrompt } from '../lib/assistantMemory.ts';
import { getTalkMode } from '../lib/talkMode.ts';
import {
  getLastTapOrigin,
  MOTION,
  registerOpenOverlay,
  usePrefersReducedMotion,
} from '../lib/motion.ts';
import { Card, DangerButton, GhostButton, IconButton, Input, PrimaryButton } from '../components/DesignSystem.tsx';
import { AIConsentModal, hasAiConsent } from '../components/AIConsentModal.tsx';

const EXAMPLE_CHIPS = [
  'I sold 5 chickens for $35',
  'What is on My Day?',
  'Should I spend $50 on stock?',
];

export interface CallVusaniProps {
  onClose?: () => void;
  origin?: string;
}

export const CallVusaniScreen: React.FC<CallVusaniProps> = ({ onClose, origin }) => {
  const { profile, notify, refreshWorkspace } = useAuth();
  const { theme: c, isDark } = useTheme();
  const navigate = useNavigate();
  const reduced = usePrefersReducedMotion();
  const resolvedOrigin = origin || getLastTapOrigin();

  const [callActive, setCallActive] = useState(false);
  const [status, setStatus] = useState<'idle' | 'listening' | 'thinking' | 'speaking'>('idle');
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [showText, setShowText] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [transcript, setTranscript] = useState<Array<{ role: 'user' | 'vusani'; text: string }>>([]);
  const [typedInput, setTypedInput] = useState('');
  const [decisionCard, setDecisionCard] = useState<DecisionAnalysis | null>(null);
  const [loggedSalesCount, setLoggedSalesCount] = useState(0);
  const [callSummary, setCallSummary] = useState<{ points: string[]; durationSec: number } | null>(null);
  const [credits, setCredits] = useState(() => getAiCreditsState().balance);
  const [closing, setClosing] = useState(false);
  const [consentOpen, setConsentOpen] = useState(() => !hasAiConsent());

  const recRef = useRef<any>(null);
  const timerRef = useRef<number | null>(null);
  const transcriptRef = useRef(transcript);
  transcriptRef.current = transcript;

  useEffect(() => {
    const release = registerOpenOverlay();
    const unsub = subscribeAiCredits(() => setCredits(getAiCreditsState().balance));
    return () => {
      release();
      unsub();
      if (timerRef.current) window.clearInterval(timerRef.current);
      try {
        recRef.current?.stop?.();
      } catch {
        // ignore
      }
      stopSpeaking();
    };
  }, []);

  const handleClose = () => {
    if (callActive) {
      handleEndCall();
    }
    setClosing(true);
    window.setTimeout(() => {
      if (onClose) onClose();
      else navigate(-1);
    }, reduced ? MOTION.reducedMs : MOTION.exitMs);
  };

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
      onStart: () => {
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
      notify('Voice dictation works best in Safari or Chrome. You can also type below.', 'info');
      setShowText(true);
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
        if (text) handleSpokenOrTyped(text);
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

  const handleStartCall = async (initialPrompt?: string) => {
    if (credits < 20) {
      notify('You need at least 20 credits to start a voice call.', 'error');
      return;
    }
    const perm = await requestAppPermission('microphone');
    if (perm === 'denied') {
      notify('Microphone is off — you can still talk by typing.', 'info');
      setShowText(true);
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

    const spent = spendAiCredits(20, 'Call Vusani Voice Session');
    setCredits(spent.state.balance);

    if (initialPrompt) {
      await handleSpokenOrTyped(initialPrompt);
      return;
    }

    const welcome = buildCallWelcomeLine();
    setTranscript([{ role: 'vusani', text: welcome }]);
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
      setLoggedSalesCount((cnt) => cnt + 1);
      refreshWorkspace();
      notify(`Logged $${localResult.autoLoggedSale.amount.toFixed(2)} sale to Finance!`, 'success');
    }
    if (localResult.decisionCard) {
      setDecisionCard(localResult.decisionCard);
    }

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
        // Keep instant offline answer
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

    const mins = Math.max(1, Math.floor(seconds / 60));
    if (mins > 1) {
      const spent = spendAiCredits((mins - 1) * 20, `Call Vusani (${mins} mins)`);
      setCredits(spent.state.balance);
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

  const handleChipPress = (chip: string) => {
    if (!callActive) {
      handleStartCall(chip);
    } else {
      handleSpokenOrTyped(chip);
    }
  };

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  // Real user name; never show "Guest Founder" if logged in
  const realName =
    profile && !profile.isGuest && profile.displayName
      ? profile.displayName
      : profile?.displayName && profile.displayName !== 'Guest Founder'
        ? profile.displayName
        : '';

  const statusLabel = !callActive
    ? 'Ready'
    : status === 'listening'
      ? 'Listening'
      : status === 'thinking'
        ? 'Thinking'
        : status === 'speaking'
          ? 'Speaking'
          : 'Ready';

  const lowCredits = credits < 40;
  const pageBg = isDark ? c.bg : '#FFFFFF';
  const borderCol = isDark ? c.line : '#E8EDE9';

  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92 }}
      animate={
        closing
          ? reduced
            ? { opacity: 0 }
            : { opacity: 0, scale: 0.9 }
          : { opacity: 1, scale: 1 }
      }
      transition={{
        duration: closing
          ? reduced
            ? MOTION.reduced
            : MOTION.exit
          : reduced
            ? MOTION.reduced
            : MOTION.enter,
        ease: closing ? MOTION.exitEasing : MOTION.easing,
      }}
      style={{
        transformOrigin: resolvedOrigin,
        backgroundColor: pageBg,
        color: c.text,
        zIndex: 80,
      }}
      className="fixed inset-0 flex flex-col overflow-y-auto"
    >
      {/* Clean top bar: credits pill left, Close X top right */}
      <div className="px-4 sm:px-6 pt-4 pb-2 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="px-3 py-1.5 rounded-full text-[12px] font-semibold whitespace-nowrap border"
            style={{
              backgroundColor: `${c.primary}12`,
              borderColor: `${c.primary}33`,
              color: c.primary,
            }}
          >
            {callActive ? formatTimer(seconds) : '20 credits/min'}
          </span>
          {!callActive && (
            <span className="text-[12px] font-medium truncate" style={{ color: c.grey }}>
              Balance: {credits.toLocaleString()} credits
            </span>
          )}
        </div>
        <IconButton label="Close voice call" size={44} onClick={handleClose}>
          <X className="w-5 h-5" />
        </IconButton>
      </div>

      {/* Center Stage: 96px 3D Green AI Ball + soft pulse ring ONLY while listening */}
      <div className="flex-1 flex flex-col items-center justify-center px-6 py-6 text-center max-w-lg mx-auto w-full">
        {realName && (
          <p className="text-[14px] font-medium mb-6" style={{ color: c.grey }}>
            {callActive ? `Speaking with ${realName}` : `Hi ${realName.split(' ')[0]}`}
          </p>
        )}

        <div className="relative flex items-center justify-center w-36 h-36">
          {callActive && status === 'listening' && !reduced && (
            <motion.span
              aria-hidden="true"
              initial={{ scale: 0.9, opacity: 0.5 }}
              animate={{ scale: [1, 1.38, 1], opacity: [0.45, 0, 0.45] }}
              transition={{ duration: 1.8, repeat: Infinity, ease: [0.33, 1, 0.68, 1] }}
              className="absolute w-24 h-24 rounded-full"
              style={{ border: `3px solid ${c.primary}` }}
            />
          )}

          <button
            type="button"
            onClick={() => {
              if (!callActive) handleStartCall();
              else startVoiceListen();
            }}
            aria-label={callActive ? 'Tap to speak' : 'Start voice call'}
            className="relative w-24 h-24 rounded-full cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-offset-4 transition-transform active:scale-95"
            style={{
              background:
                'radial-gradient(circle at 32% 28%, #86EFAC 0%, #22C55E 28%, #16A34A 62%, #064E3B 100%)',
              boxShadow:
                '0 14px 32px rgba(22, 163, 74, 0.28), inset -8px -12px 20px rgba(2, 44, 34, 0.45), inset 6px 8px 16px rgba(220, 252, 231, 0.35)',
              ['--tw-ring-color' as any]: c.primary,
            }}
          >
            <span
              aria-hidden="true"
              className="absolute rounded-full"
              style={{
                top: '15%',
                left: '20%',
                width: '30%',
                height: '18%',
                background: 'rgba(255, 255, 255, 0.55)',
                transform: 'rotate(-24deg)',
                filter: 'blur(1.5px)',
              }}
            />
          </button>
        </div>

        <p
          className="mt-5 font-display text-[22px] font-bold tracking-[-0.02em]"
          style={{ color: c.text }}
        >
          {statusLabel}
        </p>

        {lowCredits && (
          <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/12 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[12px] font-semibold">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              Low credits ({credits.toLocaleString()} left) — watch reels to earn more
            </span>
          </div>
        )}

        {/* Controls */}
        <div className="mt-8 w-full flex flex-wrap items-center justify-center gap-3">
          {!callActive ? (
            <PrimaryButton
              onClick={() => handleStartCall()}
              disabled={credits < 20}
              disabledReason="Need at least 20 credits to start a call"
              className="min-w-[220px]"
            >
              <Phone className="w-4 h-4" />
              Start Voice Call
            </PrimaryButton>
          ) : (
            <>
              <GhostButton
                compact
                onClick={() => {
                  const nextMuted = !muted;
                  setMuted(nextMuted);
                  if (!nextMuted) startVoiceListen();
                  else recRef.current?.stop?.();
                }}
                style={
                  muted
                    ? { color: '#DC2626', borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' }
                    : undefined
                }
              >
                {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>{muted ? 'Unmute' : 'Mute'}</span>
              </GhostButton>

              <GhostButton
                compact
                onClick={() => {
                  setSpeakerOn((prev) => {
                    const next = !prev;
                    if (!next) stopSpeaking();
                    return next;
                  });
                }}
              >
                {speakerOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                <span>{speakerOn ? 'Speaker' : 'Muted'}</span>
              </GhostButton>

              <GhostButton compact onClick={() => setShowText((s) => !s)}>
                <FileText className="w-4 h-4" />
                <span>{showText ? 'Hide text' : 'Text'}</span>
              </GhostButton>

              <DangerButton onClick={handleEndCall} height={44} className="px-5">
                <PhoneOff className="w-4 h-4" />
                <span>End Call</span>
              </DangerButton>
            </>
          )}
        </div>

        {/* Live Decision Card during call */}
        {decisionCard && (
          <Card className="mt-5 w-full text-left space-y-1.5">
            <p className="text-[13px] font-semibold" style={{ color: c.primary }}>
              {decisionCard.riskLabel}
            </p>
            <p className="text-[13px]" style={{ color: c.text }}>
              {decisionCard.advice}
            </p>
            <p className="text-[12px] font-mono-num" style={{ color: c.grey }}>
              Cost: ${decisionCard.math.costUsd} ({decisionCard.math.costZig} ZiG) · Expected Profit: $
              {decisionCard.math.netProfitUsd.toFixed(2)}
            </p>
          </Card>
        )}

        {/* Collapsible Live Transcript & Type Fallback */}
        {showText && (
          <Card className="mt-5 w-full text-left space-y-3">
            <div className="max-h-44 overflow-y-auto space-y-2 text-[13px]">
              {transcript.length === 0 ? (
                <p style={{ color: c.grey }} className="text-center py-2">
                  Tap an example below or start speaking.
                </p>
              ) : (
                transcript.map((line, i) => (
                  <div
                    key={i}
                    className={`p-2.5 rounded-2xl ${line.role === 'user' ? 'ml-6' : 'mr-6'}`}
                    style={{
                      backgroundColor:
                        line.role === 'user' ? `${c.primary}18` : isDark ? '#1F2622' : '#F4F6F4',
                      color: c.text,
                    }}
                  >
                    <span className="text-[11px] font-semibold block mb-0.5" style={{ color: c.grey }}>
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
                <Input
                  value={typedInput}
                  onChange={(e) => setTypedInput(e.target.value)}
                  placeholder="Type a message..."
                  className="flex-1"
                  style={{ height: 44 }}
                />
                <PrimaryButton type="submit" height={44} className="px-4">
                  <Send className="w-4 h-4" />
                </PrimaryButton>
              </form>
            )}
          </Card>
        )}

        {/* Post-Call Summary */}
        {callSummary && (
          <Card className="mt-5 w-full text-left space-y-3">
            <p className="text-[14px] font-semibold" style={{ color: c.primary }}>
              Call Summary
            </p>
            <ul className="space-y-1 text-[13px]" style={{ color: c.text }}>
              {callSummary.points.map((pt, i) => (
                <li key={i}>• {pt}</li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2 pt-1">
              <PrimaryButton
                height={44}
                onClick={() => {
                  addPlannerItem({
                    title: callSummary.points[1] || 'Follow up from Vusani Call',
                    time: '09:00',
                    date: new Date().toISOString().slice(0, 10),
                    type: 'Reminder',
                  });
                  notify('Saved Call Summary to My Day!', 'success');
                }}
              >
                Save to My Day
              </PrimaryButton>
              <GhostButton
                compact
                onClick={() =>
                  shareToWhatsApp(
                    `Vusani Call Summary:\n${callSummary.points.map((p) => `• ${p}`).join('\n')}`
                  )
                }
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp
              </GhostButton>
            </div>
          </Card>
        )}
      </div>

      {/* Bottom 3 Tappable Example Prompt Chips */}
      <div
        className="px-4 sm:px-6 pt-3 shrink-0 border-t"
        style={{
          borderColor: borderCol,
          paddingBottom: 'max(24px, env(safe-area-inset-bottom, 24px))',
        }}
      >
        <div className="max-w-lg mx-auto flex flex-nowrap sm:flex-wrap items-center justify-start sm:justify-center gap-2 overflow-x-auto no-scrollbar">
          {EXAMPLE_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => handleChipPress(chip)}
              className="px-3.5 h-[38px] rounded-full text-[13px] font-medium whitespace-nowrap shrink-0 border cursor-pointer transition-colors hover:bg-black/5 dark:hover:bg-white/5"
              style={{
                borderColor: borderCol,
                color: c.text,
                backgroundColor: isDark ? c.card : '#FFFFFF',
              }}
            >
              {chip}
            </button>
          ))}
        </div>
      </div>

      <AIConsentModal
        open={consentOpen}
        featureLabel="Vusani Voice Partner"
        onAccept={() => setConsentOpen(false)}
        onDecline={handleClose}
      />
    </motion.div>
  );
};
