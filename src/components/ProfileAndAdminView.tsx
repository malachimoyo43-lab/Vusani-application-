import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  Building2,
  CheckCircle2,
  Copy,
  Gift,
  MessageCircle,
  Plus,
  Settings,
  ShieldCheck,
  Trash2,
  Trophy,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import {
  awardLocalXp,
  enqueueSync,
  getLocalLeaderboard,
  getLocalWorkspace,
  saveLocalWorkspace,
} from '../lib/offlineStore.ts';
import { recordVentureInMemory } from '../lib/assistantMemory.ts';

export const ProfileAndAdminView: React.FC<{
  onOpenPayments: () => void;
}> = ({ onOpenPayments }) => {
  const {
    profile,
    businesses,
    activeBusiness,
    setActiveBusinessId,
    achievements,
    settings,
    refreshWorkspace,
    upgradeGuestAccount,
    logout,
    notify,
  } = useAuth();

  const [tab, setTab] = useState<'profile' | 'businesses' | 'rewards' | 'admin'>('profile');
  const [leaderboard, setLeaderboard] = useState<any[]>(() => getLocalLeaderboard());
  const [referralSummary, setReferralSummary] = useState<{
    referralCode: string;
    friendsJoined: number;
    proWeeksEarned: number;
  } | null>(() =>
    profile
      ? {
          referralCode: profile.referralCode || 'VUS-INVITE',
          friendsJoined: 0,
          proWeeksEarned: profile.referralProWeeksGranted ?? 0,
        }
      : null
  );
  const [adminData, setAdminData] = useState<any>(null);

  const [upgradeForm, setUpgradeForm] = useState({
    displayName: '',
    email: '',
    password: '',
    role: 'entrepreneur',
  });
  const [upgradeBusy, setUpgradeBusy] = useState(false);

  const [profForm, setProfForm] = useState({
    displayName: profile?.displayName || '',
    role: profile?.role || 'entrepreneur',
    country: profile?.country || 'Zimbabwe',
    city: profile?.city || 'Harare',
    bio: profile?.bio || '',
  });

  const [bizForm, setBizForm] = useState({
    name: '',
    industry: '',
    location: 'Harare, Zimbabwe',
    currency: 'USD',
    stage: 'Startup',
    description: '',
    targetMarket: '',
    isPrimary: true,
  });

  const [newCourse, setNewCourse] = useState({
    title: '',
    category: 'Leadership',
    instructor: 'Vusani Faculty',
    durationMinutes: 45,
    level: 'Beginner',
    description: '',
  });

  const [subPricing, setSubPricing] = useState({
    proPrice: 3,
    bizPrice: 15,
    freeAiLimit: 500,
    proAiLimit: 2500,
    bizAiLimit: 10000,
  });

  useEffect(() => {
    if (profile) {
      setProfForm({
        displayName: profile.displayName || '',
        role: profile.role || 'entrepreneur',
        country: profile.country || 'Zimbabwe',
        city: profile.city || 'Harare',
        bio: profile.bio || '',
      });
    }
  }, [profile]);

  const loadExtras = useCallback(async () => {
    try {
      const [lb, ref] = await Promise.all([
        apiFetch<{ leaderboard: any[] }>('/api/gamification/leaderboard'),
        apiFetch<{ referralCode: string; friendsJoined: number; proWeeksEarned: number }>('/api/referrals/summary'),
      ]);
      setLeaderboard(Array.isArray(lb?.leaderboard) && lb.leaderboard.length > 0 ? lb.leaderboard : getLocalLeaderboard());
      setReferralSummary(
        ref || {
          referralCode: profile?.referralCode || 'VUS-INVITE',
          friendsJoined: 0,
          proWeeksEarned: profile?.referralProWeeksGranted ?? 0,
        }
      );
      if (profile?.role === 'admin') {
        const adm = await apiFetch<any>('/api/admin/overview');
        setAdminData(adm || null);
      }
    } catch {
      setLeaderboard(getLocalLeaderboard());
      setReferralSummary({
        referralCode: profile?.referralCode || 'VUS-INVITE',
        friendsJoined: 0,
        proWeeksEarned: profile?.referralProWeeksGranted ?? 0,
      });
    }
  }, [profile?.role, profile?.referralCode, profile?.referralProWeeksGranted]);

  useEffect(() => {
    loadExtras();
  }, [loadExtras]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify(profForm),
      });
      await refreshWorkspace();
      notify('Profile updated.', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const ws = getLocalWorkspace();
        if (ws.user) {
          saveLocalWorkspace({ ...ws, user: { ...ws.user, ...profForm } });
        }
        enqueueSync('PATCH', '/api/me', profForm);
        await refreshWorkspace();
        notify('Saved locally — will sync when online.', 'info');
      } else {
        notify(err.message || 'Could not update profile.', 'error');
      }
    }
  };

  const handleUpgradeGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpgradeBusy(true);
    try {
      await upgradeGuestAccount(upgradeForm);
      setUpgradeForm({ displayName: '', email: '', password: '', role: 'entrepreneur' });
    } catch (err: any) {
      notify(err.message || 'Could not upgrade guest workspace.', 'error');
    } finally {
      setUpgradeBusy(false);
    }
  };

  const handleCreateBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ business: any }>('/api/businesses', {
        method: 'POST',
        body: JSON.stringify(bizForm),
      });
      recordVentureInMemory(bizForm.name, bizForm.industry, bizForm.stage);
      setBizForm({ ...bizForm, name: '', industry: '', description: '', targetMarket: '' });
      await refreshWorkspace();
      setActiveBusinessId(res.business.id);
      notify('Business profile created (+75 XP).', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const ws = getLocalWorkspace();
        const localBiz = {
          id: -Date.now(),
          ...bizForm,
        };
        saveLocalWorkspace({
          ...ws,
          businesses: [localBiz, ...(ws.businesses || [])],
        });
        recordVentureInMemory(bizForm.name, bizForm.industry, bizForm.stage);
        awardLocalXp(75);
        enqueueSync('POST', '/api/businesses', bizForm);
        setBizForm({ ...bizForm, name: '', industry: '', description: '', targetMarket: '' });
        await refreshWorkspace();
        setActiveBusinessId(localBiz.id);
        notify('Saved locally (+75 XP) — will sync when online.', 'info');
      } else {
        notify(err.message || 'Could not create business.', 'error');
      }
    }
  };

  const handleDeleteBusiness = async (id: number) => {
    const ws = getLocalWorkspace();
    saveLocalWorkspace({
      ...ws,
      businesses: (ws.businesses || []).filter((b: any) => b.id !== id),
    });
    if (id < 0) {
      await refreshWorkspace();
      notify('Business workspace removed.', 'info');
      return;
    }
    try {
      await apiFetch(`/api/businesses/${id}`, { method: 'DELETE' });
      await refreshWorkspace();
      notify('Business workspace removed.', 'info');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        enqueueSync('DELETE', `/api/businesses/${id}`);
        await refreshWorkspace();
        notify('Saved locally — will sync when online.', 'info');
      } else {
        notify(err.message || 'Could not delete business.', 'error');
      }
    }
  };

  const handleAdminUpdateUser = async (userId: number, patch: any) => {
    try {
      await apiFetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await loadExtras();
      notify('User permissions updated.', 'success');
    } catch (err: any) {
      notify(err.message || 'Could not update user.', 'error');
    }
  };

  const handleAdminModerateListing = async (listingId: number, moderationStatus: string) => {
    try {
      await apiFetch(`/api/admin/listings/${listingId}`, {
        method: 'PATCH',
        body: JSON.stringify({ moderationStatus }),
      });
      await loadExtras();
      notify(`Listing marked ${moderationStatus}.`, 'info');
    } catch (err: any) {
      notify(err.message || 'Could not moderate listing.', 'error');
    }
  };

  const handleAdminSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings/subscriptions', {
        method: 'PUT',
        body: JSON.stringify({
          value: {
            free: { name: 'Free', priceUsd: 0, aiLimit: Number(subPricing.freeAiLimit), maxBusinesses: 1 },
            professional: { name: 'Professional', priceUsd: Number(subPricing.proPrice), aiLimit: Number(subPricing.proAiLimit), maxBusinesses: 3 },
            business: { name: 'Business', priceUsd: Number(subPricing.bizPrice), aiLimit: Number(subPricing.bizAiLimit), maxBusinesses: 15 },
          },
        }),
      });
      await refreshWorkspace();
      notify('Subscription pricing & AI limits updated globally.', 'success');
    } catch (err: any) {
      notify(err.message || 'Could not save pricing.', 'error');
    }
  };

  const handleAdminAddCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/courses', {
        method: 'POST',
        body: JSON.stringify(newCourse),
      });
      setNewCourse({ ...newCourse, title: '', description: '' });
      await loadExtras();
      notify('New Academy course published.', 'success');
    } catch (err: any) {
      notify(err.message || 'Could not publish course.', 'error');
    }
  };

  const subLimits = settings?.subscriptions || {};
  const currentLimit = subLimits[profile?.subscriptionTier || 'free']?.aiLimit ?? 500;
  const safeBusinesses = Array.isArray(businesses) ? businesses : [];
  const safeAchievements = Array.isArray(achievements) ? achievements : [];
  const safeLeaderboard = Array.isArray(leaderboard) ? leaderboard : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-black/10 dark:border-white/10 pb-4">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'profile', label: 'Account & Subscription', icon: UserCheck },
            { id: 'businesses', label: `Businesses (${safeBusinesses.length})`, icon: Building2 },
            { id: 'rewards', label: 'XP & Leaderboard', icon: Trophy },
            ...(profile?.role === 'admin' ? [{ id: 'admin', label: 'Admin Panel', icon: ShieldCheck }] : []),
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id as any)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold ${
                  tab === t.id
                    ? 'bg-[#092A1A] text-[#B7F36B]'
                    : 'bg-white dark:bg-[#171C19] border border-black/10 dark:border-white/10'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/settings"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F5F2F] text-white text-xs font-semibold"
          >
            <Settings className="w-3.5 h-3.5" />
            Settings &amp; Privacy
          </Link>
          <button
            onClick={logout}
            className="px-4 py-2 rounded-xl border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold"
          >
            Sign Out
          </button>
        </div>
      </div>

      {/* PROFILE & SUBSCRIPTION */}
      {tab === 'profile' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={handleSaveProfile} className="lg:col-span-7 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4">
            <h2 className="font-display text-lg font-bold">Profile & Role Settings</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65">Display Name</label>
                <input
                  type="text"
                  value={profForm.displayName}
                  onChange={(e) => setProfForm({ ...profForm, displayName: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65">Active Role</label>
                <select
                  value={profForm.role}
                  disabled={profile?.role === 'admin'}
                  onChange={(e) => setProfForm({ ...profForm, role: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3.5 py-2 text-sm"
                >
                  <option value="entrepreneur">Entrepreneur</option>
                  <option value="business_owner">Business Owner</option>
                  <option value="service_provider">Service Provider</option>
                  <option value="customer">Customer</option>
                  <option value="student">Student</option>
                  {profile?.role === 'admin' && <option value="admin">Administrator</option>}
                </select>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="City"
                value={profForm.city}
                onChange={(e) => setProfForm({ ...profForm, city: e.target.value })}
                className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3.5 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Country"
                value={profForm.country}
                onChange={(e) => setProfForm({ ...profForm, country: e.target.value })}
                className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3.5 py-2 text-sm"
              />
            </div>

            <textarea
              rows={3}
              placeholder="Short founder bio or business focus..."
              value={profForm.bio}
              onChange={(e) => setProfForm({ ...profForm, bio: e.target.value })}
              className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3.5 py-2 text-sm"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65">
                {profile?.isGuest ? (
                  <span className="text-amber-700 dark:text-amber-400 font-semibold">
                    Guest Workspace · Save to a Vusani Account below to keep access across sessions
                  </span>
                ) : (
                  <span className="text-[#0F5F2F] dark:text-[#B7F36B] font-semibold">
                    {profile?.email} · Vusani Account Active
                  </span>
                )}
              </div>
              <button type="submit" className="px-5 py-2.5 rounded-xl bg-[#0F5F2F] text-white text-xs font-semibold">
                Save Profile
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 space-y-6">
            {profile?.isGuest && (
              <form
                onSubmit={handleUpgradeGuest}
                className="rounded-2xl border border-[#0F5F2F]/30 bg-white dark:bg-[#171C19] p-6 space-y-3"
              >
                <p className="text-xs font-medium text-[#0F5F2F] dark:text-[#B7F36B]">Preserve Your Work (+50 XP)</p>
                <h3 className="font-display text-lg font-bold">Save Guest Workspace as Vusani Account</h3>
                <p className="text-xs text-[#171C19]/70 dark:text-[#F7F7F0]/70">
                  Convert this guest session into a permanent Vusani Account using an available email address.
                </p>
                <input
                  type="text"
                  required
                  placeholder="Full Name"
                  value={upgradeForm.displayName}
                  onChange={(e) => setUpgradeForm({ ...upgradeForm, displayName: e.target.value })}
                  className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3.5 py-2 text-sm"
                />
                <input
                  type="email"
                  required
                  placeholder="Vusani Email"
                  value={upgradeForm.email}
                  onChange={(e) => setUpgradeForm({ ...upgradeForm, email: e.target.value })}
                  className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3.5 py-2 text-sm"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Password (6+ chars)"
                    value={upgradeForm.password}
                    onChange={(e) => setUpgradeForm({ ...upgradeForm, password: e.target.value })}
                    className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3.5 py-2 text-sm"
                  />
                  <select
                    aria-label="Account Role"
                    value={upgradeForm.role}
                    onChange={(e) => setUpgradeForm({ ...upgradeForm, role: e.target.value })}
                    className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3.5 py-2 text-sm"
                  >
                    <option value="entrepreneur">Entrepreneur</option>
                    <option value="business_owner">Business Owner</option>
                    <option value="service_provider">Service Provider</option>
                    <option value="customer">Customer</option>
                    <option value="student">Student</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={upgradeBusy}
                  className="w-full py-2.5 rounded-xl bg-[#0F5F2F] hover:bg-[#092A1A] text-white text-xs font-semibold disabled:opacity-60"
                >
                  {upgradeBusy ? 'Saving Account...' : 'Upgrade to Vusani Account'}
                </button>
              </form>
            )}

            <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-[#092A1A] text-white p-6 space-y-4">
              <p className="text-xs font-medium text-[#B7F36B]">Subscription & AI Allowance</p>
              <h3 className="font-display text-2xl font-bold uppercase">{profile?.subscriptionTier} Plan</h3>
              <p className="text-sm text-white/80 font-mono-num">
                AI Credits Used: {profile?.aiQueriesUsed ?? 0} / {currentLimit.toLocaleString()} ({Math.max(0, currentLimit - (profile?.aiQueriesUsed ?? 0)).toLocaleString()} left)
              </p>
              <div className="h-2.5 rounded-full bg-white/15 overflow-hidden">
                <div
                  style={{ width: `${Math.min(100, Math.round(((profile?.aiQueriesUsed ?? 0) / Math.max(1, currentLimit)) * 100))}%` }}
                  className="h-full bg-[#B7F36B]"
                />
              </div>
              <p className="text-xs text-white/70 leading-relaxed">
                Upgrade to Vusani Pro ($3/mo — Business Plan PDF, Unlimited Invoices, Verified Badge, Boost Listing) or Business ($15/mo) in the Payments Hub, or unlock 1 Month Pro Free at 1,000 XP.
              </p>
              <button
                onClick={onOpenPayments}
                className="w-full py-2.5 rounded-xl bg-[#B7F36B] text-[#092A1A] text-xs font-bold"
              >
                Manage Billing &amp; Upgrade ($3/mo Pro)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MULTI-BUSINESS MANAGER */}
      {tab === 'businesses' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={handleCreateBusiness} className="lg:col-span-5 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-3">
            <h2 className="font-display text-lg font-bold flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#0F5F2F]" />
              Add Business Workspace
            </h2>
            <input
              type="text"
              required
              placeholder="Business Name"
              value={bizForm.name}
              onChange={(e) => setBizForm({ ...bizForm, name: e.target.value })}
              className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3.5 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder="Industry"
                value={bizForm.industry}
                onChange={(e) => setBizForm({ ...bizForm, industry: e.target.value })}
                className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3.5 py-2 text-sm"
              />
              <select
                value={bizForm.currency}
                onChange={(e) => setBizForm({ ...bizForm, currency: e.target.value })}
                className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3.5 py-2 text-sm"
              >
                <option value="USD">USD</option>
                <option value="ZiG">ZiG</option>
                <option value="ZAR">ZAR</option>
                <option value="GBP">GBP</option>
                <option value="EUR">EUR</option>
              </select>
            </div>
            <input
              type="text"
              placeholder="Location (e.g. Harare, Zimbabwe)"
              value={bizForm.location}
              onChange={(e) => setBizForm({ ...bizForm, location: e.target.value })}
              className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3.5 py-2 text-sm"
            />
            <textarea
              rows={2}
              placeholder="Core product/service description..."
              value={bizForm.description}
              onChange={(e) => setBizForm({ ...bizForm, description: e.target.value })}
              className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3.5 py-2 text-sm"
            />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-[#0F5F2F] text-white text-xs font-semibold">
              Create Business Profile
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {safeBusinesses.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-black/15 dark:border-white/15 p-10 text-center text-sm text-[#171C19]/60">
                No businesses added yet. Create your first venture on the left.
              </div>
            ) : (
              safeBusinesses.map((b) => (
                <div
                  key={b.id}
                  className={`rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-[#171C19] ${
                    activeBusiness?.id === b.id ? 'border-[#0F5F2F]' : 'border-black/10 dark:border-white/10'
                  }`}
                >
                  <div>
                    <p className="font-display text-base font-bold">{b.name}</p>
                    <p className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65">
                      {b.industry} · {b.location} · {b.currency} · {b.stage}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setActiveBusinessId(b.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        activeBusiness?.id === b.id
                          ? 'bg-[#0F5F2F] text-white'
                          : 'border border-black/15 dark:border-white/15'
                      }`}
                    >
                      {activeBusiness?.id === b.id ? 'Active Workspace' : 'Switch To'}
                    </button>
                    <button
                      onClick={() => handleDeleteBusiness(b.id)}
                      aria-label="Delete business"
                      className="p-2 text-[#171C19]/40 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* GAMIFICATION, XP REWARDS, REFER & EARN & LEADERBOARD */}
      {tab === 'rewards' && (
        <div className="space-y-6">
          {/* Refer & Earn + XP Reward Tiers */}
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 rounded-2xl bg-[#092A1A] text-white border border-[#0F5F2F] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-[#B7F36B] inline-flex items-center gap-1.5">
                    <Gift className="w-4 h-4" />
                    Refer &amp; Earn (Harare &amp; Africa Growth Program)
                  </p>
                  <h2 className="font-display text-xl font-bold mt-1">Invite Founders, Earn Pro Free</h2>
                </div>
                <span className="font-mono-num text-sm font-bold text-[#B7F36B]">
                  {referralSummary?.referralCode || profile?.referralCode || 'VUS-INVITE'}
                </span>
              </div>
              <p className="text-xs text-white/80 leading-relaxed">
                Share your invite link: Friend signs up → you get <strong>+100 XP</strong>. Friend lists a product on Vusani Marketplace → you get <strong>1 Week Vusani Pro Free</strong>!
              </p>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-white/10 p-3">
                  <p className="text-white/65">Friends Joined</p>
                  <p className="font-mono-num text-xl font-bold text-[#B7F36B]">{referralSummary?.friendsJoined ?? 0}</p>
                </div>
                <div className="rounded-xl bg-white/10 p-3">
                  <p className="text-white/65">Pro Weeks Earned</p>
                  <p className="font-mono-num text-xl font-bold text-[#B7F36B]">{referralSummary?.proWeeksEarned ?? profile?.referralProWeeksGranted ?? 0}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const code = referralSummary?.referralCode || profile?.referralCode || '';
                    const link = `${window.location.origin}/?ref=${encodeURIComponent(code)}`;
                    navigator.clipboard?.writeText(link);
                    notify(`Referral link copied (${code})!`, 'success');
                  }}
                  className="px-4 py-2 rounded-xl bg-[#B7F36B] text-[#092A1A] text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy Invite Link
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `Join me on Vusani Business Assistant! Plan your business, track finances offline, and learn 30 Forex lessons. Sign up with my referral code ${referralSummary?.referralCode || profile?.referralCode || ''}: ${typeof window !== 'undefined' ? window.location.origin : ''}/?ref=${referralSummary?.referralCode || profile?.referralCode || ''}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-xl bg-[#0F5F2F] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Share on WhatsApp
                </a>
              </div>
            </div>

            <div className="lg:col-span-6 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-3">
              <h2 className="font-display text-lg font-bold">XP Rewards That Mean Something</h2>
              <p className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65">
                Current balance: <strong className="font-mono-num text-[#0F5F2F] dark:text-[#B7F36B]">{profile?.xp ?? 0} XP</strong>
              </p>
              <div className="space-y-2.5 text-xs">
                {[
                  {
                    target: 500,
                    title: '500 XP = Verified Seller Badge',
                    desc: 'Automatically verifies your Marketplace listings and boosts buyer trust.',
                    unlocked: (profile?.xp ?? 0) >= 500,
                  },
                  {
                    target: 1000,
                    title: '1,000 XP = 1 Month Vusani Pro Free',
                    desc: 'Unlocks Business Plan PDFs, Unlimited Invoices, and Listing Boost ($3 value).',
                    unlocked: (profile?.xp ?? 0) >= 1000,
                  },
                  {
                    target: 1,
                    title: 'Top 10 Leaderboard = Featured on Vusani Instagram',
                    desc: 'Top 10 builders & traders receive a weekly Vusani Instagram spotlight.',
                    unlocked: safeLeaderboard.slice(0, 10).some((u) => u.id === profile?.id),
                  },
                ].map((tier) => (
                  <div
                    key={tier.title}
                    className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                      tier.unlocked
                        ? 'bg-[#0F5F2F]/10 dark:bg-[#B7F36B]/10 border-[#0F5F2F]'
                        : 'bg-[#F7F7F0] dark:bg-[#0D1310] border-black/5 dark:border-white/10'
                    }`}
                  >
                    <div>
                      <p className="font-bold">{tier.title}</p>
                      <p className="text-[#171C19]/65 dark:text-[#F7F7F0]/65 mt-0.5">{tier.desc}</p>
                    </div>
                    <span className={`px-2.5 py-1 rounded-lg font-bold shrink-0 ${tier.unlocked ? 'bg-[#0F5F2F] text-white' : 'bg-black/10 dark:bg-white/10'}`}>
                      {tier.unlocked ? 'UNLOCKED' : `${tier.target} XP`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
              <h2 className="font-display text-lg font-bold flex items-center gap-2">
                <Award className="w-5 h-5 text-[#0F5F2F] dark:text-[#B7F36B]" />
                Unlocked Achievements ({safeAchievements.length})
              </h2>
              <div className="mt-4 space-y-3 max-h-80 overflow-y-auto">
                {safeAchievements.length === 0 ? (
                  <p className="text-sm text-[#171C19]/60">Complete business milestones across Vusani to earn badges and XP.</p>
                ) : (
                  safeAchievements.map((a) => (
                    <div key={a.id} className="p-4 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-[#0F5F2F] dark:text-[#B7F36B]">{a.title}</p>
                        <p className="text-xs text-[#171C19]/75 dark:text-[#F7F7F0]/75 mt-0.5">{a.description}</p>
                      </div>
                      <span className="font-mono-num text-xs font-bold shrink-0">+{a.xpAwarded} XP</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="lg:col-span-6 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
              <h2 className="font-display text-lg font-bold">Top 10 Builder Leaderboard (Instagram Spotlight)</h2>
              <div className="mt-4 divide-y divide-black/10 dark:divide-white/10 text-sm">
                {safeLeaderboard.map((u, idx) => (
                  <div key={u.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="font-mono-num w-6 text-xs font-bold text-[#0F5F2F] dark:text-[#B7F36B]">#{idx + 1}</span>
                      <div>
                        <p className="font-semibold">
                          {u.displayName || 'Vusani Founder'}
                          {idx < 10 && (
                            <span className="ml-2 text-[10px] font-bold text-[#0F5F2F] dark:text-[#B7F36B]">
                              · IG Spotlight
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-[#171C19]/60 dark:text-[#F7F7F0]/60">{u.city}, {u.country} · {u.streakDays}d streak</p>
                      </div>
                    </div>
                    <span className="font-mono-num font-bold">{u.xp} XP</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADMIN PANEL */}
      {tab === 'admin' && profile?.role === 'admin' && adminData && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            {[
              { label: 'Users', val: (adminData?.users ?? []).length },
              { label: 'Businesses', val: (adminData?.businesses ?? []).length },
              { label: 'Listings', val: (adminData?.listings ?? []).length },
              { label: 'Payments', val: (adminData?.payments ?? []).length },
              { label: 'Open Reports', val: (adminData?.reports ?? []).filter((r: any) => r?.status === 'open').length },
            ].map((stat) => (
              <div key={stat.label} className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-4">
                <p className="text-xs text-[#171C19]/60 dark:text-[#F7F7F0]/60">{stat.label}</p>
                <p className="font-mono-num text-2xl font-bold mt-1">{stat.val}</p>
              </div>
            ))}
          </div>

          <div className="grid lg:grid-cols-12 gap-6">
            {/* Users Management */}
            <div className="lg:col-span-7 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
              <h3 className="font-display text-base font-bold">User & Role Administration</h3>
              <div className="mt-4 overflow-x-auto max-h-72">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-black/10 dark:border-white/10">
                    <tr>
                      <th className="py-2 pr-3">User</th>
                      <th className="py-2 pr-3">Tier</th>
                      <th className="py-2 pr-3">AI Used</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/5 dark:divide-white/5">
                    {(adminData?.users ?? []).map((u: any) => (
                      <tr key={u.id}>
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold">{u.email}</p>
                          <p className="text-[11px] text-[#171C19]/60">{u.role}</p>
                        </td>
                        <td className="py-2.5 pr-3">
                          <select
                            value={u.subscriptionTier}
                            onChange={(e) => handleAdminUpdateUser(u.id, { subscriptionTier: e.target.value })}
                            className="rounded border border-black/15 dark:border-white/15 bg-transparent px-2 py-1"
                          >
                            <option value="free">free</option>
                            <option value="professional">professional</option>
                            <option value="business">business</option>
                          </select>
                        </td>
                        <td className="py-2.5 pr-3 font-mono-num">{u.aiQueriesUsed}</td>
                        <td className="py-2.5 text-right">
                          <button
                            onClick={() => handleAdminUpdateUser(u.id, { isSuspended: !u.isSuspended })}
                            className="px-2 py-1 rounded border border-black/15 dark:border-white/15 text-[11px]"
                          >
                            {u.isSuspended ? 'Restore' : 'Suspend'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Pricing & AI Limits Configurator */}
            <form onSubmit={handleAdminSavePricing} className="lg:col-span-5 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-3">
              <h3 className="font-display text-base font-bold">Configure Subscriptions & AI Limits</h3>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label>
                  Professional Price ($)
                  <input
                    type="number"
                    step="0.01"
                    value={subPricing.proPrice}
                    onChange={(e) => setSubPricing({ ...subPricing, proPrice: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-1.5"
                  />
                </label>
                <label>
                  Business Price ($)
                  <input
                    type="number"
                    step="0.01"
                    value={subPricing.bizPrice}
                    onChange={(e) => setSubPricing({ ...subPricing, bizPrice: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-1.5"
                  />
                </label>
                <label>
                  Free AI Limit
                  <input
                    type="number"
                    value={subPricing.freeAiLimit}
                    onChange={(e) => setSubPricing({ ...subPricing, freeAiLimit: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-1.5"
                  />
                </label>
                <label>
                  Pro AI Limit
                  <input
                    type="number"
                    value={subPricing.proAiLimit}
                    onChange={(e) => setSubPricing({ ...subPricing, proAiLimit: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-1.5"
                  />
                </label>
                <label className="col-span-2">
                  Business AI Limit
                  <input
                    type="number"
                    value={subPricing.bizAiLimit}
                    onChange={(e) => setSubPricing({ ...subPricing, bizAiLimit: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-1.5"
                  />
                </label>
              </div>
              <button type="submit" className="w-full py-2.5 rounded-xl bg-[#0F5F2F] text-white text-xs font-semibold">
                Save Platform Configuration
              </button>
            </form>
          </div>

          {/* Marketplace Moderation & Course Publisher */}
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
              <h3 className="font-display text-base font-bold">Marketplace Moderation & Reports</h3>
              <div className="mt-3 space-y-2 max-h-60 overflow-y-auto text-xs">
                {(adminData?.listings ?? []).map((l: any) => (
                  <div key={l.id} className="p-3 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold">{l.title}</p>
                      <p className="text-[#171C19]/60">{l.businessName} · Status: {l.moderationStatus}</p>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => handleAdminModerateListing(l.id, 'approved')}
                        className="px-2 py-1 rounded bg-[#0F5F2F] text-white"
                      >
                        Approve
                      </button>
                      <button
                        onClick={() => handleAdminModerateListing(l.id, 'hidden')}
                        className="px-2 py-1 rounded border border-red-400 text-red-600"
                      >
                        Hide
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <form onSubmit={handleAdminAddCourse} className="lg:col-span-6 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-3">
              <h3 className="font-display text-base font-bold">Publish New Academy Course</h3>
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Course Title"
                  value={newCourse.title}
                  onChange={(e) => setNewCourse({ ...newCourse, title: e.target.value })}
                  className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder="Category"
                  value={newCourse.category}
                  onChange={(e) => setNewCourse({ ...newCourse, category: e.target.value })}
                  className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
                />
              </div>
              <textarea
                rows={2}
                required
                placeholder="Course curriculum overview..."
                value={newCourse.description}
                onChange={(e) => setNewCourse({ ...newCourse, description: e.target.value })}
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
              <button type="submit" className="px-5 py-2 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Publish Course
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
