import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUp,
  Bookmark,
  Briefcase,
  Calculator,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Heart,
  History,
  MessageCircle,
  MessageSquare,
  Mic,
  PanelLeft,
  Paperclip,
  Phone,
  Plus,
  RotateCcw,
  Scale,
  ShieldAlert,
  Square,
  TrendingUp,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { exportTextPDF } from '../lib/export.ts';
import { enqueueSync, readJson, STORAGE_KEYS, writeJson } from '../lib/offlineStore.ts';
import { streamAiChat } from '../lib/streamAi.ts';
import { shareViaIOSSheet, triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { MaskRise } from './MotionPrimitives.tsx';
import {
  getLiveBusinessSnapshot,
  getUserMemory,
  recordDailyCheckIn,
  saveUserMemory,
} from '../lib/assistantMemory.ts';
import {
  analyzeBusinessDecision,
  analyzeScamRisk,
  DecisionAnalysis,
  ScamAnalysis,
} from '../lib/decisionHelper.ts';
import {
  getTalkMode,
  rewriteAsFriend,
  rewriteAsProfessional,
  setTalkMode,
  TalkMode,
} from '../lib/talkMode.ts';
import { getSettings, saveSettings } from '../lib/settings.ts';
import { getAiCreditsState, spendAiCredits, subscribeAiCredits } from '../lib/aiCredits.ts';
import { shareToWhatsApp } from '../lib/whatsapp.ts';
import { speakNaturally, stopSpeaking } from '../lib/voice.ts';
import { FormattedAiMessage } from '../lib/formatAiMessage.tsx';
import {
  getTapOrigin,
  MOTION,
  useKeyboardState,
  usePrefersReducedMotion,
} from '../lib/motion.ts';
import { Card, GhostButton, Input, PrimaryButton, Textarea } from './DesignSystem.tsx';
import { CallVusaniScreen } from '../screens/CallVusani.tsx';
import { AIConsentModal, hasAiConsent } from './AIConsentModal.tsx';

interface Conversation {
  id: number;
  title: string;
  mode: string;
  isSaved: boolean;
  createdAt: string;
}

interface Message {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  attachmentName?: string | null;
  createdAt: string;
}

const STARTER_PROMPTS: Array<{
  title: string;
  prompt: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  {
    title: 'Grow my small business',
    prompt: 'Grow My Small Business — give me 3 practical steps to increase sales this week.',
    icon: TrendingUp,
  },
  {
    title: 'USD & ZiG EcoCash pricing',
    prompt: 'How do I calculate USD & ZiG pricing so EcoCash fees do not eat my profit?',
    icon: Calculator,
  },
  {
    title: 'Start a community hustle',
    prompt: 'How can I start a profitable mentorship or food hustle in my town?',
    icon: Users,
  },
  {
    title: 'Register PBC & ZIMRA',
    prompt: 'How do I register a Private Business Corporation (PBC) and ZIMRA tax clearance?',
    icon: Briefcase,
  },
];

/** Compact 56px 3D green AI orb for the empty chat state (tapping launches Voice Partner). */
const ChatAIBall: React.FC<{ onPress: (origin: string) => void; reduced: boolean }> = ({
  onPress,
  reduced,
}) => (
  <button
    type="button"
    onClick={(e) => onPress(getTapOrigin(e.currentTarget))}
    aria-label="Start Voice Call with Vusani"
    className="relative flex flex-col items-center justify-center bg-transparent border-0 p-0 cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-offset-4 rounded-full select-none mx-auto"
    style={{ width: 68, height: 72 }}
  >
    <motion.div
      animate={
        reduced
          ? undefined
          : { y: [0, -7, 0], scaleX: [1.02, 0.98, 1.02], scaleY: [0.98, 1.02, 0.98] }
      }
      transition={{ duration: 1.8, repeat: Infinity, ease: [0.42, 0, 0.58, 1] }}
      whileTap={{ scale: 0.94 }}
      style={{
        width: 56,
        height: 56,
        borderRadius: '50%',
        position: 'relative',
        background:
          'radial-gradient(circle at 32% 28%, #86EFAC 0%, #22C55E 28%, #16A34A 62%, #064E3B 100%)',
        boxShadow:
          '0 8px 20px rgba(22, 163, 74, 0.25), inset -6px -8px 14px rgba(2, 44, 34, 0.45), inset 5px 6px 12px rgba(220, 252, 231, 0.35)',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: '15%',
          left: '20%',
          width: '30%',
          height: '17%',
          borderRadius: '50%',
          background: 'rgba(255, 255, 255, 0.55)',
          transform: 'rotate(-26deg)',
          filter: 'blur(1px)',
        }}
      />
      <div
        aria-hidden="true"
        className="flex items-center justify-center"
        style={{ position: 'absolute', top: '44%', left: 0, right: 0, gap: 9 }}
      >
        {[0, 1].map((eye) => (
          <span
            key={eye}
            style={{
              width: 7,
              height: 9,
              borderRadius: 999,
              backgroundColor: '#052E16',
              position: 'relative',
              display: 'inline-block',
            }}
          >
            <span
              style={{
                position: 'absolute',
                top: '18%',
                left: '22%',
                width: '32%',
                height: '32%',
                borderRadius: '50%',
                backgroundColor: '#FFFFFF',
              }}
            />
          </span>
        ))}
      </div>
    </motion.div>
  </button>
);

export const AIAssistantView: React.FC = () => {
  const { profile, activeBusiness, refreshWorkspace, notify } = useAuth();
  const { theme: c, isDark } = useTheme();
  const keyboard = useKeyboardState();
  const reduced = usePrefersReducedMotion();

  const [panelTab, setPanelTab] = useState<'chat' | 'decision' | 'scam' | 'history'>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceOrigin, setVoiceOrigin] = useState<string>('50% 80%');
  const [consentOpen, setConsentOpen] = useState(false);
  const pendingActionRef = useRef<(() => void) | null>(null);

  const [talkMode, setTalkModeState] = useState<TalkMode>(() => getTalkMode());
  const [friendCheckInMode, setFriendCheckInMode] = useState(false);
  const [mem, setMem] = useState(() => getUserMemory());
  const [editingBiz, setEditingBiz] = useState(false);
  const [credits, setCredits] = useState(() => getAiCreditsState());

  const [conversations, setConversations] = useState<Conversation[]>(() =>
    readJson<Conversation[]>(STORAGE_KEYS.AI_CONVS, [])
  );
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<number | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<number | null>(null);
  const [autoSpeak, setAutoSpeak] = useState(() => getSettings().autoSpeakReplies);
  const [attachment, setAttachment] = useState<{ name: string; base64: string; mimeType: string } | null>(null);

  // Decision Helper state
  const [decScenario, setDecScenario] = useState('Buy 3 crates of tomatoes at Mbare to resell this weekend');
  const [decCost, setDecCost] = useState('36');
  const [decExpected, setDecExpected] = useState('54');
  const [decResult, setDecResult] = useState<DecisionAnalysis | null>(null);

  // Scam Checker state
  const [scamText, setScamText] = useState('');
  const [scamResult, setScamResult] = useState<ScamAnalysis | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  const cardBg = isDark ? c.card : '#FFFFFF';
  const cardBorder = 'var(--border)';
  const inputBorder = 'var(--border)';

  useEffect(() => {
    const prefill = searchParams.get('q');
    if (prefill && prefill.trim()) {
      setPanelTab('chat');
      setInput(prefill.trim());
      const next = new URLSearchParams(searchParams);
      next.delete('q');
      setSearchParams(next, { replace: true });
      setTimeout(() => textareaRef.current?.focus(), 120);
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    return subscribeAiCredits(() => setCredits(getAiCreditsState()));
  }, []);

  const loadConversations = useCallback(async () => {
    const cached = readJson<Conversation[]>(STORAGE_KEYS.AI_CONVS, []);
    setConversations(Array.isArray(cached) ? cached : []);
    try {
      const data = await apiFetch<{ conversations: Conversation[] }>('/api/ai/conversations?mode=business');
      const list = Array.isArray(data?.conversations) ? data.conversations : [];
      setConversations(list);
      writeJson(STORAGE_KEYS.AI_CONVS, list);
    } catch (err: any) {
      if (!isBackendUnavailableError(err)) {
        notify(err.message || 'Could not load chat history.', 'error');
      }
    }
  }, [notify]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, sending, keyboard.open]);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(128, textareaRef.current.scrollHeight)}px`;
    }
  }, [input]);

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  const openVoiceOverlay = (origin: string) => {
    if (!hasAiConsent()) {
      pendingActionRef.current = () => {
        triggerHaptic('medium');
        setVoiceOrigin(origin);
        setVoiceOpen(true);
      };
      setConsentOpen(true);
      return;
    }
    triggerHaptic('medium');
    setVoiceOrigin(origin);
    setVoiceOpen(true);
  };

  const handleToggleSpeakMsg = (msgId: number, text: string) => {
    if (speakingMsgId === msgId) {
      stopSpeaking();
      setSpeakingMsgId(null);
      return;
    }
    setSpeakingMsgId(msgId);
    speakNaturally(text, {
      force: true,
      mode: talkMode,
      expressive: talkMode === 'friend',
      onEnd: () => setSpeakingMsgId((curr) => (curr === msgId ? null : curr)),
    });
  };

  const handleToggleTalkMode = (next: TalkMode) => {
    triggerHaptic('light');
    setTalkMode(next);
    setTalkModeState(next);
    notify(
      next === 'friend'
        ? 'Switched to Friend mode (simple, warm)'
        : 'Switched to Professional mode (formal English)',
      'info'
    );
  };

  const startNewChat = () => {
    triggerHaptic('light');
    stopSpeaking();
    setSpeakingMsgId(null);
    setPanelTab('chat');
    setActiveConvId(null);
    setMessages([]);
    setMobileDrawerOpen(false);
    setTimeout(() => textareaRef.current?.focus(), 60);
  };

  const openConversation = async (id: number) => {
    triggerHaptic('light');
    setPanelTab('chat');
    setActiveConvId(id);
    setMobileDrawerOpen(false);
    const localMap = readJson<Record<string, Message[]>>(STORAGE_KEYS.AI_MSGS, {});
    if (Array.isArray(localMap[String(id)])) {
      setMessages(localMap[String(id)]);
    }
    if (id < 0) return;
    try {
      const data = await apiFetch<{ conversation: Conversation; messages: Message[] }>(
        `/api/ai/conversations/${id}/messages`
      );
      const msgs = Array.isArray(data?.messages) ? data.messages : [];
      setMessages(msgs);
      localMap[String(id)] = msgs;
      writeJson(STORAGE_KEYS.AI_MSGS, localMap);
    } catch (err: any) {
      if (!isBackendUnavailableError(err)) {
        notify(err.message || 'Could not load messages.', 'error');
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      notify('Please attach files under 4 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.split(',')[1] || '';
      setAttachment({
        name: file.name,
        base64,
        mimeType: file.type || 'text/plain',
      });
    };
    reader.readAsDataURL(file);
  };

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;
    if (!hasAiConsent()) {
      pendingActionRef.current = () => void sendMessage(text);
      setConsentOpen(true);
      return;
    }
    triggerHaptic('light');
    setPanelTab('chat');

    if (friendCheckInMode) {
      recordDailyCheckIn('checked-in', text.slice(0, 120));
    }

    const spent = spendAiCredits(10, `AI Question: ${text.slice(0, 32)}`);
    setCredits(spent.state);

    const tempUserMsg: Message = {
      id: Date.now(),
      role: 'user',
      content: text,
      attachmentName: attachment?.name || null,
      createdAt: new Date().toISOString(),
    };

    const streamingId = Date.now() + 1;
    const tempAssistantMsg: Message = {
      id: streamingId,
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, tempUserMsg, tempAssistantMsg]);
    if (!textOverride) setInput('');
    setSending(true);

    const pendingAttachment = attachment;
    setAttachment(null);
    const appSettings = getSettings();

    try {
      const res = await streamAiChat({
        conversationId: activeConvId,
        message: text,
        mode: 'business',
        businessId: activeBusiness?.id,
        businessName: mem.businessName || activeBusiness?.name || profile?.displayName,
        industry: mem.whatTheySell || activeBusiness?.industry,
        location: mem.location || activeBusiness?.location,
        talkMode,
        shortMode: appSettings.answerLength === 'short',
        friendChatMode: friendCheckInMode,
        alwaysOffline: appSettings.alwaysOfflineMode || appSettings.aiSourcePreference === 'offline',
        attachmentBase64: pendingAttachment?.base64,
        attachmentMimeType: pendingAttachment?.mimeType,
        attachmentName: pendingAttachment?.name,
        onMeta: (convId) => setActiveConvId(convId),
        onChunk: (_chunk, accumulated) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === streamingId ? { ...m, content: accumulated } : m))
          );
        },
      });

      setMem(getUserMemory());
      const finalConvId = res.conversationId || activeConvId || -Date.now();
      setActiveConvId(finalConvId);
      setMessages((prev) => {
        const updated = prev.map((m) => (m.id === streamingId ? res.reply : m));
        const localMap = readJson<Record<string, Message[]>>(STORAGE_KEYS.AI_MSGS, {});
        localMap[String(finalConvId)] = updated;
        writeJson(STORAGE_KEYS.AI_MSGS, localMap);
        return updated;
      });

      if (res.isOffline) {
        const currConvs = readJson<Conversation[]>(STORAGE_KEYS.AI_CONVS, []);
        if (!currConvs.some((cv) => cv.id === finalConvId)) {
          const nextConvs: Conversation[] = [
            {
              id: finalConvId,
              title: text.slice(0, 48),
              mode: 'business',
              isSaved: false,
              createdAt: new Date().toISOString(),
            },
            ...currConvs,
          ];
          writeJson(STORAGE_KEYS.AI_CONVS, nextConvs);
          setConversations(nextConvs);
        }
      } else {
        await Promise.all([loadConversations(), refreshWorkspace()]);
      }
      triggerHaptic('success');
      if (autoSpeak && res.reply?.content) {
        setSpeakingMsgId(res.reply.id);
        speakNaturally(res.reply.content, {
          force: true,
          mode: talkMode,
          expressive: talkMode === 'friend',
          onEnd: () => setSpeakingMsgId((curr) => (curr === res.reply.id ? null : curr)),
        });
      }
    } catch (err: any) {
      setMessages((prev) => prev.filter((m) => m.id !== streamingId));
      notify(err.message || 'AI Assistant could not respond.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleRegenerate = (assistantIdx: number) => {
    if (sending) return;
    for (let i = assistantIdx - 1; i >= 0; i -= 1) {
      if (safeMessages[i]?.role === 'user') {
        sendMessage(safeMessages[i].content);
        break;
      }
    }
  };

  const handleCopyMessage = (msgId: number, content: string) => {
    shareViaIOSSheet({
      title: 'Vusani AI Business Advice',
      text: content,
      onCopied: () => {
        setCopiedMsgId(msgId);
        setTimeout(() => setCopiedMsgId((curr) => (curr === msgId ? null : curr)), 1800);
        notify('Copied to clipboard.', 'success');
      },
    });
  };

  const rewriteMessageTone = (msgId: number, target: 'friend' | 'professional') => {
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msgId) return m;
        const nextText =
          target === 'friend'
            ? rewriteAsFriend(m.content, mem.fullName, mem.language)
            : rewriteAsProfessional(m.content, mem.businessName || activeBusiness?.name);
        return { ...m, content: nextText };
      })
    );
  };

  const toggleSaveConv = async (conv: Conversation) => {
    triggerHaptic('light');
    const nextVal = !conv.isSaved;
    const nextConvs = conversations.map((cv) => (cv.id === conv.id ? { ...cv, isSaved: nextVal } : cv));
    setConversations(nextConvs);
    writeJson(STORAGE_KEYS.AI_CONVS, nextConvs);
    if (conv.id < 0) return;
    try {
      await apiFetch(`/api/ai/conversations/${conv.id}/save`, {
        method: 'PATCH',
        body: JSON.stringify({ isSaved: nextVal }),
      });
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        enqueueSync('PATCH', `/api/ai/conversations/${conv.id}/save`, { isSaved: nextVal });
      } else {
        notify(err.message || 'Failed to update saved state.', 'error');
      }
    }
  };

  const exportConversation = () => {
    if (safeMessages.length === 0) return;
    triggerHaptic('medium');
    exportTextPDF(
      'Vusani AI Advisory Transcript',
      mem.businessName || activeBusiness?.name || 'Vusani Business Assistant',
      safeMessages.map((m) => ({
        heading: m.role === 'user' ? 'Founder Question' : 'Vusani AI Guidance',
        body: m.content,
      })),
      `Vusani_AI_Advice_${Date.now()}.pdf`
    );
  };

  const safeConversations = Array.isArray(conversations) ? conversations : [];
  const safeMessages = Array.isArray(messages) ? messages : [];
  const filteredConvs = savedOnly ? safeConversations.filter((cv) => cv?.isSaved) : safeConversations;
  const bizDisplay = mem.businessName || activeBusiness?.name || 'Your Business';
  const typeDisplay = mem.whatTheySell || mem.businessType || activeBusiness?.industry || 'Small Business';
  const locDisplay = mem.location || activeBusiness?.location || 'Harare';
  const snap = getLiveBusinessSnapshot();

  const renderSidebarBody = () => (
    <div
      className="flex flex-col h-full"
      style={{ backgroundColor: cardBg, color: c.text }}
    >
      <div
        className="p-3 flex items-center justify-between gap-2 border-b"
        style={{ borderColor: cardBorder }}
      >
        <PrimaryButton onClick={startNewChat} height={40} className="flex-1 px-3 text-[13px]">
          <Plus className="w-4 h-4" />
          New chat
        </PrimaryButton>
        <button
          type="button"
          onClick={() => {
            setSidebarOpen(false);
            setMobileDrawerOpen(false);
          }}
          aria-label="Close menu"
          className="w-10 h-10 rounded-xl border flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5 shrink-0 cursor-pointer"
          style={{ borderColor: cardBorder }}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Chat Actions (Check-In, Auto-Speak, PDF) + Tools */}
      <div className="px-3 pt-3 pb-2 space-y-1 border-b" style={{ borderColor: cardBorder }}>
        <button
          type="button"
          onClick={() => {
            setFriendCheckInMode((v) => !v);
            setPanelTab('chat');
            setMobileDrawerOpen(false);
          }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-medium text-left cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
          style={friendCheckInMode ? { backgroundColor: `${c.primary}18`, color: c.primary } : undefined}
        >
          <Heart className="w-4 h-4 shrink-0" />
          <span>{friendCheckInMode ? 'Daily Check-In: ON' : 'Daily Check-In'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            const next = !autoSpeak;
            setAutoSpeak(next);
            saveSettings({ autoSpeakReplies: next });
            if (!next) {
              stopSpeaking();
              setSpeakingMsgId(null);
            }
            notify(next ? 'Auto-Speak ON' : 'Auto-Speak muted', 'info');
          }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-medium text-left cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
          style={autoSpeak ? { backgroundColor: `${c.primary}18`, color: c.primary } : undefined}
        >
          <Volume2 className="w-4 h-4 shrink-0" />
          <span>{autoSpeak ? 'Read Replies Aloud: ON' : 'Read Replies Aloud'}</span>
        </button>

        {safeMessages.length > 0 && (
          <button
            type="button"
            onClick={() => {
              exportConversation();
              setMobileDrawerOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-medium text-left cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Export Chat PDF</span>
          </button>
        )}

        <button
          type="button"
          onClick={(e) => {
            setMobileDrawerOpen(false);
            openVoiceOverlay(getTapOrigin(e.currentTarget));
          }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-semibold text-left cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
          style={{ color: c.primary }}
        >
          <Phone className="w-4 h-4 shrink-0" />
          <span>Voice Partner Call</span>
        </button>
      </div>

      {/* Assistant Tools */}
      <div className="px-3 pt-2.5 pb-2 space-y-1 border-b" style={{ borderColor: cardBorder }}>
        {[
          { id: 'chat', label: 'AI Chat', icon: MessageSquare },
          { id: 'decision', label: 'Decision Helper', icon: Scale },
          { id: 'scam', label: 'Scam Checker', icon: ShieldAlert },
          { id: 'history', label: 'Saved Memory', icon: History },
        ].map((item) => {
          const Icon = item.icon;
          const active = panelTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setPanelTab(item.id as any);
                setMobileDrawerOpen(false);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-medium text-left cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
              style={active ? { backgroundColor: `${c.primary}18`, color: c.primary } : undefined}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Conversations */}
      <div className="px-3 pt-3 flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold" style={{ color: c.grey }}>
          Chats
        </span>
        <div className="inline-flex items-center gap-1 text-[11px]">
          <button
            type="button"
            onClick={() => setSavedOnly(false)}
            className="px-2 py-0.5 rounded-md font-medium cursor-pointer"
            style={!savedOnly ? { backgroundColor: `${c.primary}18`, color: c.primary } : { color: c.grey }}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setSavedOnly(true)}
            className="px-2 py-0.5 rounded-md font-medium cursor-pointer"
            style={savedOnly ? { backgroundColor: `${c.primary}18`, color: c.primary } : { color: c.grey }}
          >
            Saved
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-0.5">
        {filteredConvs.length === 0 ? (
          <p className="text-[12px] px-2 py-3" style={{ color: c.grey }}>
            No previous chats yet.
          </p>
        ) : (
          filteredConvs.map((cv) => (
            <div
              key={cv.id}
              className="group flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl text-[13px]"
              style={
                activeConvId === cv.id && panelTab === 'chat'
                  ? { backgroundColor: `${c.primary}14`, fontWeight: 600 }
                  : undefined
              }
            >
              <button
                type="button"
                onClick={() => openConversation(cv.id)}
                className="text-left truncate flex-1 cursor-pointer"
              >
                {cv.title}
              </button>
              <button
                type="button"
                onClick={() => toggleSaveConv(cv)}
                aria-label="Save conversation"
                className="p-1 rounded cursor-pointer"
                style={{ color: cv.isSaved ? c.primary : c.grey }}
              >
                <Bookmark className={`w-3.5 h-3.5 ${cv.isSaved ? 'fill-current' : ''}`} />
              </button>
            </div>
          ))
        )}
      </div>

      {/* Business Memory Footer */}
      <div className="p-3 border-t text-[12px]" style={{ borderColor: cardBorder }}>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold truncate">{bizDisplay}</p>
            <p className="truncate" style={{ color: c.grey }}>
              {typeDisplay} · {locDisplay}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingBiz((v) => !v);
              setMobileDrawerOpen(false);
            }}
            aria-label="Edit business memory"
            className="w-9 h-9 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Edit3 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative flex flex-col w-full" style={{ minHeight: 'calc(100dvh - 5rem)' }}>
      {/* Single clean sub-bar under App top bar: Menu/History + Friend/Pro left, full credits pill right */}
      <div className="flex items-center justify-between gap-2 pb-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                setMobileDrawerOpen(true);
              } else {
                setSidebarOpen((v) => !v);
              }
            }}
            aria-label="Open chat menu and history"
            className="w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
            style={{ backgroundColor: cardBg, borderColor: cardBorder, color: c.text }}
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          {/* Compact Friend / Professional segmented control, left-aligned */}
          <div
            role="tablist"
            aria-label="Tone mode"
            className="inline-flex items-center p-0.5 rounded-xl border text-[12px]"
            style={{ backgroundColor: cardBg, borderColor: cardBorder }}
          >
            {(['friend', 'professional'] as TalkMode[]).map((m) => {
              const active = talkMode === m;
              return (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleToggleTalkMode(m)}
                  className="px-2.5 h-8 rounded-lg font-semibold whitespace-nowrap cursor-pointer transition-colors duration-200"
                  style={
                    active
                      ? { backgroundColor: `${c.primary}1F`, color: c.primary }
                      : { color: c.grey }
                  }
                >
                  {m === 'friend' ? 'Friend' : 'Professional'}
                </button>
              );
            })}
          </div>
        </div>

        {/* Full credits pill right — never truncated */}
        <span
          className="px-3 py-1.5 rounded-full border text-[12px] font-semibold font-mono-num whitespace-nowrap shrink-0"
          style={{
            backgroundColor: `${c.primary}12`,
            borderColor: `${c.primary}33`,
            color: c.primary,
          }}
        >
          {credits.balance.toLocaleString()} credits
        </span>
      </div>

      {/* Main White Chat Surface + Optional Drawer */}
      <div className="flex flex-1 min-w-0 gap-4">
        {sidebarOpen && (
          <aside
            className="hidden lg:flex w-64 shrink-0 rounded-[20px] border overflow-hidden self-start sticky top-20"
            style={{ borderColor: cardBorder, maxHeight: 'calc(100dvh - 10rem)' }}
          >
            {renderSidebarBody()}
          </aside>
        )}

        <AnimatePresence>
          {mobileDrawerOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduced ? MOTION.reduced : MOTION.exit }}
              className="lg:hidden fixed inset-0 z-[80] bg-black/45 backdrop-blur-xs flex"
              onClick={() => setMobileDrawerOpen(false)}
            >
              <motion.div
                initial={reduced ? { opacity: 0 } : { x: -280 }}
                animate={reduced ? { opacity: 1 } : { x: 0 }}
                exit={reduced ? { opacity: 0 } : { x: -280 }}
                transition={{ duration: reduced ? MOTION.reduced : MOTION.enter, ease: MOTION.easing }}
                className="w-72 max-w-[85vw] h-full shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                {renderSidebarBody()}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex-1 min-w-0 flex flex-col">
          {/* Inline Business Memory Editor */}
          {editingBiz && (
            <div className="mb-5 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                  Edit Business Context
                </p>
                <button
                  type="button"
                  onClick={() => setEditingBiz(false)}
                  className="text-[12px] cursor-pointer"
                  style={{ color: c.grey }}
                >
                  Close
                </button>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-medium mb-1" style={{ color: c.grey }}>
                    Business Name
                  </label>
                  <Input
                    value={mem.businessName}
                    onChange={(e) => setMem({ ...mem, businessName: e.target.value })}
                    placeholder="Business Name"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium mb-1" style={{ color: c.grey }}>
                    What you sell
                  </label>
                  <Input
                    value={mem.whatTheySell}
                    onChange={(e) => setMem({ ...mem, whatTheySell: e.target.value })}
                    placeholder="What you sell"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium mb-1" style={{ color: c.grey }}>
                    Town / Location
                  </label>
                  <Input
                    value={mem.location}
                    onChange={(e) => setMem({ ...mem, location: e.target.value })}
                    placeholder="Town / Location"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium mb-1" style={{ color: c.grey }}>
                    Biggest struggle
                  </label>
                  <Input
                    value={mem.biggestChallenge}
                    onChange={(e) => setMem({ ...mem, biggestChallenge: e.target.value })}
                    placeholder="Biggest struggle"
                  />
                </div>
              </div>
              <PrimaryButton
                height={44}
                onClick={() => {
                  const saved = saveUserMemory(mem);
                  setMem(saved);
                  setEditingBiz(false);
                  notify('Saved business context.', 'success');
                }}
              >
                <CheckCircle2 className="w-4 h-4" />
                Save Memory
              </PrimaryButton>
            </div>
          )}

          {/* Non-Chat Tools */}
          {panelTab !== 'chat' ? (
            <div className="space-y-4 pb-36">
              <div className="flex items-center justify-between gap-2">
                <GhostButton compact onClick={() => setPanelTab('chat')}>
                  Back to Chat
                </GhostButton>
                <div className="flex items-center gap-3 text-[12px]" style={{ color: c.grey }}>
                  <button type="button" onClick={() => setPanelTab('decision')} className="cursor-pointer hover:underline">
                    Decision
                  </button>
                  <button type="button" onClick={() => setPanelTab('scam')} className="cursor-pointer hover:underline">
                    Scam Check
                  </button>
                  <button type="button" onClick={() => setPanelTab('history')} className="cursor-pointer hover:underline">
                    Memory
                  </button>
                </div>
              </div>

              {panelTab === 'decision' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <Scale className="w-5 h-5" style={{ color: c.primary }} />
                    <h2 className="text-[16px] font-semibold">Should I Do This?</h2>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[12px] font-medium mb-1" style={{ color: c.grey }}>
                        Scenario
                      </label>
                      <Input
                        value={decScenario}
                        onChange={(e) => setDecScenario(e.target.value)}
                        placeholder="What are you thinking of doing?"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium mb-1" style={{ color: c.grey }}>
                        Cost ($ USD)
                      </label>
                      <Input
                        type="number"
                        value={decCost}
                        onChange={(e) => setDecCost(e.target.value)}
                        placeholder="Cost ($ USD)"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium mb-1" style={{ color: c.grey }}>
                        Expected Sales ($ USD)
                      </label>
                      <Input
                        type="number"
                        value={decExpected}
                        onChange={(e) => setDecExpected(e.target.value)}
                        placeholder="Expected Sales ($ USD)"
                      />
                    </div>
                  </div>
                  <PrimaryButton
                    fullWidth
                    onClick={() =>
                      setDecResult(
                        analyzeBusinessDecision({
                          scenario: decScenario,
                          costUsd: Number(decCost),
                          expectedSalesUsd: Number(decExpected),
                          talkMode,
                        })
                      )
                    }
                  >
                    Check Risk &amp; Math
                  </PrimaryButton>
                  {decResult && (
                    <div className="pt-3 space-y-2">
                      <p className="text-[14px] font-semibold">{decResult.riskLabel}</p>
                      <p className="text-[13px]" style={{ color: c.grey }}>
                        {decResult.advice}
                      </p>
                      <p className="text-[13px] font-mono-num font-semibold" style={{ color: c.primary }}>
                        Profit: ${decResult.math.netProfitUsd.toFixed(2)} ({decResult.math.netProfitZig} ZiG)
                      </p>
                    </div>
                  )}
                </div>
              )}

              {panelTab === 'scam' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-5 h-5 text-amber-600" />
                    <h2 className="text-[16px] font-semibold">Check Before You Pay</h2>
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium mb-1" style={{ color: c.grey }}>
                      Message or offer to check
                    </label>
                    <Textarea
                      rows={4}
                      value={scamText}
                      onChange={(e) => setScamText(e.target.value)}
                      placeholder="Paste a suspicious WhatsApp offer, job advert, or payment request..."
                    />
                  </div>
                  <PrimaryButton
                    fullWidth
                    onClick={() => {
                      if (!scamText.trim()) return;
                      setScamResult(analyzeScamRisk(scamText, talkMode));
                    }}
                  >
                    Scan for Scams
                  </PrimaryButton>
                  {scamResult && (
                    <div className="pt-3 space-y-2 text-[13px]">
                      <p className="font-semibold">{scamResult.verdictLabel}</p>
                      {scamResult.redFlags.map((r, i) => (
                        <p key={i} style={{ color: c.grey }}>• {r}</p>
                      ))}
                      <p className="font-medium">{scamResult.advice}</p>
                      <GhostButton compact onClick={() => shareToWhatsApp(scamResult.whatsappReportText)}>
                        <MessageCircle className="w-4 h-4" />
                        Share Warning
                      </GhostButton>
                    </div>
                  )}
                </div>
              )}

              {panelTab === 'history' && (
                <div className="space-y-3 text-[13px]">
                  <div className="flex items-center gap-2">
                    <History className="w-5 h-5" style={{ color: c.primary }} />
                    <h2 className="text-[16px] font-semibold">Business Memory</h2>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3" style={{ color: c.grey }}>
                    <div>
                      <p className="font-semibold" style={{ color: c.text }}>{bizDisplay}</p>
                      <p>{typeDisplay} · {locDisplay}</p>
                      <p>Goal: {mem.monthlyIncomeGoal}</p>
                    </div>
                    <div className="font-mono-num">
                      <p>Revenue: ${snap.revenue.toFixed(2)}</p>
                      <p>Expenses: ${snap.expenses.toFixed(2)}</p>
                      <p>Entries: {snap.txCount}</p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Main Chat Canvas */
            <div
              ref={scrollRef}
              className="flex-1 overflow-y-auto"
              style={{
                paddingBottom: keyboard.open ? 120 : 185,
              }}
            >
              {safeMessages.length === 0 ? (
                <div className="flex flex-col items-center justify-center pt-4 pb-6 px-1">
                  <ChatAIBall onPress={openVoiceOverlay} reduced={reduced} />

                  <h1
                    className="mt-2 font-semibold tracking-[-0.025em] text-center leading-tight max-w-md"
                    style={{ fontSize: 25, color: c.text }}
                  >
                    <MaskRise>How can I help your business today?</MaskRise>
                  </h1>
                  <p
                    className="mt-1.5 text-[13px] text-center"
                    style={{ color: c.grey }}
                  >
                    {locDisplay} · Small Business
                  </p>

                  {/* 4 compact rows: line icon + title only */}
                  <div className="mt-6 w-full max-w-md space-y-2.5">
                    {STARTER_PROMPTS.map((item) => {
                      const Icon = item.icon;
                      return (
                        <motion.button
                          key={item.title}
                          type="button"
                          whileTap={reduced ? undefined : { scale: MOTION.pressedScale }}
                          transition={{ duration: MOTION.press, ease: MOTION.easing }}
                          onClick={() => sendMessage(item.prompt)}
                          className="w-full h-[52px] px-4 rounded-[16px] border flex items-center gap-3 text-left cursor-pointer transition-colors hover:bg-black/3 dark:hover:bg-white/5"
                          style={{
                            backgroundColor: cardBg,
                            borderColor: cardBorder,
                            color: c.text,
                          }}
                        >
                          <span
                            className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                            style={{ backgroundColor: `${c.primary}14`, color: c.primary }}
                          >
                            <Icon className="w-4 h-4" strokeWidth={2} />
                          </span>
                          <span className="text-[14px] font-medium truncate">{item.title}</span>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="max-w-3xl mx-auto py-3 space-y-5">
                  {safeMessages.map((m, idx) => (
                    <motion.div
                      key={m.id}
                      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
                      animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
                      transition={{ duration: MOTION.fast, ease: MOTION.easing }}
                      className={m.role === 'user' ? 'flex justify-end' : 'flex items-start gap-3'}
                    >
                      {m.role === 'user' ? (
                        <div
                          className="max-w-[82%] sm:max-w-[75%] rounded-[20px] px-4 py-2.5 text-[14px] leading-relaxed"
                          style={{ backgroundColor: c.primary, color: c.onPrimary }}
                        >
                          {m.attachmentName && (
                            <p className="text-[11px] opacity-85 mb-1">
                              Attached: {m.attachmentName}
                            </p>
                          )}
                          <div className="whitespace-pre-wrap">{m.content}</div>
                        </div>
                      ) : (
                        <>
                          <div
                            className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0 mt-0.5"
                            style={{
                              background:
                                'radial-gradient(circle at 32% 28%, #86EFAC 0%, #22C55E 35%, #16A34A 75%, #064E3B 100%)',
                            }}
                          >
                            V
                          </div>
                          <div className="flex-1 min-w-0">
                            {m.content ? (
                              <div style={{ color: c.text }}>
                                <FormattedAiMessage content={m.content} />
                              </div>
                            ) : (
                              <div className="py-1.5 flex items-center gap-1.5 text-[13px]" style={{ color: c.grey }}>
                                <span
                                  className="w-1.5 h-1.5 rounded-full animate-bounce"
                                  style={{ backgroundColor: c.primary }}
                                />
                                <span>Thinking...</span>
                              </div>
                            )}

                            {m.content && !sending && (
                              <div
                                className="mt-2 flex flex-wrap items-center gap-3 text-[12px]"
                                style={{ color: c.grey }}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleCopyMessage(m.id, m.content)}
                                  className="inline-flex items-center gap-1 cursor-pointer hover:opacity-100"
                                >
                                  {copiedMsgId === m.id ? (
                                    <Check className="w-3.5 h-3.5" style={{ color: c.primary }} />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                  <span>{copiedMsgId === m.id ? 'Copied' : 'Copy'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleSpeakMsg(m.id, m.content)}
                                  className="inline-flex items-center gap-1 cursor-pointer"
                                  style={speakingMsgId === m.id ? { color: '#DC2626', fontWeight: 600 } : undefined}
                                >
                                  {speakingMsgId === m.id ? (
                                    <Square className="w-3.5 h-3.5 fill-current" />
                                  ) : (
                                    <Volume2 className="w-3.5 h-3.5" />
                                  )}
                                  <span>{speakingMsgId === m.id ? 'Stop' : 'Listen'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRegenerate(idx)}
                                  className="inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>Retry</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => shareToWhatsApp(m.content)}
                                  className="inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>WhatsApp</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => rewriteMessageTone(m.id, 'friend')}
                                  className="cursor-pointer hover:underline"
                                >
                                  Simple
                                </button>
                                <button
                                  type="button"
                                  onClick={() => rewriteMessageTone(m.id, 'professional')}
                                  className="cursor-pointer hover:underline"
                                >
                                  Formal
                                </button>
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </motion.div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Fixed Composer above GhostTabBar (lifts automatically with keyboard, hides tab when keyboard open) */}
      {panelTab === 'chat' && !voiceOpen && (
        <div
          className="fixed left-0 right-0 z-[40] px-4 md:left-56 lg:left-64 pointer-events-none transition-[bottom] duration-200 ease-out"
          style={{
            bottom: keyboard.open
              ? `${keyboard.offset + 12}px`
              : 'max(96px, calc(env(safe-area-inset-bottom, 16px) + 84px))',
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="pointer-events-auto max-w-2xl mx-auto rounded-[24px] border px-3 py-2 shadow-sm"
            style={{
              backgroundColor: cardBg,
              borderColor: inputBorder,
            }}
          >
            {attachment && (
              <div
                className="mb-1.5 inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-[12px] font-medium"
                style={{ backgroundColor: `${c.primary}14`, color: c.primary }}
              >
                <span className="truncate max-w-[200px]">{attachment.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachment(null)}
                  aria-label="Remove attachment"
                  className="cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <input
              ref={fileRef}
              type="file"
              accept="image/*,application/pdf,text/plain,.csv"
              onChange={handleFileChange}
              className="hidden"
            />

            <div className="flex items-end gap-1.5">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                aria-label="Attach file"
                className="w-9 h-9 rounded-full hover:bg-black/5 dark:hover:bg-white/5 flex items-center justify-center shrink-0 cursor-pointer"
                style={{ color: c.grey }}
              >
                <Paperclip className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={(e) => openVoiceOverlay(getTapOrigin(e.currentTarget))}
                aria-label="Open Voice Partner"
                className="w-9 h-9 rounded-full hover:bg-black/5 dark:hover:bg-white/5 flex items-center justify-center shrink-0 cursor-pointer"
                style={{ color: c.grey }}
              >
                <Mic className="w-4 h-4" />
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage();
                  }
                }}
                placeholder="Message Vusani"
                className="flex-1 resize-none bg-transparent text-[14px] leading-relaxed placeholder:opacity-55 focus:outline-none max-h-32 py-1.5 px-1"
                style={{ color: c.text }}
              />

              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label="Send message"
                className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed"
                style={{
                  backgroundColor: sending || !input.trim() ? '#CBD5E1' : c.primary,
                  color: sending || !input.trim() ? '#FFFFFF' : c.onPrimary,
                }}
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full-Screen Voice Partner Overlay growing from tapped mic / AI ball */}
      {voiceOpen && (
        <CallVusaniScreen
          origin={voiceOrigin}
          onClose={() => setVoiceOpen(false)}
        />
      )}

      {/* First-use AI privacy consent dialog */}
      <AIConsentModal
        open={consentOpen}
        onAccept={() => {
          setConsentOpen(false);
          const fn = pendingActionRef.current;
          pendingActionRef.current = null;
          fn?.();
        }}
        onDecline={() => {
          setConsentOpen(false);
          pendingActionRef.current = null;
        }}
      />
    </div>
  );
};
