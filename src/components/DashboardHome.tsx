import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, Plus, Search as SearchIcon, ShoppingBag, Video } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { runDevAppTest } from '../lib/devDebug.ts';
import {
  APP_FEATURES,
  AppFeatureId,
  DEFAULT_BOTTOM_TAB_FEATURES,
  getPickedFeatures,
  subscribeSettings,
} from '../lib/settings.ts';
import { AppIcon } from './AppIcon.tsx';
import { BouncingAIBall } from './BouncingAIBall.tsx';
import { AvatarLayout, LogoLayout } from './CleanHomeLayout.tsx';
import { FEATURE_3D_IMAGES } from './feature3DAssets.ts';
import { ReelCardData, ReelItem } from './ReelItem.tsx';
import { SEED_TUTORIALS } from '../data/tutorialsSeed.ts';
import { getProgressPercent, getTutorialProgressMap } from '../lib/tutorialProgress.ts';

type FeatureFilterChip = 'all' | 'business' | 'earn' | 'community';

const FEATURE_CATEGORY: Record<AppFeatureId, Exclude<FeatureFilterChip, 'all'>> = {
  'ai-partner': 'business',
  'call-vusani': 'business',
  marketplace: 'earn',
  reels: 'community',
  tutorials: 'business',
  wallet: 'earn',
  planner: 'business',
  studios: 'business',
  finance: 'business',
  jobs: 'earn',
  mukando: 'community',
  markets: 'earn',
};

const CHIPS: Array<{ id: FeatureFilterChip; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'business', label: 'Business' },
  { id: 'earn', label: 'Earn' },
  { id: 'community', label: 'Community' },
];

interface RealTutorialRow {
  id: number;
  title: string;
  category?: string;
  summary?: string;
  duration?: string;
  level?: string;
  type?: 'free' | 'paid';
  priceUsd?: number;
  unlocked?: boolean;
}

interface RealListingRow {
  id: number;
  title: string;
  businessName?: string;
  city?: string;
  priceUsd: number;
  imageUrl?: string;
  category?: string;
}

interface DashboardHomeProps {
  onNavigate: (tab: string, subTool?: string) => void;
  onOpenQuickActions?: () => void;
}

function getTimeGreeting(date: Date): { small: string; title: string } {
  const h = date.getHours();
  if (h >= 5 && h < 12) {
    return { small: 'Good morning', title: 'What will you do today?' };
  }
  if (h >= 12 && h < 17) {
    return { small: 'Good afternoon', title: 'How is your day going?' };
  }
  if (h >= 17 && h < 22) {
    return { small: 'Good evening', title: 'How was your day?' };
  }
  return { small: 'Good night', title: 'Rest well.' };
}

