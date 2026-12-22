import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { MOTION, useKeyboardState, usePrefersReducedMotion } from '../lib/motion.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { DuetWaveHeader } from './DuetWaveHeader.tsx';
import { LegalTab, LegalView } from './LegalView.tsx';
import { GhostButton, Input, PrimaryButton } from './DesignSystem.tsx';

const LAST_AUTH_KEY = 'vusani_last_auth_method';

export const LandingPage: React.FC = () => {
  const {
    loginVusani,
    registerVusani,
    continueAsGuest,
    requestPasswordReset,
  } = useAuth();
  const { theme: c, isDark } = useTheme();
  const navigate = useNavigate();
  const keyboard = useKeyboardState();
  const reduced = usePrefersReducedMotion();

  const [view, setView] = useState<'welcome' | 'signin' | 'register' | 'reset'>('welcome');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [accountRole, setAccountRole] = useState<'buyer' | 'seller'>('buyer');
  const [referralCode, setReferralCode] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [legalModalTab, setLegalModalTab] = useState<LegalTab | null>(null);
  const [lastUsed, setLastUsed] = useState<string | null>(null);

  useEffect(() => {
    try {
      const ref = new URLSearchParams(window.location.search).get('ref');
      if (ref) setReferralCode(ref.trim().toUpperCase());
      const savedMethod = window.localStorage.getItem(LAST_AUTH_KEY);
      if (savedMethod) setLastUsed(savedMethod);
    } catch {
      // ignore
    }
  }, []);

  const isReturning = Boolean(lastUsed);

  const handleGuestAccess = () => {
    triggerHaptic('light');
    setAuthError(null);
    try {
      window.localStorage.setItem(LAST_AUTH_KEY, 'guest');
    } catch {
      // ignore
    }
    continueAsGuest();
    navigate('/');
  };

  const handleVusaniAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      if (view === 'reset') {
        await requestPasswordReset(email);
        setView('signin');
      } else if (view === 'register') {
        if (!acceptedTerms) {
          setAuthError('Please agree to the Terms of Service and Privacy Policy.');
          setAuthBusy(false);
          return;
        }
        if (!ageConfirmed) {
          setAuthError('Please confirm the age requirement to continue.');
          setAuthBusy(false);
          return;
        }
        await registerVusani({
          displayName: fullName,
          email,
          password,
          role: accountRole,
          referralCode: referralCode.trim() || undefined,
          acceptedTerms,
          ageConfirmed,
          marketingOptIn,
        });
        try {
          window.localStorage.setItem(LAST_AUTH_KEY, 'email');
        } catch {
          // ignore
        }
        navigate('/');
      } else {
        await loginVusani(email, password, accountRole);
        try {
          window.localStorage.setItem(LAST_AUTH_KEY, 'email');
        } catch {
          // ignore
        }
        navigate('/');
      }
    } catch (err: any) {
      setAuthError(err?.message || 'Sign in failed. Please check your details.');
    } finally {
      setAuthBusy(false);
    }
  };

  const sheetBg = isDark ? '#141916' : '#FFFFFF';
  const sheetText = isDark ? '#F7F7F0' : '#171C19';
  const mutedText = isDark ? 'rgba(247,247,240,0.68)' : '#64748B';
  const borderCol = isDark ? c.line : '#E8EDE9';

  const headerTitle =
    view === 'signin'
      ? 'Welcome Back'
      : view === 'register'
        ? 'Create Account'
        : view === 'reset'
          ? 'Reset Password'
          : isReturning
            ? 'Welcome Back'
            : 'Welcome to Vusani';

  const headerSubtitle =
    view === 'signin'
      ? 'Pick up right where you left off.'
      : view === 'register'
        ? 'Start buying, selling, or saving with your community.'
        : view === 'reset'
          ? 'Enter your email and we will help you get back in.'
          : isReturning
            ? 'Pick up right where you left off.'
            : 'Your business friend for selling, saving and growing in Zimbabwe.';

  return (
    <div
      className="min-h-dvh flex flex-col overflow-x-clip"
      style={{ backgroundColor: sheetBg, color: sheetText }}
    >
      <DuetWaveHeader
        totalSteps={view === 'welcome' ? 0 : 1}
        activeStep={0}
        compact={view !== 'welcome' || keyboard.open}
        title={headerTitle}
        subtitle={headerSubtitle}
      />

      {/* Overlapping Bottom White Sheet (radius top 32px, overlaps wave 24px, slides up 300ms ease-out) */}
      <motion.div
        key={view}
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 28 }}
        animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
        transition={{
          duration: reduced ? MOTION.reduced : MOTION.sheetEnter,
          ease: MOTION.easing,
        }}
        className="relative z-20 flex-1 -mt-6 rounded-t-[32px] p-6 overflow-y-auto"
        style={{ backgroundColor: sheetBg }}
      >
        <div className="max-w-md mx-auto">
          {view === 'welcome' ? (
            <div className="space-y-4">
              {/* 1. Continue as Guest (Primary c.primary pill 56px + subtext) */}
              <div className="space-y-1.5 text-center">
                <PrimaryButton
                  fullWidth
                  height={56}
                  onClick={handleGuestAccess}
                  className="rounded-full"
                >
                  Continue as Guest
                </PrimaryButton>
                <p className="text-[12px]" style={{ color: mutedText }}>
                  Browse first, sign up when you buy or sell
                </p>
              </div>

              {/* 2. Create Account (ghost pill 54px) */}
              <GhostButton
                fullWidth
                onClick={() => {
                  setAuthError(null);
                  setView('register');
                }}
                style={{ height: 54, borderRadius: 9999 }}
              >
                Create Account
              </GhostButton>

              {/* 3. Divider "or" */}
              <div className="flex items-center gap-3 text-[12px] py-1" style={{ color: mutedText }}>
                <div className="h-px flex-1" style={{ backgroundColor: borderCol }} />
                <span>or</span>
                <div className="h-px flex-1" style={{ backgroundColor: borderCol }} />
              </div>

              {/* 4. Last-used badge for returning users only (never show email on welcome) */}
              {isReturning && (
                <div className="flex justify-center">
                  <span
                    className="px-3 py-1 rounded-full text-[11px] font-semibold border"
                    style={{
                      backgroundColor: `${c.primary}12`,
                      borderColor: `${c.primary}33`,
                      color: c.primary,
                    }}
                  >
                    Last used: {lastUsed === 'guest' ? 'Guest' : 'Email account'}
                  </span>
                </div>
              )}

              {/* 5. "I already have an account" link */}
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthError(null);
                    setView('signin');
                  }}
                  className="text-[14px] font-semibold cursor-pointer hover:underline min-h-[44px] px-4"
                  style={{ color: c.primary }}
                >
                  I already have an account
                </button>
              </div>

              {/* 6. Privacy Policy & Terms links opening in-app LegalView sheet */}
              <p className="text-center text-[11px] pt-2 leading-relaxed" style={{ color: mutedText }}>
                By continuing, you agree to our{' '}
                <button
                  type="button"
                  onClick={() => setLegalModalTab('privacy')}
                  className="underline font-medium cursor-pointer"
                  style={{ color: sheetText }}
                >
                  Privacy Policy
                </button>{' '}
                and{' '}
                <button
                  type="button"
                  onClick={() => setLegalModalTab('terms')}
                  className="underline font-medium cursor-pointer"
                  style={{ color: sheetText }}
                >
                  Terms
                </button>
                .
              </p>
            </div>
          ) : (
            <form onSubmit={handleVusaniAuth} className="space-y-3.5">
              {/* Role selector on Sign In / Create Account */}
              {view !== 'reset' && (
                <div className="grid grid-cols-2 gap-2">
                  {(['buyer', 'seller'] as const).map((r) => {
                    const active = accountRole === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setAccountRole(r)}
                        className="h-11 rounded-xl border text-[13px] font-semibold cursor-pointer transition-colors"
                        style={
                          active
                            ? {
                                backgroundColor: `${c.primary}1F`,
                                borderColor: `${c.primary}55`,
                                color: c.primary,
                              }
                            : {
                                borderColor: borderCol,
                                color: mutedText,
                                backgroundColor: sheetBg,
                              }
                        }
                      >
                        {r === 'buyer' ? 'Buyer' : 'Seller'}
                      </button>
                    );
                  })}
                </div>
              )}

              {view === 'register' && (
                <div>
                  <label className="text-[12px] font-medium block mb-1" style={{ color: mutedText }}>
                    Full name
                  </label>
                  <Input
                    required
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    placeholder="e.g. Tatenda Moyo"
                  />
                </div>
              )}

              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: mutedText }}>
                  Email address
                </label>
                <Input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (authError) setAuthError(null);
                  }}
                  placeholder="you@example.com"
                />
              </div>

              {view !== 'reset' && (
                <div>
                  <label className="text-[12px] font-medium block mb-1" style={{ color: mutedText }}>
                    Password
                  </label>
                  <div className="relative">
                    <Input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (authError) setAuthError(null);
                      }}
                      placeholder="Min. 6 characters"
                      className="pr-12"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setShowPassword((s) => !s);
                      }}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg flex items-center justify-center cursor-pointer"
                      style={{ color: mutedText }}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {view === 'register' && (
                <div className="space-y-2 pt-1 text-[12px]">
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => {
                        setAcceptedTerms(e.target.checked);
                        if (authError) setAuthError(null);
                      }}
                      className="mt-0.5 w-4 h-4 shrink-0"
                      style={{ accentColor: c.primary }}
                    />
                    <span style={{ color: mutedText }}>
                      I agree to the{' '}
                      <button
                        type="button"
                        onClick={() => setLegalModalTab('terms')}
                        className="underline font-semibold cursor-pointer"
                        style={{ color: c.primary }}
                      >
                        Terms of Service
                      </button>{' '}
                      and{' '}
                      <button
                        type="button"
                        onClick={() => setLegalModalTab('privacy')}
                        className="underline font-semibold cursor-pointer"
                        style={{ color: c.primary }}
                      >
                        Privacy Policy
                      </button>
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={ageConfirmed}
                      onChange={(e) => {
                        setAgeConfirmed(e.target.checked);
                        if (authError) setAuthError(null);
                      }}
                      className="mt-0.5 w-4 h-4 shrink-0"
                      style={{ accentColor: c.primary }}
                    />
                    <span style={{ color: mutedText }}>
                      I confirm I am 18+ (or have parent/guardian consent)
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={marketingOptIn}
                      onChange={(e) => setMarketingOptIn(e.target.checked)}
                      className="mt-0.5 w-4 h-4 shrink-0"
                      style={{ accentColor: c.primary }}
                    />
                    <span style={{ color: mutedText }}>
                      Optional: send me Vusani tips and updates
                    </span>
                  </label>
                </div>
              )}

              <PrimaryButton
                type="submit"
                fullWidth
                height={56}
                loading={authBusy}
                loadingLabel={
                  view === 'register'
                    ? 'Creating account...'
                    : view === 'reset'
                      ? 'Sending link...'
                      : 'Logging in...'
                }
                errorText={authError}
                className="rounded-full"
              >
                {view === 'register'
                  ? 'Create Account'
                  : view === 'reset'
                    ? 'Send Reset Link'
                    : 'Log in'}
              </PrimaryButton>

              <div className="flex items-center justify-between pt-1 text-[13px]">
                <button
                  type="button"
                  onClick={() => {
                    setView('welcome');
                    setAuthError(null);
                  }}
                  className="cursor-pointer hover:underline min-h-[44px]"
                  style={{ color: mutedText }}
                >
                  Back
                </button>

                {view === 'signin' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setView('reset');
                      setAuthError(null);
                    }}
                    className="cursor-pointer hover:underline min-h-[44px] font-medium"
                    style={{ color: c.primary }}
                  >
                    Forgot password?
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setView('signin');
                      setAuthError(null);
                    }}
                    className="cursor-pointer hover:underline min-h-[44px] font-medium"
                    style={{ color: c.primary }}
                  >
                    Log in
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      </motion.div>

      {/* In-app Legal Sheet */}
      <AnimatePresence>
        {legalModalTab && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? MOTION.reduced : MOTION.exit }}
            className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
            onClick={() => setLegalModalTab(null)}
          >
            <motion.div
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 20, scale: 0.96 }}
              animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.96 }}
              transition={reduced ? { duration: MOTION.reduced } : MOTION.sheetSpring}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-3xl max-h-[86dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] p-4 sm:p-6 border"
              style={{ backgroundColor: sheetBg, borderColor: borderCol }}
            >
              <LegalView initialTab={legalModalTab} onClose={() => setLegalModalTab(null)} compact />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
