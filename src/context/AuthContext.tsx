import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, isBackendUnavailableError, setAuthToken } from '../lib/api.ts';
import {
  clearAccountLocalData,
  createDefaultUserProfile,
  flushSyncQueue,
  getLocalWorkspace,
  purgeLegacyAuthArtifacts,
  readJson,
  saveLocalWorkspace,
  STORAGE_KEYS,
  writeJson,
} from '../lib/offlineStore.ts';
import { getSettings, saveSettings, subscribeSettings } from '../lib/settings.ts';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  isGuest: boolean;
  emailVerified: boolean;
  role: string;
  country: string;
  city: string;
  bio: string;
  xp: number;
  streakDays: number;
  subscriptionTier: string;
  aiQueriesUsed: number;
  virtualBalance: number;
  dashboardLayout: string[];
  referralCode?: string;
  referralProWeeksGranted?: number;
  registrationSteps?: Record<string, boolean>;
  wishlistListingIds?: number[];
  marketingOptIn?: boolean;
  termsAcceptedAt?: string | null;
  privacyAcceptedAt?: string | null;
  ageConfirmed?: boolean;
}

export interface BusinessProfile {
  id: number;
  name: string;
  industry: string;
  location: string;
  currency: string;
  stage: string;
  description: string;
  targetMarket: string;
  isPrimary: boolean;
  isVerified: boolean;
}

export interface AchievementItem {
  id: number;
  badgeKey: string;
  title: string;
  description: string;
  xpAwarded: number;
  unlockedAt: string;
}

interface AuthContextValue {
  profile: UserProfile | null;
  businesses: BusinessProfile[];
  activeBusiness: BusinessProfile | null;
  setActiveBusinessId: (id: number) => void;
  achievements: AchievementItem[];
  settings: Record<string, any>;
  loading: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  refreshWorkspace: () => Promise<void>;
  loginVusani: (email: string, password: string, expectedRole?: 'buyer' | 'seller') => Promise<void>;
  registerVusani: (input: {
    displayName: string;
    email: string;
    password: string;
    role: string;
    referralCode?: string;
    acceptedTerms?: boolean;
    ageConfirmed?: boolean;
    marketingOptIn?: boolean;
  }) => Promise<void>;
  continueAsGuest: () => void;
  upgradeGuestAccount: (input: {
    displayName: string;
    email: string;
    password: string;
    role: string;
  }) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<string>;
  sendEmailOtp: (email: string, displayName?: string) => Promise<{ sender: string; message: string }>;
  verifyEmailOtp: (email: string, code: string) => Promise<void>;
  completeSocialAuth: (provider: 'google' | 'apple') => Promise<void>;
  verifyEmail: (token: string) => Promise<string>;
  resendVerificationEmail: () => Promise<string>;
  logout: () => Promise<void>;
  toast: { message: string; type: 'success' | 'error' | 'info' } | null;
  notify: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function normalizeUser(rawUser: any): UserProfile {
  return {
    ...createDefaultUserProfile(rawUser),
    ...rawUser,
    dashboardLayout: Array.isArray(rawUser?.dashboardLayout)
      ? rawUser.dashboardLayout
      : ['overview', 'cashflow', 'transactions', 'ai_insights', 'challenges', 'quick_tools'],
    registrationSteps:
      rawUser?.registrationSteps && typeof rawUser.registrationSteps === 'object'
        ? rawUser.registrationSteps
        : {},
    wishlistListingIds: Array.isArray(rawUser?.wishlistListingIds)
      ? rawUser.wishlistListingIds
      : [],
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialWs = getLocalWorkspace();
  const initialUser = initialWs.user ? normalizeUser(initialWs.user) : null;

  const [profile, setProfile] = useState<UserProfile | null>(initialUser);
  const [businesses, setBusinesses] = useState<BusinessProfile[]>(initialWs.businesses);
  const [activeBusinessId, setActiveBusinessId] = useState<number | null>(() => {
    const first = initialWs.businesses.find((b) => b.isPrimary) || initialWs.businesses[0];
    return first ? first.id : null;
  });
  const [achievements, setAchievements] = useState<AchievementItem[]>(initialWs.achievements);
  const [settings, setSettings] = useState<Record<string, any>>(initialWs.settings);
  const [loading, setLoading] = useState<boolean>(() => !initialUser);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return getSettings().darkMode ? 'dark' : 'light';
  });
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  useEffect(() => {
    return subscribeSettings(() => {
      setTheme(getSettings().darkMode ? 'dark' : 'light');
    });
  }, []);

