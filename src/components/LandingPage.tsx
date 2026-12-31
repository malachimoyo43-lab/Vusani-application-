import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check, ChevronRight, Eye, EyeOff } from 'lucide-react';
import welcomeMobileHero from '../assets/images/vusani_welcome_mobile_1798635906970.jpg';
import welcomeDesktopHero from '../assets/images/vusani_welcome_desktop_1798635907345.jpg';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { MOTION, usePrefersReducedMotion } from '../lib/motion.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { setAppMode } from '../lib/appMode.ts';
import { VusaniLogo } from './VusaniLogo.tsx';
import { LegalTab, LegalView } from './LegalView.tsx';
import { Input, PrimaryButton } from './DesignSystem.tsx';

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

const SwipeToStart: React.FC<{ onComplete: () => void; reduced: boolean }> = ({
  onComplete,
  reduced,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const [dragX, setDragX] = useState(0);
  const [maxTravel, setMaxTravel] = useState(220);
  const [completed, setCompleted] = useState(false);

  const THUMB = 52;
  const PADDING = 4;

  useEffect(() => {
    const measure = () => {
      if (!trackRef.current) return;
      const w = trackRef.current.getBoundingClientRect().width;
      setMaxTravel(Math.max(120, w - THUMB - PADDING * 2));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const finish = () => {
    if (completed) return;
    setCompleted(true);
    setDragX(maxTravel);
    triggerHaptic('medium');
    window.setTimeout(onComplete, reduced ? 40 : 180);
  };

  const progress = maxTravel > 0 ? Math.min(1, dragX / maxTravel) : 0;

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label="Swipe to Start"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') {
          e.preventDefault();
          finish();
        }
      }}
      onClick={(e) => {
        // Allow simple click on track for desktop / accessibility while keeping genuine drag-to-swipe
        if (!draggingRef.current && e.detail > 0 && dragX === 0) {
          finish();
        }
      }}
      className="relative w-full max-w-sm h-[60px] rounded-full select-none touch-none overflow-hidden cursor-pointer border border-white/25"
      style={{
        backgroundColor: 'rgba(10, 20, 15, 0.72)',
      }}
    >
      {/* Subtle forest progress fill */}
      <div
        aria-hidden="true"
        className="absolute inset-0 origin-left pointer-events-none"
        style={{
          backgroundColor: 'rgba(255, 255, 255, 0.14)',
          transform: `scaleX(${Math.max(0.08, progress)})`,
          transition: draggingRef.current ? 'none' : 'transform 220ms cubic-bezier(0.22,1,0.36,1)',
        }}
      />

      {/* Centered label */}
      <div
        aria-hidden="true"
        className="absolute inset-0 flex items-center justify-center pointer-events-none transition-opacity duration-150"
        style={{ opacity: 1 - progress * 0.85 }}
      >
        <span className="text-[15px] font-medium tracking-[-0.01em] text-white pl-7">
          Swipe to Start
        </span>
      </div>

      {/* Draggable thumb */}
      <div
        onPointerDown={(e) => {
          e.stopPropagation();
          draggingRef.current = true;
          startXRef.current = e.clientX - dragX;
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          const next = Math.max(0, Math.min(maxTravel, e.clientX - startXRef.current));
          setDragX(next);
          if (next >= maxTravel * 0.78) {
            draggingRef.current = false;
            finish();
          }
        }}
        onPointerUp={() => {
          if (!draggingRef.current) return;
          draggingRef.current = false;
          if (dragX >= maxTravel * 0.65) {
            finish();
          } else {
            setDragX(0);
          }
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
          setDragX(0);
        }}
        data-keep-light="true"
        className="absolute top-[3px] left-[3px] h-[52px] w-[52px] rounded-full bg-white flex items-center justify-center shadow-lg"
        style={{
          color: 'var(--primary)',
          transform: `translateX(${dragX}px)`,
          transition: draggingRef.current ? 'none' : 'transform 240ms cubic-bezier(0.22,1,0.36,1)',
        }}
      >
        <ChevronRight className="w-5 h-5" strokeWidth={2.5} />
      </div>
    </div>
  );
};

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

  const [view, setView] = useState<'hero' | 'welcome' | 'register' | 'login' | 'reset' | 'otp'>('hero');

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

  const surfaceBg = 'var(--bg)';
  const textColor = 'var(--text)';
  const mutedColor = 'var(--muted)';
  const lineColor = 'var(--border)';

  // Full-screen hero & post-swipe access options share the same architectural photo canvas
  if (view === 'hero' || view === 'welcome') {
    return (
      <div className="relative min-h-dvh w-full overflow-hidden bg-[#0A1F17] text-white flex flex-col">
        {/* Responsive full-bleed hero image */}
        <picture className="absolute inset-0 w-full h-full">
          <source media="(min-width: 768px)" srcSet={welcomeDesktopHero} />
          <img
            src={welcomeMobileHero}
            alt="Vusani entrepreneur studio"
            className="w-full h-full object-cover object-center"
          />
        </picture>

        {/* Measured editorial scrim for guaranteed high-contrast legibility */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(8,20,15,0.42) 0%, rgba(8,20,15,0.18) 38%, rgba(8,20,15,0.72) 78%, rgba(8,20,15,0.9) 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="hidden md:block absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(90deg, rgba(8,20,15,0.78) 0%, rgba(8,20,15,0.42) 48%, rgba(8,20,15,0.12) 100%)',
          }}
        />

        {/* Minimal brand wordmark at top */}
        <header
          className="relative z-10 w-full px-6 md:px-12 flex items-center justify-between"
          style={{ paddingTop: 'max(24px, env(safe-area-inset-top, 24px))' }}
        >
          <div className="flex items-center gap-2.5">
            <VusaniLogo size={32} variant="forest" cornerRadius={9} />
            <span className="text-[18px] font-semibold tracking-[-0.02em] text-white">
              Vusani
            </span>
          </div>
        </header>

        {/* Bottom-anchored editorial content (left-anchored on desktop) */}
        <main
          className="relative z-10 mt-auto w-full max-w-5xl px-6 md:px-12 bg-transparent text-white"
          style={{ paddingBottom: 'max(32px, env(safe-area-inset-bottom, 32px))' }}
        >
          <AnimatePresence mode="wait">
            {view === 'hero' ? (
              <motion.div
                key="hero-cta"
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: -12 }}
                transition={{ duration: reduced ? MOTION.reduced : 0.28, ease: MOTION.easing }}
                className="space-y-8 max-w-md"
              >
                <h1 className="text-[40px] leading-[1.04] sm:text-[54px] font-semibold tracking-[-0.035em] text-white">
                  Build what moves you.
                </h1>
                <SwipeToStart reduced={reduced} onComplete={() => setView('welcome')} />
              </motion.div>
            ) : (
              <motion.div
                key="welcome-choices"
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: -12 }}
                transition={{ duration: reduced ? MOTION.reduced : 0.26, ease: MOTION.easing }}
                className="space-y-6 max-w-sm"
              >
                <h1 className="text-[34px] leading-[1.08] sm:text-[42px] font-semibold tracking-[-0.03em] text-white">
                  Rise. Work. Build.
                </h1>

                <div className="space-y-3">
                  <button
                    type="button"
                    data-keep-light="true"
                    onClick={handleGuestAccess}
                    className="w-full h-[54px] px-6 rounded-full bg-white font-semibold text-[15px] flex items-center justify-between cursor-pointer active:scale-[0.98] transition-transform"
                    style={{ color: 'var(--primary)' }}
                  >
                    <span>Continue as Guest</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setView('login');
                    }}
                    className="w-full h-[54px] px-6 rounded-full border border-white/20 font-semibold text-[15px] flex items-center justify-center cursor-pointer active:scale-[0.98] transition-transform"
                    style={{ backgroundColor: 'var(--primary)', color: 'var(--on-primary)' }}
                  >
                    Login
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setView('register');
                    }}
                    className="w-full h-[52px] px-6 rounded-full bg-[#10241B]/80 text-white border border-white/25 font-medium text-[15px] flex items-center justify-center cursor-pointer active:scale-[0.98] transition-transform hover:bg-[#10241B]/95"
                  >
                    Create Account
                  </button>
                </div>

                <p className="text-[11px] text-white/65 pt-1">
                  By continuing, you agree to our{' '}
                  <button
                    type="button"
                    onClick={() => setLegalModalTab('privacy')}
                    className="underline font-medium text-white/90 cursor-pointer"
                  >
                    Privacy Policy
                  </button>{' '}
                  and{' '}
                  <button
                    type="button"
                    onClick={() => setLegalModalTab('terms')}
                    className="underline font-medium text-white/90 cursor-pointer"
                  >
                    Terms
                  </button>
                  .
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {legalModalTab && (
          <div
            className="fixed inset-0 z-[95] overflow-y-auto p-5 sm:p-8"
            style={{ backgroundColor: surfaceBg, color: textColor }}
          >
            <div className="max-w-3xl mx-auto">
              <LegalView initialTab={legalModalTab} onClose={() => setLegalModalTab(null)} compact />
            </div>
          </div>
        )}
      </div>
    );
  }

  // Full-screen Auth views (Login, Create Account, Reset Password, Email OTP inside Login flow)
  return (
    <div
      className="min-h-dvh w-full flex flex-col justify-between px-5 sm:px-8"
      style={{
        backgroundColor: surfaceBg,
        color: textColor,
        paddingTop: 'max(20px, env(safe-area-inset-top, 20px))',
        paddingBottom: 'max(24px, env(safe-area-inset-bottom, 24px))',
      }}
    >
      <div className="max-w-md w-full mx-auto flex-1 flex flex-col">
        <div className="h-12 flex items-center">
          <button
            type="button"
            onClick={() => {
              setAuthError(null);
              if (view === 'otp' || view === 'reset') {
                setView('login');
              } else {
                setView('welcome');
              }
            }}
            className="inline-flex items-center gap-1.5 -ml-2 px-2 h-10 rounded-full text-[14px] font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
            style={{ color: textColor }}
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
        </div>

        <AnimatePresence mode="wait">
          <motion.form
            key={view}
            onSubmit={handleSubmit}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -10 }}
            transition={{ duration: reduced ? MOTION.reduced : 0.22, ease: MOTION.easing }}
            className="my-auto py-6 space-y-6"
          >
            <div className="space-y-2">
              <h1 className="text-[28px] leading-[1.15] font-semibold tracking-[-0.025em]">
                {view === 'register'
                  ? 'Create Account'
                  : view === 'reset'
                    ? 'Reset Password'
                    : view === 'otp'
                      ? 'Email Code'
                      : 'Login'}
              </h1>
              <p className="text-[14px]" style={{ color: mutedColor }}>
                {view === 'register'
                  ? 'Start shopping today. Enable selling anytime.'
                  : view === 'reset'
                    ? 'Enter your email address or phone number.'
                    : view === 'otp'
                      ? otpSent
                        ? `Code sent from ${otpSender}`
                        : `Get a 6-digit code from ${otpSender}`
                      : 'Welcome back.'}
              </p>
            </div>

            <div className="space-y-4">
              {(view === 'register' || (view === 'otp' && !otpSent)) && (
                <div>
                  <label className="text-[12.5px] font-medium block mb-1.5" style={{ color: mutedColor }}>
                    {view === 'otp' ? 'Name (optional)' : 'Name'}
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
                <label className="text-[12.5px] font-medium block mb-1.5" style={{ color: mutedColor }}>
                  {view === 'otp' ? 'Email address' : 'Phone or Email'}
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
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[12.5px] font-medium" style={{ color: mutedColor }}>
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
                  <label className="text-[12.5px] font-medium block mb-1.5" style={{ color: mutedColor }}>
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
                    <span className="text-[12.5px] font-medium" style={{ color: mutedColor }}>
                      Theme colour
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSkippedColour(true);
                        setSelectedColour('green');
                        setDarkMode(false);
                        setName('Forest Green');
                      }}
                      className="text-[12px] font-medium cursor-pointer hover:underline"
                      style={{ color: c.primary }}
                    >
                      {skippedColour ? 'Default' : 'Skip'}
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
                          className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                          style={{
                            backgroundColor: opt.hex,
                            borderWidth: active ? 2 : 1,
                            borderStyle: 'solid',
                            borderColor: active ? c.primary : lineColor,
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
              height={54}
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
              className="rounded-full text-[15.5px]"
            >
              {view === 'register'
                ? 'Create Account'
                : view === 'reset'
                  ? 'Send Reset Link'
                  : view === 'otp'
                    ? otpSent
                      ? 'Verify & Sign In'
                      : 'Send Code'
                    : 'Login'}
            </PrimaryButton>

            {view === 'login' ? (
              <div className="flex flex-col gap-3 pt-1">
                <div className="flex items-center justify-between text-[13.5px]">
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
                    Email Code (OTP)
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
                <button
                  type="button"
                  onClick={() => {
                    setAuthError(null);
                    setView('register');
                  }}
                  className="text-center text-[13.5px] min-h-[44px] cursor-pointer hover:underline"
                  style={{ color: mutedColor }}
                >
                  New to Vusani? <span className="font-semibold" style={{ color: c.primary }}>Create Account</span>
                </button>
              </div>
            ) : (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthError(null);
                    setView('login');
                  }}
                  className="text-[13.5px] min-h-[44px] cursor-pointer hover:underline font-medium"
                  style={{ color: c.primary }}
                >
                  Already have an account? Login
                </button>
              </div>
            )}
          </motion.form>
        </AnimatePresence>
      </div>

      <p className="text-center text-[11px] pt-4" style={{ color: mutedColor }}>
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

      {legalModalTab && (
        <div
          className="fixed inset-0 z-[95] overflow-y-auto p-5 sm:p-8"
          style={{ backgroundColor: surfaceBg, color: textColor }}
        >
          <div className="max-w-3xl mx-auto">
            <LegalView initialTab={legalModalTab} onClose={() => setLegalModalTab(null)} compact />
          </div>
        </div>
      )}
    </div>
  );
};
