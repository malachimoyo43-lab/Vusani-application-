import React, { useState } from 'react';
import { ArrowLeft, Eye, EyeOff, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { FullScreenSheet } from './FullScreenSheet.tsx';
import { Input, PrimaryButton } from './DesignSystem.tsx';

export interface GuestGateSheetProps {
  open: boolean;
  actionLabel: string;
  onClose: () => void;
  onSuccess?: () => void;
  origin?: string;
}

/**
 * Full-screen Create Account / Login page for guests trying a gated action
 * (such as tapping Selling). Solid background — zero backdrop, zero blur, zero dim overlay.
 * Closing via X or Back returns immediately to Marketplace with scrolling unlocked.
 */
export const GuestGateSheet: React.FC<GuestGateSheetProps> = ({
  open,
  actionLabel,
  onClose,
  onSuccess,
}) => {
  const { registerVusani, loginVusani, upgradeGuestAccount, profile } = useAuth();
  const { theme: c, isDark } = useTheme();
  const [mode, setMode] = useState<'register' | 'signin'>('register');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [role] = useState<'buyer' | 'seller'>('seller');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleClose = () => {
    setErr(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (mode === 'register') {
        if (profile?.isGuest) {
          await upgradeGuestAccount({ displayName, email, password, role });
        } else {
          await registerVusani({
            displayName,
            email,
            password,
            role,
            acceptedTerms: true,
            ageConfirmed: true,
          });
        }
      } else {
        await loginVusani(email, password, role);
      }
      onClose();
      onSuccess?.();
    } catch (error: any) {
      setErr(error?.message || 'Could not complete sign in.');
    } finally {
      setBusy(false);
    }
  };

  const subtleBorder = isDark ? 'rgba(255,255,255,0.12)' : '#E5E9E6';

  return (
    <FullScreenSheet
      open={open}
      onClose={handleClose}
      hideHeader
      layer="modal"
      maxWidthClass="max-w-md"
    >
      <div className="min-h-[calc(100dvh-2.5rem)] flex flex-col">
        {/* Clean top bar with Back and Close X */}
        <div
          className="flex items-center justify-between -mx-4 sm:-mx-6 px-4 sm:px-6 pb-3 border-b"
          style={{
            borderColor: subtleBorder,
            paddingTop: 'max(12px, env(safe-area-inset-top, 12px))',
          }}
        >
          <button
            type="button"
            onClick={handleClose}
            aria-label="Back to Marketplace"
            className="inline-flex items-center gap-1.5 h-10 px-2 -ml-2 rounded-full text-[14px] font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
            style={{ color: c.text }}
          >
            <ArrowLeft className="w-5 h-5" />
            <span>Back</span>
          </button>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close"
            className="w-10 h-10 -mr-2 rounded-full flex items-center justify-center cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
            style={{ color: c.text }}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Full-screen centered auth form */}
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col justify-center py-8 space-y-6">
          <div className="space-y-2">
            <h1 className="text-[28px] leading-[1.15] font-semibold tracking-[-0.025em]" style={{ color: c.text }}>
              {mode === 'register' ? 'Create Account' : 'Login'}
            </h1>
            <p className="text-[14.5px]" style={{ color: c.grey }}>
              {mode === 'register'
                ? `Create an account to ${actionLabel}.`
                : `Login to ${actionLabel}.`}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Choose Create Account or Login"
            className="grid grid-cols-2 p-1 rounded-full border"
            style={{
              borderColor: subtleBorder,
              backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#F2F4F1',
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => {
                setMode('register');
                setErr(null);
              }}
              className="h-10 rounded-full text-[13.5px] font-semibold cursor-pointer transition-colors"
              style={{
                backgroundColor: mode === 'register' ? '#0A3D2C' : 'transparent',
                color: mode === 'register' ? '#FFFFFF' : c.text,
              }}
            >
              Create Account
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              onClick={() => {
                setMode('signin');
                setErr(null);
              }}
              className="h-10 rounded-full text-[13.5px] font-semibold cursor-pointer transition-colors"
              style={{
                backgroundColor: mode === 'signin' ? '#0A3D2C' : 'transparent',
                color: mode === 'signin' ? '#FFFFFF' : c.text,
              }}
            >
              Login
            </button>
          </div>

          <div className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="text-[12.5px] font-medium block mb-1.5" style={{ color: c.grey }}>
                  Full name
                </label>
                <Input
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Tatenda Moyo"
                />
              </div>
            )}

            <div>
              <label className="text-[12.5px] font-medium block mb-1.5" style={{ color: c.grey }}>
                Email
              </label>
              <Input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            <div>
              <label className="text-[12.5px] font-medium block mb-1.5" style={{ color: c.grey }}>
                Password
              </label>
              <div className="relative">
                <Input
                  type={showPw ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min. 6 characters"
                  className="pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer"
                  style={{ color: c.grey }}
                >
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <PrimaryButton
            type="submit"
            fullWidth
            loading={busy}
            loadingLabel={mode === 'register' ? 'Creating account...' : 'Logging in...'}
            errorText={err}
            className="rounded-full"
          >
            {mode === 'register' ? 'Create Account' : 'Login'}
          </PrimaryButton>
        </form>
      </div>
    </FullScreenSheet>
  );
};
