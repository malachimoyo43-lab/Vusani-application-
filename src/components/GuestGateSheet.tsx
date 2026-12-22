import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { BottomSheet, Input, PrimaryButton, GhostButton } from './DesignSystem.tsx';

export interface GuestGateSheetProps {
  open: boolean;
  actionLabel: string;
  onClose: () => void;
  onSuccess?: () => void;
  origin?: string;
}

/**
 * In-context Create Account / Sign In sheet for guests trying a gated action
 * (buy, sell, Mukando, withdraw, credits, apply, post). Returns to the same action after auth.
 */
export const GuestGateSheet: React.FC<GuestGateSheetProps> = ({
  open,
  actionLabel,
  onClose,
  onSuccess,
  origin,
}) => {
  const { registerVusani, loginVusani, upgradeGuestAccount, profile } = useAuth();
  const { theme: c } = useTheme();
  const [mode, setMode] = useState<'register' | 'signin'>('register');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [role, setRole] = useState<'buyer' | 'seller'>('buyer');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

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

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      origin={origin}
      title={mode === 'register' ? 'Create Account' : 'Sign In'}
      subtitle={`Sign in to ${actionLabel}. You will return right where you left off.`}
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          {(['buyer', 'seller'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRole(r)}
              className="h-10 rounded-xl border text-[13px] font-semibold cursor-pointer"
              style={
                role === r
                  ? { backgroundColor: `${c.primary}1F`, borderColor: `${c.primary}55`, color: c.primary }
                  : { borderColor: '#DDE5DF', color: c.grey }
              }
            >
              {r === 'buyer' ? 'Buyer' : 'Seller'}
            </button>
          ))}
        </div>

        {mode === 'register' && (
          <div>
            <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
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
          <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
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
          <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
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

        <PrimaryButton
          type="submit"
          fullWidth
          loading={busy}
          loadingLabel={mode === 'register' ? 'Creating account...' : 'Signing in...'}
          errorText={err}
        >
          {mode === 'register' ? 'Create Account' : 'Log in'}
        </PrimaryButton>

        <GhostButton
          fullWidth
          compact
          onClick={() => {
            setMode((m) => (m === 'register' ? 'signin' : 'register'));
            setErr(null);
          }}
        >
          {mode === 'register' ? 'I already have an account' : 'Create a new account'}
        </GhostButton>
      </form>
    </BottomSheet>
  );
};
