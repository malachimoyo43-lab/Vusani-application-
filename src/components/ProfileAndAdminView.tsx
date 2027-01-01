import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Building2,
  CheckCircle2,
  Copy,
  Gift,
  LogOut,
  MessageCircle,
  Plus,
  ShieldCheck,
  Trash2,
  Trophy,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import {
  awardLocalXp,
  enqueueSync,
  getLocalLeaderboard,
  getLocalWorkspace,
  saveLocalWorkspace,
} from '../lib/offlineStore.ts';
import { recordVentureInMemory } from '../lib/assistantMemory.ts';
import {
  EmptyState,
  GhostButton,
  Input,
  PrimaryButton,
  Select,
  Textarea,
  ToolPanel,
} from './DesignSystem.tsx';
import {
  CategoryHeader,
  CategoryList,
  CategorySheet,
  type CategoryNavItem,
} from './CategoryNav.tsx';
import { NumberCountUp, ScrollReveal } from './MotionPrimitives.tsx';

type ProfileTab = 'profile' | 'businesses' | 'rewards' | 'admin';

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
  const { theme: c, isDark } = useTheme();
  const subtleBorder = 'var(--border)';

  const [tab, setTab] = useState<ProfileTab | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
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
  const [uploadLogs, setUploadLogs] = useState<any[]>([]);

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
        apiFetch<{ failed: any[] }>('/api/admin/upload-logs')
          .then((res) => setUploadLogs(Array.isArray(res?.failed) ? res.failed : []))
          .catch(() => setUploadLogs([]));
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

  const profileTabs: Array<CategoryNavItem<ProfileTab>> = [
    { id: 'profile', label: 'Account', subtitle: 'Profile, role & plan', icon: UserCheck, primary: true },
    { id: 'businesses', label: `Businesses (${safeBusinesses.length})`, subtitle: 'Manage your workspaces', icon: Building2, primary: true },
    { id: 'rewards', label: 'Rewards & XP', subtitle: 'Referrals, milestones & badges', icon: Trophy, primary: true },
    ...(profile?.role === 'admin' ? [{ id: 'admin' as const, label: 'Admin', subtitle: 'Users, moderation & settings', icon: ShieldCheck }] : []),
  ];
  const landingProfileTabs = profileTabs.filter((item) => item.primary).slice(0, 3);
  const activeProfileItem = tab ? profileTabs.find((item) => item.id === tab) : undefined;

  const tierLabel = profile?.subscriptionTier
    ? profile.subscriptionTier.charAt(0).toUpperCase() + profile.subscriptionTier.slice(1)
    : 'Free';

  return (
    <div className="space-y-4">
      <CategoryHeader
        subdivision="app"
        title={activeProfileItem ? activeProfileItem.label : 'Profile'}
        onOpenSwitcher={() => setSheetOpen(true)}
        switcherAriaLabel="Switch profile section"
        action={
          <GhostButton compact onClick={logout}>
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Sign Out</span>
          </GhostButton>
        }
      />

      {!tab && <CategoryList items={landingProfileTabs} onSelect={(id) => setTab(id)} />}

      <CategorySheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Profile"
        items={profileTabs}
        activeId={tab}
        onSelect={(id) => setTab(id)}
      />

      {/* PROFILE & SUBSCRIPTION */}
      {tab === 'profile' && (
        <ToolPanel panelKey="profile" className="grid lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7">
            <form onSubmit={handleSaveProfile} className="space-y-3">
              <h2 className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                Profile & Role
              </h2>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                    Display name
                  </label>
                  <Input
                    type="text"
                    value={profForm.displayName}
                    onChange={(e) => setProfForm({ ...profForm, displayName: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                    Active role
                  </label>
                  <Select
                    value={profForm.role}
                    disabled={profile?.role === 'admin'}
                    onChange={(e) => setProfForm({ ...profForm, role: e.target.value })}
                  >
                    <option value="buyer">Buyer</option>
                    <option value="seller">Seller</option>
                    <option value="entrepreneur">Entrepreneur (Buyer)</option>
                    <option value="business_owner">Business Owner (Seller)</option>
                    <option value="service_provider">Service Provider (Seller)</option>
                    {profile?.role === 'admin' && <option value="admin">Administrator</option>}
                  </Select>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                    City
                  </label>
                  <Input
                    type="text"
                    placeholder="City"
                    value={profForm.city}
                    onChange={(e) => setProfForm({ ...profForm, city: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                    Country
                  </label>
                  <Input
                    type="text"
                    placeholder="Country"
                    value={profForm.country}
                    onChange={(e) => setProfForm({ ...profForm, country: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                  Bio or business focus
                </label>
                <Textarea
                  rows={3}
                  placeholder="Short bio or business focus..."
                  value={profForm.bio}
                  onChange={(e) => setProfForm({ ...profForm, bio: e.target.value })}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-[12px]" style={{ color: profile?.isGuest ? '#B45309' : c.primary }}>
                  {profile?.isGuest
                    ? 'Guest session — upgrade below to sync across devices.'
                    : `${profile?.email} · Account active`}
                </p>
                <PrimaryButton type="submit">Save Profile</PrimaryButton>
              </div>
            </form>
          </div>

          <div className="lg:col-span-5 space-y-8">
            {profile?.isGuest && (
              <div>
                <form onSubmit={handleUpgradeGuest} className="space-y-3">
                  <p className="text-[12px] font-medium" style={{ color: c.primary }}>
                    Preserve your work (+50 XP)
                  </p>
                  <h3 className="text-[16px] font-semibold" style={{ color: c.text }}>
                    Save Guest Workspace
                  </h3>
                  <div>
                    <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                      Full name
                    </label>
                    <Input
                      type="text"
                      required
                      placeholder="Full name"
                      value={upgradeForm.displayName}
                      onChange={(e) => setUpgradeForm({ ...upgradeForm, displayName: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                      Email address
                    </label>
                    <Input
                      type="email"
                      required
                      placeholder="Email address"
                      value={upgradeForm.email}
                      onChange={(e) => setUpgradeForm({ ...upgradeForm, email: e.target.value })}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                        Password
                      </label>
                      <Input
                        type="password"
                        required
                        minLength={6}
                        placeholder="Password (6+)"
                        value={upgradeForm.password}
                        onChange={(e) => setUpgradeForm({ ...upgradeForm, password: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                        Account role
                      </label>
                      <Select
                        aria-label="Account role"
                        value={upgradeForm.role}
                        onChange={(e) => setUpgradeForm({ ...upgradeForm, role: e.target.value })}
                      >
                        <option value="buyer">Buyer</option>
                        <option value="seller">Seller</option>
                      </Select>
                    </div>
                  </div>
                  <PrimaryButton type="submit" fullWidth disabled={upgradeBusy}>
                    {upgradeBusy ? 'Saving...' : 'Create Account'}
                  </PrimaryButton>
                </form>
              </div>
            )}

            <div className="space-y-3">
              <div>
                <p className="text-[12px] font-medium" style={{ color: c.primary }}>
                  Subscription & AI allowance
                </p>
                <h3 className="text-[20px] font-bold mt-0.5" style={{ color: c.text }}>
                  {tierLabel} Plan
                </h3>
              </div>
              <p className="text-[14px] font-mono-num" style={{ color: c.text }}>
                AI Credits: {profile?.aiQueriesUsed ?? 0} / {currentLimit.toLocaleString()} (
                {Math.max(0, currentLimit - (profile?.aiQueriesUsed ?? 0)).toLocaleString()} left)
              </p>
              <div
                className="h-2.5 rounded-full overflow-hidden"
                style={{ backgroundColor: 'var(--border)' }}
              >
                <div
                  style={{
                    width: `${Math.min(100, Math.round(((profile?.aiQueriesUsed ?? 0) / Math.max(1, currentLimit)) * 100))}%`,
                    backgroundColor: c.primary,
                  }}
                  className="h-full rounded-full transition-all duration-200 ease-out"
                />
              </div>
              <p className="text-[12px] leading-relaxed" style={{ color: c.grey }}>
                Upgrade to Pro ($3/mo — Business Plan PDF, Unlimited Invoices, Boost Listing) or Business ($15/mo), or unlock 1 Month Pro at 1,000 XP.
              </p>
              <PrimaryButton fullWidth onClick={onOpenPayments}>
                Manage Billing
              </PrimaryButton>
            </div>
          </div>
        </ToolPanel>
      )}

      {/* MULTI-BUSINESS MANAGER */}
      {tab === 'businesses' && (
        <ToolPanel panelKey="businesses" className="grid lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 h-fit">
            <form onSubmit={handleCreateBusiness} className="space-y-3">
              <h2 className="text-[12px] font-semibold uppercase tracking-[0.06em] flex items-center gap-2" style={{ color: c.grey }}>
                <Plus className="w-4 h-4" style={{ color: c.primary }} />
                Add Business Workspace
              </h2>
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                  Business name
                </label>
                <Input
                  type="text"
                  required
                  placeholder="Business name"
                  value={bizForm.name}
                  onChange={(e) => setBizForm({ ...bizForm, name: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                    Industry
                  </label>
                  <Input
                    type="text"
                    required
                    placeholder="Industry"
                    value={bizForm.industry}
                    onChange={(e) => setBizForm({ ...bizForm, industry: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                    Currency
                  </label>
                  <Select
                    value={bizForm.currency}
                    onChange={(e) => setBizForm({ ...bizForm, currency: e.target.value })}
                  >
                    <option value="USD">USD</option>
                    <option value="ZiG">ZiG</option>
                    <option value="ZAR">ZAR</option>
                    <option value="GBP">GBP</option>
                    <option value="EUR">EUR</option>
                  </Select>
                </div>
              </div>
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                  Location
                </label>
                <Input
                  type="text"
                  placeholder="Location (e.g. Harare, Zimbabwe)"
                  value={bizForm.location}
                  onChange={(e) => setBizForm({ ...bizForm, location: e.target.value })}
                />
              </div>
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                  Description
                </label>
                <Textarea
                  rows={2}
                  placeholder="Core product or service description..."
                  value={bizForm.description}
                  onChange={(e) => setBizForm({ ...bizForm, description: e.target.value })}
                />
              </div>
              <PrimaryButton type="submit" fullWidth>
                Create Business Profile
              </PrimaryButton>
            </form>
          </div>

          <div className="lg:col-span-7 space-y-4">
            {safeBusinesses.length === 0 ? (
              <EmptyState
                icon={Building2}
                title="No businesses added yet"
                description="Create your first venture on the left to organize plans and invoices."
              />
            ) : (
              safeBusinesses.map((b) => {
                const isActive = activeBusiness?.id === b.id;
                return (
                  <div
                    key={b.id}
                    className="py-2 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-[16px] font-semibold" style={{ color: c.text }}>
                        {b.name}
                      </p>
                      <p className="text-[12px]" style={{ color: c.grey }}>
                        {b.industry} · {b.location} · {b.currency} · {b.stage}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <GhostButton
                        compact
                        onClick={() => setActiveBusinessId(b.id)}
                        style={
                          isActive
                            ? { backgroundColor: `${c.primary}1A`, borderColor: `${c.primary}55`, color: c.primary }
                            : undefined
                        }
                      >
                        {isActive ? 'Active' : 'Switch'}
                      </GhostButton>
                      <button
                        type="button"
                        onClick={() => handleDeleteBusiness(b.id)}
                        aria-label="Delete business"
                        className="p-2 rounded-xl text-red-600/80 hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </ToolPanel>
      )}

      {/* GAMIFICATION, XP REWARDS, REFER & EARN & LEADERBOARD */}
      {tab === 'rewards' && (
        <ToolPanel panelKey="rewards" className="space-y-8">
          <div className="grid lg:grid-cols-12 gap-8">
            <div className="lg:col-span-6 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p
                    className="text-[12px] font-medium inline-flex items-center gap-1.5"
                    style={{ color: c.primary }}
                  >
                    <Gift className="w-3.5 h-3.5" />
                    Refer & Earn
                  </p>
                  <h2 className="text-[18px] font-semibold mt-0.5" style={{ color: c.text }}>
                    Invite Founders
                  </h2>
                </div>
                <span className="font-mono-num text-[13px] font-semibold" style={{ color: c.primary }}>
                  {referralSummary?.referralCode || profile?.referralCode || 'VUS-INVITE'}
                </span>
              </div>
              <p className="text-[14px] leading-relaxed" style={{ color: c.grey }}>
                Earn 100 XP when a friend joins, and one week of Pro when they list a product.
              </p>
              <div className="grid grid-cols-2 py-2 gap-4">
                <div>
                  <p className="text-[12px] font-medium" style={{ color: c.grey }}>
                    Friends joined
                  </p>
                  <p className="text-[22px] font-semibold tracking-[-0.02em]" style={{ color: c.primary }}>
                    <NumberCountUp value={referralSummary?.friendsJoined ?? 0} />
                  </p>
                </div>
                <div>
                  <p className="text-[12px] font-medium" style={{ color: c.grey }}>
                    Pro weeks earned
                  </p>
                  <p className="text-[22px] font-semibold tracking-[-0.02em]" style={{ color: c.primary }}>
                    <NumberCountUp value={referralSummary?.proWeeksEarned ?? profile?.referralProWeeksGranted ?? 0} />
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <PrimaryButton
                  onClick={() => {
                    const code = referralSummary?.referralCode || profile?.referralCode || '';
                    const link = `${window.location.origin}/?ref=${encodeURIComponent(code)}`;
                    navigator.clipboard?.writeText(link);
                    notify(`Referral link copied (${code}).`, 'success');
                  }}
                >
                  <Copy className="w-4 h-4" />
                  Copy Invite Link
                </PrimaryButton>
                <GhostButton
                  onClick={() => {
                    const code = referralSummary?.referralCode || profile?.referralCode || '';
                    const msg = `Join me on Vusani Business Assistant. Sign up with code ${code}: ${window.location.origin}/?ref=${encodeURIComponent(code)}`;
                    window.location.href = `https://wa.me/?text=${encodeURIComponent(msg)}`;
                  }}
                >
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp
                </GhostButton>
              </div>
            </div>

            <div className="lg:col-span-6 space-y-3">
              <div>
                <h2 className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                  XP Milestones
                </h2>
                <p className="text-[12px] mt-1" style={{ color: c.grey }}>
                  Current balance:{' '}
                  <strong className="font-mono-num" style={{ color: c.primary }}>
                    {profile?.xp ?? 0} XP
                  </strong>
                </p>
              </div>
              <div className="space-y-3 text-[13px]">
                {[
                  {
                    target: 500,
                    title: '500 XP = Verified Seller Badge',
                    desc: 'Adds verification badge to your Marketplace listings.',
                    unlocked: (profile?.xp ?? 0) >= 500,
                  },
                  {
                    target: 1000,
                    title: '1,000 XP = 1 Month Pro Free',
                    desc: 'Unlocks Business Plan PDFs, unlimited invoices, and listing boost.',
                    unlocked: (profile?.xp ?? 0) >= 1000,
                  },
                  {
                    target: 1,
                    title: 'Top 10 Leaderboard Feature',
                    desc: 'Weekly spotlight for top builders and traders.',
                    unlocked: safeLeaderboard.slice(0, 10).some((u) => u.id === profile?.id),
                  },
                ].map((tier) => (
                  <div
                    key={tier.title}
                    className="py-1.5 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-semibold" style={{ color: c.text }}>
                        {tier.title}
                      </p>
                      <p className="text-[12px] mt-0.5" style={{ color: c.grey }}>
                        {tier.desc}
                      </p>
                    </div>
                    <span
                      className="text-[12px] font-semibold shrink-0"
                      style={{
                        color: tier.unlocked ? c.primary : c.grey,
                      }}
                    >
                      {tier.unlocked ? 'Unlocked' : `${tier.target} XP`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-8">
            <div className="lg:col-span-6 space-y-3">
              <h2 className="text-[12px] font-semibold uppercase tracking-[0.06em] flex items-center gap-2" style={{ color: c.grey }}>
                <Award className="w-4 h-4" style={{ color: c.primary }} />
                Achievements ({safeAchievements.length})
              </h2>
              <div className="space-y-3 max-h-80 overflow-y-auto">
                {safeAchievements.length === 0 ? (
                  <p className="text-[14px]" style={{ color: c.grey }}>
                    Complete business milestones to earn badges and XP.
                  </p>
                ) : (
                  safeAchievements.map((a) => (
                    <div
                      key={a.id}
                      className="py-1.5 flex items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-[14px] font-semibold" style={{ color: c.primary }}>
                          {a.title}
                        </p>
                        <p className="text-[12px] mt-0.5" style={{ color: c.grey }}>
                          {a.description}
                        </p>
                      </div>
                      <span className="font-mono-num text-[12px] font-semibold shrink-0">
                        +{a.xpAwarded} XP
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="lg:col-span-6 space-y-3">
              <h2 className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                Top 10 Leaderboard
              </h2>
              <div className="space-y-2.5">
                {safeLeaderboard.map((u, idx) => (
                  <div
                    key={u.id}
                    className="py-1.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono-num w-6 text-[12px] font-bold" style={{ color: c.primary }}>
                        #{idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold truncate" style={{ color: c.text }}>
                          {u.displayName || 'Vusani Founder'}
                        </p>
                        <p className="text-[12px]" style={{ color: c.grey }}>
                          {u.city}, {u.country} · {u.streakDays}d streak
                        </p>
                      </div>
                    </div>
                    <span className="font-mono-num text-[13px] font-bold shrink-0">{u.xp} XP</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </ToolPanel>
      )}

      {/* ADMIN PANEL */}
      {tab === 'admin' && profile?.role === 'admin' && adminData && (
        <ToolPanel panelKey="admin" className="space-y-8">
          <ScrollReveal>
            <div className="grid grid-cols-2 sm:grid-cols-5 py-1 gap-4">
              {[
                { label: 'Users', val: (adminData?.users ?? []).length },
                { label: 'Businesses', val: (adminData?.businesses ?? []).length },
                { label: 'Listings', val: (adminData?.listings ?? []).length },
                { label: 'Payments', val: (adminData?.payments ?? []).length },
                { label: 'Open Reports', val: (adminData?.reports ?? []).filter((r: any) => r?.status === 'open').length },
              ].map((stat) => (
                <div key={stat.label} className="py-1">
                  <p className="text-[12px] font-medium" style={{ color: c.grey }}>
                    {stat.label}
                  </p>
                  <p className="text-[22px] font-semibold tracking-[-0.02em] mt-0.5" style={{ color: c.text }}>
                    <NumberCountUp value={stat.val} />
                  </p>
                </div>
              ))}
            </div>
          </ScrollReveal>

          <div className="space-y-2.5">
            <h3 className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Failed Video Uploads (Last 50) · {uploadLogs.length}
            </h3>
            {uploadLogs.length === 0 ? (
              <p className="text-[13px]" style={{ color: c.grey }}>
                No failed video uploads logged yet.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-64">
                <table className="w-full text-left text-[11px] font-mono-num">
                  <thead className="border-b" style={{ borderColor: subtleBorder }}>
                    <tr>
                      <th className="py-1.5 pr-2">Time</th>
                      <th className="py-1.5 pr-2">User</th>
                      <th className="py-1.5 pr-2">Size/Type</th>
                      <th className="py-1.5 pr-2">Status</th>
                      <th className="py-1.5">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: subtleBorder }}>
                    {uploadLogs.slice(0, 50).map((lg: any, idx: number) => (
                      <tr key={lg.id || idx}>
                        <td className="py-1.5 pr-2 whitespace-nowrap">
                          {lg.ts ? new Date(lg.ts).toLocaleString() : '-'}
                        </td>
                        <td className="py-1.5 pr-2 whitespace-nowrap">
                          {lg.isGuest ? 'Guest' : lg.userId ?? '-'}
                        </td>
                        <td className="py-1.5 pr-2 whitespace-nowrap">
                          {lg.fileSize ? `${(lg.fileSize / (1024 * 1024)).toFixed(1)}MB` : '-'} · {lg.mimeType || '-'}
                        </td>
                        <td className="py-1.5 pr-2 font-bold text-red-600">
                          {lg.httpStatus ?? '-'}
                        </td>
                        <td className="py-1.5 max-w-[260px] truncate">
                          {lg.reason || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="grid lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 space-y-3">
              <h3 className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                User & Role Administration
              </h3>
              <div className="overflow-x-auto max-h-72">
                <table className="w-full text-left text-[12px]">
                  <thead className="border-b" style={{ borderColor: subtleBorder }}>
                    <tr>
                      <th className="py-2 pr-3">User</th>
                      <th className="py-2 pr-3">Tier</th>
                      <th className="py-2 pr-3">AI Used</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: subtleBorder }}>
                    {(adminData?.users ?? []).map((u: any) => (
                      <tr key={u.id}>
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold">{u.email}</p>
                          <p style={{ color: c.grey }}>{u.role}</p>
                        </td>
                        <td className="py-2.5 pr-3">
                          <select
                            value={u.subscriptionTier}
                            onChange={(e) => handleAdminUpdateUser(u.id, { subscriptionTier: e.target.value })}
                            className="rounded-lg px-2 py-1"
                            style={{ backgroundColor: 'var(--vusani-stone)' }}
                          >
                            <option value="free">free</option>
                            <option value="professional">professional</option>
                            <option value="business">business</option>
                          </select>
                        </td>
                        <td className="py-2.5 pr-3 font-mono-num">{u.aiQueriesUsed}</td>
                        <td className="py-2.5 text-right">
                          <GhostButton
                            compact
                            onClick={() => handleAdminUpdateUser(u.id, { isSuspended: !u.isSuspended })}
                          >
                            {u.isSuspended ? 'Restore' : 'Suspend'}
                          </GhostButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-5">
              <form onSubmit={handleAdminSavePricing} className="space-y-3">
                <h3 className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                  Subscriptions & AI Limits
                </h3>
                <div className="grid grid-cols-2 gap-3 text-[12px]">
                  <label>
                    <span className="block mb-1" style={{ color: c.grey }}>Pro price ($)</span>
                    <Input
                      type="number"
                      step="0.01"
                      value={subPricing.proPrice}
                      onChange={(e) => setSubPricing({ ...subPricing, proPrice: Number(e.target.value) })}
                    />
                  </label>
                  <label>
                    <span className="block mb-1" style={{ color: c.grey }}>Business price ($)</span>
                    <Input
                      type="number"
                      step="0.01"
                      value={subPricing.bizPrice}
                      onChange={(e) => setSubPricing({ ...subPricing, bizPrice: Number(e.target.value) })}
                    />
                  </label>
                  <label>
                    <span className="block mb-1" style={{ color: c.grey }}>Free AI limit</span>
                    <Input
                      type="number"
                      value={subPricing.freeAiLimit}
                      onChange={(e) => setSubPricing({ ...subPricing, freeAiLimit: Number(e.target.value) })}
                    />
                  </label>
                  <label>
                    <span className="block mb-1" style={{ color: c.grey }}>Pro AI limit</span>
                    <Input
                      type="number"
                      value={subPricing.proAiLimit}
                      onChange={(e) => setSubPricing({ ...subPricing, proAiLimit: Number(e.target.value) })}
                    />
                  </label>
                  <label className="col-span-2">
                    <span className="block mb-1" style={{ color: c.grey }}>Business AI limit</span>
                    <Input
                      type="number"
                      value={subPricing.bizAiLimit}
                      onChange={(e) => setSubPricing({ ...subPricing, bizAiLimit: Number(e.target.value) })}
                    />
                  </label>
                </div>
                <PrimaryButton type="submit" fullWidth>
                  Save Configuration
                </PrimaryButton>
              </form>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-8">
            <div className="lg:col-span-6 space-y-3">
              <h3 className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                Marketplace Moderation
              </h3>
              <div className="space-y-3 max-h-60 overflow-y-auto text-[12px]">
                {(adminData?.listings ?? []).map((l: any) => (
                  <div
                    key={l.id}
                    className="py-1.5 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-[14px] font-semibold">{l.title}</p>
                      <p style={{ color: c.grey }}>
                        {l.businessName} · Status: {l.moderationStatus}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <GhostButton compact onClick={() => handleAdminModerateListing(l.id, 'approved')}>
                        Approve
                      </GhostButton>
                      <GhostButton
                        compact
                        onClick={() => handleAdminModerateListing(l.id, 'hidden')}
                        style={{ color: '#B91C1C', borderColor: '#FCA5A5' }}
                      >
                        Hide
                      </GhostButton>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-6">
              <form onSubmit={handleAdminAddCourse} className="space-y-3">
                <h3 className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                  Publish Academy Course
                </h3>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                      Course title
                    </label>
                    <Input
                      type="text"
                      required
                      placeholder="Course title"
                      value={newCourse.title}
                      onChange={(e) => setNewCourse({ ...newCourse, title: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                      Category
                    </label>
                    <Input
                      type="text"
                      required
                      placeholder="Category"
                      value={newCourse.category}
                      onChange={(e) => setNewCourse({ ...newCourse, category: e.target.value })}
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                    Overview
                  </label>
                  <Textarea
                    rows={2}
                    required
                    placeholder="Course curriculum overview..."
                    value={newCourse.description}
                    onChange={(e) => setNewCourse({ ...newCourse, description: e.target.value })}
                  />
                </div>
                <PrimaryButton type="submit">
                  <CheckCircle2 className="w-4 h-4" />
                  Publish Course
                </PrimaryButton>
              </form>
            </div>
          </div>
        </ToolPanel>
      )}
    </div>
  );
};