  const notify = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  }, []);

  const toggleTheme = useCallback(() => {
    const nextDark = !getSettings().darkMode;
    saveSettings({ darkMode: nextDark });
    setTheme(nextDark ? 'dark' : 'light');
  }, []);

  const applyWorkspaceState = useCallback(
    (ws: { user: any; businesses: BusinessProfile[]; achievements: AchievementItem[]; settings: Record<string, any> }) => {
      const safeUser = ws.user ? normalizeUser(ws.user) : null;
      const safeBusinesses = Array.isArray(ws.businesses) ? ws.businesses : [];
      const safeAchievements = Array.isArray(ws.achievements) ? ws.achievements : [];
      const safeSettings = ws.settings || {};

      setProfile(safeUser);
      setBusinesses(safeBusinesses);
      setAchievements(safeAchievements);
      setSettings(safeSettings);

      if (safeBusinesses.length > 0) {
        setActiveBusinessId((prev) => {
          if (prev && safeBusinesses.some((b) => b.id === prev)) return prev;
          const primary = safeBusinesses.find((b) => b.isPrimary);
          return primary ? primary.id : safeBusinesses[0].id;
        });
      } else {
        setActiveBusinessId(null);
      }
    },
    []
  );

  const refreshWorkspace = useCallback(async () => {
    try {
      const data = await apiFetch<{
        user: UserProfile;
        businesses: BusinessProfile[];
        achievements: AchievementItem[];
        settings: Record<string, any>;
      }>('/api/me');
      const safeBusinesses = Array.isArray(data?.businesses) ? data.businesses : [];
      const safeAchievements = Array.isArray(data?.achievements) ? data.achievements : [];
      const safeUser = normalizeUser(data.user);
      const prevUid = getLocalWorkspace().user?.uid;
      if (prevUid && safeUser.uid && prevUid !== safeUser.uid) {
        clearAccountLocalData({ clearWorkspace: false, quarantinePending: true });
      }
      const nextWs = saveLocalWorkspace({
        user: safeUser,
        businesses: safeBusinesses,
        achievements: safeAchievements,
        settings: data?.settings || {},
      });
      applyWorkspaceState(nextWs);
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const localWs = getLocalWorkspace();
        if (localWs.user) {
          applyWorkspaceState(localWs);
        }
        return;
      }
      if (err?.status === 401) {
        setAuthToken(null);
        clearAccountLocalData({ clearWorkspace: true, quarantinePending: true });
        setProfile(null);
        setBusinesses([]);
        setAchievements([]);
        setActiveBusinessId(null);
      }
      throw err;
    }
  }, [applyWorkspaceState]);

  // Startup: restore local/guest session immediately with ZERO blocking backend requirement,
  // and silently sync queued offline actions when online.
  useEffect(() => {
    let mounted = true;
    purgeLegacyAuthArtifacts();
    const authMode = readJson<string | null>(STORAGE_KEYS.AUTH_MODE, null);
    const localWs = getLocalWorkspace();

    if (localWs.user) {
      applyWorkspaceState(localWs);
      setLoading(false);
    }

    (async () => {
      try {
        if (authMode === 'guest') {
          return;
        }
        await refreshWorkspace();
        await flushSyncQueue();
      } catch {
        if (mounted && !localWs.user) {
          setProfile(null);
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    })();

    const onOnline = () => {
      flushSyncQueue().then((synced) => {
        if (synced > 0) {
          notify(`Synced ${synced} offline action(s) to cloud.`, 'success');
          refreshWorkspace().catch(() => {});
        }
      });
    };

    window.addEventListener('online', onOnline);
    const interval = window.setInterval(() => {
      if (navigator.onLine) {
        flushSyncQueue().catch(() => {});
      }
    }, 30000);

    return () => {
      mounted = false;
      window.removeEventListener('online', onOnline);
      window.clearInterval(interval);
    };
  }, [applyWorkspaceState, notify, refreshWorkspace]);

  const loginVusani = async (email: string, password: string, expectedRole?: 'buyer' | 'seller') => {
    const cleanEmail = email.trim();
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: cleanEmail, password, expectedRole }),
      });
      purgeLegacyAuthArtifacts();
      const prevUid = getLocalWorkspace().user?.uid;
      if (prevUid && res.user?.uid && prevUid !== res.user.uid) {
        clearAccountLocalData({ clearWorkspace: false, quarantinePending: true });
      }
      setAuthToken(res.token);
      writeJson(STORAGE_KEYS.AUTH_MODE, 'cloud');
      writeJson(STORAGE_KEYS.ONBOARDED, 'true');
      await refreshWorkspace();
      await flushSyncQueue({ id: res.user.id, uid: res.user.uid, isGuest: res.user.isGuest });
      notify(`Welcome back, ${res.user.displayName || 'Founder'}.`, 'success');
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        throw new Error('Internet connection required to sign in to your Vusani account.');
      }
      setAuthToken(null);
      throw err;
    }
  };

  const registerVusani = async (input: {
    displayName: string;
    email: string;
    password: string;
    role: string;
    referralCode?: string;
    acceptedTerms?: boolean;
    ageConfirmed?: boolean;
    marketingOptIn?: boolean;
  }) => {
    const cleanEmail = input.email.trim();
    const cleanName = input.displayName.trim() || 'Founder';
    const cleanRef = input.referralCode?.trim();
    try {
      const res = await apiFetch<{
        token: string;
        user: UserProfile;
        verificationRequired?: boolean;
        verificationEmailSent?: boolean;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          displayName: cleanName,
          email: cleanEmail,
          referralCode: cleanRef,
          acceptedTerms: input.acceptedTerms,
          ageConfirmed: input.ageConfirmed,
          marketingOptIn: input.marketingOptIn,
        }),
      });
      purgeLegacyAuthArtifacts();
      setAuthToken(res.token);
      writeJson(STORAGE_KEYS.AUTH_MODE, 'cloud');
      writeJson(STORAGE_KEYS.ONBOARDED, 'true');
      await refreshWorkspace();
      if (res.verificationRequired) {
        notify(
          res.verificationEmailSent
            ? 'Account created. Please check your email to verify your address.'
            : 'Account created. Email verification is pending.',
          'info'
        );
      } else {
        notify('Vusani Account created cleanly.', 'success');
      }
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        throw new Error('Internet connection required to create a Vusani account.');
      }
      setAuthToken(null);
      throw err;
    }
  };

  // 100% synchronous offline Guest entry — NO await, NO fetch, NO backend health check
  const continueAsGuest = useCallback(() => {
    const guestId = 'guest-' + Date.now();
    const guestSummary = {
      id: guestId,
      name: 'Guest Founder',
      email: 'guest@vusani.local',
      mode: 'guest',
      isGuest: true,
    };

    try {
      localStorage.setItem('vusani_user', JSON.stringify(guestSummary));
      localStorage.setItem('vusani_auth_mode', 'guest');
      localStorage.setItem('vusani_onboarded', 'true');
    } catch {
      // ignore storage errors
    }

    const existingWs = getLocalWorkspace();
    const guestProfile = normalizeUser(
      existingWs.user && existingWs.user.isGuest
        ? existingWs.user
        : createDefaultUserProfile({
            uid: guestId,
            displayName: 'Guest Founder',
            email: 'guest@vusani.local',
            isGuest: true,
          })
    );

    const nextWs = saveLocalWorkspace({
      user: guestProfile,
      businesses: existingWs.businesses,
      achievements: existingWs.achievements,
      settings: existingWs.settings,
    });
    applyWorkspaceState(nextWs);
    notify('Entered Vusani as Guest Founder. Works 100% offline.', 'info');
    void import('../lib/supabase.ts').then(({ ensureSession }) => ensureSession()).catch(() => {});
  }, [applyWorkspaceState, notify]);

  const upgradeGuestAccount = async (input: {
    displayName: string;
    email: string;
    password: string;
    role: string;
  }) => {
    const cleanEmail = input.email.trim();
    const cleanName = input.displayName.trim() || 'Founder';
    try {
      const res = await apiFetch<{
        token: string;
        user: UserProfile;
        verificationRequired?: boolean;
        verificationEmailSent?: boolean;
      }>('/api/auth/upgrade-guest', {
        method: 'POST',
        body: JSON.stringify({ ...input, displayName: cleanName, email: cleanEmail }),
      });
      purgeLegacyAuthArtifacts();
      setAuthToken(res.token);
      localStorage.setItem(STORAGE_KEYS.AUTH_MODE, 'cloud');
      await refreshWorkspace();
      notify(
        res.verificationRequired && res.verificationEmailSent
          ? 'Workspace upgraded (+50 XP). Please check your email to verify your address.'
          : 'Guest workspace saved to your permanent Vusani Account (+50 XP).',
        'success'
      );
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        throw new Error('Internet connection required to upgrade your guest workspace.');
      }
      throw err;
    }
  };

  const requestPasswordReset = async (email: string) => {
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      notify(res.message, 'info');
      return res.message;
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        throw new Error('Internet connection required to request a password reset.');
      }
      throw err;
    }
  };

  const sendEmailOtp = async (email: string, displayName?: string) => {
    try {
      const res = await apiFetch<{ ok: boolean; sender: string; message: string }>(
        '/api/auth/email-otp/send',
        {
          method: 'POST',
          body: JSON.stringify({
            email: email.trim(),
            displayName: displayName?.trim() || undefined,
          }),
        }
      );
      notify(res.message, 'info');
      return { sender: res.sender || 'vusanidigital@gmail.com', message: res.message };
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        throw new Error('Internet connection required to send a sign-in code.');
      }
      throw err;
    }
  };

  const verifyEmailOtp = async (email: string, code: string) => {
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/email-otp/verify', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), code: code.trim() }),
      });
      purgeLegacyAuthArtifacts();
      setAuthToken(res.token);
      writeJson(STORAGE_KEYS.AUTH_MODE, 'cloud');
      writeJson(STORAGE_KEYS.ONBOARDED, 'true');
      await refreshWorkspace();
      await flushSyncQueue();
      notify(`Welcome to Vusani, ${res.user.displayName || 'Founder'}.`, 'success');
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        throw new Error('Internet connection required to verify your sign-in code.');
      }
      setAuthToken(null);
      throw err;
    }
  };

  const completeSocialAuth = async (provider: 'google' | 'apple') => {
    purgeLegacyAuthArtifacts();
    writeJson(STORAGE_KEYS.AUTH_MODE, 'cloud');
    writeJson(STORAGE_KEYS.ONBOARDED, 'true');
    await refreshWorkspace();
    await flushSyncQueue();
    const label = provider === 'google' ? 'Google' : 'Apple';
    notify(`Signed in with ${label}.`, 'success');
  };

  const verifyEmail = async (token: string) => {
    const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
    await refreshWorkspace().catch(() => {});
    notify(res.message, 'success');
    return res.message;
  };

  const resendVerificationEmail = async () => {
    const res = await apiFetch<{ ok: boolean; message?: string }>('/api/auth/resend-verification', {
      method: 'POST',
    });
    const msg = res.message || 'Verification email requested.';
    notify(msg, 'info');
    return msg;
  };

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // clear client state regardless
    }
    try {
      const { supabase } = await import('../lib/supabase.ts');
      if (supabase) await supabase.auth.signOut();
    } catch {
      // ignore
    }
    setAuthToken(null);
    purgeLegacyAuthArtifacts();
    clearAccountLocalData({ clearWorkspace: true, quarantinePending: true });
    setProfile(null);
    setBusinesses([]);
    setAchievements([]);
    setActiveBusinessId(null);
    notify('Signed out cleanly.', 'info');
  };

  const activeBusiness =
    businesses.find((b) => b.id === activeBusinessId) || businesses[0] || null;

  return (
    <AuthContext.Provider
      value={{
        profile,
        businesses,
        activeBusiness,
        setActiveBusinessId,
        achievements,
        settings,
        loading,
        theme,
        toggleTheme,
        refreshWorkspace,
        loginVusani,
        registerVusani,
        continueAsGuest,
        upgradeGuestAccount,
        requestPasswordReset,
        sendEmailOtp,
        verifyEmailOtp,
        completeSocialAuth,
        verifyEmail,
        resendVerificationEmail,
        logout,
        toast,
        notify,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
