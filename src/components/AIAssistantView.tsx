import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUp,
  Bookmark,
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
  MicOff,
  PanelLeft,
  Paperclip,
  Phone,
  Plus,
  RotateCcw,
  Scale,
  ShieldAlert,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { exportTextPDF } from '../lib/export.ts';
import { enqueueSync, readJson, STORAGE_KEYS, writeJson } from '../lib/offlineStore.ts';
import { streamAiChat } from '../lib/streamAi.ts';
import { shareViaIOSSheet, triggerHaptic } from '../hooks/useIOSExperience.tsx';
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
import { getAiCreditsState, spendAiCredits } from '../lib/aiCredits.ts';
import { shareToWhatsApp } from '../lib/whatsapp.ts';
import { speakNaturally, stopSpeaking } from '../lib/voice.ts';
import { FormattedAiMessage } from '../lib/formatAiMessage.tsx';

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

const STARTER_PROMPTS = [
  {
    title: 'Grow my small business',
    prompt: 'Grow My Small Business — give me 3 practical steps to increase sales this week.',
  },
  {
    title: 'USD & ZiG EcoCash pricing',
    prompt: 'How do I calculate USD & ZiG pricing so EcoCash fees do not eat my profit?',
  },
  {
    title: 'Help an orphan or youth',
    prompt: 'Help an Orphan — how can I start or support a youth mentorship or food hustle?',
  },
  {
    title: 'Register PBC & ZIMRA',
    prompt: 'How do I register a Private Business Corporation (PBC) and ZIMRA tax clearance?',
  },
];

