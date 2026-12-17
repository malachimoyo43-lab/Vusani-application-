export const APP_CONFIG = {
  appName: 'Vusani Business Assistant',
  brandSubtitle: 'Vusani - Sunny Eagle - Rise. Work. Build.',
  version: '2.4.0',
  defaultZigRate: 27,
  supportEmail: 'Vusaniyouthmovement@gmail.com',
  supportPhones: ['+263 78 221 6626', '+263 77 583 9686'],
  // Primary official WhatsApp support line
  WHATSAPP_SUPPORT_NUMBER: '+263782216626',
};

export const WHATSAPP_SUPPORT_NUMBER = APP_CONFIG.WHATSAPP_SUPPORT_NUMBER;

export function formatStorageUsed(): string {
  try {
    if (typeof localStorage === 'undefined') return '0 KB';
    let bytes = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const v = localStorage.getItem(k) || '';
      bytes += (k.length + v.length) * 2;
    }
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  } catch {
    return '0 KB';
  }
}

export function clearNonEssentialCache(): number {
  const KEEP_KEYS = new Set([
    'vusani_user',
    'vusani_auth_mode',
    'vusani_onboarded',
    'vusani_workspace_state',
    'vusani_local_accounts',
    'vusani_user_memory',
    'vusani_ai_history',
    'vusani_finance_txs',
    'vusani_finance_budgets',
    'vusani_finance_invoices',
    'vusani_planner',
    'vusani_streak',
    'vusani_ai_credits',
    'vusani_settings',
    'vusani_talk_mode',
    'vusani_jobs',
    'vusani_job_applications',
    'vusani_job_profile',
    'vusani_mukando_groups',
    'vusani_mukando_payments',
  ]);
  let cleared = 0;
  try {
    if (typeof localStorage === 'undefined') return 0;
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k) keys.push(k);
    }
    for (const k of keys) {
      if (k.startsWith('vusani_') && !KEEP_KEYS.has(k)) {
        localStorage.removeItem(k);
        cleared += 1;
      }
    }
  } catch {
    // ignore
  }
  return cleared;
}
