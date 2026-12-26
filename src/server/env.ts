const PLACEHOLDER_VALUES = new Set([
  '',
  'MY_GEMINI_API_KEY',
  'MY_APP_URL',
  'hf_paste_yours_here',
  'your_token_here',
  'https://your-project.supabase.co',
]);

function readEnv(key: string): string {
  const raw = (process.env[key] || '').trim();
  return PLACEHOLDER_VALUES.has(raw) ? '' : raw;
}

export const env = {
  AI_PROVIDER: (readEnv('AI_PROVIDER') || 'auto').toLowerCase(),

  // Hugging Face / Open-Source AI
  HF_TOKEN: readEnv('HF_TOKEN'),
  OPEN_SOURCE_MODEL:
    readEnv('OPEN_SOURCE_MODEL') ||
    readEnv('OPEN_SOURCE_AI_MODEL') ||
    'meta-llama/Meta-Llama-3.1-8B-Instruct',
  OPEN_SOURCE_API_URL:
    readEnv('OPEN_SOURCE_API_URL') ||
    readEnv('OPEN_SOURCE_AI_BASE_URL') ||
    readEnv('OLLAMA_BASE_URL'),
  OPEN_SOURCE_AI_API_KEY:
    readEnv('OPEN_SOURCE_AI_API_KEY') ||
    readEnv('GROQ_API_KEY') ||
    readEnv('OPENROUTER_API_KEY') ||
    readEnv('HF_TOKEN'),
  OPEN_SOURCE_TTS_URL: readEnv('OPEN_SOURCE_TTS_URL'),
  OPEN_SOURCE_TTS_MODEL: readEnv('OPEN_SOURCE_TTS_MODEL') || 'kokoro',

  // Gemini fallback / neural studio voice
  GEMINI_API_KEY: readEnv('GEMINI_API_KEY'),

  // Paynow - Zimbabwe
  PAYNOW_INTEGRATION_ID: readEnv('PAYNOW_INTEGRATION_ID'),
  PAYNOW_INTEGRATION_KEY: readEnv('PAYNOW_INTEGRATION_KEY'),
  PAYNOW_RETURN_URL: readEnv('PAYNOW_RETURN_URL'),

  // Payout Provider (EcoCash / Mukuru cashout API - server-only)
  PAYOUT_API_URL: readEnv('PAYOUT_API_URL'),
  PAYOUT_API_KEY: readEnv('PAYOUT_API_KEY'),

  // Stripe - International Cards
  STRIPE_SECRET_KEY: readEnv('STRIPE_SECRET_KEY'),
  STRIPE_WEBHOOK_SECRET: readEnv('STRIPE_WEBHOOK_SECRET'),

  // Supabase Auth (optional)
  SUPABASE_URL: readEnv('SUPABASE_URL') || readEnv('VITE_SUPABASE_URL'),
  SUPABASE_ANON_KEY: readEnv('SUPABASE_ANON_KEY') || readEnv('VITE_SUPABASE_ANON_KEY'),

  // Google & Apple OAuth Sign-In (server-only)
  GOOGLE_CLIENT_ID: readEnv('GOOGLE_CLIENT_ID'),
  GOOGLE_CLIENT_SECRET: readEnv('GOOGLE_CLIENT_SECRET'),
  APPLE_CLIENT_ID: readEnv('APPLE_CLIENT_ID'),
  APPLE_TEAM_ID: readEnv('APPLE_TEAM_ID'),
  APPLE_KEY_ID: readEnv('APPLE_KEY_ID'),
  APPLE_PRIVATE_KEY: readEnv('APPLE_PRIVATE_KEY'),
  APPLE_CLIENT_SECRET: readEnv('APPLE_CLIENT_SECRET'),

  // Auth Email & Verification
  RESEND_API_KEY: readEnv('RESEND_API_KEY'),
  AUTH_EMAIL_SENDER: 'vusanidigital@gmail.com',
  AUTH_EMAIL_FROM: readEnv('AUTH_EMAIL_FROM') || 'Vusani <vusanidigital@gmail.com>',
  REQUIRE_VERIFIED_EMAIL: readEnv('REQUIRE_VERIFIED_EMAIL') === 'true',

  // App
  APP_URL: readEnv('APP_URL'),
} as const;

export function checkEnv(options?: { strict?: boolean }) {
  const missing: string[] = [];

  if (env.AI_PROVIDER === 'huggingface' && !env.HF_TOKEN) {
    missing.push('HF_TOKEN');
    if (options?.strict) {
      throw new Error('Missing HF_TOKEN - add it in server environment variables');
    }
  }

  if (env.AI_PROVIDER === 'gemini' && !env.GEMINI_API_KEY) {
    missing.push('GEMINI_API_KEY');
    if (options?.strict) {
      throw new Error('Missing GEMINI_API_KEY - add it in server environment variables');
    }
  }

  const activeAiProvider =
    env.AI_PROVIDER === 'huggingface' || (env.AI_PROVIDER === 'auto' && Boolean(env.HF_TOKEN))
      ? 'huggingface'
      : env.AI_PROVIDER === 'opensource' || (env.AI_PROVIDER === 'auto' && Boolean(env.OPEN_SOURCE_API_URL))
        ? 'opensource'
        : env.GEMINI_API_KEY
          ? 'gemini'
          : 'none';

  return {
    ok: missing.length === 0,
    missing,
    activeAiProvider,
  };
}
