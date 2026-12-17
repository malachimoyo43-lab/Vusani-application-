import { APP_CONFIG, WHATSAPP_SUPPORT_NUMBER } from './config.ts';

function normalizePhone(phone: string): string {
  const digits = String(phone || '').replace(/[^\d]/g, '');
  if (!digits) return '263782216626';
  if (digits.startsWith('0')) return `263${digits.slice(1)}`;
  return digits;
}

export function buildWhatsAppUrl(phone: string | undefined, message: string): string {
  const encoded = encodeURIComponent(message);
  if (phone && phone.trim().length >= 7) {
    return `https://wa.me/${normalizePhone(phone)}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function openExternalUrl(url: string): void {
  try {
    const parsed = new URL(url, typeof window !== 'undefined' ? window.location.origin : 'https://wa.me');
    if (!['https:', 'http:', 'mailto:', 'tel:'].includes(parsed.protocol)) {
      return;
    }
    if (typeof document !== 'undefined') {
      const a = document.createElement('a');
      a.href = parsed.toString();
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  } catch {
    // ignore malformed URLs
  }
}

export function openWhatsApp(phone: string, message: string): void {
  const url = buildWhatsAppUrl(phone || WHATSAPP_SUPPORT_NUMBER, message);
  openExternalUrl(url);
}

export function shareToWhatsApp(text: string): void {
  const url = buildWhatsAppUrl(undefined, text);
  openExternalUrl(url);
}

export function contactSupport(questionOrTopic?: string): void {
  const msg = questionOrTopic
    ? `Hi Vusani Support! I need help with: ${questionOrTopic}`
    : `Hi Vusani Support (${APP_CONFIG.appName})! I need some help with my business.`;
  openWhatsApp(WHATSAPP_SUPPORT_NUMBER, msg);
}

export function shareBusinessPlan(planTitle: string, summaryText: string): void {
  const msg = `📋 *${planTitle}* (Created with Vusani)\n\n${summaryText.slice(0, 1200)}\n\n— Shared from Vusani Business Assistant`;
  shareToWhatsApp(msg);
}
