import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronLeft,
  Crown,
  ExternalLink,
  Heart,
  Lock,
  MessageCircle,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Upload,
  Volume2,
  VolumeX,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { API_BASE, apiCall, apiFetch, buildAuthHeaders, isBackendUnavailableError } from '../lib/api.ts';
import { ensureSession } from '../lib/supabase.ts';
import { registerOpenOverlay, useKeyboardState } from '../lib/motion.ts';
import {
  getDataSaver,
  getWifiOnlyUploads,
  isCellularConnection,
  readSwrCache,
  setDataSaver as persistDataSaver,
  useDebouncedValue,
  writeSwrCache,
} from '../lib/swrCache.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { shareToWhatsApp } from '../lib/whatsapp.ts';
import { ReelComment } from '../components/LikesComments.tsx';
import { Withdraw } from '../components/Withdraw.tsx';
import {
  BottomSheet,
  Card,
  EmptyState,
  ErrorState,
  GhostButton,
  Input,
  PrimaryButton,
  Select,
  SkeletonCard,
  Textarea,
} from '../components/DesignSystem.tsx';
import reelBakingScones from '../assets/images/reel_baking_scones_1797790754664.jpg';
import reelMarketBusiness from '../assets/images/reel_market_business_1797790752317.jpg';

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

const DRAFT_KEY = 'vusani_reel_upload_draft_v2';
const SAVED_REELS_KEY = 'vusani_saved_reels_v1';
const FOLLOWED_CREATORS_KEY = 'vusani_followed_creators_v1';
const CREATOR_AGREEMENT_KEY = 'vusani_creator_agreement_v1';
const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
const MAX_VIDEO_DURATION_SEC = 185;
const EXCLUSIVE_PREVIEW_SECONDS = 5;
const CATEGORIES = [
  'Business',
  'Selling',
  'Agribusiness',
  'Poultry',
  'Food',
  'Beauty & Salon',
  'Tech & Crafts',
  'Talent',
];

