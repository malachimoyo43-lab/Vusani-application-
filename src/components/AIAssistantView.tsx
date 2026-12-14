import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bookmark,
  Download,
  FileUp,
  MessageSquarePlus,
  Mic,
  MicOff,
  Send,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { exportTextPDF } from '../lib/export.ts';
import { enqueueSync, readJson, STORAGE_KEYS, writeJson } from '../lib/offlineStore.ts';
import { streamAiChat } from '../lib/streamAi.ts';
import { shareViaIOSSheet, triggerHaptic } from '../hooks/useIOSExperience.tsx';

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

const SUGGESTED_PROMPTS = [
  'How do I register a Private Business Corporation (PBC) in Zimbabwe and what are the ZIMRA basics?',
  'Help me calculate unit economics and pricing in USD and ZiG for a small grocery & food stall.',
  'Create a 30-day customer acquisition strategy using WhatsApp Business and local referrals.',
  'Analyze the competitive risks of launching an agribusiness supply brand in Southern Africa.',
];

export const AIAssistantView: React.FC = () => {
  const { profile, settings, activeBusiness, refreshWorkspace, notify } = useAuth();
  const [conversations, setConversations] = useState<Conversation[]>(() =>
    readJson<Conversation[]>(STORAGE_KEYS.AI_CONVS, [])
  );
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [listening, setListening] = useState(false);
  const [attachment, setAttachment] = useState<{ name: string; base64: string; mimeType: string } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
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

  const openConversation = async (id: number) => {
    triggerHaptic('light');
    setActiveConvId(id);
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
    setInput('');
    setSending(true);

    const pendingAttachment = attachment;
    setAttachment(null);

    try {
      const res = await streamAiChat({
        conversationId: activeConvId,
        message: text,
        mode: 'business',
        businessId: activeBusiness?.id,
        businessName: activeBusiness?.name || profile?.displayName,
        industry: activeBusiness?.industry,
        location: activeBusiness?.location,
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
    } catch (err: any) {
      setMessages((prev) => prev.filter((m) => m.id !== streamingId));
      notify(err.message || 'AI Assistant could not respond.', 'error');
    } finally {
      setSending(false);
    }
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
      activeBusiness ? `Business Context: ${activeBusiness.name}` : 'Vusani Business Assistant',
      safeMessages.map((m) => ({
        heading: m.role === 'user' ? 'Founder Question' : 'Vusani AI Guidance',
        body: m.content,
      })),
      `Vusani_AI_Advice_${Date.now()}.pdf`
    );
  };

  const filteredConvs = savedOnly ? safeConversations.filter((c) => c?.isSaved) : safeConversations;

  return (
    <div className="grid lg:grid-cols-12 gap-6 min-h-[72vh]">
      {/* History Sidebar */}
      <aside className="lg:col-span-4 xl:col-span-3 rounded-3xl border border-black/10 dark:border-white/10 bg-white/90 dark:bg-[#171C19]/90 backdrop-blur-xl p-4 flex flex-col">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold">Conversations</h2>
          <motion.button
            whileTap={{ scale: 0.95 }}
            onClick={() => {
              triggerHaptic('light');
              setActiveConvId(null);
              setMessages([]);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F5F2F] text-white text-xs font-semibold"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            New Chat
          </motion.button>
        </div>

        <div className="mt-3 flex gap-1 p-1 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] text-xs">
          <button
            onClick={() => setSavedOnly(false)}
            className={`flex-1 py-1.5 rounded-lg font-medium transition-colors ${!savedOnly ? 'bg-white dark:bg-[#171C19] shadow-sm' : 'text-[#171C19]/60 dark:text-[#F7F7F0]/60'}`}
          >
            All ({safeConversations.length})
          </button>
          <button
            onClick={() => setSavedOnly(true)}
            className={`flex-1 py-1.5 rounded-lg font-medium transition-colors ${savedOnly ? 'bg-white dark:bg-[#171C19] shadow-sm' : 'text-[#171C19]/60 dark:text-[#F7F7F0]/60'}`}
          >
            Saved
          </button>
        </div>

        <div className="mt-3 flex-1 overflow-y-auto space-y-1.5 max-h-[420px]">
          {filteredConvs.length === 0 ? (
            <p className="text-xs text-[#171C19]/55 dark:text-[#F7F7F0]/55 p-3">
              No conversations yet. Ask your first business question on the right.
            </p>
          ) : (
            filteredConvs.map((c) => (
              <div
                key={c.id}
                className={`flex items-center justify-between gap-2 p-2.5 rounded-xl text-xs cursor-pointer transition-colors ${
                  activeConvId === c.id
                    ? 'bg-[#0F5F2F]/12 dark:bg-[#B7F36B]/15 text-[#0F5F2F] dark:text-[#B7F36B] font-semibold'
                    : 'hover:bg-black/5 dark:hover:bg-white/5'
                }`}
              >
                <button onClick={() => openConversation(c.id)} className="text-left truncate flex-1">
                  {c.title}
                </button>
                <button
                  onClick={() => toggleSaveConv(c)}
                  aria-label="Save conversation"
                  className="p-1 hover:text-[#0F5F2F]"
                >
                  <Bookmark className={`w-3.5 h-3.5 ${c.isSaved ? 'fill-current' : ''}`} />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main Streaming Chat Panel */}
      <div className="lg:col-span-8 xl:col-span-9 rounded-3xl border border-black/10 dark:border-white/10 bg-white/90 dark:bg-[#171C19]/90 backdrop-blur-xl flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-black/10 dark:border-white/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-[#092A1A] text-[#B7F36B] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold">Vusani AI Business Partner</h1>
              <p className="text-xs text-[#171C19]/60 dark:text-[#F7F7F0]/60">
                {activeBusiness
                  ? `Context: ${activeBusiness.name} · ${activeBusiness.industry} · ${activeBusiness.location}`
                  : 'Instant streaming advisory for Zimbabwe, Africa & Global ventures'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F5F2F]/10 dark:bg-[#B7F36B]/12 text-xs font-mono-num font-semibold text-[#0F5F2F] dark:text-[#B7F36B]">
              <span>
                {Math.max(
                  0,
                  (settings?.subscriptions?.[profile?.subscriptionTier || 'free']?.aiLimit ?? 500) -
                    (profile?.aiQueriesUsed ?? 0)
                ).toLocaleString()}{' '}
                AI credits left
              </span>
            </div>
            {safeMessages.length > 0 && (
              <button
                onClick={exportConversation}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/5"
              >
                <Download className="w-3.5 h-3.5" />
                Export PDF
              </button>
            )}
          </div>
        </div>

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 p-5 sm:p-6 overflow-y-auto space-y-5 max-h-[540px]">
          {safeMessages.length === 0 ? (
            <div className="py-6">
              <p className="text-sm font-semibold">Suggested starting questions</p>
              <div className="mt-4 grid sm:grid-cols-2 gap-3">
                {SUGGESTED_PROMPTS.map((q) => (
                  <motion.button
                    key={q}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => sendMessage(q)}
                    className="p-4 rounded-2xl border border-black/10 dark:border-white/10 bg-[#F7F7F0] dark:bg-[#0D1310] text-left text-xs leading-relaxed hover:border-[#0F5F2F] transition-colors"
                  >
                    {q}
                  </motion.button>
                ))}
              </div>
            </div>
          ) : (
            safeMessages.map((m) => (
              <motion.div
                key={m.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`group relative max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-[#092A1A] text-white rounded-br-md'
                      : 'bg-[#F7F7F0] dark:bg-[#0D1310] border border-black/10 dark:border-white/10 rounded-bl-md'
                  }`}
                >
                  {m.attachmentName && (
                    <p className="text-[11px] text-[#B7F36B] mb-1">Attached: {m.attachmentName}</p>
                  )}
                  {m.content || (
                    <span className="inline-flex items-center gap-1.5 text-xs text-[#171C19]/55 dark:text-[#F7F7F0]/55">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#0F5F2F] dark:bg-[#B7F36B] animate-bounce" />
                      Streaming live...
                    </span>
                  )}
                  {m.role === 'assistant' && m.content && !sending && (
                    <div className="mt-2 pt-2 border-t border-black/5 dark:border-white/5 flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          shareViaIOSSheet({
                            title: 'Vusani AI Business Advice',
                            text: m.content,
                            onCopied: () => notify('Response copied to clipboard.', 'success'),
                          })
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F5F2F] dark:text-[#B7F36B] hover:underline"
                      >
                        <Share2 className="w-3 h-3" />
                        Share / Copy
                      </button>
                    </div>
                  )}
                </div>
              </motion.div>
            ))
          )}
        </div>

        {/* Input Composer with iOS Voice Dictation */}
        <div className="p-4 border-t border-black/10 dark:border-white/10 bg-[#F7F7F0]/50 dark:bg-[#0D1310]/50">
          {attachment && (
            <div className="mb-2 inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-[#0F5F2F]/10 text-xs font-medium">
              <span>{attachment.name}</span>
              <button onClick={() => setAttachment(null)} aria-label="Remove attachment">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="flex items-center gap-2"
          >
            <input
              ref={fileRef}
              type="file"
              accept="image/*,application/pdf,text/plain,.csv"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label="Attach file or image"
              className="w-11 h-11 rounded-2xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#171C19] flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5 shrink-0"
            >
              <FileUp className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={toggleVoiceDictation}
              aria-label="Voice dictation"
              className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 transition-colors ${
                listening
                  ? 'bg-[#0F5F2F] text-[#B7F36B] border-[#0F5F2F]'
                  : 'border-black/15 dark:border-white/15 bg-white dark:bg-[#171C19] hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={listening ? 'Listening — speak your business question...' : 'Ask anything about pricing, ZIMRA, marketing, or growth...'}
              className="flex-1 rounded-2xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#171C19] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F5F2F]"
            />
            <motion.button
              whileTap={{ scale: 0.95 }}
              type="submit"
              disabled={sending || !input.trim()}
              className="h-11 px-5 rounded-2xl bg-[#0F5F2F] hover:bg-[#092A1A] text-white font-semibold text-sm inline-flex items-center gap-2 disabled:opacity-50 shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Send</span>
            </motion.button>
          </form>
        </div>
      </div>
    </div>
  );
};
