import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, setAuthToken } from '../lib/api.ts';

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
  loginVusani: (email: string, password: string) => Promise<void>;
  registerVusani: (input: {
    displayName: string;
    email: string;
    password: string;
    role: string;
    referralCode?: string;
  }) => Promise<void>;
  continueAsGuest: () => Promise<void>;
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

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [businesses, setBusinesses] = useState<BusinessProfile[]>([]);
  const [activeBusinessId, setActiveBusinessId] = useState<number | null>(null);
  const [achievements, setAchievements] = useState<AchievementItem[]>([]);
  const [settings, setSettings] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    }
    return 'light';
  });
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const notify = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      if (next === 'dark') {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
      return next;
    });
  }, []);

  const refreshWorkspace = useCallback(async () => {
    const data = await apiFetch<{
      user: UserProfile;
      businesses: BusinessProfile[];
      achievements: AchievementItem[];
      settings: Record<string, any>;
    }>('/api/me');
    const safeBusinesses = Array.isArray(data?.businesses) ? data.businesses : [];
    const safeAchievements = Array.isArray(data?.achievements) ? data.achievements : [];
    const safeUser: UserProfile = {
      ...data.user,
      dashboardLayout: Array.isArray(data?.user?.dashboardLayout)
        ? data.user.dashboardLayout
        : ['overview', 'cashflow', 'transactions', 'ai_insights', 'challenges', 'quick_tools'],
      registrationSteps:
        data?.user?.registrationSteps && typeof data.user.registrationSteps === 'object'
          ? data.user.registrationSteps
          : {},
      wishlistListingIds: Array.isArray(data?.user?.wishlistListingIds)
        ? data.user.wishlistListingIds
        : [],
    };
    setProfile(safeUser);
    setBusinesses(safeBusinesses);
    setAchievements(safeAchievements);
    setSettings(data?.settings || {});
    if (safeBusinesses.length > 0) {
      setActiveBusinessId((prev) => {
        if (prev && safeBusinesses.some((b) => b.id === prev)) return prev;
        const primary = safeBusinesses.find((b) => b.isPrimary);
        return primary ? primary.id : safeBusinesses[0].id;
      });
    } else {
      setActiveBusinessId(null);
    }
  }, []);

  // Restore session cleanly across browser reloads via HttpOnly cookie
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await refreshWorkspace();
      } catch {
        if (mounted) {
          setProfile(null);
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [refreshWorkspace]);

  const loginVusani = async (email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim(), password }),
    });
    setAuthToken(res.token);
    try {
      await refreshWorkspace();
      notify(`Welcome back, ${res.user.displayName || 'Founder'}.`, 'success');
    } catch (err) {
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
  }) => {
    const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ ...input, email: input.email.trim(), referralCode: input.referralCode?.trim() }),
    });
    setAuthToken(res.token);
    try {
      await refreshWorkspace();
      notify('Vusani Account created cleanly.', 'success');
    } catch (err) {
      setAuthToken(null);
      throw err;
    }
  };

  const continueAsGuest = async () => {
    const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/guest', {
      method: 'POST',
    });
    setAuthToken(res.token);
    try {
      await refreshWorkspace();
      notify('Entered Vusani as Guest Founder. Save anytime in Profile.', 'info');
    } catch (err) {
      setAuthToken(null);
      throw err;
    }
  };

  const upgradeGuestAccount = async (input: {
    displayName: string;
    email: string;
    password: string;
    role: string;
  }) => {
    const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/upgrade-guest', {
      method: 'POST',
      body: JSON.stringify({ ...input, email: input.email.trim() }),
    });
    setAuthToken(res.token);
    await refreshWorkspace();
    notify('Guest workspace saved to your permanent Vusani Account (+50 XP).', 'success');
  };

  const requestPasswordReset = async (email: string) => {
    const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim() }),
    });
    notify(res.message, 'info');
    return res.message;
  };

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // clear client state regardless
    }
    setAuthToken(null);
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