export const DashboardHome: React.FC<DashboardHomeProps> = ({ onNavigate }) => {
  const { profile, notify } = useAuth();
  const { theme: c } = useTheme();
  const navigate = useNavigate();

  const [now, setNow] = useState<Date>(() => new Date());
  const [pickedFeatures, setPickedFeatures] = useState<AppFeatureId[]>(() => getPickedFeatures());
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<FeatureFilterChip>('all');

  // Real database state only — no fake/mock arrays
  const [tutorials, setTutorials] = useState<RealTutorialRow[]>([]);
  const [loadingTutorials, setLoadingTutorials] = useState(true);

  const [reels, setReels] = useState<ReelCardData[]>([]);
  const [purchasedVideoIds, setPurchasedVideoIds] = useState<number[]>([]);
  const [loadingReels, setLoadingReels] = useState(true);
  const [previewReelId, setPreviewReelId] = useState<number | null>(null);

  const [listings, setListings] = useState<RealListingRow[]>([]);
  const [loadingListings, setLoadingListings] = useState(true);

  // Real-time greeting updated every minute
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    return subscribeSettings(() => {
      setPickedFeatures(getPickedFeatures());
    });
  }, []);

  const loadRealHomeData = useCallback(async () => {
    setLoadingTutorials(true);
    setLoadingReels(true);
    setLoadingListings(true);

    const tutPromise = apiFetch<{ tutorials?: RealTutorialRow[] }>('/api/tutorials')
      .then((res) => {
        setTutorials(Array.isArray(res?.tutorials) ? res.tutorials.slice(0, 4) : []);
      })
      .catch((err) => {
        if (!isBackendUnavailableError(err)) setTutorials([]);
      })
      .finally(() => setLoadingTutorials(false));

    const reelPromise = apiFetch<{ videos?: ReelCardData[]; purchasedVideoIds?: number[] }>('/api/videos')
      .then((res) => {
        setReels(Array.isArray(res?.videos) ? res.videos.slice(0, 4) : []);
        setPurchasedVideoIds(Array.isArray(res?.purchasedVideoIds) ? res.purchasedVideoIds : []);
      })
      .catch((err) => {
        if (!isBackendUnavailableError(err)) setReels([]);
      })
      .finally(() => setLoadingReels(false));

    const mktPromise = apiFetch<{ listings?: RealListingRow[] }>('/api/marketplace')
      .then((res) => {
        setListings(Array.isArray(res?.listings) ? res.listings.slice(0, 4) : []);
      })
      .catch((err) => {
        if (!isBackendUnavailableError(err)) setListings([]);
      })
      .finally(() => setLoadingListings(false));

    await Promise.all([tutPromise, reelPromise, mktPromise]);
  }, []);

  useEffect(() => {
    loadRealHomeData();
  }, [loadRealHomeData]);

  const greeting = useMemo(() => getTimeGreeting(now), [now]);
  const founderName = profile?.displayName || profile?.email?.split('@')[0] || 'V';
  const currentUserId = Number(profile?.id ?? (profile as any)?.userId ?? 0);

  // Include user's picked features plus default starter tools when user picked <= 1 app
  const availableFeatureIds = useMemo(() => {
    const set = new Set<AppFeatureId>(pickedFeatures);
    if (pickedFeatures.length <= 1) {
      DEFAULT_BOTTOM_TAB_FEATURES.forEach((id) => set.add(id));
    }
    return set;
  }, [pickedFeatures]);

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Ignore dev slash commands in live filtering
    const filterQ = import.meta.env.DEV && (q === '/debug' || q === '/clear') ? '' : q;
    return APP_FEATURES.filter((f) => availableFeatureIds.has(f.id))
      .filter((f) => (chip === 'all' ? true : FEATURE_CATEGORY[f.id] === chip))
      .filter((f) => {
        if (!filterQ) return true;
        return (
          f.title.toLowerCase().includes(filterQ) ||
          f.subtitle.toLowerCase().includes(filterQ)
        );
      });
  }, [availableFeatureIds, chip, query]);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!import.meta.env.DEV || e.key !== 'Enter') return;
    const cmd = query.trim().toLowerCase();
    if (cmd === '/debug') {
      e.preventDefault();
      void runDevAppTest();
      setQuery('');
    } else if (cmd === '/clear') {
      e.preventDefault();
      console.clear();
      setQuery('');
    }
  };

  const handleTrackView = async (videoId: number) => {
    try {
      await apiFetch(`/api/videos/${videoId}/view`, { method: 'POST' });
    } catch {
      // non-blocking
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto px-1 sm:px-3 pt-1 sm:pt-3 pb-8 space-y-8 min-w-0">
      {/* 1. V logo + Avatar */}
      <div className="flex items-center justify-between gap-3">
        <LogoLayout>
          <AppIcon size={32} />
        </LogoLayout>
        <AvatarLayout label="Open profile" onPress={() => navigate('/profile')}>
          <span className="text-base font-semibold" style={{ color: c.text }}>
            {founderName.slice(0, 1).toUpperCase()}
          </span>
        </AvatarLayout>
      </div>

      {/* 2. Real-time Greeting + 3. Bouncing 3D Green AI Ball (zero white box/card) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pt-2">
        <div className="min-w-0 flex-1">
          <p className="text-base sm:text-[19px] leading-snug font-medium" style={{ color: c.grey }}>
            {greeting.small}
          </p>
          <h1
            className="mt-1 font-display text-[36px] leading-[40px] sm:text-[48px] sm:leading-[52px] font-bold tracking-[-0.03em] break-words"
            style={{ color: c.text }}
          >
            {greeting.title}
          </h1>
        </div>

        <div className="self-center sm:self-end shrink-0">
          <BouncingAIBall
            size={112}
            label="Tap to open AI Partner"
            onPress={() => {
              triggerHaptic('light');
              navigate('/ai');
            }}
          />
        </div>
      </div>

      {/* 4. Search bar (above chips & grid — never at bottom under tab) */}
      <div
        className="flex items-center gap-2 rounded-full pl-4 pr-1.5 h-[50px] border"
        style={{ backgroundColor: c.card, borderColor: c.line }}
      >
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleSearchKeyDown}
          placeholder="Search tools..."
          aria-label="Search tools"
          style={{ color: c.text }}
          className="flex-1 min-w-0 bg-transparent text-[15px] outline-none placeholder:opacity-60"
        />
        <span
          aria-hidden="true"
          style={{ backgroundColor: c.primary, color: c.onPrimary }}
          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
        >
          <SearchIcon className="w-4 h-4" />
        </span>
      </div>

      {/* 5. Open AI Partner primary CTA (uses c.primary) */}
      <div>
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            navigate('/ai');
          }}
          style={{ backgroundColor: c.primary, color: c.onPrimary }}
          className="w-full sm:w-auto min-w-[220px] h-[54px] px-7 rounded-[27px] text-[16px] font-semibold inline-flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(0,0,0,0.12)] hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer"
        >
          <span>Open AI Partner</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* 6. Category Chips: All / Business / Earn / Community */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full py-0.5">
            {CHIPS.map((item) => {
              const active = chip === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setChip(item.id);
                  }}
                  aria-pressed={active}
                  style={
                    active
                      ? { backgroundColor: c.primary, color: c.onPrimary, borderColor: c.primary }
                      : { backgroundColor: c.card, color: c.text, borderColor: c.line }
                  }
                  className="min-h-[40px] px-4 rounded-full border text-[13px] font-semibold whitespace-nowrap shrink-0 transition-opacity hover:opacity-90 cursor-pointer"
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => navigate('/settings')}
            style={{ color: c.primary }}
            className="text-[13px] font-semibold whitespace-nowrap shrink-0 hover:underline cursor-pointer"
          >
            Edit tools
          </button>
        </div>

        {/* 7. Real filtered 2-column tool grid */}
        {filteredTools.length === 0 ? (
          <div
            className="rounded-3xl border px-5 py-8 text-center space-y-3"
            style={{ backgroundColor: c.card, borderColor: c.line }}
          >
            <p className="text-[15px] font-semibold" style={{ color: c.text }}>
              No tools found
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setChip('all');
              }}
              style={{ color: c.primary }}
              className="text-[13px] font-semibold hover:underline cursor-pointer"
            >
              Clear search and filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
            {filteredTools.map((feature) => (
              <button
                key={feature.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  if (feature.subTool) onNavigate('tools', feature.subTool);
                  else navigate(feature.path);
                }}
                style={{ backgroundColor: c.card, borderColor: c.line }}
                className="group w-full rounded-[22px] border p-3.5 sm:p-4 text-left flex flex-col justify-between gap-3 transition-transform active:scale-[0.97] hover:opacity-95 cursor-pointer min-w-0"
              >
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-white flex items-center justify-center overflow-hidden p-1 shadow-sm">
                  <img
                    src={FEATURE_3D_IMAGES[feature.id]}
                    alt={feature.title}
                    className="w-full h-full object-contain select-none"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-[14px] sm:text-[15px] font-semibold truncate" style={{ color: c.text }}>
                    {feature.title}
                  </p>
                  <p className="text-[12px] truncate mt-0.5" style={{ color: c.grey }}>
                    {feature.subtitle}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* 8A. Tutorials — Horizontal cards with thumbnail, duration, Free/Paid badge, progress bar, +XP */}
      <section className="space-y-3.5 pt-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[20px] leading-[26px] font-bold" style={{ color: c.text }}>
            Tutorials
          </h2>
          <button
            type="button"
            onClick={() => navigate('/tutorials')}
            style={{ color: c.primary }}
            className="text-[13px] font-semibold hover:underline cursor-pointer"
          >
            View All
          </button>
        </div>

        <div
          className="flex gap-3 overflow-x-auto pb-1.5 no-scrollbar -mx-1 px-1"
          style={{ maskImage: 'linear-gradient(to right, black 92%, transparent 100%)', WebkitMaskImage: 'linear-gradient(to right, black 92%, transparent 100%)' }}
        >
          {SEED_TUTORIALS.slice(0, 8).map((tut) => {
            const pMap = getTutorialProgressMap();
            const pct = getProgressPercent(tut, pMap[tut.id]);
            const isPaid = tut.type === 'paid' && tut.priceUsd > 0;
            return (
              <button
                key={tut.id}
                type="button"
                onClick={() => navigate(`/tutorials?id=${encodeURIComponent(tut.id)}`)}
                style={{
                  backgroundColor: c.card,
                  borderWidth: 1,
                  borderStyle: 'solid',
                  borderColor: c.line,
                }}
                className="w-[218px] shrink-0 rounded-[18px] overflow-hidden text-left hover:opacity-95 transition-opacity cursor-pointer"
              >
                {/* Clean themed thumbnail */}
                <div
                  className="h-[88px] relative p-3 flex flex-col justify-between"
                  style={{ backgroundColor: tut.accentHex }}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className="px-2 py-0.5 rounded-full text-[10px] font-bold"
                      style={{
                        backgroundColor: isPaid ? '#A8C61A' : 'rgba(255,255,255,0.2)',
                        color: isPaid ? '#0A3D2C' : '#FFFFFF',
                      }}
                    >
                      {isPaid ? `Exclusive · $${tut.priceUsd.toFixed(0)}` : 'Free'}
                    </span>
                    <span className="text-[10px] font-bold text-[#A8C61A] font-mono-num">
                      +{tut.xpReward} XP
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-white/90">
                    <span className="text-[11px] font-semibold">{tut.category}</span>
                    <span className="text-[11px] font-mono-num">{tut.duration}</span>
                  </div>
                </div>

                {/* Title + progress bar */}
                <div className="p-3 space-y-2">
                  <p className="text-[14px] font-semibold leading-snug line-clamp-2 min-h-[38px]" style={{ color: c.text }}>
                    {tut.title}
                  </p>
                  <div className="space-y-1">
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: `${c.primary}1F` }}>
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, backgroundColor: c.primary }}
                      />
                    </div>
                    <p className="text-[11px] font-medium" style={{ color: pct === 100 ? c.primary : c.grey }}>
                      {pct === 100 ? 'Done ✓' : pct > 0 ? `In progress ${pct}%` : 'Not started'}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 8B. Trending reels — real DB rows only, clean ReelItem */}
      <section className="space-y-3.5 pt-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[20px] leading-[26px] font-bold" style={{ color: c.text }}>
            Trending reels
          </h2>
          <button
            type="button"
            onClick={() => navigate('/reels')}
            style={{ color: c.primary }}
            className="text-[13px] font-semibold hover:underline cursor-pointer"
          >
            View all
          </button>
        </div>

        {loadingReels ? (
          <div className="grid sm:grid-cols-2 gap-5">
            {[0, 1].map((i) => (
              <div
                key={i}
                className="aspect-[4/5] rounded-[20px] animate-pulse border"
                style={{ backgroundColor: c.card, borderColor: c.line }}
              />
            ))}
          </div>
        ) : reels.length === 0 ? (
          <div
            className="rounded-3xl border px-5 py-6 flex flex-wrap items-center justify-between gap-3"
            style={{ backgroundColor: c.card, borderColor: c.line }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <Video className="w-5 h-5 shrink-0" style={{ color: c.primary }} />
              <p className="text-[14px]" style={{ color: c.grey }}>
                No reels uploaded yet.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/reels')}
              style={{ backgroundColor: c.primary, color: c.onPrimary }}
              className="h-[40px] px-4 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Upload reel
            </button>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-x-5 gap-y-2">
            {reels.map((reel) => {
              const isMine = currentUserId > 0 && reel.sellerUserId === currentUserId;
              const isOwned =
                !reel.forSale ||
                Number(reel.priceUsd || 0) <= 0 ||
                isMine ||
                purchasedVideoIds.includes(reel.id);
              return (
                <ReelItem
                  key={reel.id}
                  reel={reel}
                  isMine={isMine}
                  isOwned={isOwned}
                  previewOpen={previewReelId === reel.id}
                  onUnlock={() => navigate('/reels')}
                  onPlayPreview={() => {
                    setPreviewReelId((prev) => (prev === reel.id ? null : reel.id));
                    void handleTrackView(reel.id);
                  }}
                  onTrackView={() => void handleTrackView(reel.id)}
                  onRequireLoginNotify={(msg) => notify(msg, 'info')}
                />
              );
            })}
          </div>
        )}
      </section>

      {/* 8C. Market near you — real DB rows only */}
      <section className="space-y-3.5 pt-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[20px] leading-[26px] font-bold" style={{ color: c.text }}>
            {profile?.role === 'seller' ||
            profile?.role === 'business_owner' ||
            profile?.role === 'service_provider'
              ? 'Seller Dashboard'
              : 'Market near you'}
          </h2>
          <button
            type="button"
            onClick={() => navigate('/market')}
            style={{ color: c.primary }}
            className="text-[13px] font-semibold hover:underline cursor-pointer"
          >
            View all
          </button>
        </div>

        {loadingListings ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[0, 1].map((i) => (
              <div
                key={i}
                className="h-32 rounded-2xl animate-pulse border"
                style={{ backgroundColor: c.card, borderColor: c.line }}
              />
            ))}
          </div>
        ) : listings.length === 0 ? (
          <div
            className="rounded-3xl border px-5 py-6 flex flex-wrap items-center justify-between gap-3"
            style={{ backgroundColor: c.card, borderColor: c.line }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <ShoppingBag className="w-5 h-5 shrink-0" style={{ color: c.primary }} />
              <p className="text-[14px]" style={{ color: c.grey }}>
                No market listings yet.
              </p>
            </div>
            {profile?.role === 'seller' ||
            profile?.role === 'business_owner' ||
            profile?.role === 'service_provider' ? (
              <button
                type="button"
                onClick={() => onNavigate('marketplace', 'listings')}
                style={{ backgroundColor: c.primary, color: c.onPrimary }}
                className="h-[40px] px-4 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add product
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/market')}
                style={{ backgroundColor: c.primary, color: c.onPrimary }}
                className="h-[40px] px-4 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                Browse Market
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {listings.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate('marketplace', 'listings')}
                style={{ backgroundColor: c.card, borderColor: c.line }}
                className="rounded-2xl border p-3 text-left flex flex-col justify-between gap-2.5 hover:opacity-90 transition-opacity cursor-pointer min-w-0"
              >
                <div className="w-full aspect-[4/3] rounded-xl overflow-hidden bg-black/5 flex items-center justify-center">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ShoppingBag className="w-6 h-6" style={{ color: c.grey }} />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold truncate" style={{ color: c.text }}>
                    {item.title}
                  </p>
                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <span className="text-[12px] truncate" style={{ color: c.grey }}>
                      {item.city || item.businessName || 'Zimbabwe'}
                    </span>
                    <span
                      className="text-[13px] font-semibold tabular-nums shrink-0"
                      style={{ color: c.primary }}
                    >
                      ${Number(item.priceUsd || 0).toFixed(0)}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default DashboardHome;
