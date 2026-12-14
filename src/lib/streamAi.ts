import { getAuthToken, setOfflineMode } from './api.ts';
import { generateOfflineAiReply } from '../lib/offlineStore.ts';

export interface StreamChatOptions {
  conversationId?: number | null;
  message: string;
  mode: 'business' | 'market_educator';
  businessId?: number;
  businessName?: string;
  industry?: string;
  location?: string;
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
  const fullText = generateOfflineAiReply(options.message, options.mode, {
    businessName: options.businessName,
    industry: options.industry,
    location: options.location,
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
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return streamOfflineFallback(options);
  }

  const headers = new Headers({
    'Content-Type': 'application/json',
  });
  const token = getAuthToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch('/api/ai/chat/stream', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        conversationId: options.conversationId,
        message: options.message,
        mode: options.mode,
        businessId: options.businessId,
        attachmentBase64: options.attachmentBase64,
        attachmentMimeType: options.attachmentMimeType,
        attachmentName: options.attachmentName,
      }),
    });
  } catch {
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