function money(val: number): string {
  const n = Number(val || 0);
  return `$${n.toFixed(2)}`;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function pickPoster(v: VideoItem): string {
  const hay = `${v.title} ${v.category} ${v.description}`.toLowerCase();
  if (/bake|scone|food|cook|cake|bread|farm|agro|poultry/.test(hay)) {
    return reelBakingScones;
  }
  return reelMarketBusiness;
}

export const ReelsScreen: React.FC = () => {
  const { profile, notify } = useAuth();
  const { theme: c, isDark, logoTokens } = useTheme();
  const keyboard = useKeyboardState();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const savedOnly = searchParams.get('saved') === '1';

  const [subTab, setSubTab] = useState<'feed' | 'upload' | 'balance'>('feed');
  const [feedTab, setFeedTab] = useState<'discover' | 'exclusive'>('discover');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 250);
  const [plusSheetOpen, setPlusSheetOpen] = useState(false);
  const [dataSaver, setDataSaverState] = useState<boolean>(() => getDataSaver());

  const [videos, setVideos] = useState<VideoItem[]>(() => {
    const cached = readSwrCache<{ videos: VideoItem[] }>('reels_feed');
    return cached?.data?.videos || [];
  });
  const [loading, setLoading] = useState<boolean>(() => !readSwrCache('reels_feed'));
  const [refreshing, setRefreshing] = useState(false);
  const [pullDist, setPullDist] = useState(0);
  const pullStartY = useRef<number | null>(null);
  const feedScrollRef = useRef<HTMLDivElement | null>(null);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [realBalanceUsd, setRealBalanceUsd] = useState(0);
  const [purchasedVideoIds, setPurchasedVideoIds] = useState<number[]>([]);
  const [mySales, setMySales] = useState<VideoSaleRecord[]>([]);
  const [paynowConfigured, setPaynowConfigured] = useState(false);

  // Saved & followed state (persisted locally)
  const [savedIds, setSavedIds] = useState<number[]>(() => {
    try {
      const raw = window.localStorage.getItem(SAVED_REELS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [followedCreators, setFollowedCreators] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(FOLLOWED_CREATORS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  // Full-screen snap feed playback state (only 1 playing at a time)
  const [activeReelId, setActiveReelId] = useState<number | null>(null);
  const [muted, setMuted] = useState(true);
  const [muteFlash, setMuteFlash] = useState<'muted' | 'unmuted' | null>(null);
  const [progressMap, setProgressMap] = useState<Record<number, number>>({});
  const [previewEndedMap, setPreviewEndedMap] = useState<Record<number, boolean>>({});
  const [previewRemainingMap, setPreviewRemainingMap] = useState<Record<number, number>>({});
  const [heartBurstId, setHeartBurstId] = useState<number | null>(null);
  const [videoReadyMap, setVideoReadyMap] = useState<Record<number, boolean>>({});
  const [commentsReel, setCommentsReel] = useState<VideoItem | null>(null);
  const [newComment, setNewComment] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const videoRefs = useRef<Record<number, HTMLVideoElement | null>>({});
  const cardRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const tapTimerRef = useRef<Record<number, number | null>>({});
  const lastTapRef = useRef<Record<number, number>>({});

  // ===================== UPLOAD FLOW STATE =====================
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewMuted, setPreviewMuted] = useState(true);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [coverFrames, setCoverFrames] = useState<string[]>([]);
  const [coverFrameUrl, setCoverFrameUrl] = useState<string>('');
  const [videoType, setVideoType] = useState<'free' | 'paid'>('free');
  const [upTitle, setUpTitle] = useState('');
  const [upDescription, setUpDescription] = useState('');
  const [upCategory, setUpCategory] = useState('Business');
  const [priceInput, setPriceInput] = useState('5');
  const [agreedToSell, setAgreedToSell] = useState(false);
  const [lastAgreedPrice, setLastAgreedPrice] = useState<string | null>(null);
  const [priceChangedAfterAgree, setPriceChangedAfterAgree] = useState(false);
  // Safety checkboxes MUST start unticked — user explicitly confirms before upload
  const [originalityChecked, setOriginalityChecked] = useState(false);
  const [noChildHarmChecked, setNoChildHarmChecked] = useState(false);

  const [creatorAgreedBefore, setCreatorAgreedBefore] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(CREATOR_AGREEMENT_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [uploadPhase, setUploadPhase] = useState<'idle' | 'compressing' | 'uploading' | 'processing' | 'done' | 'failed'>('idle');
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadLoadedMb, setUploadLoadedMb] = useState(0);
  const [uploadMbps, setUploadMbps] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadErrorCode, setUploadErrorCode] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const resumeSessionRef = useRef<{ fileKey: string; uploadId: string } | null>(null);

  const [publishedReel, setPublishedReel] = useState<{
    video: VideoItem;
    moderationStatus: 'review_pending' | 'approved' | 'processing' | 'live';
    moderationReasons: string[];
  } | null>(null);

  // Paynow checkout modal state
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

  const subtleBorder = isDark ? c.line : '#E8EDE9';

  // Hide bottom nav while on the Upload or My Sales screen
  useEffect(() => {
    if (subTab === 'feed') return;
    return registerOpenOverlay();
  }, [subTab]);

  // Restore saved draft if app closed
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d.videoType === 'free' || d.videoType === 'paid') setVideoType(d.videoType);
      if (typeof d.upTitle === 'string') setUpTitle(d.upTitle);
      if (typeof d.upDescription === 'string') setUpDescription(d.upDescription);
      if (typeof d.upCategory === 'string') setUpCategory(d.upCategory);
      if (typeof d.priceInput === 'string') setPriceInput(d.priceInput);
    } catch {
      // ignore corrupted draft
    }
  }, []);

  // Auto-save upload draft on changes
  useEffect(() => {
    if (publishedReel) return;
    try {
      window.localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ videoType, upTitle, upDescription, upCategory, priceInput })
      );
    } catch {
      // ignore quota
    }
  }, [videoType, upTitle, upDescription, upCategory, priceInput, publishedReel]);

  const loadMarketplace = useCallback(async (isRefresh = false) => {
    const cached = readSwrCache<{
      videos: VideoItem[];
      realBalanceUsd: number;
      purchasedVideoIds: number[];
      mySales: VideoSaleRecord[];
      paynowConfigured: boolean;
    }>('reels_feed');
    if (isRefresh) setRefreshing(true);
    else if (!cached) setLoading(true);
    setLoadError(null);
    try {
      const data = await apiFetch<{
        videos: VideoItem[];
        realBalanceUsd: number;
        purchasedVideoIds: number[];
        mySales: VideoSaleRecord[];
        paynowConfigured: boolean;
      }>('/api/videos');
      const list = Array.isArray(data?.videos) ? data.videos : [];
      setVideos(list);
      setRealBalanceUsd(Number(data?.realBalanceUsd || 0));
      setPurchasedVideoIds(Array.isArray(data?.purchasedVideoIds) ? data.purchasedVideoIds : []);
      setMySales(Array.isArray(data?.mySales) ? data.mySales : []);
      setPaynowConfigured(Boolean(data?.paynowConfigured));
      writeSwrCache('reels_feed', data);
      if (list.length > 0 && activeReelId === null) {
        setActiveReelId(list[0].id);
      }
    } catch (err: any) {
      if (!cached && !isBackendUnavailableError(err)) {
        setLoadError(err.message || 'Could not load Reels.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [activeReelId]);

  useEffect(() => {
    void loadMarketplace();
  }, [loadMarketplace]);

  // Extract preview URL, duration, and 3 selectable cover frames (15%, 45%, 75%)
  const handlePickVideo = (file: File | null) => {
    setUploadError(null);
    setUploadErrorCode(null);
    setUploadPhase('idle');
    setPreviewPlaying(false);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setCoverFrames([]);
    setCoverFrameUrl('');
    setVideoDuration(0);
    setSelectedFile(file);
    if (!file) {
      setPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);

    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.muted = true;
    probe.playsInline = true;
    probe.src = url;
    probe.onloadedmetadata = () => {
      const dur = Math.max(0.5, probe.duration || 1);
      setVideoDuration(dur);
      const targets = [0.15, 0.45, 0.75].map((p) => Math.max(0.1, dur * p));
      const captured: string[] = [];
      let idx = 0;

      const captureNext = () => {
        if (idx >= targets.length) return;
        try {
          probe.currentTime = targets[idx];
        } catch {
          // ignore seek failure
        }
      };

      probe.onseeked = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = Math.min(240, probe.videoWidth || 240);
          canvas.height = Math.round((canvas.width / (probe.videoWidth || 9)) * (probe.videoHeight || 16));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(probe, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
            captured.push(dataUrl);
            setCoverFrames([...captured]);
            if (captured.length === 1) setCoverFrameUrl(dataUrl);
          }
        } catch {
          // ignore canvas taint
        }
        idx += 1;
        captureNext();
      };

      captureNext();
    };
  };

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Filter reels for Discover (free + exclusive mixed) or Exclusive only + debounced search
  const filteredVideos = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const source = savedOnly ? videos.filter((v) => savedIds.includes(v.id)) : videos;
    const base =
      feedTab === 'exclusive'
        ? source.filter((v) => v.forSale && v.priceUsd > 0)
        : (() => {
            // Mix free reels with locked Exclusive previews so Discover showcases both
            const free = source.filter((v) => !v.forSale || v.priceUsd <= 0);
            const paid = source.filter((v) => v.forSale && v.priceUsd > 0);
            if (free.length === 0 || paid.length === 0) return source;
            const mixed: VideoItem[] = [];
            let pi = 0;
            free.forEach((item, idx) => {
              mixed.push(item);
              if ((idx + 1) % 2 === 0 && pi < paid.length) {
                mixed.push(paid[pi++]);
              }
            });
            while (pi < paid.length) mixed.push(paid[pi++]);
            return mixed;
          })();
    if (!q) return base;
    return base.filter((v) =>
      `${v.title} ${v.creatorName} ${v.creatorCity} ${v.category} ${v.description}`
        .toLowerCase()
        .includes(q)
    );
  }, [videos, feedTab, debouncedSearch, savedOnly, savedIds]);

  // Reset scroll & select first reel when switching Discover/Exclusive
  useEffect(() => {
    if (subTab !== 'feed') return;
    if (feedScrollRef.current) feedScrollRef.current.scrollTop = 0;
    if (filteredVideos.length > 0) {
      setActiveReelId(filteredVideos[0].id);
    }
  }, [feedTab, subTab]);

  // IntersectionObserver rooted on snap container so ONLY 1 video plays at a time
  useEffect(() => {
    if (subTab !== 'feed' || filteredVideos.length === 0) return;
    const root = feedScrollRef.current;
    const obs = new IntersectionObserver(
      (entries) => {
        let bestId: number | null = null;
        let bestRatio = 0;
        for (const entry of entries) {
          const id = Number((entry.target as HTMLElement).dataset.reelId);
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            bestRatio = entry.intersectionRatio;
            bestId = id;
          }
        }
        if (bestId !== null && bestRatio >= 0.55) {
          setActiveReelId(bestId);
        }
      },
      { root: root || null, threshold: [0.35, 0.55, 0.75] }
    );
    Object.values(cardRefs.current).forEach((el) => {
      if (el) obs.observe(el);
    });
    return () => obs.disconnect();
  }, [subTab, filteredVideos]);

  // Play only active reel; enforce 5s preview stop for unowned Exclusive reels
  useEffect(() => {
    Object.entries(videoRefs.current).forEach(([idStr, el]) => {
      if (!el) return;
      const id = Number(idStr);
      const reel = videos.find((v) => v.id === id);
      const isMine = reel?.sellerUserId === profile?.id;
      const isOwned = Boolean(reel && (purchasedVideoIds.includes(reel.id) || isMine));
      const isExclusiveLocked = Boolean(reel && reel.forSale && reel.priceUsd > 0 && !isOwned);
      if (subTab === 'feed' && id === activeReelId && !(isExclusiveLocked && previewEndedMap[id])) {
        if (isExclusiveLocked && el.currentTime >= EXCLUSIVE_PREVIEW_SECONDS) {
          el.currentTime = 0;
        }
        el.play().catch(() => {});
      } else {
        el.pause();
      }
    });
  }, [activeReelId, subTab, previewEndedMap, videos, purchasedVideoIds, profile?.id]);

  // Keyboard ArrowUp / ArrowDown navigation on desktop
  useEffect(() => {
    if (subTab !== 'feed' || plusSheetOpen || commentsReel || checkoutVideo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const idx = filteredVideos.findIndex((v) => v.id === activeReelId);
      const nextIdx =
        e.key === 'ArrowDown'
          ? Math.min(filteredVideos.length - 1, idx + 1)
          : Math.max(0, idx - 1);
      const next = filteredVideos[nextIdx];
      if (next && cardRefs.current[next.id]) {
        e.preventDefault();
        cardRefs.current[next.id]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [subTab, filteredVideos, activeReelId, plusSheetOpen, commentsReel, checkoutVideo]);

  // Price validation & agreement persistence (does NOT reset agreement when price changes!)
  const numericPrice = priceInput.trim() === '' ? NaN : Number(priceInput);
  const priceError =
    videoType === 'paid'
      ? !Number.isFinite(numericPrice)
        ? 'Enter a valid price between $1 and $50.'
        : numericPrice < 1
          ? 'Minimum price is $1.00 USD.'
          : numericPrice > 50
            ? 'Maximum price is $50.00 USD.'
            : ''
      : '';

  const handlePriceChange = (val: string) => {
    setPriceInput(val);
    if (agreedToSell && lastAgreedPrice !== null && val !== lastAgreedPrice) {
      setPriceChangedAfterAgree(true);
    } else if (val === lastAgreedPrice) {
      setPriceChangedAfterAgree(false);
    }
  };

  // Streamlined validation: Free caption optional; Exclusive needs 10+ chars & $1-$50
  const captionText = (upTitle.trim() || upDescription.trim()).trim();
  const titleError =
    videoType === 'paid' && captionText.length > 0 && captionText.length < 10
      ? `Add at least 10 characters so buyers know what they get (${captionText.length}/10).`
      : '';
  const durationTooLong = videoDuration > MAX_VIDEO_DURATION_SEC;

  // Inline disabled reason list for sticky Post button
  const uploadReasons: string[] = [];
  if (!selectedFile) uploadReasons.push('Pick a video');
  else if (durationTooLong) uploadReasons.push('Video too long, max 3 min');
  else if (selectedFile.size > MAX_VIDEO_BYTES) uploadReasons.push('Please pick a video up to 500MB');
  if (videoType === 'paid' && captionText.length < 10) uploadReasons.push('Caption (10+ chars for Exclusive)');
  if (videoType === 'paid' && priceError) uploadReasons.push(priceError);
  if (!creatorAgreedBefore && (!noChildHarmChecked || !originalityChecked)) {
    uploadReasons.push('One-time creator safety agreement');
  }

  const canUpload = uploadReasons.length === 0 && !uploading;

  const cancelUpload = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setUploading(false);
    setUploadPhase('failed');
    setUploadErrorCode('CANCELLED');
    setUploadError('Upload paused. Tap Retry to resume from where it stopped.');
  };

  const handleUploadSubmit = async () => {
    if (!canUpload || !selectedFile) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setUploadPhase('failed');
      setUploadErrorCode('OFFLINE');
      setUploadError('You are offline. Your video and draft are kept — tap Retry when back online.');
      return;
    }
    if (getWifiOnlyUploads() && isCellularConnection()) {
      setUploadPhase('failed');
      setUploadErrorCode('WIFI_ONLY');
      setUploadError('Wi-Fi only uploads is turned on in Settings. Connect to Wi-Fi or turn it off to post now.');
      return;
    }
    if (videoDuration > MAX_VIDEO_DURATION_SEC) {
      setUploadPhase('failed');
      setUploadErrorCode('TOO_LONG');
      setUploadError('Video too long, max 3 min');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setUploading(true);
    setUploadPhase('compressing');
    setUploadPct(15);
    setUploadLoadedMb(0);
    setUploadMbps(0);
    setUploadError(null);
    setUploadErrorCode(null);

    try {
      await ensureSession();
      setUploadPct(35);

      const fileKey = `${selectedFile.name}:${selectedFile.size}:${selectedFile.lastModified}`;
      const existingSessionId =
        resumeSessionRef.current?.fileKey === fileKey ? resumeSessionRef.current.uploadId : undefined;

      const initRes = await fetch(`${API_BASE}/api/videos/upload/init`, {
        method: 'POST',
        credentials: 'include',
        signal: controller.signal,
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          fileSize: selectedFile.size,
          mimeType: selectedFile.type || 'video/mp4',
          durationSec: Math.round(videoDuration || 0),
          uploadId: existingSessionId,
        }),
      });
      const initJson = await initRes.json().catch(() => ({}));
      if (!initRes.ok) {
        if (initRes.status === 401) {
          throw Object.assign(new Error('Please sign in to post a reel.'), { code: 'AUTH_REQUIRED' });
        }
        throw Object.assign(new Error(initJson.error || 'Could not start upload. Please retry.'), {
          code: initJson.code || `HTTP_${initRes.status}`,
        });
      }

      const uploadId = String(initJson.uploadId);
      resumeSessionRef.current = { fileKey, uploadId };
      let chunkSize = Math.max(512 * 1024, Number(initJson.chunkSizeBytes || 4 * 1024 * 1024));
      const alreadyUploaded = new Set<number>(Array.isArray(initJson.uploadedChunks) ? initJson.uploadedChunks : []);

      setUploadPhase('uploading');
      const totalChunks = Math.ceil(selectedFile.size / chunkSize);
      const startedAt = Date.now();
      let bytesSent = 0;

      for (let idx = 0; idx < totalChunks; idx += 1) {
        const start = idx * chunkSize;
        const end = Math.min(selectedFile.size, start + chunkSize);
        if (alreadyUploaded.has(idx)) {
          bytesSent += end - start;
          setUploadPct(Math.min(98, Math.round((bytesSent / selectedFile.size) * 100)));
          setUploadLoadedMb(Number((bytesSent / (1024 * 1024)).toFixed(1)));
          continue;
        }

        const slice = selectedFile.slice(start, end);
        let attempt = 0;
        while (true) {
          if (controller.signal.aborted) {
            throw Object.assign(new Error('Upload paused.'), { code: 'CANCELLED' });
          }
          const chunkRes = await fetch(`${API_BASE}/api/videos/upload/chunk/${uploadId}/${idx}`, {
            method: 'PUT',
            credentials: 'include',
            signal: controller.signal,
            headers: buildAuthHeaders({ 'Content-Type': 'application/octet-stream' }),
            body: slice,
          });
          if (chunkRes.status === 413 && chunkSize > 512 * 1024) {
            // Proxy body limit hit — automatically halve chunk size and retry from scratch cleanly
            chunkSize = Math.max(512 * 1024, Math.floor(chunkSize / 2));
            resumeSessionRef.current = null;
            throw Object.assign(new Error('Adjusting chunk size for your connection. Tap Retry to finish.'), {
              code: 'CHUNK_RESIZE',
            });
          }
          if (chunkRes.ok) {
            break;
          }
          if (chunkRes.status >= 500 && attempt < 2) {
            attempt += 1;
            await new Promise((r) => window.setTimeout(r, 800 * attempt));
            continue;
          }
          const errJson = await chunkRes.json().catch(() => ({}));
          if (chunkRes.status === 401) {
            throw Object.assign(new Error('Session expired. Please sign in and retry.'), { code: 'AUTH_REQUIRED' });
          }
          throw Object.assign(
            new Error(errJson.error || 'Could not send part of your video. Tap Retry to resume.'),
            { code: `HTTP_${chunkRes.status}` }
          );
        }

        bytesSent += end - start;
        const elapsedSec = Math.max(0.25, (Date.now() - startedAt) / 1000);
        setUploadPct(Math.min(98, Math.round((bytesSent / selectedFile.size) * 100)));
        setUploadLoadedMb(Number((bytesSent / (1024 * 1024)).toFixed(1)));
        setUploadMbps(Number((bytesSent / (1024 * 1024) / elapsedSec).toFixed(1)));
      }

      setUploadPhase('processing');
      setUploadPct(100);
      const completeRes = await fetch(`${API_BASE}/api/videos/upload/complete/${uploadId}`, {
        method: 'POST',
        credentials: 'include',
        signal: controller.signal,
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          totalChunks,
          fileSize: selectedFile.size,
          mimeType: selectedFile.type || 'video/mp4',
        }),
      });
      const completeJson = await completeRes.json().catch(() => ({}));
      if (!completeRes.ok || !completeJson.videoUrl) {
        throw Object.assign(
          new Error(completeJson.error || 'Could not finish processing video. Tap Retry to resume.'),
          { code: `HTTP_${completeRes.status}` }
        );
      }

      const isPaid = videoType === 'paid';
      const created = await apiCall<{
        video: VideoItem;
        moderationStatus: 'review_pending' | 'approved' | 'processing' | 'live';
        moderationReasons: string[];
      }>('/api/videos', {
        title: captionText || 'Untitled Reel',
        category: upCategory,
        description: upDescription.trim() || captionText,
        videoUrl: completeJson.videoUrl,
        forSale: isPaid,
        agreedToSell: isPaid,
        priceUsd: isPaid ? Number(numericPrice.toFixed(2)) : 0,
        processingStatus: completeJson.processingStatus || 'processing',
      });

      try {
        window.localStorage.setItem(CREATOR_AGREEMENT_KEY, '1');
        setCreatorAgreedBefore(true);
        window.localStorage.removeItem(DRAFT_KEY);
      } catch {
        // ignore storage limits
      }
      resumeSessionRef.current = null;
      triggerHaptic('success');
      setUploadPhase('done');
      setPublishedReel({
        video: created.video,
        moderationStatus: created.moderationStatus || (isPaid ? 'review_pending' : 'processing'),
        moderationReasons: Array.isArray(created.moderationReasons) ? created.moderationReasons : [],
      });
      await loadMarketplace(true);
    } catch (err: any) {
      if (err?.name === 'AbortError' || err?.code === 'CANCELLED') {
        return;
      }
      setUploadPhase('failed');
      setUploadErrorCode(err?.code || 'RETRY');
      setUploadError(err?.message || 'Upload stopped unexpectedly. Tap Retry to resume.');
    } finally {
      abortRef.current = null;
      setUploading(false);
    }
  };

  const resetUploadForm = () => {
    setPublishedReel(null);
    handlePickVideo(null);
    setUpTitle('');
    setUpDescription('');
    setPriceInput('5');
    setAgreedToSell(false);
    setLastAgreedPrice(null);
    setPriceChangedAfterAgree(false);
    setUploadPct(0);
    setUploadMbps(0);
    setUploadError(null);
  };

  const handleLike = async (reel: VideoItem) => {
    triggerHaptic('light');
    try {
      const res = await apiFetch<{ liked: boolean; likesCount: number }>(
        `/api/videos/${reel.id}/like`,
        { method: 'POST' }
      );
      setVideos((prev) =>
        prev.map((v) =>
          v.id === reel.id
            ? { ...v, likedByMe: res.liked, likesCount: res.likesCount }
            : v
        )
      );
    } catch {
      notify('Sign in to like reels.', 'error');
    }
  };

  const handleSaveToggle = (reelId: number) => {
    triggerHaptic('light');
    const isCurrentlySaved = savedIds.includes(reelId);
    const next = isCurrentlySaved
      ? savedIds.filter((id) => id !== reelId)
      : [...savedIds, reelId];
    setSavedIds(next);
    try {
      window.localStorage.setItem(SAVED_REELS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota
    }
    notify(!isCurrentlySaved ? 'Saved reel to bookmarks' : 'Removed from saved', 'info');
  };

  const handleFollowToggle = (creatorKey: string, creatorName: string) => {
    triggerHaptic('light');
    const isCurrentlyFollowed = followedCreators.includes(creatorKey);
    const next = isCurrentlyFollowed
      ? followedCreators.filter((k) => k !== creatorKey)
      : [...followedCreators, creatorKey];
    setFollowedCreators(next);
    try {
      window.localStorage.setItem(FOLLOWED_CREATORS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota
    }
    notify(
      !isCurrentlyFollowed ? `Following ${creatorName}` : `Unfollowed ${creatorName}`,
      'info'
    );
  };

  const handleReelTap = (reel: VideoItem) => {
    const now = Date.now();
    const prev = lastTapRef.current[reel.id] || 0;
    lastTapRef.current[reel.id] = now;
    if (now - prev < 300) {
      // Double tap → Like
      const pendingTimer = tapTimerRef.current[reel.id];
      if (pendingTimer) window.clearTimeout(pendingTimer);
      tapTimerRef.current[reel.id] = null;
      setHeartBurstId(reel.id);
      window.setTimeout(() => setHeartBurstId((cur) => (cur === reel.id ? null : cur)), 550);
      if (!reel.likedByMe) void handleLike(reel);
      return;
    }
    // Single tap → toggle mute/unmute
    tapTimerRef.current[reel.id] = window.setTimeout(() => {
      setMuted((m) => {
        const next = !m;
        setMuteFlash(next ? 'muted' : 'unmuted');
        window.setTimeout(() => setMuteFlash(null), 700);
        return next;
      });
      tapTimerRef.current[reel.id] = null;
    }, 260);
  };

  const openUnlockSheet = (reel: VideoItem) => {
    triggerHaptic('light');
    setCheckoutVideo(reel);
    setPayError(null);
    setPendingPay(null);
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentsReel || !newComment.trim()) return;
    setCommentBusy(true);
    try {
      const res = await apiFetch<{ comment: ReelComment }>(
        `/api/videos/${commentsReel.id}/comments`,
        { method: 'POST', body: JSON.stringify({ text: newComment.trim() }) }
      );
      setNewComment('');
      setVideos((prev) =>
        prev.map((v) =>
          v.id === commentsReel.id
            ? { ...v, comments: [...(v.comments || []), res.comment] }
            : v
        )
      );
      setCommentsReel((cur) =>
        cur ? { ...cur, comments: [...(cur.comments || []), res.comment] } : null
      );
    } catch {
      notify('Sign in to post a comment.', 'error');
    } finally {
      setCommentBusy(false);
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
        notify(data.message || 'Purchase confirmed! Reel unlocked.', 'success');
        setPendingPay(null);
        setCheckoutVideo(null);
        await loadMarketplace(true);
      } else if (data.status === 'failed') {
        setPayError(data.error || 'Payment failed - no money moved.');
        setPendingPay(null);
      } else {
        setPayError('Waiting for EcoCash/Paynow confirmation on your phone.');
      }
    } catch (err: any) {
      setPayError(err.message || 'Could not verify payment status.');
    } finally {
      setPolling(false);
    }
  };

  const myListedVideos = videos.filter((v) => v.sellerUserId === profile?.id);

  // Pull-to-refresh handlers for snap feed container
  const onTouchStartFeed = (e: React.TouchEvent) => {
    const top = feedScrollRef.current?.scrollTop ?? 0;
    if (top <= 4) pullStartY.current = e.touches[0].clientY;
  };
  const onTouchMoveFeed = (e: React.TouchEvent) => {
    if (pullStartY.current === null) return;
    const dy = e.touches[0].clientY - pullStartY.current;
    if (dy > 0 && dy < 110) setPullDist(dy);
  };
  const onTouchEndFeed = () => {
    if (pullDist > 64) {
      void loadMarketplace(true);
    }
    pullStartY.current = null;
    setPullDist(0);
  };

  const openUploadMode = (type: 'free' | 'paid') => {
    setPlusSheetOpen(false);
    setPublishedReel(null);
    setVideoType(type);
    setSubTab('upload');
  };

  // ===================== FULL-SCREEN SNAP FEED =====================
  if (subTab === 'feed') {
    return (
      <div className="relative w-full h-[100dvh] bg-[#050806] overflow-hidden select-none">
        {/* Top transparent overlay ONLY: Left Discover | Exclusive, Right + and Search */}
        <div
          className="fixed md:absolute top-0 inset-x-0 z-40 pointer-events-none"
          style={{
            paddingTop: 'max(14px, env(safe-area-inset-top, 14px))',
            background:
              'linear-gradient(to bottom, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.22) 68%, rgba(0,0,0,0) 100%)',
          }}
        >
          <div className="max-w-[480px] mx-auto px-4 pb-3 flex items-center justify-between gap-3">
            {/* Left: Discover | Exclusive | Learn (Tutorials door) */}
            <div className="pointer-events-auto flex items-center gap-4" role="tablist" aria-label="Reels feed">
              {(
                [
                  { id: 'discover', label: savedOnly ? 'Saved' : 'For You' },
                  { id: 'exclusive', label: 'Exclusive' },
                ] as const
              ).map((tab) => {
                const active = feedTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      triggerHaptic('light');
                      setFeedTab(tab.id);
                    }}
                    className="relative py-1 text-[16px] tracking-tight cursor-pointer transition-opacity"
                    style={{
                      color: active
                        ? tab.id === 'exclusive'
                          ? '#F5C451'
                          : '#FFFFFF'
                        : 'rgba(255,255,255,0.68)',
                      fontWeight: active ? 700 : 500,
                      textShadow: '0 1px 6px rgba(0,0,0,0.55)',
                    }}
                  >
                    {tab.label}
                    {active && (
                      <span
                        className="absolute left-1/2 -translate-x-1/2 -bottom-0.5 h-[2.5px] w-7 rounded-full"
                        style={{
                          backgroundColor: tab.id === 'exclusive' ? '#F5C451' : '#D9FF70',
                        }}
                      />
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  navigate('/tutorials');
                }}
                className="relative py-1 text-[16px] tracking-tight cursor-pointer transition-opacity"
                style={{
                  color: 'rgba(255,255,255,0.72)',
                  fontWeight: 500,
                  textShadow: '0 1px 6px rgba(0,0,0,0.55)',
                }}
              >
                Learn
              </button>
            </div>

            {/* Right: + icon and Search icon */}
            <div className="pointer-events-auto flex items-center gap-2">
              <button
                type="button"
                aria-label="Search reels"
                onClick={() => {
                  triggerHaptic('light');
                  setSearchOpen((v) => !v);
                }}
                className="w-9 h-9 rounded-full bg-black/35 backdrop-blur-md text-white flex items-center justify-center cursor-pointer"
              >
                {searchOpen ? <X className="w-[18px] h-[18px]" /> : <Search className="w-[18px] h-[18px]" />}
              </button>
              <button
                type="button"
                aria-label="Upload or manage reels"
                onClick={() => {
                  triggerHaptic('light');
                  setPlusSheetOpen(true);
                }}
                className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer shadow-md"
                style={{ backgroundColor: '#D9FF70', color: '#0A3D2C' }}
              >
                <Plus className="w-5 h-5" strokeWidth={2.6} />
              </button>
            </div>
          </div>

          {/* Expandable inline search overlay */}
          {searchOpen && (
            <div className="pointer-events-auto max-w-[480px] mx-auto px-4 pb-3">
              <div
                className="flex items-center gap-2 h-11 px-3.5 rounded-full backdrop-blur-xl"
                style={{
                  backgroundColor: 'rgba(10, 15, 12, 0.72)',
                  borderWidth: 1,
                  borderStyle: 'solid',
                  borderColor: 'rgba(255,255,255,0.22)',
                }}
              >
                <Search className="w-4 h-4 text-white/70 shrink-0" />
                <input
                  type="search"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search ${feedTab === 'exclusive' ? 'exclusive' : 'all'} reels...`}
                  className="flex-1 bg-transparent text-[13px] text-white placeholder:text-white/55 focus:outline-none min-w-0"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                    className="text-white/70 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Pull-to-refresh feedback */}
          {(pullDist > 16 || refreshing) && (
            <div className="text-center text-[12px] font-semibold text-[#D9FF70] pb-1.5 drop-shadow">
              {refreshing ? 'Refreshing...' : pullDist > 64 ? 'Release to refresh' : 'Pull to refresh'}
            </div>
          )}
        </div>

        {/* Full-screen vertical snap container */}
        <div
          ref={feedScrollRef}
          data-vertical-reels="true"
          onTouchStart={onTouchStartFeed}
          onTouchMove={onTouchMoveFeed}
          onTouchEnd={onTouchEndFeed}
          className="h-[100dvh] w-full overflow-y-scroll snap-y snap-mandatory no-scrollbar"
        >
          {loading && videos.length === 0 ? (
            <div className="h-[100dvh] w-full max-w-[480px] mx-auto flex items-center justify-center p-6">
              <div className="w-full space-y-3">
                <SkeletonCard variant="reel" count={1} />
              </div>
            </div>
          ) : loadError && videos.length === 0 ? (
            <div className="h-[100dvh] w-full max-w-[480px] mx-auto flex items-center justify-center p-6">
              <ErrorState
                title="Could not load reels"
                message={loadError}
                code="REELS-LOAD"
                onRetry={() => void loadMarketplace()}
              />
            </div>
          ) : filteredVideos.length === 0 ? (
            <div className="h-[100dvh] w-full max-w-[480px] mx-auto flex items-center justify-center p-6 text-white">
              <EmptyState
                icon={feedTab === 'exclusive' ? Crown : Upload}
                title={
                  searchQuery
                    ? 'No matching reels'
                    : feedTab === 'exclusive'
                      ? 'No exclusive reels yet'
                      : 'No reels yet'
                }
                description={
                  searchQuery
                    ? 'Try another search word or clear the filter.'
                    : feedTab === 'exclusive'
                      ? 'Tap + to sell an exclusive reel (90% goes to you).'
                      : 'Tap + to upload your first free or exclusive reel.'
                }
                action={
                  <PrimaryButton onClick={() => setPlusSheetOpen(true)}>
                    <Plus className="w-4 h-4" /> Open Upload Options
                  </PrimaryButton>
                }
              />
            </div>
          ) : (
            filteredVideos.map((reel, idx) => {
              const activeIndex = Math.max(
                0,
                filteredVideos.findIndex((v) => v.id === activeReelId)
              );
              // Player pool MAX 3: only mount <video> for [prev 1, active, next 1] to save RAM on 2-3GB devices
              const inPlayerPool = Math.abs(idx - activeIndex) <= 1;
              const isMine = reel.sellerUserId === profile?.id;
              const isOwned = purchasedVideoIds.includes(reel.id) || isMine;
              const isExclusive = reel.forSale && reel.priceUsd > 0;
              const lockedExclusive = isExclusive && !isOwned;
              const isDiscoverTab = feedTab === 'discover';
              const canPlay5sPreview = !isDiscoverTab && lockedExclusive && Boolean(reel.videoUrl);
              const previewEnded = Boolean(previewEndedMap[reel.id]);
              const isBlurred =
                lockedExclusive && (isDiscoverTab || !reel.videoUrl || previewEnded);
              const poster = pickPoster(reel);
              const streamUrl =
                reel.videoUrl && dataSaver && reel.videoUrl.startsWith('/api/videos/media/')
                  ? `${reel.videoUrl}${reel.videoUrl.includes('?') ? '&' : '?'}q=480p`
                  : reel.videoUrl;
              const videoReady = Boolean(videoReadyMap[reel.id]);
              const prog = progressMap[reel.id] || 0;
              const creatorKey = `${reel.sellerUserId || reel.creatorName}`;
              const isFollowed = followedCreators.includes(creatorKey);
              const isSaved = savedIds.includes(reel.id);
              const avatarInitial = (reel.creatorName || 'V').charAt(0).toUpperCase();
              const remaining = previewRemainingMap[reel.id] ?? EXCLUSIVE_PREVIEW_SECONDS;

              return (
                <div
                  key={reel.id}
                  ref={(el) => {
                    cardRefs.current[reel.id] = el;
                  }}
                  data-reel-id={reel.id}
                  onClick={() => handleReelTap(reel)}
                  className="snap-start snap-always relative w-full h-[100dvh] md:max-w-[480px] mx-auto bg-[#050806] overflow-hidden"
                >
                  {/* Blur-up thumbnail ALWAYS rendered underneath — ZERO black screen! */}
                  <img
                    src={poster}
                    alt={reel.title}
                    loading={inPlayerPool ? 'eager' : 'lazy'}
                    decoding="async"
                    className={`absolute inset-0 w-full h-full object-cover transition-transform duration-300 ${
                      isBlurred || (!videoReady && inPlayerPool)
                        ? 'blur-xl scale-105 brightness-75'
                        : ''
                    }`}
                  />

                  {/* Full-bleed video mounted ONLY inside the 3-player pool */}
                  {inPlayerPool && streamUrl && (!lockedExclusive || canPlay5sPreview) && (
                    <video
                      ref={(el) => {
                        videoRefs.current[reel.id] = el;
                      }}
                      src={streamUrl}
                      poster={poster}
                      muted={muted}
                      loop={!lockedExclusive}
                      playsInline
                      preload={idx === activeIndex ? 'auto' : dataSaver ? 'none' : 'metadata'}
                      onCanPlay={() =>
                        setVideoReadyMap((m) => (m[reel.id] ? m : { ...m, [reel.id]: true }))
                      }
                      onPlaying={() =>
                        setVideoReadyMap((m) => (m[reel.id] ? m : { ...m, [reel.id]: true }))
                      }
                      onTimeUpdate={(e) => {
                        const v = e.currentTarget;
                        if (lockedExclusive) {
                          const rem = Math.max(0, Math.ceil(EXCLUSIVE_PREVIEW_SECONDS - v.currentTime));
                          setPreviewRemainingMap((m) => (m[reel.id] === rem ? m : { ...m, [reel.id]: rem }));
                          setProgressMap((m) => ({
                            ...m,
                            [reel.id]: Math.min(100, (v.currentTime / EXCLUSIVE_PREVIEW_SECONDS) * 100),
                          }));
                          if (v.currentTime >= EXCLUSIVE_PREVIEW_SECONDS && !previewEndedMap[reel.id]) {
                            v.pause();
                            setPreviewEndedMap((m) => ({ ...m, [reel.id]: true }));
                          }
                        } else if (v.duration > 0) {
                          setProgressMap((m) => ({
                            ...m,
                            [reel.id]: Math.min(100, (v.currentTime / v.duration) * 100),
                          }));
                        }
                      }}
                      onPlay={() => {
                        void apiFetch(`/api/videos/${reel.id}/view`, { method: 'POST' }).catch(() => {});
                      }}
                      className={`relative w-full h-full object-cover transition-opacity duration-200 ${
                        videoReady ? 'opacity-100' : 'opacity-0'
                      } ${isBlurred ? 'blur-xl scale-105 brightness-75' : ''}`}
                    />
                  )}

                  {/* Bottom scrim so overlay text & translucent nav are crisp */}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[44%] bg-gradient-to-t from-black/88 via-black/42 to-transparent" />

                  {/* Brief mute/unmute tap indicator */}
                  {muteFlash && activeReelId === reel.id && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="w-16 h-16 rounded-full bg-black/55 backdrop-blur-md text-white flex items-center justify-center">
                        {muteFlash === 'muted' ? (
                          <VolumeX className="w-7 h-7" />
                        ) : (
                          <Volume2 className="w-7 h-7" />
                        )}
                      </div>
                    </div>
                  )}

                  {/* Double-tap heart burst */}
                  {heartBurstId === reel.id && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <Heart className="w-24 h-24 text-[#D9FF70] fill-[#D9FF70] animate-ping" />
                    </div>
                  )}

                  {/* 5s live preview countdown badge in Exclusive tab */}
                  {canPlay5sPreview && !previewEnded && (
                    <div
                      className="pointer-events-none absolute left-4 px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1.5 backdrop-blur-md"
                      style={{
                        top: 'max(66px, calc(env(safe-area-inset-top, 14px) + 52px))',
                        backgroundColor: 'rgba(245, 196, 81, 0.92)',
                        color: '#1F1600',
                      }}
                    >
                      <Crown className="w-3.5 h-3.5" />
                      Preview · {remaining}s left
                    </div>
                  )}

                  {/* Center Lock overlay for blurred Discover Exclusive previews or ended 5s previews */}
                  {isBlurred && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center gap-3 pointer-events-none">
                      <div
                        className="w-14 h-14 rounded-full flex items-center justify-center shadow-lg"
                        style={{
                          backgroundColor: 'rgba(245, 196, 81, 0.95)',
                          color: '#1F1600',
                        }}
                      >
                        <Lock className="w-6 h-6" />
                      </div>
                      <span className="px-3 py-1 rounded-full text-[11px] font-bold tracking-wide bg-black/55 text-[#F5C451] backdrop-blur-sm">
                        {previewEnded ? '5s preview ended · EXCLUSIVE' : 'EXCLUSIVE PREVIEW'}
                      </span>
                      <div className="pointer-events-auto flex flex-col items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openUnlockSheet(reel);
                          }}
                          className="h-11 px-6 rounded-full text-[14px] font-bold flex items-center gap-2 shadow-xl cursor-pointer active:scale-[0.97] transition-transform"
                          style={{ backgroundColor: '#F5C451', color: '#1F1600' }}
                        >
                          <Lock className="w-4 h-4" />
                          Unlock {money(reel.priceUsd)}
                        </button>
                        {previewEnded && canPlay5sPreview && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewEndedMap((m) => ({ ...m, [reel.id]: false }));
                              const vid = videoRefs.current[reel.id];
                              if (vid) {
                                vid.currentTime = 0;
                                vid.play().catch(() => {});
                              }
                            }}
                            className="text-[12px] font-semibold text-white/85 underline cursor-pointer"
                          >
                            Replay 5s preview
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Processing or Moderation pending subtle chip for owner */}
                  {(reel.status === 'review_pending' || reel.status === 'processing') && (
                    <div
                      className="pointer-events-none absolute right-4 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-400 text-[#1F1600]"
                      style={{ top: 'max(66px, calc(env(safe-area-inset-top, 14px) + 52px))' }}
                    >
                      {reel.status === 'processing' ? 'Processing...' : 'Review pending'}
                    </div>
                  )}

                  {/* RIGHT RAIL: Creator Avatar + Follow, Like, Comment, Share, Save, Mute */}
                  <div className="absolute right-3 bottom-[112px] md:bottom-8 z-20 flex flex-col items-center gap-4 text-white">
                    {/* Creator Avatar + Follow */}
                    <button
                      type="button"
                      aria-label={isFollowed ? `Following ${reel.creatorName}` : `Follow ${reel.creatorName}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleFollowToggle(creatorKey, reel.creatorName);
                      }}
                      className="relative flex flex-col items-center cursor-pointer"
                    >
                      <span
                        className="w-11 h-11 rounded-full flex items-center justify-center font-bold text-[15px] shadow-md"
                        style={{
                          backgroundColor: '#0A3D2C',
                          color: '#D9FF70',
                          borderWidth: 2,
                          borderStyle: 'solid',
                          borderColor: isFollowed ? '#D9FF70' : 'rgba(255,255,255,0.85)',
                        }}
                      >
                        {avatarInitial}
                      </span>
                      <span
                        className="absolute -bottom-2 w-5 h-5 rounded-full flex items-center justify-center shadow"
                        style={{
                          backgroundColor: isFollowed ? '#D9FF70' : '#F5C451',
                          color: '#0A3D2C',
                        }}
                      >
                        {isFollowed ? <Check className="w-3 h-3" strokeWidth={3} /> : <Plus className="w-3 h-3" strokeWidth={3} />}
                      </span>
                    </button>

                    {/* Like */}
                    <button
                      type="button"
                      aria-label={`Like ${reel.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleLike(reel);
                      }}
                      className="flex flex-col items-center gap-0.5 cursor-pointer pt-1"
                    >
                      <span className="w-11 h-11 rounded-full bg-black/38 backdrop-blur-xs flex items-center justify-center">
                        <Heart
                          className={`w-6 h-6 ${reel.likedByMe ? 'fill-[#D9FF70] text-[#D9FF70]' : 'text-white'}`}
                        />
                      </span>
                      <span className="text-[11px] font-semibold font-mono-num drop-shadow">
                        {reel.likesCount || 0}
                      </span>
                    </button>

                    {/* Comment */}
                    <button
                      type="button"
                      aria-label={`Comments on ${reel.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setCommentsReel(reel);
                      }}
                      className="flex flex-col items-center gap-0.5 cursor-pointer"
                    >
                      <span className="w-11 h-11 rounded-full bg-black/38 backdrop-blur-xs flex items-center justify-center">
                        <MessageCircle className="w-6 h-6 text-white" />
                      </span>
                      <span className="text-[11px] font-semibold font-mono-num drop-shadow">
                        {reel.comments?.length || 0}
                      </span>
                    </button>

                    {/* Share */}
                    <button
                      type="button"
                      aria-label={`Share ${reel.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        shareToWhatsApp(
                          `Watch "${reel.title}" by ${reel.creatorName} on Vusani Reels: ${window.location.href}`
                        );
                      }}
                      className="flex flex-col items-center gap-0.5 cursor-pointer"
                    >
                      <span className="w-11 h-11 rounded-full bg-black/38 backdrop-blur-xs flex items-center justify-center">
                        <Share2 className="w-5 h-5 text-white" />
                      </span>
                      <span className="text-[11px] font-semibold drop-shadow">Share</span>
                    </button>

                    {/* Save */}
                    <button
                      type="button"
                      aria-label={isSaved ? 'Remove from saved' : 'Save reel'}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSaveToggle(reel.id);
                      }}
                      className="flex flex-col items-center gap-0.5 cursor-pointer"
                    >
                      <span className="w-11 h-11 rounded-full bg-black/38 backdrop-blur-xs flex items-center justify-center">
                        <Bookmark
                          className={`w-5 h-5 ${isSaved ? 'fill-[#F5C451] text-[#F5C451]' : 'text-white'}`}
                        />
                      </span>
                      <span className="text-[11px] font-semibold drop-shadow">
                        {isSaved ? 'Saved' : 'Save'}
                      </span>
                    </button>

                    {/* Mute / Unmute */}
                    {reel.videoUrl && (!lockedExclusive || canPlay5sPreview) && (
                      <button
                        type="button"
                        aria-label={muted ? 'Unmute reel' : 'Mute reel'}
                        onClick={(e) => {
                          e.stopPropagation();
                          setMuted((m) => !m);
                        }}
                        className="w-9 h-9 rounded-full bg-black/45 backdrop-blur-xs flex items-center justify-center cursor-pointer"
                      >
                        {muted ? <VolumeX className="w-4 h-4 text-white" /> : <Volume2 className="w-4 h-4 text-[#D9FF70]" />}
                      </button>
                    )}
                  </div>

                  {/* BOTTOM-LEFT OVERLAY: Badge, Creator, Title (2 lines), Category, Buy/Unlock CTA */}
                  <div className="absolute left-4 right-20 bottom-[106px] md:bottom-7 z-20 text-white space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isExclusive && isOwned ? (
                        <span
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold"
                          style={{ backgroundColor: '#D9FF70', color: '#0A3D2C' }}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Owned
                        </span>
                      ) : isExclusive ? (
                        <span
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wide"
                          style={{ backgroundColor: '#F5C451', color: '#1F1600' }}
                        >
                          <Crown className="w-3 h-3" /> EXCLUSIVE · {money(reel.priceUsd)}
                        </span>
                      ) : null}
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/18 backdrop-blur-xs text-white/95">
                        {reel.category}
                      </span>
                    </div>

                    <p className="text-[13px] font-bold text-white/95 drop-shadow">
                      @{reel.creatorName.replace(/\s+/g, '').toLowerCase()} · {reel.creatorCity}
                    </p>

                    <h2 className="text-[16px] font-semibold leading-snug line-clamp-2 drop-shadow">
                      {reel.title}
                    </h2>

                    {lockedExclusive && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openUnlockSheet(reel);
                        }}
                        className="mt-1 h-9 px-4 rounded-full text-[12px] font-bold inline-flex items-center gap-1.5 shadow-md cursor-pointer active:scale-[0.97] transition-transform"
                        style={{ backgroundColor: '#F5C451', color: '#1F1600' }}
                      >
                        <Lock className="w-3.5 h-3.5" /> Unlock {money(reel.priceUsd)}
                      </button>
                    )}
                  </div>

                  {/* Thin progress bar at bottom edge */}
                  <div className="absolute bottom-0 inset-x-0 h-[3px] bg-white/20 z-30">
                    <div
                      className="h-full transition-all duration-150"
                      style={{
                        width: `${prog}%`,
                        backgroundColor: isExclusive ? '#F5C451' : '#D9FF70',
                      }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* + CORNER ACTION SHEET */}
        <BottomSheet
          open={plusSheetOpen}
          onClose={() => setPlusSheetOpen(false)}
          title="Create & Manage Reels"
        >
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => openUploadMode('free')}
              className="w-full p-4 rounded-[16px] flex items-center gap-3.5 text-left cursor-pointer transition-colors"
              style={{
                backgroundColor: isDark ? c.card : '#FFFFFF',
                borderWidth: 1,
                borderStyle: 'solid',
                borderColor: subtleBorder,
              }}
            >
              <span
                className="w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0"
                style={{ backgroundColor: `${c.primary}1A`, color: c.primary }}
              >
                <Upload className="w-5 h-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-bold" style={{ color: c.text }}>
                  Upload Free Reel
                </p>
                <p className="text-[12px]" style={{ color: c.grey }}>
                  Share tips & grow followers in Discover
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => openUploadMode('paid')}
              className="w-full p-4 rounded-[16px] flex items-center gap-3.5 text-left cursor-pointer transition-colors"
              style={{
                backgroundColor: isDark ? c.card : '#FFFFFF',
                borderWidth: 1,
                borderStyle: 'solid',
                borderColor: '#F5C45188',
              }}
            >
              <span
                className="w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0"
                style={{ backgroundColor: '#F5C4512E', color: isDark ? '#F5C451' : '#8A6300' }}
              >
                <Crown className="w-5 h-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-bold" style={{ color: c.text }}>
                  Sell Exclusive Reel
                </p>
                <p className="text-[12px]" style={{ color: c.grey }}>
                  $1–$50 · you keep 90% · reviewed before sale
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setPlusSheetOpen(false);
                setSubTab('balance');
              }}
              className="w-full p-4 rounded-[16px] flex items-center gap-3.5 text-left cursor-pointer transition-colors"
              style={{
                backgroundColor: isDark ? c.card : '#FFFFFF',
                borderWidth: 1,
                borderStyle: 'solid',
                borderColor: subtleBorder,
              }}
            >
              <span
                className="w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0"
                style={{ backgroundColor: `${c.primary}12`, color: c.text }}
              >
                <Wallet className="w-5 h-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-bold" style={{ color: c.text }}>
                  My Uploads & Sales
                </p>
                <p className="text-[12px]" style={{ color: c.grey }}>
                  Balance, withdrawals, review status & ledger
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !dataSaver;
                setDataSaverState(next);
                persistDataSaver(next);
                notify(next ? 'Data Saver ON (480p stream)' : 'Data Saver OFF (720p stream)', 'info');
              }}
              className="w-full p-4 rounded-[16px] flex items-center justify-between gap-3.5 text-left cursor-pointer transition-colors"
              style={{
                backgroundColor: isDark ? c.card : '#FFFFFF',
                borderWidth: 1,
                borderStyle: 'solid',
                borderColor: dataSaver ? c.primary : subtleBorder,
              }}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span
                  className="w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0"
                  style={{ backgroundColor: dataSaver ? `${c.primary}1F` : `${c.primary}10`, color: dataSaver ? c.primary : c.text }}
                >
                  <WifiOff className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[15px] font-bold" style={{ color: c.text }}>
                    Data Saver (480p)
                  </p>
                  <p className="text-[12px]" style={{ color: c.grey }}>
                    Uses smaller video & fewer preloads on slow 4G
                  </p>
                </div>
              </div>
              <span
                className="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0"
                style={{
                  backgroundColor: dataSaver ? c.primary : isDark ? 'rgba(255,255,255,0.1)' : '#E8EDE9',
                  color: dataSaver ? '#FFFFFF' : c.grey,
                }}
              >
                {dataSaver ? 'ON' : 'OFF'}
              </span>
            </button>
          </div>
        </BottomSheet>

        {/* Comments Sheet */}
        <BottomSheet
          open={Boolean(commentsReel)}
          onClose={() => setCommentsReel(null)}
          title={`Comments${commentsReel ? ` · ${commentsReel.comments?.length || 0}` : ''}`}
        >
          {commentsReel && (
            <div className="space-y-3">
              {(commentsReel.comments || []).length === 0 ? (
                <p className="text-[13px] py-4 text-center" style={{ color: c.grey }}>
                  No comments yet. Be the first!
                </p>
              ) : (
                (commentsReel.comments || []).map((cm) => (
                  <div
                    key={cm.id}
                    className="p-3 rounded-[14px]"
                    style={{ borderWidth: 1, borderStyle: 'solid', borderColor: subtleBorder }}
                  >
                    <p className="text-[12px] font-semibold" style={{ color: c.text }}>
                      {cm.authorName}
                    </p>
                    <p className="text-[13px] mt-0.5" style={{ color: c.grey }}>
                      {cm.text}
                    </p>
                  </div>
                ))
              )}
              <form onSubmit={handleAddComment} className="flex gap-2">
                <Input
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder="Write a comment..."
                />
                <PrimaryButton type="submit" disabled={commentBusy || !newComment.trim()}>
                  Post
                </PrimaryButton>
              </form>
            </div>
          )}
        </BottomSheet>

        {/* Unlock Exclusive Reel Paynow Checkout Sheet */}
        <BottomSheet
          open={Boolean(checkoutVideo)}
          onClose={() => {
            if (!paying && !polling) setCheckoutVideo(null);
          }}
          title="Unlock Exclusive Reel"
        >
          {checkoutVideo && (
            <div className="space-y-3.5">
              <div
                className="p-3.5 rounded-[14px] text-[13px] font-mono-num space-y-1"
                style={{ borderWidth: 1, borderStyle: 'solid', borderColor: '#F5C45166' }}
              >
                <div className="flex justify-between font-bold">
                  <span className="truncate pr-2">{checkoutVideo.title}</span>
                  <span>{money(checkoutVideo.priceUsd)}</span>
                </div>
                <div className="flex justify-between text-[12px]" style={{ color: c.grey }}>
                  <span>Creator (90%)</span>
                  <span>{money(checkoutVideo.priceUsd * 0.9)}</span>
                </div>
                <div className="flex justify-between text-[12px]" style={{ color: c.grey }}>
                  <span>Vusani Orphans (10%)</span>
                  <span>{money(checkoutVideo.priceUsd * 0.1)}</span>
                </div>
              </div>
              {!paynowConfigured && (
                <p className="text-[12px] font-medium text-amber-600">
                  Paynow merchant keys are not configured on this server yet.
                </p>
              )}
              {payError && <p className="text-[12px] font-semibold text-red-600">{payError}</p>}
              {pendingPay ? (
                <div className="space-y-3">
                  <p className="text-[13px]">{pendingPay.instructions}</p>
                  {pendingPay.browserUrl && (
                    <a
                      href={pendingPay.browserUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full h-11 rounded-[14px] flex items-center justify-center gap-1.5 text-[13px] font-semibold"
                      style={{
                        borderWidth: 1,
                        borderStyle: 'solid',
                        borderColor: c.primary,
                        color: c.primary,
                      }}
                    >
                      Open Paynow <ExternalLink className="w-4 h-4" />
                    </a>
                  )}
                  <PrimaryButton fullWidth loading={polling} onClick={() => void handleVerifyPayment()}>
                    Verify Payment
                  </PrimaryButton>
                </div>
              ) : (
                <form onSubmit={handleBuyVideo} className="space-y-3">
                  <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value as any)}>
                    <option value="ecocash">EcoCash</option>
                    <option value="onemoney">OneMoney</option>
                    <option value="innbucks">InnBucks</option>
                    <option value="paynow">Paynow Web</option>
                  </Select>
                  {payMethod !== 'paynow' && (
                    <Input
                      value={payPhone}
                      onChange={(e) => setPayPhone(e.target.value)}
                      placeholder="0771234567"
                    />
                  )}
                  <PrimaryButton fullWidth type="submit" loading={paying}>
                    Unlock for {money(checkoutVideo.priceUsd)}
                  </PrimaryButton>
                </form>
              )}
            </div>
          )}
        </BottomSheet>
      </div>
    );
  }

  // ===================== UPLOAD OR MY UPLOADS & SALES SUB-SCREENS =====================
  return (
    <div
      className="px-4 pt-4 space-y-4 min-w-0 max-w-2xl mx-auto"
      style={{ paddingBottom: subTab === 'upload' ? Math.max(120, keyboard.offset + 96) : 48 }}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={() => setSubTab('feed')}
          aria-label="Back to Reels feed"
          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
          style={{
            borderWidth: 1,
            borderStyle: 'solid',
            borderColor: subtleBorder,
            color: c.text,
          }}
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0">
          <h1 className="font-display text-[22px] font-bold leading-tight truncate" style={{ color: c.text }}>
            {subTab === 'upload'
              ? videoType === 'paid'
                ? 'Sell Exclusive Reel'
                : 'Upload Free Reel'
              : 'My Uploads & Sales'}
          </h1>
          <p className="text-[12px] truncate" style={{ color: c.grey }}>
            {subTab === 'upload'
              ? videoType === 'paid'
                ? 'Exclusive reels are reviewed before sale · 90% creator / 10% orphans'
                : 'Share useful tips on Discover'
              : `Available balance: ${money(realBalanceUsd)}`}
          </p>
        </div>
      </div>

      {/* ========================= UPLOAD SCREEN (exact order 1→5, bottom nav hidden) ========================= */}
      {subTab === 'upload' && (
        publishedReel ? (
          /* Dedicated Success Screen (never banner over video!) */
          <Card className="max-w-lg mx-auto py-8 text-center space-y-4">
            <div
              className="w-16 h-16 mx-auto rounded-full flex items-center justify-center"
              style={{ backgroundColor: `${c.primary}1A`, color: c.primary }}
            >
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <div className="space-y-1">
              <h2 className="text-[22px] font-bold" style={{ color: c.text }}>
                {publishedReel.moderationStatus === 'review_pending'
                  ? 'Uploaded — Review Pending'
                  : 'Reel Published!'}
              </h2>
              <p className="text-[13px]" style={{ color: c.grey }}>
                {publishedReel.video.title}
                {publishedReel.moderationReasons.length > 0
                  ? ` · ${publishedReel.moderationReasons.join(' · ')}`
                  : ' is now live on the Vusani feed.'}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <PrimaryButton
                fullWidth
                onClick={() => {
                  setSubTab('feed');
                  setActiveReelId(publishedReel.video.id);
                  setPublishedReel(null);
                }}
              >
                <Play className="w-4 h-4" /> View Reel
              </PrimaryButton>
              <GhostButton
                fullWidth
                onClick={() =>
                  shareToWhatsApp(`Check out my new Reel "${publishedReel.video.title}" on Vusani!`)
                }
              >
                <Share2 className="w-4 h-4" /> Share
              </GhostButton>
            </div>
            <button
              type="button"
              onClick={resetUploadForm}
              className="text-[13px] font-semibold cursor-pointer hover:underline"
              style={{ color: c.primary }}
            >
              Upload Another Reel
            </button>
          </Card>
        ) : (
          <div className="max-w-xl mx-auto space-y-4">
            {/* 1. VIDEO FIRST: preview / duration / size / cover frame */}
            <Card className="space-y-3">
              <p className="text-[15px] font-semibold" style={{ color: c.text }}>
                1. Choose your video
              </p>
              {previewUrl && selectedFile ? (
                <div className="space-y-3">
                  {/* Custom preview player (no ugly browser chrome, hidden filename) */}
                  <div className="relative rounded-[16px] overflow-hidden aspect-[9/12] max-h-[280px] bg-black mx-auto">
                    <video
                      ref={previewVideoRef}
                      src={previewUrl}
                      poster={coverFrameUrl || undefined}
                      muted={previewMuted}
                      playsInline
                      loop
                      onPlay={() => setPreviewPlaying(true)}
                      onPause={() => setPreviewPlaying(false)}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-x-0 bottom-0 p-2.5 flex items-center justify-between bg-gradient-to-t from-black/75 to-transparent">
                      <button
                        type="button"
                        onClick={() => {
                          const v = previewVideoRef.current;
                          if (!v) return;
                          if (v.paused) v.play().catch(() => {});
                          else v.pause();
                        }}
                        aria-label={previewPlaying ? 'Pause preview' : 'Play preview'}
                        className="h-9 px-3.5 rounded-full bg-black/55 text-white text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        {previewPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        {previewPlaying ? 'Pause' : 'Play'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMuted((m) => !m)}
                        aria-label={previewMuted ? 'Unmute preview' : 'Mute preview'}
                        className="w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center cursor-pointer"
                      >
                        {previewMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]" style={{ color: c.grey }}>
                    <span>
                      {(selectedFile.size / (1024 * 1024)).toFixed(1)} MB
                      {videoDuration > 0 ? ` · ${formatDuration(videoDuration)}` : ''}
                      {' · Will encode 720p & 480p'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePickVideo(null)}
                      className="font-semibold text-red-600 cursor-pointer"
                    >
                      Replace
                    </button>
                  </div>
                  {/* Cover frame picker (3 extracted frames) */}
                  {coverFrames.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[12px] font-semibold" style={{ color: c.text }}>
                        Pick cover frame
                      </p>
                      <div className="flex items-center gap-2.5">
                        {coverFrames.map((frame, i) => {
                          const selected = coverFrameUrl === frame;
                          return (
                            <button
                              key={i}
                              type="button"
                              onClick={() => setCoverFrameUrl(frame)}
                              className="relative rounded-xl overflow-hidden cursor-pointer"
                              style={{
                                width: 56,
                                height: 76,
                                borderWidth: 2,
                                borderStyle: 'solid',
                                borderColor: selected ? c.primary : subtleBorder,
                              }}
                            >
                              <img src={frame} alt={`Cover option ${i + 1}`} className="w-full h-full object-cover" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <label
                  className="flex flex-col items-center justify-center gap-2 py-8 px-4 rounded-[16px] border-dashed cursor-pointer text-center"
                  style={{
                    borderWidth: 1.5,
                    borderStyle: 'dashed',
                    borderColor: c.primary,
                    backgroundColor: `${c.primary}0D`,
                  }}
                >
                  <Upload className="w-7 h-7" style={{ color: c.primary }} />
                  <span className="text-[14px] font-semibold" style={{ color: c.text }}>
                    Tap to pick video (MP4, WebM, MOV)
                  </span>
                  <span className="text-[12px]" style={{ color: c.grey }}>
                    MP4, MOV or WebM · up to 3 min · auto-optimized to 720p
                  </span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,video/*"
                    className="hidden"
                    onChange={(e) => handlePickVideo(e.target.files?.[0] || null)}
                  />
                </label>
              )}
              {selectedFile && videoDuration > MAX_VIDEO_DURATION_SEC && (
                <p className="text-[12px] font-semibold text-red-600 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" /> Video too long, max 3 min.
                </p>
              )}
            </Card>

            {/* 2. FREE OR EXCLUSIVE */}
            <Card className="space-y-2.5">
              <p className="text-[15px] font-semibold" style={{ color: c.text }}>
                2. Free or Exclusive
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    { id: 'free', label: 'Free Reel', desc: 'Everyone watches ($0)' },
                    { id: 'paid', label: 'Exclusive Reel', desc: '$1–$50 · you earn 90%' },
                  ] as const
                ).map((opt) => {
                  const active = videoType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setVideoType(opt.id)}
                      className="p-3.5 rounded-[14px] text-left cursor-pointer transition-colors"
                      style={{
                        borderWidth: 1.5,
                        borderStyle: 'solid',
                        borderColor: active ? c.primary : subtleBorder,
                        backgroundColor: active ? `${c.primary}18` : 'transparent',
                      }}
                    >
                      <p className="text-[14px] font-bold" style={{ color: active ? c.primary : c.text }}>
                        {opt.label}
                      </p>
                      <p className="text-[12px] mt-0.5" style={{ color: c.grey }}>
                        {opt.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </Card>

            {/* 3. CAPTION & CATEGORY */}
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[15px] font-semibold" style={{ color: c.text }}>
                  3. Caption {videoType === 'free' ? '(optional)' : '(10+ chars)'}
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/studios')}
                  className="text-[12px] font-semibold cursor-pointer hover:underline"
                  style={{ color: c.primary }}
                >
                  Open Studios
                </button>
              </div>
              <div>
                <Input
                  value={upTitle}
                  onFocus={(e) => e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                  onChange={(e) => {
                    setUpTitle(e.target.value);
                    if (uploadPhase === 'failed') { setUploadError(null); setUploadErrorCode(null); setUploadPhase('idle'); }
                  }}
                  placeholder={videoType === 'paid' ? 'Describe what buyers unlock (10+ chars)' : 'Say something...'}
                />
                {titleError && (
                  <p className="text-[12px] font-semibold text-red-600 mt-1">{titleError}</p>
                )}
              </div>
              <Textarea
                rows={2}
                value={upDescription}
                onFocus={(e) => e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                onChange={(e) => {
                  setUpDescription(e.target.value);
                  if (uploadPhase === 'failed') { setUploadError(null); setUploadErrorCode(null); setUploadPhase('idle'); }
                }}
                placeholder="More details (optional)"
              />
              <Select value={upCategory} onChange={(e) => setUpCategory(e.target.value)}>
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </Select>
            </Card>

            {/* 4. PRICE (if Exclusive) — inline red validation min $1 max $50 */}
            {videoType === 'paid' && (
              <Card className="space-y-2.5">
                <p className="text-[15px] font-semibold" style={{ color: c.text }}>
                  4. Exclusive Price ($1–$50 USD)
                </p>
                <Input
                  type="number"
                  min={1}
                  max={50}
                  step="0.5"
                  value={priceInput}
                  onFocus={(e) => e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                  onChange={(e) => {
                    handlePriceChange(e.target.value);
                    if (uploadPhase === 'failed') { setUploadError(null); setUploadErrorCode(null); setUploadPhase('idle'); }
                  }}
                  placeholder="5"
                  aria-invalid={Boolean(priceError)}
                />
                {priceError ? (
                  <p className="text-[12px] font-semibold text-red-600 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" /> {priceError}
                  </p>
                ) : (
                  <p className="text-[12px] font-mono-num" style={{ color: c.grey }}>
                    You earn {money(numericPrice * 0.9)} (90%) · Vusani Orphans {money(numericPrice * 0.1)} (10%)
                  </p>
                )}
              </Card>
            )}

            {/* 5. ONE-TIME CREATOR AGREEMENT (hidden after first accepted upload) */}
            {!creatorAgreedBefore && (
              <Card className="space-y-3">
                <p className="text-[15px] font-semibold" style={{ color: c.text }}>
                  One-time creator safety agreement
                </p>
                <label className="flex items-center gap-2.5 text-[12px] cursor-pointer" style={{ color: c.text }}>
                  <input
                    type="checkbox"
                    checked={noChildHarmChecked}
                    onChange={(e) => setNoChildHarmChecked(e.target.checked)}
                    className="w-4 h-4 shrink-0"
                    style={{ accentColor: c.primary }}
                  />
                  No child safety harm or abusive content
                </label>
                <label className="flex items-center gap-2.5 text-[12px] cursor-pointer" style={{ color: c.text }}>
                  <input
                    type="checkbox"
                    checked={originalityChecked}
                    onChange={(e) => setOriginalityChecked(e.target.checked)}
                    className="w-4 h-4 shrink-0"
                    style={{ accentColor: c.primary }}
                  />
                  Original content (no stolen copyright or third-party watermark)
                </label>
                <p className="text-[11px]" style={{ color: c.grey }}>
                  Shown once on your first upload. Exclusive reels are reviewed before sale.
                </p>
              </Card>
            )}

            {/* Upload State Machine: compressing -> uploading -> processing -> failed (with code & retry same file) */}
            {(uploading || uploadPhase === 'failed') && (
              <Card className="space-y-2.5">
                {uploading ? (
                  <>
                    <div className="flex items-center justify-between text-[13px] font-mono-num">
                      <span className="font-bold" style={{ color: c.primary }}>
                        {uploadPhase === 'compressing'
                          ? `Preparing ${uploadPct}%`
                          : uploadPhase === 'processing'
                            ? 'Processing 720p & 480p...'
                            : `Uploading ${uploadPct}%`}
                      </span>
                      <span style={{ color: c.grey }}>
                        {uploadPhase === 'uploading' && selectedFile
                          ? `${uploadLoadedMb.toFixed(1)}/${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB · ${uploadMbps.toFixed(1)} MB/s`
                          : 'Optimizing for slow 4G'}
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : '#E8EDE9' }}>
                      <div
                        className="h-full rounded-full transition-all duration-150"
                        style={{
                          width: `${uploadPhase === 'processing' ? 100 : uploadPct}%`,
                          backgroundColor: c.primary,
                        }}
                      />
                    </div>
                    {uploadPhase === 'uploading' && (
                      <GhostButton compact onClick={cancelUpload}>
                        <X className="w-4 h-4" /> Cancel Upload
                      </GhostButton>
                    )}
                  </>
                ) : uploadError ? (
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[12px] font-semibold text-red-600">{uploadError}</p>
                      {uploadErrorCode && (
                        <p className="text-[11px] font-mono-num" style={{ color: c.grey }}>
                          Code: {uploadErrorCode} · File kept ready to retry
                        </p>
                      )}
                    </div>
                    <GhostButton compact onClick={() => void handleUploadSubmit()}>
                      <RotateCcw className="w-3.5 h-3.5" /> Retry
                    </GhostButton>
                  </div>
                ) : null}
              </Card>
            )}

            {/* Sticky Upload button above keyboard + disabled reason list */}
            <div
              className="fixed inset-x-0 z-50 px-4 pt-2.5 pb-3 border-t backdrop-blur-xl"
              style={{
                bottom: keyboard.open ? keyboard.offset : 0,
                backgroundColor: isDark ? `${logoTokens.statusBarBg}F2` : 'rgba(255,255,255,0.95)',
                borderColor: subtleBorder,
              }}
            >
              <div className="max-w-xl mx-auto space-y-1.5">
                {!canUpload && !uploading && uploadReasons.length > 0 && (
                  <p className="text-[11px] font-medium text-center" style={{ color: c.grey }}>
                    Missing: {uploadReasons.join(' · ')}
                  </p>
                )}
                <PrimaryButton
                  fullWidth
                  loading={uploading}
                  disabled={!canUpload}
                  onClick={() => void handleUploadSubmit()}
                >
                  <Upload className="w-4 h-4" />
                  {uploading
                    ? `Uploading ${uploadPct}%...`
                    : videoType === 'paid'
                      ? `Upload & Submit (${priceError ? 'Set $1–$50' : money(numericPrice)})`
                      : 'Upload Free Reel'}
                </PrimaryButton>
              </div>
            </div>
          </div>
        )
      )}

      {/* ========================= EARNINGS & WITHDRAW ========================= */}
      {subTab === 'balance' && (
        <div className="space-y-4">
          <Withdraw onBalanceChange={(nextBal) => setRealBalanceUsd(nextBal)} />
          <div className="grid md:grid-cols-2 gap-3">
            <Card className="space-y-2.5">
              <h2 className="text-[16px] font-semibold" style={{ color: c.text }}>
                My Reels ({myListedVideos.length})
              </h2>
              {myListedVideos.length === 0 ? (
                <p className="text-[13px]" style={{ color: c.grey }}>
                  No reels uploaded yet.
                </p>
              ) : (
                myListedVideos.map((v) => (
                  <div
                    key={v.id}
                    className="py-2 border-b last:border-b-0 flex items-center justify-between gap-2 text-[13px]"
                    style={{ borderColor: subtleBorder }}
                  >
                    <span className="truncate font-medium">{v.title}</span>
                    <span className="font-mono-num shrink-0 text-[12px]" style={{ color: c.grey }}>
                      {v.status === 'review_pending'
                        ? 'Pending review'
                        : v.forSale
                          ? `${money(v.priceUsd)} · ${v.sales} sold`
                          : 'Free'}
                    </span>
                  </div>
                ))
              )}
            </Card>
            <Card className="space-y-2.5">
              <h2 className="text-[16px] font-semibold" style={{ color: c.text }}>
                Sales Ledger
              </h2>
              {mySales.length === 0 ? (
                <p className="text-[13px]" style={{ color: c.grey }}>
                  No completed sales yet — $0.00 earned.
                </p>
              ) : (
                mySales.map((s) => (
                  <div
                    key={s.id}
                    className="py-2 border-b last:border-b-0 flex items-center justify-between gap-2 text-[12px]"
                    style={{ borderColor: subtleBorder }}
                  >
                    <span className="font-mono-num font-semibold">{s.reference}</span>
                    <span className="font-mono-num font-bold" style={{ color: c.primary }}>
                      +{money(s.sellerEarningsUsd)}
                    </span>
                  </div>
                ))
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
};
