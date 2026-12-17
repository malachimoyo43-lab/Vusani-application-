import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Heart,
  Lock,
  Play,
  RefreshCw,
  ShoppingBag,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { API_BASE, apiCall, apiFetch, buildAuthHeaders, isBackendUnavailableError } from '../lib/api.ts';
import { ensureSession } from '../lib/supabase.ts';
import { LikesComments, ReelComment } from '../components/LikesComments.tsx';
import { Withdraw } from '../components/Withdraw.tsx';

interface VideoItem {
  id: number;
  sellerUserId: number;
  creatorName: string;
  creatorCity: string;
  title: string;
  category: string;
  description: string;
  videoUrl: string;
  priceUsd: number;
  forSale: boolean;
  agreedToSell: boolean;
  status: string;
  views: number;
  sales: number;
  likesCount?: number;
  likedByMe?: boolean;
  comments?: ReelComment[];
  createdAt: string;
}

interface VideoSaleRecord {
  id: number;
  videoId: number;
  reference: string;
  method: string;
  amountUsd: number;
  sellerEarningsUsd: number;
  orphanShareUsd: number;
  status: string;
  createdAt: string;
}

export const ReelsScreen: React.FC = () => {
  const { profile, notify } = useAuth();
  const [subTab, setSubTab] = useState<'market' | 'sell' | 'balance'>('market');
  const [filterMode, setFilterMode] = useState<'all' | 'for_sale' | 'free'>('all');

  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [realBalanceUsd, setRealBalanceUsd] = useState(0);
  const [orphanFundUsd, setOrphanFundUsd] = useState(0);
  const [purchasedVideoIds, setPurchasedVideoIds] = useState<number[]>([]);
  const [mySales, setMySales] = useState<VideoSaleRecord[]>([]);
  const [paynowConfigured, setPaynowConfigured] = useState(false);

  // Active free preview fallback state (for seed entries without uploaded binary)
  const [previewVideoId, setPreviewVideoId] = useState<number | null>(null);

  // Sell / Upload Reel form state
  const [videoType, setVideoType] = useState<'free' | 'paid'>('paid');
  const [upTitle, setUpTitle] = useState('');
  const [upCategory, setUpCategory] = useState('Business');
  const [upDescription, setUpDescription] = useState('');
  const [priceUsd, setPriceUsd] = useState<number>(5);
  const [agreedToSell, setAgreedToSell] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [sellError, setSellError] = useState<string | null>(null);

  // Buy Checkout modal state (Real Paynow / EcoCash)
  const [checkoutVideo, setCheckoutVideo] = useState<VideoItem | null>(null);
  const [payMethod, setPayMethod] = useState<'ecocash' | 'onemoney' | 'innbucks' | 'paynow'>('ecocash');
  const [payPhone, setPayPhone] = useState('');
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [pendingPay, setPendingPay] = useState<{
    reference: string;
    instructions: string;
    browserUrl?: string | null;
  } | null>(null);
  const [polling, setPolling] = useState(false);

  const loadMarketplace = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{
        videos: VideoItem[];
        realBalanceUsd: number;
        purchasedVideoIds: number[];
        mySales: VideoSaleRecord[];
        orphanFundUsd: number;
        paynowConfigured: boolean;
      }>('/api/videos');
      setVideos(Array.isArray(data?.videos) ? data.videos : []);
      setRealBalanceUsd(Number(data?.realBalanceUsd || 0));
      setPurchasedVideoIds(Array.isArray(data?.purchasedVideoIds) ? data.purchasedVideoIds : []);
      setMySales(Array.isArray(data?.mySales) ? data.mySales : []);
      setOrphanFundUsd(Number(data?.orphanFundUsd || 0));
      setPaynowConfigured(Boolean(data?.paynowConfigured));
    } catch (err: any) {
      if (!isBackendUnavailableError(err)) {
        notify(err.message || 'Could not load Video Market.', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadMarketplace();
  }, [loadMarketplace]);

  const handleTrackView = async (videoId: number) => {
    try {
      const res = await apiFetch<{ views: number }>(`/api/videos/${videoId}/view`, {
        method: 'POST',
      });
      setVideos((prev) =>
        prev.map((v) => (v.id === videoId ? { ...v, views: res.views ?? v.views + 1 } : v))
      );
    } catch {
      // ignore offline view tracking
    }
  };

  const handleSellSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSellError(null);

    if (!upTitle.trim()) {
      setSellError('Enter a video title first.');
      return;
    }
    if (videoType === 'paid') {
      if (!agreedToSell) {
        setSellError('You must tick "I agree - I want to SELL this video" first. Watching does not pay.');
        return;
      }
      if (!Number.isFinite(priceUsd) || priceUsd < 1) {
        setSellError('Set a real price — minimum $1 USD.');
        return;
      }
    }
    if (!selectedFile) {
      setSellError('Pick a video file to upload.');
      return;
    }

    setUploading(true);
    try {
      await ensureSession();
      const upRes = await fetch(`${API_BASE}/api/videos/upload`, {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders({
          'Content-Type': selectedFile.type || 'video/mp4',
        }),
        body: selectedFile,
      });
      const upJson = await upRes.json().catch(() => ({}));
      if (!upRes.ok || !upJson.videoUrl) {
        throw new Error(upJson.error || 'Video upload failed.');
      }

      const isPaid = videoType === 'paid';
      await apiCall('/api/videos', {
        title: upTitle.trim(),
        category: upCategory,
        description: upDescription.trim(),
        videoUrl: upJson.videoUrl,
        forSale: isPaid,
        agreedToSell: isPaid,
        priceUsd: isPaid ? Number(priceUsd.toFixed(2)) : 0,
      });

      notify(
        isPaid
          ? `Your Reel is now listed FOR SALE at $${priceUsd.toFixed(2)}. You earn 90% when someone buys it.`
          : 'Your FREE Reel is live for everyone to watch!',
        'success'
      );
      setUpTitle('');
      setUpDescription('');
      setSelectedFile(null);
      setAgreedToSell(false);
      setSubTab('market');
      await loadMarketplace();
    } catch (err: any) {
      setSellError(err.message || 'Could not publish video.');
    } finally {
      setUploading(false);
    }
  };

  const handleBuyVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutVideo) return;
    setPayError(null);
    setPaying(true);

    try {
      const res = await fetch(`${API_BASE}/api/paynow`, {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          videoId: checkoutVideo.id,
          amount: checkoutVideo.priceUsd,
          phone: payPhone.trim(),
          method: payMethod,
        }),
      });
      const payment = await res.json().catch(() => ({}));
      if (!res.ok || !payment.success) {
        throw new Error(payment.error || 'Payment failed - no money moved.');
      }
      setPendingPay({
        reference: payment.reference,
        instructions: payment.instructions,
        browserUrl: payment.browserUrl,
      });
    } catch (err: any) {
      setPayError(err.message || 'Payment failed - no money moved.');
    } finally {
      setPaying(false);
    }
  };

  const handleVerifyPayment = async () => {
    if (!pendingPay) return;
    setPolling(true);
    setPayError(null);
    try {
      const data = await apiCall<{
        paid: boolean;
        status: string;
        message?: string;
        error?: string;
      }>('/api/paynow/poll', { reference: pendingPay.reference });

      if (data.paid) {
        notify(data.message || 'Purchase confirmed! Video unlocked.', 'success');
        setPendingPay(null);
        setCheckoutVideo(null);
        await loadMarketplace();
      } else if (data.status === 'failed') {
        setPayError(data.error || 'Payment failed - no money moved.');
        setPendingPay(null);
      } else {
        setPayError('Still waiting for Paynow/EcoCash confirmation on your phone. Try again once approved.');
      }
    } catch (err: any) {
      setPayError(err.message || 'Could not verify payment status.');
    } finally {
      setPolling(false);
    }
  };

  const filteredVideos = videos.filter((v) => {
    if (filterMode === 'for_sale') return v.forSale;
    if (filterMode === 'free') return !v.forSale;
    return true;
  });

  const myListedVideos = videos.filter((v) => v.sellerUserId === profile?.id);

  return (
    <div className="space-y-6">
      {/* Header Banner — Real Rules Only */}
      <section className="rounded-3xl bg-[#092A1A] text-[#F7F7F0] p-6 border border-[#0F5F2F] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="max-w-2xl space-y-1">
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <Video className="w-6 h-6 text-[#B7F36B]" />
            Vusani Reels &amp; Video Market
          </h1>
          <p className="text-xs sm:text-sm text-white/80 leading-relaxed">
            Watch FREE Reels for $0. Upload FREE for exposure, or list PAID Reels where buyers unlock via Paynow / EcoCash (90% seller, 10% Vusani Orphans).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="px-4 py-2.5 rounded-2xl bg-white/10 border border-white/15">
            <p className="text-[11px] text-white/70">Real Seller Balance</p>
            <p className="font-mono-num text-lg font-bold text-[#B7F36B]">
              ${realBalanceUsd.toFixed(2)} USD
            </p>
          </div>
          <div className="px-4 py-2.5 rounded-2xl bg-white/10 border border-white/15">
            <p className="text-[11px] text-white/70 flex items-center gap-1">
              <Heart className="w-3 h-3 text-[#B7F36B]" /> Orphan Fund (10%)
            </p>
            <p className="font-mono-num text-lg font-bold text-white">
              ${orphanFundUsd.toFixed(2)} USD
            </p>
          </div>
        </div>
      </section>

      {/* Sub Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1.5 p-1 rounded-2xl bg-white dark:bg-[#171C19] border border-black/10 dark:border-white/10">
          {[
            { id: 'market', label: 'Browse & Buy Videos' },
            { id: 'sell', label: 'Sell Your Video' },
            { id: 'balance', label: `My Sales & Balance ($${realBalanceUsd.toFixed(2)})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as any)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                subTab === t.id
                  ? 'bg-[#092A1A] text-[#B7F36B]'
                  : 'text-[#1A1A1A]/75 dark:text-[#F7F7F0]/75 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={loadMarketplace}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] text-xs font-semibold hover:border-[#0F5F2F]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* BROWSE & BUY VIDEOS */}
      {subTab === 'market' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#171C19] border border-black/10 dark:border-white/10 text-xs">
              {[
                { id: 'all', label: `All (${videos.length})` },
                { id: 'free', label: `FREE Reels (${videos.filter((v) => !v.forSale).length})` },
                { id: 'for_sale', label: `PAID Reels (${videos.filter((v) => v.forSale).length})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterMode(f.id as any)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg font-bold whitespace-nowrap ${
                    filterMode === f.id
                      ? 'bg-[#092A1A] text-[#B7F36B]'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setSubTab('sell')}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F5F2F] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Reel
            </button>
          </div>

          {loading ? (
            <div className="grid md:grid-cols-2 gap-5">
              {[1, 2].map((n) => (
                <div
                  key={n}
                  className="h-64 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] animate-pulse"
                />
              ))}
            </div>
          ) : filteredVideos.length === 0 ? (
            <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-8 text-center space-y-3">
              <p className="text-sm font-semibold">No videos listed in this filter yet.</p>
              <button
                type="button"
                onClick={() => setSubTab('sell')}
                className="px-4 py-2 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold"
              >
                Upload &amp; List First Video
              </button>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-5">
              {filteredVideos.map((v) => {
                const isOwned = purchasedVideoIds.includes(v.id) || v.sellerUserId === profile?.id;
                const sellerCut = Number((v.priceUsd * 0.9).toFixed(2));
                const orphanCut = Number((v.priceUsd - sellerCut).toFixed(2));

                return (
                  <article
                    key={v.id}
                    className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      {v.forSale && !isOwned ? (
                        <div className="w-full aspect-video rounded-xl bg-[#092A1A] text-[#F7F7F0] p-5 flex flex-col justify-between">
                          <div className="flex items-center justify-between text-xs text-[#B7F36B]">
                            <span>{v.category}</span>
                            <span className="font-mono-num font-bold">${v.priceUsd.toFixed(2)} USD</span>
                          </div>
                          <div className="flex flex-col items-center text-center gap-2">
                            <div className="w-11 h-11 rounded-full bg-white/10 flex items-center justify-center">
                              <Lock className="w-5 h-5 text-[#B7F36B]" />
                            </div>
                            <p className="text-xs font-semibold text-white/90">
                              Paid Reel · Unlock with Paynow / EcoCash to watch
                            </p>
                          </div>
                          <p className="text-[11px] text-white/60">
                            90% to {v.creatorName} · 10% Vusani Orphans
                          </p>
                        </div>
                      ) : v.videoUrl ? (
                        <video
                          src={v.videoUrl}
                          controls
                          playsInline
                          preload="metadata"
                          onPlay={() => handleTrackView(v.id)}
                          className="w-full aspect-video rounded-xl bg-black object-cover"
                        />
                      ) : (
                        <div className="w-full aspect-video rounded-xl bg-[#092A1A] text-[#F7F7F0] p-5 flex flex-col justify-between">
                          <div className="flex items-center justify-between text-xs text-[#B7F36B]">
                            <span>{v.category}</span>
                            <span>{v.forSale ? `$${v.priceUsd.toFixed(2)} USD` : 'Free Reel'}</span>
                          </div>
                          {previewVideoId === v.id ? (
                            <p className="text-xs text-white/90 leading-relaxed">
                              {v.description || 'Sample reel — watching is free and earns $0.'}
                            </p>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewVideoId(v.id);
                                handleTrackView(v.id);
                              }}
                              className="self-center min-h-[40px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#B7F36B] text-[#092A1A] text-xs font-bold"
                            >
                              <Play className="w-3.5 h-3.5" />
                              Watch Free ($0 earned)
                            </button>
                          )}
                          <p className="text-[11px] text-white/60">
                            Watch free · No watch rewards
                          </p>
                        </div>
                      )}

                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <h2 className="font-display text-base font-bold leading-snug">{v.title}</h2>
                          {v.forSale ? (
                            <span className="font-mono-num text-base font-bold text-[#0F5F2F] dark:text-[#B7F36B] shrink-0">
                              ${v.priceUsd.toFixed(2)}
                            </span>
                          ) : (
                            <span className="text-xs font-bold text-[#0F5F2F] dark:text-[#B7F36B] shrink-0">
                              Free
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-[#1A1A1A]/60 dark:text-[#F7F7F0]/60 mt-1">
                          {v.creatorName} · {v.creatorCity} · {v.category} ·{' '}
                          <span className="font-mono-num">{v.views} views</span>
                          {v.forSale && (
                            <>
                              {' · '}
                              <span className="font-mono-num">{v.sales} sold</span>
                            </>
                          )}
                        </p>

                        {v.description && (
                          <p className="text-xs text-[#1A1A1A]/80 dark:text-[#F7F7F0]/80 mt-2 leading-relaxed">
                            {v.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div className="pt-3 border-t border-black/8 dark:border-white/8 space-y-2">
                        {v.forSale ? (
                          isOwned ? (
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F5F2F] dark:text-[#B7F36B]">
                                <CheckCircle2 className="w-4 h-4" />
                                {v.sellerUserId === profile?.id ? 'Your Listed Reel' : 'Unlocked & Owned'}
                              </span>
                              {v.videoUrl && (
                                <a
                                  href={v.videoUrl}
                                  download
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  Download
                                </a>
                              )}
                            </div>
                          ) : (
                            <>
                              <p className="text-[11px] text-[#1A1A1A]/65 dark:text-[#F7F7F0]/65 font-mono-num">
                                Seller gets ${sellerCut.toFixed(2)} (90%) · Orphans get ${orphanCut.toFixed(2)} (10%)
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  setCheckoutVideo(v);
                                  setPayError(null);
                                  setPendingPay(null);
                                }}
                                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#C5A880] hover:bg-[#b5976d] text-[#092A1A] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                              >
                                <ShoppingBag className="w-3.5 h-3.5" />
                                Unlock for ${v.priceUsd.toFixed(2)} — Paynow / EcoCash
                              </button>
                            </>
                          )
                        ) : (
                          <p className="text-[11px] text-[#1A1A1A]/60 dark:text-[#F7F7F0]/60">
                            Free Reel · Watching earns $0.00
                          </p>
                        )}
                      </div>

                      <LikesComments
                        videoId={v.id}
                        videoTitle={v.title}
                        initialLikes={Number(v.likesCount || 0)}
                        initialLiked={Boolean(v.likedByMe)}
                        initialComments={Array.isArray(v.comments) ? v.comments : []}
                        onRequireLoginNotify={(msg) => notify(msg, 'error')}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* UPLOAD / SELL REEL TAB */}
      {subTab === 'sell' && (
        <form
          onSubmit={handleSellSubmit}
          className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-5 max-w-2xl"
        >
          <div>
            <h2 className="font-display text-lg font-bold">Upload a Reel — Free or Paid</h2>
            <p className="text-xs text-[#1A1A1A]/70 dark:text-[#F7F7F0]/70 mt-1">
              Choose whether everyone can watch for free exposure, or set a price so buyers unlock via Paynow / EcoCash (you earn 90%, Vusani Orphans get 10%).
            </p>
          </div>

          {sellError && (
            <div className="p-3.5 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs font-semibold text-red-700 dark:text-red-300">
              {sellError}
            </div>
          )}

          {/* Free or Paid Radio Selection */}
          <div className="grid sm:grid-cols-2 gap-3">
            <label
              className={`p-4 rounded-xl border cursor-pointer flex items-start gap-3 transition-colors ${
                videoType === 'free'
                  ? 'border-[#0F5F2F] bg-[#0F5F2F]/8 dark:bg-[#B7F36B]/10'
                  : 'border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310]'
              }`}
            >
              <input
                type="radio"
                name="reelVideoType"
                checked={videoType === 'free'}
                onChange={() => {
                  setVideoType('free');
                  setSellError(null);
                }}
                className="mt-1 accent-[#0F5F2F]"
              />
              <div>
                <p className="text-xs font-bold">FREE — Everyone can watch</p>
                <p className="text-[11px] opacity-70 mt-0.5">
                  For exposure, demos &amp; talent ($0 earned)
                </p>
              </div>
            </label>

            <label
              className={`p-4 rounded-xl border cursor-pointer flex items-start gap-3 transition-colors ${
                videoType === 'paid'
                  ? 'border-[#0F5F2F] bg-[#0F5F2F]/8 dark:bg-[#B7F36B]/10'
                  : 'border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310]'
              }`}
            >
              <input
                type="radio"
                name="reelVideoType"
                checked={videoType === 'paid'}
                onChange={() => {
                  setVideoType('paid');
                  setSellError(null);
                }}
                className="mt-1 accent-[#0F5F2F]"
              />
              <div>
                <p className="text-xs font-bold">PAID — People pay to watch</p>
                <p className="text-[11px] opacity-70 mt-0.5">
                  Set price ($1+) and earn 90% per sale
                </p>
              </div>
            </label>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold opacity-80">Video Title</label>
              <input
                required
                value={upTitle}
                onChange={(e) => setUpTitle(e.target.value)}
                placeholder="e.g. How to Start Poultry With $50"
                className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="text-xs font-semibold opacity-80">Category</label>
              <select
                value={upCategory}
                onChange={(e) => setUpCategory(e.target.value)}
                className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2.5 text-sm"
              >
                <option>Business</option>
                <option>Talent</option>
                <option>Trading</option>
                <option>Agribusiness</option>
                <option>Poultry</option>
                <option>Beauty &amp; Salon</option>
                <option>Tech &amp; Crafts</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold opacity-80">Description</label>
            <textarea
              rows={2}
              value={upDescription}
              onChange={(e) => setUpDescription(e.target.value)}
              placeholder="Describe what viewers will see or learn..."
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
          </div>

          {videoType === 'paid' && (
            <>
              <div>
                <label className="text-xs font-semibold opacity-80">
                  Your Selling Price ($ USD, min $1)
                </label>
                <input
                  type="number"
                  min={1}
                  step="0.5"
                  value={priceUsd}
                  onChange={(e) => setPriceUsd(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2.5 text-base font-mono-num font-bold"
                />
                <p className="mt-1.5 text-xs text-[#1A1A1A]/70 dark:text-[#F7F7F0]/70 font-mono-num">
                  Per sale: You earn ${(Math.max(0, priceUsd) * 0.9).toFixed(2)} (90%) · Vusani Orphans receive ${(Math.max(0, priceUsd) * 0.1).toFixed(2)} (10%)
                </p>
              </div>

              <label className="flex items-start gap-3 p-4 rounded-xl bg-[#FFF8E6] dark:bg-[#1E251F] border border-[#0F5F2F]/25 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreedToSell}
                  onChange={(e) => setAgreedToSell(e.target.checked)}
                  className="w-5 h-5 mt-0.5 accent-[#0F5F2F] shrink-0"
                />
                <span className="text-xs font-semibold leading-relaxed">
                  I agree — I want to SELL this video for ${Number(priceUsd || 0).toFixed(2)}. I understand Vusani takes 10% to help orphans, and I only earn when a buyer pays.
                </span>
              </label>
            </>
          )}

          <div>
            <label className="text-xs font-semibold opacity-80">
              Select Video File (MP4, WebM, MOV · max 40 MB)
            </label>
            <input
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/x-m4v,video/*"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                setSelectedFile(file);
                setSellError(null);
              }}
              className="mt-1.5 block w-full text-xs file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-[#092A1A] file:text-[#B7F36B] file:font-bold"
            />
            {selectedFile && (
              <p className="mt-1 text-xs font-mono-num opacity-75">
                Selected: {selectedFile.name} ({(selectedFile.size / (1024 * 1024)).toFixed(1)} MB)
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={uploading || (videoType === 'paid' && !agreedToSell)}
            className="w-full min-h-[44px] py-3 rounded-xl bg-[#092A1A] text-[#B7F36B] text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-45 transition-opacity"
          >
            <Upload className="w-4 h-4" />
            {uploading
              ? 'Uploading...'
              : videoType === 'paid'
                ? 'Upload & List For Sale'
                : 'Upload Free Reel'}
          </button>
        </form>
      )}

      {/* MY REAL SALES & WITHDRAW TAB */}
      {subTab === 'balance' && (
        <div className="space-y-6">
          <Withdraw onBalanceChange={(nextBal) => setRealBalanceUsd(nextBal)} />

          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-3">
              <h2 className="font-display text-base font-bold">
                My Listed Reels ({myListedVideos.length})
              </h2>
              {myListedVideos.length === 0 ? (
                <p className="text-xs opacity-65">You have not uploaded any Reels yet.</p>
              ) : (
                <div className="divide-y divide-black/8 dark:divide-white/8 text-xs">
                  {myListedVideos.map((v) => (
                    <div key={v.id} className="py-2.5 flex items-center justify-between gap-2">
                      <span className="truncate font-semibold">{v.title}</span>
                      <span className="font-mono-num font-bold shrink-0">
                        {v.forSale ? `$${v.priceUsd.toFixed(2)} · ${v.sales} sold` : 'Free'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-7 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-3">
              <h2 className="font-display text-base font-bold">Verified Video Sales Ledger</h2>
              {mySales.length === 0 ? (
                <p className="text-xs text-[#1A1A1A]/65 dark:text-[#F7F7F0]/65">
                  No completed buyer payments yet — current earnings: $0.00.
                </p>
              ) : (
                <div className="divide-y divide-black/8 dark:divide-white/8 text-xs">
                  {mySales.map((s) => (
                    <div key={s.id} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="font-mono-num font-bold">{s.reference}</p>
                        <p className="opacity-65">
                          {s.method.toUpperCase()} · {new Date(s.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="text-right font-mono-num">
                        <p className="font-bold text-[#0F5F2F] dark:text-[#B7F36B]">
                          +${Number(s.sellerEarningsUsd).toFixed(2)} (90%)
                        </p>
                        <p className="opacity-65">
                          Orphans: ${Number(s.orphanShareUsd).toFixed(2)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* REAL PAYNOW / ECOCASH CHECKOUT MODAL */}
      {checkoutVideo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => {
            if (!paying && !polling) setCheckoutVideo(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#171C19] border border-black/10 dark:border-white/10 p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold">Buy Video — Paynow / EcoCash</h3>
                <p className="text-xs opacity-75 mt-0.5">{checkoutVideo.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutVideo(null)}
                aria-label="Close checkout"
                className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] text-xs font-mono-num space-y-1">
              <div className="flex justify-between">
                <span>Video Price:</span>
                <span className="font-bold">${checkoutVideo.priceUsd.toFixed(2)} USD</span>
              </div>
              <div className="flex justify-between opacity-75">
                <span>Seller (90%):</span>
                <span>${(checkoutVideo.priceUsd * 0.9).toFixed(2)} USD</span>
              </div>
              <div className="flex justify-between opacity-75">
                <span>Vusani Orphans (10%):</span>
                <span>${(checkoutVideo.priceUsd * 0.1).toFixed(2)} USD</span>
              </div>
            </div>

            {!paynowConfigured && (
              <p className="text-xs text-amber-700 dark:text-amber-300 font-semibold">
                Paynow merchant keys are not configured on this server yet — payments require live PAYNOW_INTEGRATION_ID and PAYNOW_INTEGRATION_KEY.
              </p>
            )}

            {payError && (
              <div className="p-3 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs font-semibold text-red-700 dark:text-red-300">
                {payError}
              </div>
            )}

            {pendingPay ? (
              <div className="space-y-3">
                <p className="text-xs font-semibold leading-relaxed">{pendingPay.instructions}</p>
                {pendingPay.browserUrl && (
                  <a
                    href={pendingPay.browserUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-4 rounded-xl border border-[#0F5F2F] text-[#0F5F2F] dark:text-[#B7F36B] text-xs font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    Open Paynow Checkout
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  disabled={polling}
                  onClick={handleVerifyPayment}
                  className="w-full py-3 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold"
                >
                  {polling ? 'Checking Paynow Status...' : 'Verify Payment & Unlock Video'}
                </button>
              </div>
            ) : (
              <form onSubmit={handleBuyVideo} className="space-y-3">
                <div>
                  <label className="text-xs font-semibold opacity-80">Payment Method</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as any)}
                    className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
                  >
                    <option value="ecocash">EcoCash (Paynow Express)</option>
                    <option value="onemoney">OneMoney (Paynow Express)</option>
                    <option value="innbucks">InnBucks (Paynow Express)</option>
                    <option value="paynow">Paynow Web Checkout</option>
                  </select>
                </div>

                {payMethod !== 'paynow' && (
                  <div>
                    <label className="text-xs font-semibold opacity-80">Mobile Number</label>
                    <input
                      value={payPhone}
                      onChange={(e) => setPayPhone(e.target.value)}
                      placeholder="e.g. 0771234567"
                      className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm font-mono-num"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={paying}
                  className="w-full py-3 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold"
                >
                  {paying ? 'Contacting Paynow...' : `Pay $${checkoutVideo.priceUsd.toFixed(2)} Now`}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
