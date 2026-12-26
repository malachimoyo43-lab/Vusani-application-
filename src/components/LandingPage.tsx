import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { MOTION, usePrefersReducedMotion } from '../lib/motion.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { setAppMode } from '../lib/appMode.ts';
import { VusaniLogo } from './VusaniLogo.tsx';
import { LegalTab, LegalView } from './LegalView.tsx';
import { GhostButton, Input, PrimaryButton } from './DesignSystem.tsx';
import { SocialAuthButtons } from './SocialAuthButtons.tsx';

const COLOUR_OPTIONS = [
  { id: 'green', label: 'Green', hex: '#0A3D2C', preset: 'Forest Green', dark: false },
  { id: 'purple', label: 'Purple', hex: '#6D28D9', preset: 'Royal Purple', dark: false },
  { id: 'blue', label: 'Blue', hex: '#0369A1', preset: 'Ocean Blue', dark: false },
  { id: 'amber', label: 'Amber', hex: '#B45309', preset: 'Sunset Amber', dark: false },
  { id: 'black', label: 'Black', hex: '#111613', preset: 'Dark', dark: true },
] as const;

/** Normalize phone numbers like "0771234567" into a valid email identifier for auth API compatibility. */
function normalizeIdentityToEmail(raw: string): string {
  const cleaned = raw.trim();
  if (cleaned.includes('@')) return cleaned;
  const digits = cleaned.replace(/[^\d+]/g, '');
  if (digits.length >= 7) return `${digits.replace(/\+/g, '')}@phone.vusani.app`;
  return cleaned;
}

