import { getAuthToken } from './api.ts';

export interface StreamChatOptions {
  conversationId?: number | null;
  message: string;
  mode: 'business' | 'market_educator';
  businessId?: number;
  attachmentBase64?: string;
  attachmentMimeType?: string;
  attachmentName?: string;
  onMeta?: (conversationId: number) => void;
  onChunk: (chunkText: string, accumulated: string) => void;
}

export async function streamAiChat(options: StreamChatOptions): Promise<{
  conversationId: number;
  reply: {
    id: number;
    role: 'assistant';
    content: string;
    createdAt: string;
  };
}> {
  const headers = new Headers({
    'Content-Type': 'application/json',
  });
  const token = getAuthToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch('/api/ai/chat/stream', {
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

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `AI request failed (${res.status})`);
  }

  if (!res.body) {
    throw new Error('Streaming unavailable in this browser.');
  }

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
    reply: finalReply || {
      id: Date.now(),
      role: 'assistant',
      content: accumulated,
      createdAt: new Date().toISOString(),
    },
  };
}
