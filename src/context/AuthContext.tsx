import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, isBackendUnavailableError, setAuthToken } from '../lib/api.ts';
import {
  createDefaultUserProfile,
  enqueueSync,
  findLocalAccount,
  flushSyncQueue,
  getLocalWorkspace,
  readJson,
  saveLocalAccount,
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
      const nextWs = saveLocalWorkspace({
        user: safeUser,
        businesses: safeBusinesses,
        achievements: safeAchievements,
        settings: data?.settings || {},
      });
      applyWorkspaceState(nextWs);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        const localWs = getLocalWorkspace();
        if (localWs.user) {
          applyWorkspaceState(localWs);
        }
        return;
      }
      throw err;
    }
  }, [applyWorkspaceState]);

  // Startup: restore local/guest session immediately with ZERO blocking backend requirement,
  // and silently sync queued offline actions when online.
  useEffect(() => {
    let mounted = true;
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
      setAuthToken(res.token);
      writeJson(STORAGE_KEYS.AUTH_MODE, 'cloud');
      writeJson(STORAGE_KEYS.ONBOARDED, 'true');
      saveLocalAccount({
        uid: res.user.uid,
        email: cleanEmail.toLowerCase(),
        password,
        displayName: res.user.displayName || 'Founder',
        role: res.user.role || expectedRole || 'buyer',
        createdAt: new Date().toISOString(),
      });
      await refreshWorkspace();
      await flushSyncQueue();
      notify(`Welcome back, ${res.user.displayName || 'Founder'}.`, 'success');
    } catch (err) {
      if (!isBackendUnavailableError(err)) {
        setAuthToken(null);
        throw err;
      }

      const localAcc = findLocalAccount(cleanEmail, password);
      if (localAcc) {
        const localIsSeller =
          localAcc.role === 'seller' ||
          localAcc.role === 'business_owner' ||
          localAcc.role === 'service_provider';
        if (expectedRole === 'seller' && localAcc.role !== 'admin' && !localIsSeller) {
          throw new Error('This email is registered as a Buyer account. Switch to Buyer login to continue.');
        }
        if (expectedRole === 'buyer' && localAcc.role !== 'admin' && localIsSeller) {
          throw new Error('This email is registered as a Seller account. Switch to Seller login to continue.');
        }
        const localUser = createDefaultUserProfile({
          uid: localAcc.uid,
          email: localAcc.email,
          displayName: localAcc.displayName,
          role: localAcc.role,
          isGuest: false,
        });
        writeJson(STORAGE_KEYS.AUTH_MODE, 'local');
        writeJson(STORAGE_KEYS.ONBOARDED, 'true');
        const ws = saveLocalWorkspace({ user: localUser });
        applyWorkspaceState(ws);
        notify(`Signed in locally as ${localAcc.displayName}.`, 'info');
        return;
      }

      // If no matching local account yet, allow instant local sign-in on device with selected role
      const fallbackName = cleanEmail.split('@')[0] || 'Founder';
      const createdLocal = {
        uid: `local-${Date.now()}`,
        email: cleanEmail.toLowerCase(),
        password,
        displayName: fallbackName,
        role: expectedRole || 'buyer',
        createdAt: new Date().toISOString(),
      };
      saveLocalAccount(createdLocal);
      const localUser = createDefaultUserProfile({
        uid: createdLocal.uid,
        email: createdLocal.email,
        displayName: createdLocal.displayName,
        role: createdLocal.role,
        isGuest: false,
      });
      writeJson(STORAGE_KEYS.AUTH_MODE, 'local');
      writeJson(STORAGE_KEYS.ONBOARDED, 'true');
      const ws = saveLocalWorkspace({ user: localUser });
      applyWorkspaceState(ws);
      notify(`Signed in offline as ${createdLocal.displayName} — saved locally.`, 'info');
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
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/register', {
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
      setAuthToken(res.token);
      writeJson(STORAGE_KEYS.AUTH_MODE, 'cloud');
      writeJson(STORAGE_KEYS.ONBOARDED, 'true');
      saveLocalAccount({
        uid: res.user.uid,
        email: cleanEmail.toLowerCase(),
        password: input.password,
        displayName: cleanName,
        role: res.user.role || input.role,
        referralCode: cleanRef,
        createdAt: new Date().toISOString(),
      });
      await refreshWorkspace();
      notify('Vusani Account created cleanly.', 'success');
    } catch (err) {
      if (!isBackendUnavailableError(err)) {
        setAuthToken(null);
        throw err;
      }

      // Offline / APK fallback: create local account & queue sync for when online
      const uid = `local-${Date.now()}`;
      saveLocalAccount({
        uid,
        email: cleanEmail.toLowerCase(),
        password: input.password,
        displayName: cleanName,
        role: input.role,
        referralCode: cleanRef,
        createdAt: new Date().toISOString(),
      });
      const localUser = createDefaultUserProfile({
        uid,
        email: cleanEmail.toLowerCase(),
        displayName: cleanName,
        role: input.role,
        isGuest: false,
      });
      localStorage.setItem(STORAGE_KEYS.AUTH_MODE, 'local');
      localStorage.setItem(STORAGE_KEYS.ONBOARDED, 'true');
      const ws = saveLocalWorkspace({ user: localUser });
      enqueueSync('POST', '/api/auth/register', {
        displayName: cleanName,
        email: cleanEmail,
        password: input.password,
        role: input.role,
        referralCode: cleanRef,
      });
      applyWorkspaceState(ws);
      notify('Saved locally — will sync when online.', 'info');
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
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/upgrade-guest', {
        method: 'POST',
        body: JSON.stringify({ ...input, displayName: cleanName, email: cleanEmail }),
      });
      setAuthToken(res.token);
      localStorage.setItem(STORAGE_KEYS.AUTH_MODE, 'cloud');
      saveLocalAccount({
        uid: res.user.uid,
        email: cleanEmail.toLowerCase(),
        password: input.password,
        displayName: cleanName,
        role: input.role,
        createdAt: new Date().toISOString(),
      });
      await refreshWorkspace();
      notify('Guest workspace saved to your permanent Vusani Account (+50 XP).', 'success');
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      const ws = getLocalWorkspace();
      const upgraded = normalizeUser({
        ...(ws.user || {}),
        displayName: cleanName,
        email: cleanEmail.toLowerCase(),
        role: input.role,
        isGuest: false,
        emailVerified: true,
        xp: (ws.user?.xp ?? 50) + 50,
      });
      saveLocalAccount({
        uid: upgraded.uid,
        email: cleanEmail.toLowerCase(),
        password: input.password,
        displayName: cleanName,
        role: input.role,
        createdAt: new Date().toISOString(),
      });
      localStorage.setItem(STORAGE_KEYS.AUTH_MODE, 'local');
      const nextWs = saveLocalWorkspace({ ...ws, user: upgraded });
      enqueueSync('POST', '/api/auth/register', {
        displayName: cleanName,
        email: cleanEmail,
        password: input.password,
        role: input.role,
      });
      applyWorkspaceState(nextWs);
      notify('Workspace upgraded locally (+50 XP) — will sync when online.', 'success');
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
        const msg = 'Password reset request queued locally — will submit when online.';
        enqueueSync('POST', '/api/auth/forgot-password', { email: email.trim() });
        notify(msg, 'info');
        return msg;
      }
      throw err;
    }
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
    try {
      localStorage.removeItem(STORAGE_KEYS.USER);
      localStorage.removeItem(STORAGE_KEYS.AUTH_MODE);
      localStorage.removeItem(STORAGE_KEYS.ONBOARDED);
      localStorage.removeItem(STORAGE_KEYS.WORKSPACE);
    } catch {
      // ignore
    }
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