export const LandingPage: React.FC = () => {
  const {
    loginVusani,
    registerVusani,
    continueAsGuest,
    requestPasswordReset,
    sendEmailOtp,
    verifyEmailOtp,
  } = useAuth();
  const { theme: c, isDark, setName, setDarkMode } = useTheme();
  const navigate = useNavigate();
  const reduced = usePrefersReducedMotion();

  const [splashDone, setSplashDone] = useState(false);
  const [view, setView] = useState<'welcome' | 'register' | 'login' | 'reset' | 'otp'>('welcome');

  const [fullName, setFullName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpSender, setOtpSender] = useState('vusanidigital@gmail.com');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [selectedColour, setSelectedColour] = useState<string>('green');
  const [skippedColour, setSkippedColour] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [legalModalTab, setLegalModalTab] = useState<LegalTab | null>(null);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = window.setTimeout(() => setOtpCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [otpCooldown]);

  // Screen 1: Vusani 3D logo splash for 1.5 seconds, then reveal Screen 2
  useEffect(() => {
    const timer = window.setTimeout(() => setSplashDone(true), reduced ? 450 : 1500);
    return () => window.clearTimeout(timer);
  }, [reduced]);

  const applyColourChoice = (colourId: string) => {
    const opt = COLOUR_OPTIONS.find((x) => x.id === colourId);
    if (!opt) return;
    setSelectedColour(colourId);
    setSkippedColour(false);
    if (opt.dark) {
      setDarkMode(true);
    } else {
      setDarkMode(false);
      setName(opt.preset);
    }
  };

  const handleGuestAccess = () => {
    triggerHaptic('light');
    setAppMode('buying');
    continueAsGuest();
    navigate('/');
  };

  const handleSocialSuccess = () => {
    setAppMode('buying');
    navigate('/');
  };

  const handleResendOtp = async () => {
    if (otpCooldown > 0 || authBusy) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await sendEmailOtp(identifier.trim(), fullName.trim() || undefined);
      setOtpSender(res.sender);
      setOtpSent(true);
      setOtpCooldown(60);
    } catch (err: any) {
      setAuthError(err?.message || 'Could not resend code.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    const resolvedEmail = normalizeIdentityToEmail(identifier);

    try {
      if (view === 'otp') {
        const cleanEmail = identifier.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          setAuthError('Enter a valid email address.');
          setAuthBusy(false);
          return;
        }
        if (!otpSent) {
          const res = await sendEmailOtp(cleanEmail, fullName.trim() || undefined);
          setOtpSender(res.sender);
          setOtpSent(true);
          setOtpCooldown(60);
        } else {
          const cleanCode = otpCode.replace(/\D/g, '');
          if (cleanCode.length !== 6) {
            setAuthError('Enter the 6-digit code sent to your email.');
            setAuthBusy(false);
            return;
          }
          await verifyEmailOtp(cleanEmail, cleanCode);
          setAppMode('buying');
          navigate('/');
        }
      } else if (view === 'reset') {
        await requestPasswordReset(resolvedEmail);
        setView('login');
      } else if (view === 'register') {
        if (!fullName.trim()) {
          setAuthError('Enter your name.');
          setAuthBusy(false);
          return;
        }
        if (!resolvedEmail || (!identifier.includes('@') && identifier.replace(/\D/g, '').length < 7)) {
          setAuthError('Enter a valid phone number or email.');
          setAuthBusy(false);
          return;
        }
        if (password.length < 6) {
          setAuthError('Password must be at least 6 characters.');
          setAuthBusy(false);
          return;
        }
        await registerVusani({
          displayName: fullName.trim(),
          email: resolvedEmail,
          password,
          role: 'buyer',
          acceptedTerms: true,
          ageConfirmed: true,
        });
        setAppMode('buying');
        navigate('/');
      } else {
        await loginVusani(resolvedEmail, password);
        setAppMode('buying');
        navigate('/');
      }
    } catch (err: any) {
      setAuthError(err?.message || 'Could not sign in. Please check your details.');
    } finally {
      setAuthBusy(false);
    }
  };

  const surfaceBg = isDark ? '#0D1310' : '#FFFFFF';
  const textColor = isDark ? '#F7F7F0' : '#111815';
  const mutedColor = isDark ? 'rgba(247,247,240,0.68)' : '#5B6760';
  const lineColor = isDark ? 'rgba(255,255,255,0.12)' : '#E4EAE5';

  // Screen 1: 3D Vusani Logo motion (1.5 sec)
  if (!splashDone) {
    return (
      <div
        className="min-h-dvh w-full flex flex-col items-center justify-center overflow-hidden select-none"
        style={{
          backgroundColor: '#0A3D2C',
          perspective: '1000px',
        }}
      >
        <motion.div
          initial={reduced ? { opacity: 0.4, scale: 0.96 } : { opacity: 0, scale: 0.72, rotateY: -55, rotateX: 16 }}
          animate={
            reduced
              ? { opacity: 1, scale: 1 }
              : { opacity: 1, scale: [0.72, 1.06, 1], rotateY: [-55, 12, 0], rotateX: [16, -4, 0] }
          }
          transition={{ duration: reduced ? 0.3 : 1.05, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col items-center gap-5"
          style={{ transformStyle: 'preserve-3d' }}
        >
          <div
            className="rounded-[28px] p-1 shadow-[0_28px_70px_rgba(0,0,0,0.45)]"
            style={{ transform: 'translateZ(24px)' }}
          >
            <VusaniLogo size={96} variant="forest" cornerRadius={24} />
          </div>
          <motion.p
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: reduced ? 0.05 : 0.42, duration: 0.45 }}
            className="font-display text-[36px] font-bold tracking-tight text-white"
          >
            Vusani
          </motion.p>
        </motion.div>
      </div>
    );
  }

  // Screen 2: Welcome + Create Account + Login (no choose tools, no theme exam)
  return (
    <div
      className="min-h-dvh w-full flex flex-col justify-between px-5 py-8 sm:py-12"
      style={{ backgroundColor: surfaceBg, color: textColor }}
    >
      <div className="max-w-md w-full mx-auto flex-1 flex flex-col justify-center">
        <AnimatePresence mode="wait">
          {view === 'welcome' ? (
            <motion.div
              key="welcome"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -12 }}
              transition={{ duration: 0.25, ease: MOTION.easing }}
              className="space-y-8"
            >
              <div className="flex flex-col items-center text-center space-y-4">
                <VusaniLogo size={68} />
                <div className="space-y-2">
                  <h1
                    className="font-display text-[32px] leading-[36px] sm:text-[38px] sm:leading-[42px] font-bold tracking-tight"
                    style={{ textWrap: 'balance', color: textColor }}
                  >
                    Sell. Buy. Save with Mukando.
                  </h1>
                  <p className="text-[15px]" style={{ color: mutedColor }}>
                    One account for shopping, your shop, and group savings.
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <PrimaryButton
                  fullWidth
                  height={56}
                  onClick={handleGuestAccess}
                  className="rounded-full text-[16px]"
                >
                  Continue as Guest
                </PrimaryButton>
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
                <SocialAuthButtons onSuccess={handleSocialSuccess} showDivider dividerLabel="or continue with" />
                <div className="flex items-center justify-center gap-5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setView('login');
                    }}
                    className="h-11 px-3 text-[15px] font-semibold cursor-pointer hover:underline"
                    style={{ color: c.primary }}
                  >
                    Login
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setOtpSent(false);
                      setOtpCode('');
                      setView('otp');
                    }}
                    className="h-11 px-3 text-[14px] font-medium cursor-pointer hover:underline"
                    style={{ color: mutedColor }}
                  >
                    Email Code (OTP)
                  </button>
                </div>
              </div>
            </motion.div>
          ) : (
            <motion.form
              key={view}
              onSubmit={handleSubmit}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -12 }}
              transition={{ duration: 0.22, ease: MOTION.easing }}
              className="space-y-5"
            >
              <div className="flex items-center gap-3">
                <VusaniLogo size={42} />
                <div>
                  <h1 className="font-display text-[26px] leading-tight font-bold">
                    {view === 'register'
                      ? 'Create Account'
                      : view === 'reset'
                        ? 'Reset Password'
                        : view === 'otp'
                          ? 'Email Code Sign-In'
                          : 'Login'}
                  </h1>
                  <p className="text-[13px]" style={{ color: mutedColor }}>
                    {view === 'register'
                      ? 'Default mode is Buying. Switch anytime.'
                      : view === 'reset'
                        ? 'Enter your phone or email to reset.'
                        : view === 'otp'
                          ? otpSent
                            ? `Code sent from ${otpSender}`
                            : `Get a 6-digit code from ${otpSender}`
                          : 'Welcome back to Vusani.'}
                  </p>
                </div>
              </div>

              <div className="space-y-3.5">
                {(view === 'register' || (view === 'otp' && !otpSent)) && (
                  <div>
                    <label className="text-[12px] font-semibold block mb-1" style={{ color: mutedColor }}>
                      {view === 'otp' ? 'Name (optional for new accounts)' : 'Name'}
                    </label>
                    <Input
                      required={view === 'register'}
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        if (authError) setAuthError(null);
                      }}
                      placeholder="Your name"
                    />
                  </div>
                )}

                <div>
                  <label className="text-[12px] font-semibold block mb-1" style={{ color: mutedColor }}>
                    {view === 'otp' ? 'Email address' : 'Phone / Email'}
                  </label>
                  <Input
                    type={view === 'otp' ? 'email' : 'text'}
                    required
                    disabled={view === 'otp' && otpSent}
                    value={identifier}
                    onChange={(e) => {
                      setIdentifier(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    placeholder={view === 'otp' ? 'you@email.com' : '077 123 4567 or you@email.com'}
                  />
                </div>

                {view === 'otp' && otpSent && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[12px] font-semibold" style={{ color: mutedColor }}>
                        6-digit code
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setOtpSent(false);
                          setOtpCode('');
                          setAuthError(null);
                        }}
                        className="text-[12px] font-medium cursor-pointer hover:underline"
                        style={{ color: c.primary }}
                      >
                        Change email
                      </button>
                    </div>
                    <Input
                      required
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => {
                        setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                        if (authError) setAuthError(null);
                      }}
                      placeholder="000000"
                      className="text-center tracking-[0.4em] text-[20px] font-semibold"
                    />
                    <div className="flex items-center justify-between text-[12px] pt-2" style={{ color: mutedColor }}>
                      <span>From {otpSender}</span>
                      <button
                        type="button"
                        disabled={otpCooldown > 0 || authBusy}
                        onClick={handleResendOtp}
                        className="font-semibold cursor-pointer hover:underline disabled:opacity-50"
                        style={{ color: c.primary }}
                      >
                        {otpCooldown > 0 ? `Resend in ${otpCooldown}s` : 'Resend code'}
                      </button>
                    </div>
                  </div>
                )}

                {view !== 'reset' && view !== 'otp' && (
                  <div>
                    <label className="text-[12px] font-semibold block mb-1" style={{ color: mutedColor }}>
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
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center cursor-pointer"
                        style={{ color: mutedColor }}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                {view === 'register' && (
                  <div className="pt-1 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-semibold" style={{ color: mutedColor }}>
                        Pick colour (optional)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSkippedColour(true);
                          setSelectedColour('green');
                          setDarkMode(false);
                          setName('Forest Green');
                        }}
                        className="text-[12px] font-semibold cursor-pointer hover:underline"
                        style={{ color: c.primary }}
                      >
                        {skippedColour ? 'Skipped' : 'Skip'}
                      </button>
                    </div>
                    <div className="flex items-center gap-3">
                      {COLOUR_OPTIONS.map((opt) => {
                        const active = !skippedColour && selectedColour === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-label={`Pick ${opt.label} theme`}
                            aria-pressed={active}
                            onClick={() => applyColourChoice(opt.id)}
                            className="w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                            style={{
                              backgroundColor: opt.hex,
                              borderWidth: active ? 3 : 1,
                              borderStyle: 'solid',
                              borderColor: active ? c.primary : lineColor,
                              boxShadow: active ? '0 0 0 2px #FFFFFF inset' : undefined,
                            }}
                          >
                            {active && <Check className="w-4 h-4 text-white" strokeWidth={3} />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <PrimaryButton
                type="submit"
                fullWidth
                height={56}
                loading={authBusy}
                loadingLabel={
                  view === 'register'
                    ? 'Creating...'
                    : view === 'reset'
                      ? 'Sending...'
                      : view === 'otp'
                        ? otpSent
                          ? 'Verifying...'
                          : 'Sending code...'
                        : 'Logging in...'
                }
                errorText={authError}
                className="rounded-full text-[16px]"
              >
                {view === 'register'
                  ? 'Create'
                  : view === 'reset'
                    ? 'Send Reset Link'
                    : view === 'otp'
                      ? otpSent
                        ? 'Verify & Sign In'
                        : 'Send 6-Digit Code'
                      : 'Login'}
              </PrimaryButton>

              {(view === 'login' || view === 'register') && (
                <SocialAuthButtons onSuccess={handleSocialSuccess} showDivider dividerLabel="or" />
              )}

              <div className="flex items-center justify-between text-[13px] pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthError(null);
                    setView('welcome');
                  }}
                  className="cursor-pointer hover:underline min-h-[44px]"
                  style={{ color: mutedColor }}
                >
                  Back
                </button>
                {view === 'login' ? (
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthError(null);
                        setOtpSent(false);
                        setOtpCode('');
                        setView('otp');
                      }}
                      className="cursor-pointer hover:underline min-h-[44px] font-medium"
                      style={{ color: mutedColor }}
                    >
                      Use email code
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthError(null);
                        setView('reset');
                      }}
                      className="cursor-pointer hover:underline min-h-[44px] font-medium"
                      style={{ color: c.primary }}
                    >
                      Forgot password?
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setView('login');
                    }}
                    className="cursor-pointer hover:underline min-h-[44px] font-medium"
                    style={{ color: c.primary }}
                  >
                    Login instead
                  </button>
                )}
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </div>

      {/* Quiet Legal footer */}
      <p className="text-center text-[11px] pt-6" style={{ color: mutedColor }}>
        By continuing, you agree to our{' '}
        <button
          type="button"
          onClick={() => setLegalModalTab('privacy')}
          className="underline font-medium cursor-pointer"
          style={{ color: textColor }}
        >
          Privacy Policy
        </button>{' '}
        and{' '}
        <button
          type="button"
          onClick={() => setLegalModalTab('terms')}
          className="underline font-medium cursor-pointer"
          style={{ color: textColor }}
        >
          Terms
        </button>
        .
      </p>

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
              style={{ backgroundColor: surfaceBg, borderColor: lineColor }}
            >
              <LegalView initialTab={legalModalTab} onClose={() => setLegalModalTab(null)} compact />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
