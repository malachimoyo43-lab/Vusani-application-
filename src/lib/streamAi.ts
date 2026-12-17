import { API_BASE, buildAuthHeaders, setOfflineMode } from './api.ts';
import { appendAiHistory, buildPersonalizedPrompt, learnFactsFromMessage } from './assistantMemory.ts';
import { generateBrainReply } from './offlineBrain.ts';
import { getTalkMode, TalkMode } from './talkMode.ts';
import { getSettings } from './settings.ts';

export interface StreamChatOptions {
  conversationId?: number | null;
  message: string;
  mode: 'business' | 'market_educator';
  businessId?: number;
  businessName?: string;
  industry?: string;
  location?: string;
  talkMode?: TalkMode;
  shortMode?: boolean;
  friendChatMode?: boolean;
  alwaysOffline?: boolean;
  attachmentBase64?: string;
  attachmentMimeType?: string;
  attachmentName?: string;
  onMeta?: (conversationId: number) => void;
  onChunk: (chunkText: string, accumulated: string) => void;
}

async function streamOfflineFallback(options: StreamChatOptions) {
  setOfflineMode(true);
  const convId = options.conversationId || -Date.now();
  options.onMeta?.(convId);

  const fullText = generateBrainReply(options.message, options.mode, {
    businessName: options.businessName,
    industry: options.industry,
    location: options.location,
    talkMode: options.talkMode || getTalkMode(),
  });

  appendAiHistory({
    role: 'assistant',
    content: fullText,
    mode: options.mode,
  });

  const words = fullText.split(/(\s+)/);
  let acc = '';
  for (let i = 0; i < words.length; i += 3) {
    const chunk = words.slice(i, i + 3).join('');
    acc += chunk;
    options.onChunk(chunk, acc);
    await new Promise((r) => setTimeout(r, 12));
  }

  return {
    conversationId: convId,
    isOffline: true,
    reply: {
      id: Date.now(),
      role: 'assistant' as const,
      content: fullText,
      createdAt: new Date().toISOString(),
    },
  };
}

export async function streamAiChat(options: StreamChatOptions): Promise<{
  conversationId: number;
  isOffline?: boolean;
  reply: {
    id: number;
    role: 'assistant';
    content: string;
    createdAt: string;
  };
}> {
  learnFactsFromMessage(options.message);
  appendAiHistory({
    role: 'user',
    content: options.message,
    mode: options.mode,
  });

  const forceOffline =
    options.alwaysOffline ||
    getSettings().aiSourcePreference === 'offline' ||
    (typeof navigator !== 'undefined' && navigator.onLine === false);

  if (forceOffline) {
    return streamOfflineFallback(options);
  }

  const customSystemPrompt = buildPersonalizedPrompt({
    talkMode: options.talkMode,
    shortMode: options.shortMode,
    friendChatMode: options.friendChatMode,
  });

  if (!buildAuthHeaders().has('Authorization')) {
    try {
      const { ensureSession } = await import('./supabase.ts');
      await ensureSession();
    } catch {
      // Fall back cleanly if offline
    }
  }

  const sendStreamRequest = () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    return fetch(`${API_BASE}/api/ai/chat/stream`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      signal: controller.signal,
      body: JSON.stringify({
        conversationId: options.conversationId,
        message: options.message,
        mode: options.mode,
        businessId: options.businessId,
        customSystemPrompt,
        attachmentBase64: options.attachmentBase64,
        attachmentMimeType: options.attachmentMimeType,
        attachmentName: options.attachmentName,
      }),
    }).finally(() => clearTimeout(timeout));
  };

  let res: Response;
  try {
    res = await sendStreamRequest();
    if (res.status === 401) {
      const { refreshAuthSession } = await import('./supabase.ts');
      const freshToken = await refreshAuthSession();
      if (freshToken) {
        res = await sendStreamRequest();
      }
    }
  } catch {
    return streamOfflineFallback(options);
  }

  // For Guest Founders or unauthenticated sessions (401), try stateless /api/chat with credentials + Bearer
  if (res.status === 401) {
    const guestController = new AbortController();
    const guestTimeout = setTimeout(() => guestController.abort(), 10000);
    try {
      const guestRes = await fetch(`${API_BASE}/api/chat`, {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        signal: guestController.signal,
        body: JSON.stringify({
          message: options.message,
          mode: options.mode,
          customSystemPrompt,
          attachmentBase64: options.attachmentBase64,
          attachmentMimeType: options.attachmentMimeType,
        }),
      });
      clearTimeout(guestTimeout);
      if (guestRes.ok) {
        const data = await guestRes.json();
        const replyText = String(data?.reply?.content || data?.reply || '');
        if (replyText) {
          setOfflineMode(false);
          const convId = options.conversationId || -Date.now();
          options.onMeta?.(convId);
          options.onChunk(replyText, replyText);
          appendAiHistory({ role: 'assistant', content: replyText, mode: options.mode });
          return {
            conversationId: convId,
            isOffline: false,
            reply: {
              id: Date.now(),
              role: 'assistant',
              content: replyText,
              createdAt: new Date().toISOString(),
            },
          };
        }
      }
    } catch {
      clearTimeout(guestTimeout);
      // fall through to offline brain
    }
    return streamOfflineFallback(options);
  }

  const contentType = res.headers.get('content-type') || '';
  if (res.status >= 500 || !contentType.includes('text/event-stream')) {
    if (!res.ok && res.status >= 400 && res.status < 500 && contentType.includes('application/json')) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || `AI request failed (${res.status})`);
    }
    return streamOfflineFallback(options);
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `AI request failed (${res.status})`);
  }

  if (!res.body) {
    return streamOfflineFallback(options);
  }

  setOfflineMode(false);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';
  let finalConvId = options.conversationId || 0;
  let finalReply: any = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n\n');
    buffer = lines.pop() || '';

    for (const block of lines) {
      const dataLine = block
        .split('\n')
        .find((l) => l.startsWith('data: '));
      if (!dataLine) continue;

      const payload = JSON.parse(dataLine.slice(6));
      if (payload.type === 'meta' && payload.conversationId) {
        finalConvId = payload.conversationId;
        options.onMeta?.(payload.conversationId);
      } else if (payload.type === 'chunk' && payload.text) {
        accumulated += payload.text;
        options.onChunk(payload.text, accumulated);
      } else if (payload.type === 'done') {
        finalConvId = payload.conversationId;
        finalReply = payload.reply;
      } else if (payload.type === 'error') {
        throw new Error(payload.error || 'AI stream interrupted.');
      }
    }
  }

  const replyText = finalReply?.content || accumulated;
  if (replyText) {
    appendAiHistory({
      role: 'assistant',
      content: replyText,
      mode: options.mode,
    });
  }

  return {
    conversationId: finalConvId,
    isOffline: false,
    reply: finalReply || {
      id: Date.now(),
      role: 'assistant',
      content: accumulated,
      createdAt: new Date().toISOString(),
    },
  };
}