export const AIAssistantView: React.FC = () => {
  const { profile, activeBusiness, refreshWorkspace, notify } = useAuth();
  const navigate = useNavigate();

  const [panelTab, setPanelTab] = useState<'chat' | 'decision' | 'scam' | 'history'>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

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
  const [listening, setListening] = useState(false);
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
  const recognitionRef = useRef<any>(null);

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
  }, [messages, sending]);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(160, textareaRef.current.scrollHeight)}px`;
    }
  }, [input]);

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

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
    setTalkMode(next);
    setTalkModeState(next);
    notify(
      next === 'friend'
        ? 'Switched to Friend Mode (simple, warm, zero jargon)'
        : 'Switched to Professional Mode (formal business English)',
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
    setTimeout(() => textareaRef.current?.focus(), 50);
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

  const toggleVoiceDictation = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      notify('Voice dictation works best in Safari or Chrome.', 'info');
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    triggerHaptic('medium');
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (evt: any) => {
      const transcript = Array.from(evt.results)
        .map((r: any) => r[0]?.transcript || '')
        .join(' ');
      setInput(transcript);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;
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
        if (!currConvs.some((c) => c.id === finalConvId)) {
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
    const nextConvs = conversations.map((c) => (c.id === conv.id ? { ...c, isSaved: nextVal } : c));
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

  const safeConversations = Array.isArray(conversations) ? conversations : [];
  const safeMessages = Array.isArray(messages) ? messages : [];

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

  const filteredConvs = savedOnly ? safeConversations.filter((c) => c?.isSaved) : safeConversations;
  const bizDisplay = mem.businessName || activeBusiness?.name || 'Your Business';
  const typeDisplay = mem.whatTheySell || mem.businessType || activeBusiness?.industry || 'Zimbabwe SME';
  const locDisplay = mem.location || activeBusiness?.location || 'Harare';
  const firstName = (mem.fullName || profile?.displayName || 'Friend').split(' ')[0];
  const snap = getLiveBusinessSnapshot();

  const renderSidebarBody = () => (
    <div className="flex flex-col h-full bg-[#F7F7F0] dark:bg-[#0F1411] text-[#1A1A1A] dark:text-[#F7F7F0]">
      <div className="p-3 flex items-center justify-between gap-2 border-b border-black/8 dark:border-white/8">
        <button
          type="button"
          onClick={startNewChat}
          className="flex-1 h-9 px-3 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:opacity-95 transition-opacity whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          New chat
        </button>
        <button
          type="button"
          onClick={() => {
            setSidebarOpen(false);
            setMobileDrawerOpen(false);
          }}
          aria-label="Close sidebar"
          className="w-9 h-9 rounded-xl border border-black/10 dark:border-white/10 flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5 shrink-0"
        >
          <PanelLeft className="w-4 h-4" />
        </button>
      </div>

      {/* Tools Switcher (Chat / Decision / Scam / Memory) */}
      <div className="px-3 pt-3 pb-2 space-y-1 border-b border-black/8 dark:border-white/8">
        {[
          { id: 'chat', label: 'AI Chat', icon: MessageSquare },
          { id: 'decision', label: 'Should I Do This?', icon: Scale },
          { id: 'scam', label: 'Scam Checker', icon: ShieldAlert },
          { id: 'history', label: 'What Vusani Remembers', icon: History },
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
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors text-left ${
                active
                  ? 'bg-black/8 dark:bg-white/10 text-[#092A1A] dark:text-[#B7F36B]'
                  : 'text-[#1A1A1A]/75 dark:text-[#F7F7F0]/75 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => navigate('/call')}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-[#0F5F2F] dark:text-[#B7F36B] hover:bg-black/5 dark:hover:bg-white/5 text-left"
        >
          <Phone className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Call Vusani Voice</span>
        </button>
      </div>

      {/* Chat History List */}
      <div className="px-3 pt-3 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-[#1A1A1A]/55 dark:text-[#F7F7F0]/55">
          Chats
        </span>
        <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-black/5 dark:bg-white/5 text-[11px]">
          <button
            type="button"
            onClick={() => setSavedOnly(false)}
            className={`px-2 py-0.5 rounded-md font-medium ${
              !savedOnly ? 'bg-white dark:bg-[#171C19] shadow-sm' : 'opacity-65'
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setSavedOnly(true)}
            className={`px-2 py-0.5 rounded-md font-medium ${
              savedOnly ? 'bg-white dark:bg-[#171C19] shadow-sm' : 'opacity-65'
            }`}
          >
            Saved
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-0.5">
        {filteredConvs.length === 0 ? (
          <p className="text-xs text-[#1A1A1A]/50 dark:text-[#F7F7F0]/50 px-2 py-3">
            No previous chats yet.
          </p>
        ) : (
          filteredConvs.map((c) => (
            <div
              key={c.id}
              className={`group flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-lg text-xs transition-colors ${
                activeConvId === c.id && panelTab === 'chat'
                  ? 'bg-black/8 dark:bg-white/10 font-semibold'
                  : 'hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              <button
                type="button"
                onClick={() => openConversation(c.id)}
                className="text-left truncate flex-1"
              >
                {c.title}
              </button>
              <button
                type="button"
                onClick={() => toggleSaveConv(c)}
                aria-label="Save conversation"
                className={`p-1 rounded transition-opacity ${
                  c.isSaved
                    ? 'opacity-100 text-[#0F5F2F] dark:text-[#B7F36B]'
                    : 'opacity-40 group-hover:opacity-100'
                }`}
              >
                <Bookmark className={`w-3.5 h-3.5 ${c.isSaved ? 'fill-current' : ''}`} />
              </button>
            </div>
          ))
        )}
      </div>

      {/* Business Memory Footer in Sidebar */}
      <div className="p-3 border-t border-black/8 dark:border-white/8 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold truncate">{bizDisplay}</p>
            <p className="text-[11px] opacity-60 truncate">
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
            className="w-8 h-8 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 flex items-center justify-center shrink-0"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative flex h-[calc(100dvh-11.5rem)] md:h-[calc(100dvh-7.5rem)] min-h-[460px] max-h-[960px] rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#141916] overflow-hidden">
      {/* Desktop Collapsible Sidebar */}
      {sidebarOpen && (
        <aside className="hidden lg:flex w-64 shrink-0 border-r border-black/8 dark:border-white/8 flex-col">
          {renderSidebarBody()}
        </aside>
      )}

      {/* Mobile Slide-Over History Drawer */}
      {mobileDrawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-[75] bg-black/45 backdrop-blur-xs flex"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            className="w-72 max-w-[85vw] h-full shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarBody()}
          </div>
        </div>
      )}

      {/* Main ChatGPT Canvas */}
      <div className="flex-1 flex flex-col min-w-0 bg-white dark:bg-[#141916]">
        {/* Minimal Top Header */}
        <header className="h-13 px-3 sm:px-5 border-b border-black/8 dark:border-white/8 flex items-center justify-between gap-2 shrink-0">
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
              aria-label="Toggle chat history"
              className="w-9 h-9 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 flex items-center justify-center shrink-0"
            >
              <PanelLeft className="w-4 h-4" />
            </button>

            {(!sidebarOpen || typeof window === 'undefined') && (
              <button
                type="button"
                onClick={startNewChat}
                aria-label="New chat"
                className="hidden lg:flex w-9 h-9 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 items-center justify-center shrink-0"
              >
                <Plus className="w-4 h-4" />
              </button>
            )}

            {/* ChatGPT-style Model / Tone Switcher */}
            <div className="inline-flex items-center p-0.5 rounded-lg bg-[#F7F7F0] dark:bg-[#1D2420] border border-black/8 dark:border-white/10 text-xs">
              <button
                type="button"
                onClick={() => handleToggleTalkMode('friend')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
                  talkMode === 'friend'
                    ? 'bg-white dark:bg-[#092A1A] text-[#092A1A] dark:text-[#B7F36B] shadow-xs'
                    : 'opacity-65 hover:opacity-100'
                }`}
              >
                Friend
              </button>
              <button
                type="button"
                onClick={() => handleToggleTalkMode('professional')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
                  talkMode === 'professional'
                    ? 'bg-white dark:bg-[#092A1A] text-[#092A1A] dark:text-[#B7F36B] shadow-xs'
                    : 'opacity-65 hover:opacity-100'
                }`}
              >
                Professional
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setFriendCheckInMode((v) => !v);
                setPanelTab('chat');
              }}
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                friendCheckInMode
                  ? 'bg-[#092A1A] text-[#B7F36B]'
                  : 'hover:bg-black/5 dark:hover:bg-white/5 text-[#1A1A1A]/75 dark:text-[#F7F7F0]/75'
              }`}
            >
              <Heart className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Check-In</span>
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
                notify(
                  next ? 'Auto-Speak ON — Vusani will read replies aloud.' : 'Auto-Speak muted.',
                  'info'
                );
              }}
              aria-label="Toggle auto-speak voice"
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                autoSpeak
                  ? 'bg-[#0F5F2F] text-white'
                  : 'hover:bg-black/5 dark:hover:bg-white/5 text-[#1A1A1A]/75 dark:text-[#F7F7F0]/75'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{autoSpeak ? 'Voice ON' : 'Voice'}</span>
            </button>

            {safeMessages.length > 0 && panelTab === 'chat' && (
              <button
                type="button"
                onClick={exportConversation}
                className="h-8 px-2.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 text-xs font-semibold inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">PDF</span>
              </button>
            )}

            <span className="font-mono-num text-xs text-[#1A1A1A]/60 dark:text-[#F7F7F0]/60 pl-1">
              {credits.balance.toLocaleString()} cr
            </span>
          </div>
        </header>

        {/* Inline Business Memory Editor (only when toggled from sidebar) */}
        {editingBiz && (
          <div className="px-4 sm:px-6 py-4 border-b border-black/8 dark:border-white/8 bg-[#F7F7F0]/70 dark:bg-[#0F1411]">
            <div className="max-w-3xl mx-auto space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold">Edit Business Context</p>
                <button
                  type="button"
                  onClick={() => setEditingBiz(false)}
                  className="text-xs opacity-65 hover:opacity-100"
                >
                  Close
                </button>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                <input
                  value={mem.businessName}
                  onChange={(e) => setMem({ ...mem, businessName: e.target.value })}
                  placeholder="Business Name"
                  className="rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#141916] px-3 py-2"
                />
                <input
                  value={mem.whatTheySell}
                  onChange={(e) => setMem({ ...mem, whatTheySell: e.target.value })}
                  placeholder="What you sell"
                  className="rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#141916] px-3 py-2"
                />
                <input
                  value={mem.location}
                  onChange={(e) => setMem({ ...mem, location: e.target.value })}
                  placeholder="Town / Location"
                  className="rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#141916] px-3 py-2"
                />
                <input
                  value={mem.biggestChallenge}
                  onChange={(e) => setMem({ ...mem, biggestChallenge: e.target.value })}
                  placeholder="Biggest struggle"
                  className="rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#141916] px-3 py-2"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  const saved = saveUserMemory(mem);
                  setMem(saved);
                  setEditingBiz(false);
                  notify('Saved! Vusani will use this in every answer.', 'success');
                }}
                className="px-4 py-1.5 rounded-lg bg-[#092A1A] text-[#B7F36B] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Save Memory
              </button>
            </div>
          </div>
        )}

        {/* NON-CHAT TOOLS (Decision Helper, Scam Checker, Memory) */}
        {panelTab !== 'chat' ? (
          <div className="flex-1 overflow-y-auto p-5 sm:p-8">
            <div className="max-w-3xl mx-auto space-y-6">
              <div className="flex items-center justify-between border-b border-black/8 dark:border-white/8 pb-3">
                <button
                  type="button"
                  onClick={() => setPanelTab('chat')}
                  className="text-xs font-semibold text-[#0F5F2F] dark:text-[#B7F36B] hover:underline"
                >
                  ← Back to AI Chat
                </button>
                <div className="flex items-center gap-3 text-xs text-[#1A1A1A]/60 dark:text-[#F7F7F0]/60">
                  <button type="button" onClick={() => setPanelTab('decision')} className="hover:underline">
                    Decision Helper
                  </button>
                  <span>·</span>
                  <button type="button" onClick={() => setPanelTab('scam')} className="hover:underline">
                    Scam Checker
                  </button>
                  <span>·</span>
                  <button type="button" onClick={() => setPanelTab('history')} className="hover:underline">
                    Memory
                  </button>
                </div>
              </div>

              {panelTab === 'decision' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <Scale className="w-5 h-5 text-[#0F5F2F] dark:text-[#B7F36B]" />
                    <h2 className="font-display text-xl font-bold">Should I Do This?</h2>
                  </div>
                  <p className="text-xs opacity-75">
                    Before putting cash into stock, equipment, or a new hustle, test the math and risk first.
                  </p>
                  <div className="grid sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-3">
                      <label className="text-xs font-semibold opacity-75">What are you thinking of doing?</label>
                      <input
                        value={decScenario}
                        onChange={(e) => setDecScenario(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold opacity-75">Cost to Start ($ USD)</label>
                      <input
                        type="number"
                        value={decCost}
                        onChange={(e) => setDecCost(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold opacity-75">Expected Sales ($ USD)</label>
                      <input
                        type="number"
                        value={decExpected}
                        onChange={(e) => setDecExpected(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm font-mono-num"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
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
                        className="w-full py-2.5 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold"
                      >
                        Check Risk &amp; Math
                      </button>
                    </div>
                  </div>

                  {decResult && (
                    <div className="p-5 rounded-2xl bg-[#F7F7F0] dark:bg-[#0F1411] space-y-4 border border-black/10 dark:border-white/10">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-bold">{decResult.riskLabel}</span>
                        <span className="text-xs font-mono-num font-bold text-[#0F5F2F] dark:text-[#B7F36B]">
                          Profit: ${decResult.math.netProfitUsd.toFixed(2)} ({decResult.math.netProfitZig} ZiG)
                        </span>
                      </div>
                      <p className="text-sm leading-relaxed">{decResult.advice}</p>
                      <div className="grid sm:grid-cols-2 gap-4 text-xs">
                        <div>
                          <p className="font-bold text-[#0F5F2F] dark:text-[#B7F36B]">Good Outcome</p>
                          {decResult.goodPoints.map((g, i) => (
                            <p key={i} className="mt-1">
                              • {g}
                            </p>
                          ))}
                        </div>
                        <div>
                          <p className="font-bold text-amber-700 dark:text-amber-400">Risks to Watch</p>
                          {decResult.badPoints.map((b, i) => (
                            <p key={i} className="mt-1">
                              • {b}
                            </p>
                          ))}
                        </div>
                      </div>
                      <div className="text-xs border-t border-black/10 dark:border-white/10 pt-3">
                        <p className="font-bold">Safer Step-by-Step Plan</p>
                        {decResult.saferPlan.map((s, i) => (
                          <p key={i} className="mt-1">
                            {s}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {panelTab === 'scam' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-5 h-5 text-amber-600" />
                    <h2 className="font-display text-xl font-bold">Ask Vusani Before You Pay Anyone</h2>
                  </div>
                  <p className="text-xs opacity-75">
                    Paste any suspicious job advert, WhatsApp deal, registration pitch, or EcoCash request below.
                  </p>
                  <textarea
                    rows={4}
                    value={scamText}
                    onChange={(e) => setScamText(e.target.value)}
                    placeholder='e.g. "Pay $100 EcoCash today and I will register your company and get you a $1,000 NGO tender..."'
                    className="w-full rounded-2xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] p-3 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!scamText.trim()) return;
                      setScamResult(analyzeScamRisk(scamText, talkMode));
                    }}
                    className="px-5 py-2.5 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold"
                  >
                    Scan for Scams Now
                  </button>

                  {scamResult && (
                    <div className="p-5 rounded-2xl bg-[#F7F7F0] dark:bg-[#0F1411] border border-black/10 dark:border-white/10 space-y-2 text-xs">
                      <p className="text-sm font-bold">{scamResult.verdictLabel}</p>
                      {scamResult.redFlags.map((r, i) => (
                        <p key={i}>• {r}</p>
                      ))}
                      <p className="font-semibold pt-1">{scamResult.advice}</p>
                      <button
                        type="button"
                        onClick={() => shareToWhatsApp(scamResult.whatsappReportText)}
                        className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F5F2F] text-white font-bold"
                      >
                        <MessageCircle className="w-3.5 h-3.5" /> Report / Share Warning on WhatsApp
                      </button>
                    </div>
                  )}
                </div>
              )}

              {panelTab === 'history' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <History className="w-5 h-5 text-[#0F5F2F] dark:text-[#B7F36B]" />
                    <h2 className="font-display text-xl font-bold">Everything Vusani Remembers</h2>
                  </div>
                  <div className="grid sm:grid-cols-3 gap-4 text-xs">
                    <div className="p-4 rounded-2xl bg-[#F7F7F0] dark:bg-[#0F1411] space-y-1">
                      <p className="font-bold text-[#0F5F2F] dark:text-[#B7F36B]">Business Identity</p>
                      <p>Founder: {mem.fullName}</p>
                      <p>Business: {bizDisplay}</p>
                      <p>Sells: {typeDisplay}</p>
                      <p>Location: {locDisplay}</p>
                      <p>Monthly Goal: {mem.monthlyIncomeGoal}</p>
                    </div>
                    <div className="p-4 rounded-2xl bg-[#F7F7F0] dark:bg-[#0F1411] space-y-1">
                      <p className="font-bold text-[#0F5F2F] dark:text-[#B7F36B]">Live Numbers</p>
                      <p className="font-mono-num">Revenue: ${snap.revenue.toFixed(2)}</p>
                      <p className="font-mono-num">Expenses: ${snap.expenses.toFixed(2)}</p>
                      <p className="font-mono-num">Entries: {snap.txCount}</p>
                      <p>Challenge: {mem.biggestChallenge || 'Growing daily sales'}</p>
                    </div>
                    <div className="p-4 rounded-2xl bg-[#F7F7F0] dark:bg-[#0F1411] space-y-1">
                      <p className="font-bold text-[#0F5F2F] dark:text-[#B7F36B]">Lessons &amp; Facts</p>
                      <p>Ventures: {mem.venturesCreated.length}</p>
                      <p>Lessons: {mem.lessonsTouched.length}</p>
                      <p>Check-ins: {mem.dailyCheckIns.length}</p>
                      {mem.rememberedFacts.slice(0, 3).map((f, i) => (
                        <p key={i} className="opacity-80">
                          • {f}
                        </p>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* CHATGPT-STYLE CONVERSATION CANVAS + FLOATING COMPOSER */
          <>
            <div ref={scrollRef} className="ai-chat flex-1 overflow-y-auto">
              {safeMessages.length === 0 ? (
                <div className="min-h-full flex flex-col items-center justify-center px-4 sm:px-6 py-10">
                  <div className="w-full max-w-2xl text-center space-y-3">
                    <div className="mx-auto w-11 h-11 rounded-full bg-[#092A1A] text-[#B7F36B] flex items-center justify-center font-display text-lg font-bold">
                      V
                    </div>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-balance">
                      {talkMode === 'friend'
                        ? `Hello ${firstName}, how can I help today?`
                        : `How can I assist ${bizDisplay} today?`}
                    </h1>
                    <p className="text-xs text-[#1A1A1A]/60 dark:text-[#F7F7F0]/60">
                      Orphans · Youth · Small Business · {locDisplay}
                    </p>
                  </div>

                  <div className="mt-8 w-full max-w-2xl grid sm:grid-cols-2 gap-3">
                    {STARTER_PROMPTS.map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => sendMessage(item.prompt)}
                        className="p-4 rounded-2xl border border-black/10 dark:border-white/10 hover:bg-[#F7F7F0] dark:hover:bg-[#1A211D] text-left transition-colors"
                      >
                        <p className="text-sm font-semibold">{item.title}</p>
                        <p className="text-xs text-[#1A1A1A]/60 dark:text-[#F7F7F0]/60 mt-1 line-clamp-2">
                          {item.prompt}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-6">
                  {safeMessages.map((m, idx) => (
                    <motion.div
                      key={m.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.16 }}
                      className={m.role === 'user' ? 'flex justify-end' : 'flex items-start gap-3.5'}
                    >
                      {m.role === 'user' ? (
                        <div className="max-w-[82%] sm:max-w-[75%] rounded-3xl px-4 py-2.5 bg-[#092A1A] text-[#F7F7F0] dark:bg-[#1F2E25]">
                          {m.attachmentName && (
                            <p className="text-[11px] text-[#B7F36B] mb-1">
                              Attached: {m.attachmentName}
                            </p>
                          )}
                          <div className="ai-message whitespace-pre-wrap text-[15px] leading-[1.65]">
                            {m.content}
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="w-7 h-7 rounded-full bg-[#092A1A] text-[#B7F36B] flex items-center justify-center font-display text-xs font-bold shrink-0 mt-1">
                            V
                          </div>
                          <div className="flex-1 min-w-0">
                            {m.content ? (
                              <div className="text-[#1A1A1A] dark:text-[#F7F7F0]">
                                <FormattedAiMessage content={m.content} />
                              </div>
                            ) : (
                              <div className="py-1.5 flex items-center gap-1.5 text-xs text-[#1A1A1A]/55 dark:text-[#F7F7F0]/55">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#0F5F2F] dark:bg-[#B7F36B] animate-bounce" />
                                <span>Thinking...</span>
                              </div>
                            )}

                            {m.content && !sending && (
                              <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-[#1A1A1A]/55 dark:text-[#F7F7F0]/55">
                                <button
                                  type="button"
                                  onClick={() => handleCopyMessage(m.id, m.content)}
                                  className="inline-flex items-center gap-1 hover:text-[#1A1A1A] dark:hover:text-white transition-colors"
                                >
                                  {copiedMsgId === m.id ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-[#0F5F2F] dark:text-[#B7F36B]" />
                                      <span>Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Copy</span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleToggleSpeakMsg(m.id, m.content)}
                                  className={`inline-flex items-center gap-1 transition-colors ${
                                    speakingMsgId === m.id
                                      ? 'text-red-600 dark:text-red-400 font-semibold'
                                      : 'hover:text-[#1A1A1A] dark:hover:text-white'
                                  }`}
                                >
                                  {speakingMsgId === m.id ? (
                                    <>
                                      <Square className="w-3.5 h-3.5 fill-current" />
                                      <span>Stop</span>
                                    </>
                                  ) : (
                                    <>
                                      <Volume2 className="w-3.5 h-3.5" />
                                      <span>Listen</span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleRegenerate(idx)}
                                  className="inline-flex items-center gap-1 hover:text-[#1A1A1A] dark:hover:text-white transition-colors"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>Regenerate</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => shareToWhatsApp(m.content)}
                                  className="inline-flex items-center gap-1 hover:text-[#0F5F2F] dark:hover:text-[#B7F36B] transition-colors"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>WhatsApp</span>
                                </button>

                                <span aria-hidden="true">·</span>

                                <button
                                  type="button"
                                  onClick={() => rewriteMessageTone(m.id, 'friend')}
                                  className="hover:text-[#1A1A1A] dark:hover:text-white transition-colors"
                                >
                                  Simple
                                </button>
                                <button
                                  type="button"
                                  onClick={() => rewriteMessageTone(m.id, 'professional')}
                                  className="hover:text-[#1A1A1A] dark:hover:text-white transition-colors"
                                >
                                  Professional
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

            {/* Centered ChatGPT Composer */}
            <div className="px-3 sm:px-6 pb-3 pt-2 shrink-0 bg-white dark:bg-[#141916]">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage();
                }}
                className="max-w-3xl mx-auto rounded-3xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#1B221E] px-3.5 py-2.5 shadow-xs focus-within:border-[#0F5F2F] dark:focus-within:border-[#B7F36B] transition-colors"
              >
                {attachment && (
                  <div className="mb-2 inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-black/5 dark:bg-white/10 text-xs font-medium">
                    <span className="truncate max-w-[220px]">{attachment.name}</span>
                    <button
                      type="button"
                      onClick={() => setAttachment(null)}
                      aria-label="Remove attachment"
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
                  placeholder={
                    friendCheckInMode
                      ? 'Message your Vusani friend...'
                      : 'Message Vusani...'
                  }
                  className="w-full resize-none bg-transparent text-[15px] leading-relaxed placeholder:text-[#1A1A1A]/45 dark:placeholder:text-[#F7F7F0]/45 focus:outline-none max-h-40 py-1 px-1"
                />

                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      aria-label="Attach file or image"
                      className="w-8 h-8 rounded-full hover:bg-black/8 dark:hover:bg-white/10 flex items-center justify-center text-[#1A1A1A]/70 dark:text-[#F7F7F0]/70 transition-colors"
                    >
                      <Paperclip className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={toggleVoiceDictation}
                      aria-label="Voice dictation"
                      className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                        listening
                          ? 'bg-[#092A1A] text-[#B7F36B]'
                          : 'hover:bg-black/8 dark:hover:bg-white/10 text-[#1A1A1A]/70 dark:text-[#F7F7F0]/70'
                      }`}
                    >
                      {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={sending || !input.trim()}
                    aria-label="Send message"
                    className="w-8 h-8 rounded-full bg-[#092A1A] dark:bg-[#B7F36B] text-[#B7F36B] dark:text-[#092A1A] flex items-center justify-center disabled:opacity-30 transition-opacity"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                </div>
              </form>

              <p className="mt-2 text-center text-[11px] text-[#1A1A1A]/50 dark:text-[#F7F7F0]/50">
                <a href="mailto:Vusaniyouthmovement@gmail.com" className="hover:underline">
                  Vusaniyouthmovement@gmail.com
                </a>
                {' · '}
                <a href="tel:+263782216626" className="font-mono-num hover:underline">
                  +263 78 221 6626
                </a>
                {' · '}
                <a href="tel:+263775839686" className="font-mono-num hover:underline">
                  +263 77 583 9686
                </a>
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
