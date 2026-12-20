import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  Calendar,
  CheckCircle2,
  CreditCard,
  Flag,
  Heart,
  Headphones,
  MessageCircle,
  MessageSquare,
  Mic,
  Package,
  Plus,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Square,
  Star,
  Trash2,
  Upload,
  Users,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { exportTextPDF } from '../lib/export.ts';
import { speakNaturally, stopSpeaking } from '../lib/voice.ts';
import { openWhatsApp } from '../lib/whatsapp.ts';
import { OFFLINE_MARKETPLACE_LISTINGS } from '../data/offlineSeedData.ts';
import {
  STORAGE_KEYS,
  awardLocalXp,
  enqueueSync,
  getLocalMarketplaceData,
  getLocalWorkspace,
  readJson,
  saveLocalWorkspace,
  writeJson,
} from '../lib/offlineStore.ts';

export type MarketplaceSubTab = 'listings' | 'consultancy' | 'connect' | 'movement' | 'payments';

const ORDER_STEPS = ['new', 'paid', 'packed', 'delivered'] as const;
const STEP_LABELS: Record<string, string> = {
  new: 'New Order',
  paid: 'Paid',
  packed: 'Packed',
  delivered: 'Delivered',
};

const YOUTH_EVENTS = [
  {
    id: 'harare-founders-meetup',
    title: 'Harare Youth Founders & Hustlers Meetup',
    date: 'Every 2nd Saturday · 10:00 CAT',
    location: 'Impact Hub / Sam Levy Innovation Corner, Harare',
    topic: 'Cashflow, EcoCash merchant setups & collective bulk buying',
  },
  {
    id: 'byo-market-clinic',
    title: 'Bulawayo SME Packaging & Export Clinic',
    date: 'Monthly · 14:00 CAT',
    location: 'National Art Gallery Innovation Room, Bulawayo',
    topic: 'Baobab, moringa & craft export readiness + ZIMRA compliance',
  },
  {
    id: 'gbv-youth-dialogue',
    title: 'Truth Behind GBV — Youth Empowerment & Safe Workplaces',
    date: 'Bi-weekly Live Session · 17:30 CAT',
    location: 'Vusani Youth Movement Online & Campus Chapters',
    topic: 'Community safety, economic independence & youth advocacy',
  },
];

function sanitizeWhatsapp(raw?: string) {
  const digits = String(raw || '263771000248').replace(/[^\d]/g, '');
  if (!digits) return '263771000248';
  if (digits.startsWith('0')) return `263${digits.slice(1)}`;
  return digits;
}

export const MarketplaceHubView: React.FC<{ initialTab?: MarketplaceSubTab }> = ({
  initialTab = 'listings',
}) => {
  const { profile, activeBusiness, notify, refreshWorkspace } = useAuth();
  const [subTab, setSubTab] = useState<MarketplaceSubTab>(initialTab);

  const initialMkt = getLocalMarketplaceData();

  // Marketplace state
  const [listings, setListings] = useState<any[]>(initialMkt.listings);
  const [orders, setOrders] = useState<any[]>(initialMkt.orders);
  const [wishlistIds, setWishlistIds] = useState<number[]>(() =>
    Array.isArray(profile?.wishlistListingIds) ? profile.wishlistListingIds : []
  );
  const [wishlistOnly, setWishlistOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'product' | 'service'>('all');
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [cart, setCart] = useState<Array<{ id: number; title: string; businessName: string; priceUsd: number; qty: number; sellerWhatsapp?: string }>>(() => {
    try {
      const saved = localStorage.getItem('vusani_marketplace_cart');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [cartOpen, setCartOpen] = useState(false);
  const publishFormRef = useRef<HTMLFormElement | null>(null);
  const [newListing, setNewListing] = useState({
    businessName: activeBusiness?.name || '',
    title: '',
    listingType: 'product',
    category: 'Agribusiness & Food',
    location: activeBusiness?.location || 'Harare, Zimbabwe',
    priceUsd: '',
    description: '',
    sellerWhatsapp: '+26377',
    sellerEcocash: '077',
    isBoosted: false,
  });
  const [reviewForm, setReviewForm] = useState<{ listingId: number | null; rating: number; comment: string }>({
    listingId: null,
    rating: 5,
    comment: '',
  });

  // EcoCash / InnBucks payment modal state
  const [ecoModalListing, setEcoModalListing] = useState<any | null>(null);
  const [ecoMethod, setEcoMethod] = useState<'ecocash' | 'innbucks'>('ecocash');
  const [ecoQty, setEcoQty] = useState(1);
  const [ecoRef, setEcoRef] = useState('');
  const [ecoProofDataUrl, setEcoProofDataUrl] = useState('');
  const [ecoSubmitting, setEcoSubmitting] = useState(false);

  // Consultancy state
  const [services, setServices] = useState<any[]>(initialMkt.services);
  const [consultRequests, setConsultRequests] = useState<any[]>(initialMkt.consultRequests);
  const [briefForm, setBriefForm] = useState({
    serviceId: initialMkt.services[0]?.id || 0,
    projectTitle: '',
    brief: '',
    budgetUsd: '',
  });

  // Connect & Voice Notes state
  const [posts, setPosts] = useState<any[]>(initialMkt.posts);
  const [messages, setMessages] = useState<any[]>(initialMkt.messages);
  const [postForm, setPostForm] = useState({
    businessName: activeBusiness?.name || '',
    postType: 'partnership',
    title: '',
    content: '',
    location: 'Harare, Zimbabwe',
  });
  const [msgForm, setMsgForm] = useState({ recipientBusiness: '', subject: '', body: '' });
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceDataUrl, setVoiceDataUrl] = useState('');
  const [voiceDurationSec, setVoiceDurationSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Vusani Youth Movement Hub state
  const [rsvpEventIds, setRsvpEventIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('vusani_event_rsvps');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [storyForm, setStoryForm] = useState({
    businessName: activeBusiness?.name || '',
    title: '',
    content: '',
  });
  const [playingPodcast, setPlayingPodcast] = useState(false);

  // Payments state
  const [paymentOrders, setPaymentOrders] = useState<any[]>(initialMkt.paymentOrders);
  const [gateways, setGateways] = useState({ paynowZimbabweConfigured: false, internationalCardsConfigured: false });
  const [payForm, setPayForm] = useState({
    serviceType: 'subscription',
    description: 'Vusani Pro Monthly Plan ($3/mo)',
    amountUsd: '3.00',
    method: 'ecocash',
    mobileNumber: '',
  });

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      stopSpeaking();
    };
  }, []);

  const loadAll = useCallback(async () => {
    const local = getLocalMarketplaceData();
    try {
      const [mkt, cons, conn, pays] = await Promise.all([
        apiFetch<{ listings: any[]; orders: any[]; wishlistListingIds?: number[] }>('/api/marketplace'),
        apiFetch<{ services: any[]; requests: any[] }>('/api/consultancy'),
        apiFetch<{ posts: any[]; messages: any[] }>('/api/connect'),
        apiFetch<{ orders: any[]; gateways: any }>('/api/payments'),
      ]);
      const safeListings = Array.isArray(mkt?.listings) ? mkt.listings : [];
      const safeOrders = Array.isArray(mkt?.orders) ? mkt.orders : [];
      const safeServices = Array.isArray(cons?.services) ? cons.services : [];
      const safeRequests = Array.isArray(cons?.requests) ? cons.requests : [];
      const safePosts = Array.isArray(conn?.posts) ? conn.posts : [];
      const safeMessages = Array.isArray(conn?.messages) ? conn.messages : [];
      const safePayOrders = Array.isArray(pays?.orders) ? pays.orders : [];

      const baseListings = safeListings.length ? safeListings : local.listings;
      const seenListingIds = new Set([...local.listings.filter((l) => l.id < 0), ...baseListings].map((l) => l.id));
      const mergedListings = [
        ...local.listings.filter((l) => l.id < 0),
        ...baseListings,
        ...OFFLINE_MARKETPLACE_LISTINGS.filter((s) => !seenListingIds.has(s.id)),
      ];
      const mergedOrders = [...local.orders.filter((o) => o.id < 0), ...safeOrders];
      const mergedRequests = [...local.consultRequests.filter((r) => r.id < 0), ...safeRequests];
      const mergedPosts = [...local.posts.filter((p) => p.id < 0), ...(safePosts.length ? safePosts : local.posts)];
      const mergedMsgs = [...local.messages.filter((m) => m.id < 0), ...safeMessages];
      const mergedPays = [...local.paymentOrders.filter((p) => p.id < 0), ...safePayOrders];

      setListings(mergedListings);
      setOrders(mergedOrders);
      writeJson(STORAGE_KEYS.MKT_LISTINGS, mergedListings);
      writeJson(STORAGE_KEYS.MKT_ORDERS, mergedOrders);

      if (Array.isArray(mkt?.wishlistListingIds)) {
        setWishlistIds(mkt.wishlistListingIds);
      }

      const nextServices = safeServices.length ? safeServices : local.services;
      setServices(nextServices);
      setConsultRequests(mergedRequests);
      writeJson(STORAGE_KEYS.CONSULT_REQUESTS, mergedRequests);
      if (nextServices[0] && !briefForm.serviceId) {
        setBriefForm((prev) => ({ ...prev, serviceId: nextServices[0].id }));
      }

      setPosts(mergedPosts);
      setMessages(mergedMsgs);
      writeJson(STORAGE_KEYS.CONNECT_POSTS, mergedPosts);
      writeJson(STORAGE_KEYS.CONNECT_MESSAGES, mergedMsgs);

      setPaymentOrders(mergedPays);
      writeJson(STORAGE_KEYS.PAYMENTS, mergedPays);
      setGateways(pays?.gateways || { paynowZimbabweConfigured: false, internationalCardsConfigured: false });
    } catch (err: any) {
      setListings(local.listings);
      setOrders(local.orders);
      setServices(local.services);
      setConsultRequests(local.consultRequests);
      setPosts(local.posts);
      setMessages(local.messages);
      setPaymentOrders(local.paymentOrders);
      if (!isBackendUnavailableError(err)) {
        notify(err.message || 'Could not load marketplace data.', 'error');
      }
    }
  }, [notify, briefForm.serviceId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const canBoost = (profile?.subscriptionTier && profile.subscriptionTier !== 'free') || (profile?.xp ?? 0) >= 500;

  const handlePublishListing = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/marketplace/listings', {
        method: 'POST',
        body: JSON.stringify(newListing),
      });
      setNewListing({ ...newListing, title: '', priceUsd: '', description: '', isBoosted: false });
      await Promise.all([loadAll(), refreshWorkspace()]);
      notify('Marketplace listing published (+80 XP).', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const localListing = {
          id: -Date.now(),
          sellerUserId: profile?.id ?? 1,
          businessName: newListing.businessName || activeBusiness?.name || 'My Venture',
          title: newListing.title,
          listingType: newListing.listingType,
          category: newListing.category,
          location: newListing.location,
          priceUsd: Number(newListing.priceUsd || 0),
          description: newListing.description,
          sellerWhatsapp: newListing.sellerWhatsapp,
          sellerEcocash: newListing.sellerEcocash,
          isBoosted: newListing.isBoosted,
          isVerifiedSeller: (profile?.xp ?? 0) >= 500 || profile?.subscriptionTier !== 'free',
          ratingAvg: 5,
          reviewCount: 0,
        };
        const nextListings = [localListing, ...(listings ?? [])];
        setListings(nextListings);
        writeJson(STORAGE_KEYS.MKT_LISTINGS, nextListings);
        awardLocalXp(80);
        enqueueSync('POST', '/api/marketplace/listings', newListing);
        setNewListing({ ...newListing, title: '', priceUsd: '', description: '', isBoosted: false });
        await refreshWorkspace();
        notify('Saved locally (+80 XP) — will sync when online.', 'info');
      } else {
        notify(err.message || 'Failed to publish listing.', 'error');
      }
    }
  };

  const handleToggleBoost = async (listingId: number) => {
    try {
      await apiFetch(`/api/marketplace/listings/${listingId}/boost`, { method: 'POST' });
      await loadAll();
      notify('Listing boost updated.', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const next = (listings ?? []).map((l) =>
          l.id === listingId ? { ...l, isBoosted: !l.isBoosted } : l
        );
        setListings(next);
        writeJson(STORAGE_KEYS.MKT_LISTINGS, next);
        if (listingId > 0) enqueueSync('POST', `/api/marketplace/listings/${listingId}/boost`);
        notify('Saved locally — will sync when online.', 'info');
      } else {
        notify(err.message || 'Could not toggle boost.', 'error');
      }
    }
  };

  const handleToggleWishlist = async (listingId: number) => {
    try {
      const res = await apiFetch<{ wishlistListingIds: number[]; saved: boolean }>('/api/marketplace/wishlist/toggle', {
        method: 'POST',
        body: JSON.stringify({ listingId }),
      });
      setWishlistIds(res.wishlistListingIds || []);
      await refreshWorkspace();
      notify(res.saved ? 'Saved to My Wishlist.' : 'Removed from My Wishlist.', 'info');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const exists = wishlistIds.includes(listingId);
        const nextWishlist = exists
          ? wishlistIds.filter((id) => id !== listingId)
          : [...wishlistIds, listingId];
        setWishlistIds(nextWishlist);
        const ws = getLocalWorkspace();
        if (ws.user) {
          saveLocalWorkspace({ ...ws, user: { ...ws.user, wishlistListingIds: nextWishlist } });
        }
        enqueueSync('POST', '/api/marketplace/wishlist/toggle', { listingId });
        await refreshWorkspace();
        notify(exists ? 'Removed from My Wishlist.' : 'Saved to My Wishlist (offline).', 'info');
      } else {
        notify(err.message || 'Could not update wishlist.', 'error');
      }
    }
  };

  const handleOrderListing = async (listingId: number, orderType: 'enquiry' | 'order') => {
    const payload = { listingId, orderType, quantity: 1 };
    try {
      await apiFetch('/api/marketplace/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await loadAll();
      notify(orderType === 'order' ? 'Order created (Status: New Order).' : 'Enquiry sent to seller.', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const listing = (listings ?? []).find((l) => l.id === listingId);
        const localOrder = {
          id: -Date.now(),
          listingId,
          listingTitle: listing?.title || `Listing #${listingId}`,
          sellerBusiness: listing?.businessName || 'Vusani Seller',
          isSellerOrder: false,
          orderType,
          quantity: 1,
          totalUsd: Number(listing?.priceUsd || 0),
          status: 'new',
        };
        const next = [localOrder, ...(orders ?? [])];
        setOrders(next);
        writeJson(STORAGE_KEYS.MKT_ORDERS, next);
        enqueueSync('POST', '/api/marketplace/orders', payload);
        notify('Saved locally — will sync when online.', 'info');
      } else {
        notify(err.message || 'Failed to send request.', 'error');
      }
    }
  };

  const openEcoCashModal = (item: any) => {
    setEcoModalListing(item);
    setEcoMethod('ecocash');
    setEcoQty(1);
    setEcoRef(`VUS-${item.id}-${Date.now().toString().slice(-5)}`);
    setEcoProofDataUrl('');
  };

  const handleProofFileChange = (file: File | undefined, onLoaded: (dataUrl: string) => void) => {
    if (!file) return;
    if (file.size > 1_500_000) {
      notify('Please pick a screenshot or photo under 1.5 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onLoaded(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitEcoOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ecoModalListing) return;
    setEcoSubmitting(true);
    const payload = {
      listingId: ecoModalListing.id,
      orderType: 'order',
      quantity: ecoQty,
      paymentMethod: ecoMethod,
      paymentRef: ecoRef,
      proofOfPaymentUrl: ecoProofDataUrl,
      note: `${ecoMethod.toUpperCase()} Ref: ${ecoRef}`,
    };
    try {
      await apiFetch('/api/marketplace/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setEcoModalListing(null);
      await loadAll();
      notify(
        ecoProofDataUrl
          ? 'Payment proof uploaded & order marked PAID for seller dispatch!'
          : 'Order logged with EcoCash/InnBucks reference — upload proof anytime in Orders.',
        'success'
      );
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const localOrder = {
          id: -Date.now(),
          listingId: ecoModalListing.id,
          listingTitle: ecoModalListing.title,
          sellerBusiness: ecoModalListing.businessName,
          isSellerOrder: false,
          orderType: 'order',
          quantity: ecoQty,
          totalUsd: Number(ecoModalListing.priceUsd || 0) * ecoQty,
          paymentMethod: ecoMethod,
          paymentRef: ecoRef,
          proofOfPaymentUrl: ecoProofDataUrl,
          status: ecoProofDataUrl ? 'paid' : 'new',
        };
        const next = [localOrder, ...(orders ?? [])];
        setOrders(next);
        writeJson(STORAGE_KEYS.MKT_ORDERS, next);
        enqueueSync('POST', '/api/marketplace/orders', payload);
        setEcoModalListing(null);
        notify('Saved locally — will sync when online.', 'info');
      } else {
        notify(err.message || 'Could not submit payment order.', 'error');
      }
    } finally {
      setEcoSubmitting(false);
    }
  };

  const handleUpdateOrderStatus = async (orderId: number, patch: { status?: string; proofOfPaymentUrl?: string }) => {
    try {
      await apiFetch(`/api/marketplace/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await loadAll();
      notify('Order tracking status updated.', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const next = (orders ?? []).map((o) => (o.id === orderId ? { ...o, ...patch } : o));
        setOrders(next);
        writeJson(STORAGE_KEYS.MKT_ORDERS, next);
        if (orderId > 0) enqueueSync('PATCH', `/api/marketplace/orders/${orderId}/status`, patch);
        notify('Saved locally — will sync when online.', 'info');
      } else {
        notify(err.message || 'Could not update order.', 'error');
      }
    }
  };

  const handleReport = async (targetType: string, targetId: number) => {
    const payload = { targetType, targetId, reason: 'Flagged by community member for admin review' };
    try {
      await apiFetch('/api/moderation/reports', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      notify('Report submitted to Vusani moderation team.', 'info');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        enqueueSync('POST', '/api/moderation/reports', payload);
        notify('Report saved locally — will sync when online.', 'info');
      } else {
        notify(err.message || 'Could not submit report.', 'error');
      }
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewForm.listingId) return;
    try {
      await apiFetch('/api/marketplace/reviews', {
        method: 'POST',
        body: JSON.stringify(reviewForm),
      });
      setReviewForm({ listingId: null, rating: 5, comment: '' });
      await loadAll();
      notify('Review published.', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const nextListings = (listings ?? []).map((l) => {
          if (l.id !== reviewForm.listingId) return l;
          const prevCount = Number(l.reviewCount || 0);
          const prevAvg = Number(l.ratingAvg || 5);
          const newCount = prevCount + 1;
          const newAvg = Number(((prevAvg * prevCount + reviewForm.rating) / newCount).toFixed(1));
          return { ...l, ratingAvg: newAvg, reviewCount: newCount };
        });
        setListings(nextListings);
        writeJson(STORAGE_KEYS.MKT_LISTINGS, nextListings);
        enqueueSync('POST', '/api/marketplace/reviews', reviewForm);
        setReviewForm({ listingId: null, rating: 5, comment: '' });
        notify('Saved locally — will sync when online.', 'info');
      } else {
        notify(err.message || 'Could not submit review.', 'error');
      }
    }
  };

  const handleConsultancySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/consultancy/requests', {
        method: 'POST',
        body: JSON.stringify(briefForm),
      });
      setBriefForm({ ...briefForm, projectTitle: '', brief: '', budgetUsd: '' });
      await loadAll();
      notify('Consultancy brief submitted (+40 XP).', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const localReq = {
          id: -Date.now(),
          ...briefForm,
          budgetUsd: Number(briefForm.budgetUsd || 0),
          status: 'pending_review',
        };
        const next = [localReq, ...(consultRequests ?? [])];
        setConsultRequests(next);
        writeJson(STORAGE_KEYS.CONSULT_REQUESTS, next);
        awardLocalXp(40);
        enqueueSync('POST', '/api/consultancy/requests', briefForm);
        setBriefForm({ ...briefForm, projectTitle: '', brief: '', budgetUsd: '' });
        await refreshWorkspace();
        notify('Saved locally (+40 XP) — will sync when online.', 'info');
      } else {
        notify(err.message || 'Could not submit consultancy brief.', 'error');
      }
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/connect/posts', {
        method: 'POST',
        body: JSON.stringify(postForm),
      });
      setPostForm({ ...postForm, title: '', content: '' });
      await loadAll();
      notify('Published to Vusani Connect (+50 XP).', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const localPost = {
          id: -Date.now(),
          ...postForm,
          authorName: profile?.displayName || 'Guest Founder',
          createdAt: new Date().toISOString(),
        };
        const next = [localPost, ...(posts ?? [])];
        setPosts(next);
        writeJson(STORAGE_KEYS.CONNECT_POSTS, next);
        awardLocalXp(50);
        enqueueSync('POST', '/api/connect/posts', postForm);
        setPostForm({ ...postForm, title: '', content: '' });
        await refreshWorkspace();
        notify('Saved locally (+50 XP) — will sync when online.', 'info');
      } else {
        notify(err.message || 'Failed to publish post.', 'error');
      }
    }
  };

  const startVoiceRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      notify('Voice recording is not supported on this browser.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      mediaRecorderRef.current = recorder;
      setRecordSeconds(0);
      setVoiceDataUrl('');
      setVoiceDurationSec(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          if (typeof reader.result === 'string') {
            setVoiceDataUrl(reader.result);
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      setRecording(true);
      let secs = 0;
      recordTimerRef.current = window.setInterval(() => {
        secs += 1;
        setRecordSeconds(secs);
        setVoiceDurationSec(secs);
        if (secs >= 60) {
          stopVoiceRecording();
        }
      }, 1000);
    } catch {
      notify('Allow microphone permission to record a voice note (max 60s).', 'error');
    }
  };

  const stopVoiceRecording = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      ...msgForm,
      voiceDataUrl,
      voiceDurationSec,
    };
    try {
      await apiFetch('/api/connect/messages', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setMsgForm({ recipientBusiness: '', subject: '', body: '' });
      setVoiceDataUrl('');
      setVoiceDurationSec(0);
      await loadAll();
      notify(voiceDataUrl ? 'Voice note & message sent.' : 'Direct message sent.', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const localMsg = {
          id: -Date.now(),
          senderName: profile?.displayName || 'Guest Founder',
          ...payload,
          createdAt: new Date().toISOString(),
        };
        const next = [localMsg, ...(messages ?? [])];
        setMessages(next);
        writeJson(STORAGE_KEYS.CONNECT_MESSAGES, next);
        enqueueSync('POST', '/api/connect/messages', payload);
        setMsgForm({ recipientBusiness: '', subject: '', body: '' });
        setVoiceDataUrl('');
        setVoiceDurationSec(0);
        notify('Saved locally — will sync when online.', 'info');
      } else {
        notify(err.message || 'Could not send message.', 'error');
      }
    }
  };

  const handleToggleRsvp = (eventId: string) => {
    const next = rsvpEventIds.includes(eventId)
      ? rsvpEventIds.filter((id) => id !== eventId)
      : [...rsvpEventIds, eventId];
    setRsvpEventIds(next);
    try {
      localStorage.setItem('vusani_event_rsvps', JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    notify(next.includes(eventId) ? 'RSVP confirmed for Vusani meetup!' : 'RSVP cancelled.', 'info');
  };

  const handlePublishYouthStory = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      businessName: storyForm.businessName || activeBusiness?.name || 'Vusani Youth Founder',
      postType: 'youth_story',
      title: storyForm.title,
      content: storyForm.content,
      location: activeBusiness?.location || 'Harare, Zimbabwe',
    };
    try {
      await apiFetch('/api/connect/posts', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setStoryForm({ ...storyForm, title: '', content: '' });
      await Promise.all([loadAll(), refreshWorkspace()]);
      notify('Youth story shared with the Vusani community (+50 XP).', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const localStory = {
          id: -Date.now(),
          ...payload,
          authorName: profile?.displayName || 'Guest Founder',
          createdAt: new Date().toISOString(),
        };
        const next = [localStory, ...(posts ?? [])];
        setPosts(next);
        writeJson(STORAGE_KEYS.CONNECT_POSTS, next);
        awardLocalXp(50);
        enqueueSync('POST', '/api/connect/posts', payload);
        setStoryForm({ ...storyForm, title: '', content: '' });
        await refreshWorkspace();
        notify('Saved locally (+50 XP) — will sync when online.', 'info');
      } else {
        notify(err.message || 'Could not publish story.', 'error');
      }
    }
  };

  const togglePodcastBriefing = () => {
    if (playingPodcast) {
      stopSpeaking();
      setPlayingPodcast(false);
      return;
    }
    const text =
      'Welcome to Truth Behind GBV, a flagship Vusani Youth Movement podcast. Today we discuss how youth economic independence, safe workplaces, and community mentorship empower survivors and build safer businesses across Zimbabwe.';
    setPlayingPodcast(true);
    speakNaturally(text, {
      force: true,
      expressive: false,
      onEnd: () => setPlayingPodcast(false),
    });
  };

  const handleInitiatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ order: any; gatewayConfigured: boolean }>('/api/payments/initiate', {
        method: 'POST',
        body: JSON.stringify(payForm),
      });
      await loadAll();
      notify(
        res.gatewayConfigured
          ? `Order ${res.order.reference} awaiting webhook verification.`
          : `Order ${res.order.reference} logged — awaiting merchant gateway activation.`,
        'info'
      );
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const localOrder = {
          id: -Date.now(),
          reference: `VUS-PAY-${Date.now().toString().slice(-6)}`,
          serviceType: payForm.serviceType,
          description: payForm.description,
          amountUsd: Number(payForm.amountUsd || 3),
          method: payForm.method,
          status: 'saved_offline',
          gatewayNotice: 'Saved locally in offline mode — will submit to Paynow/gateway automatically when online.',
        };
        const next = [localOrder, ...(paymentOrders ?? [])];
        setPaymentOrders(next);
        writeJson(STORAGE_KEYS.PAYMENTS, next);
        enqueueSync('POST', '/api/payments/initiate', payForm);
        notify(`Order ${localOrder.reference} saved locally — will sync when online.`, 'info');
      } else {
        notify(err.message || 'Could not initiate payment.', 'error');
      }
    }
  };

  const safeListings = Array.isArray(listings) ? listings : [];
  const safeWishlistIds = Array.isArray(wishlistIds) ? wishlistIds : [];
  const safePosts = Array.isArray(posts) ? posts : [];
  const safeOrders = Array.isArray(orders) ? orders : [];
  const safeServices = Array.isArray(services) ? services : [];
  const safeConsultRequests = Array.isArray(consultRequests) ? consultRequests : [];
  const safeMessages = Array.isArray(messages) ? messages : [];
  const safePaymentOrders = Array.isArray(paymentOrders) ? paymentOrders : [];
  const safeCompareIds = Array.isArray(compareIds) ? compareIds : [];

  const wishlistItems = safeListings.filter((l) => safeWishlistIds.includes(l.id));
  const filteredListings = safeListings.filter((l) => {
    const matchesType = typeFilter === 'all' || l.listingType === typeFilter;
    const matchesWishlist = !wishlistOnly || safeWishlistIds.includes(l.id);
    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      (l.title || '').toLowerCase().includes(q) ||
      (l.businessName || '').toLowerCase().includes(q) ||
      (l.category || '').toLowerCase().includes(q);
    return matchesType && matchesWishlist && matchesSearch;
  });

  const safeCart = Array.isArray(cart) ? cart : [];
  const cartCount = safeCart.reduce((acc, item) => acc + Number(item.qty || 1), 0);
  const cartTotalUsd = safeCart.reduce((acc, item) => acc + Number(item.priceUsd || 0) * Number(item.qty || 1), 0);

  const persistCart = (next: typeof cart) => {
    setCart(next);
    try {
      localStorage.setItem('vusani_marketplace_cart', JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const addToCart = (item: any) => {
    const existing = safeCart.find((c) => c.id === item.id);
    const next = existing
      ? safeCart.map((c) => (c.id === item.id ? { ...c, qty: c.qty + 1 } : c))
      : [
          ...safeCart,
          {
            id: item.id,
            title: item.title,
            businessName: item.businessName,
            priceUsd: Number(item.priceUsd || 0),
            qty: 1,
            sellerWhatsapp: item.sellerWhatsapp,
          },
        ];
    persistCart(next);
    notify(`Added "${item.title}" to Cart (${next.reduce((s, x) => s + x.qty, 0)} items).`, 'success');
  };

  const removeFromCart = (id: number) => {
    persistCart(safeCart.filter((c) => c.id !== id));
  };

  const checkoutCartViaWhatsApp = () => {
    if (safeCart.length === 0) return;
    const summary = safeCart
      .map((c) => `• ${c.qty}x ${c.title} ($${(c.priceUsd * c.qty).toFixed(2)}) [${c.businessName}]`)
      .join('\n');
    const msg = `Hi Vusani Marketplace! I'd like to order:\n${summary}\n\nTotal: $${cartTotalUsd.toFixed(2)} USD\nPreferred Payment: Paynow / EcoCash / Cash on Delivery`;
    openWhatsApp('263782216626', msg);
  };

  const youthStories = safePosts.filter((p) => p?.postType === 'youth_story');
  const b2bPosts = safePosts.filter((p) => p?.postType !== 'youth_story');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2 border-b border-black/10 dark:border-white/10 pb-4">
        {[
          { id: 'listings', label: 'Vusani Marketplace', icon: ShoppingBag },
          { id: 'consultancy', label: 'Business Consultancy', icon: Briefcase },
          { id: 'connect', label: 'Vusani Connect B2B', icon: Users },
          { id: 'movement', label: 'Youth Movement', icon: Headphones },
          { id: 'payments', label: 'Payments Hub', icon: CreditCard },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id as MarketplaceSubTab)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                subTab === t.id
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

      {/* VUSANI MARKETPLACE */}
      {subTab === 'listings' && (
        <div className="space-y-6">
          {/* Wishlist Reminder Banner */}
          {wishlistItems.length > 0 && (
            <div className="rounded-2xl bg-[#092A1A] text-[#F7F7F0] px-4 py-3 border border-[#0F5F2F] flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <Heart className="w-4 h-4 fill-[#B7F36B] text-[#B7F36B] shrink-0" />
                <span>
                  <strong className="text-[#B7F36B]">Wishlist Reminder:</strong> "{wishlistItems[0].title}" you liked (${wishlistItems[0].priceUsd.toFixed(2)}) is still available!
                </span>
              </div>
              <button
                type="button"
                onClick={() => setWishlistOnly((v) => !v)}
                className="px-3 py-1 rounded-lg bg-[#B7F36B] text-[#092A1A] font-bold"
              >
                {wishlistOnly ? 'Show All Products' : `View Wishlist (${wishlistItems.length})`}
              </button>
            </div>
          )}

          {/* Youth Store & Cart Header */}
          <div className="rounded-2xl border border-[#0F5F2F]/20 bg-white dark:bg-[#171C19] p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold">Vusani Youth Marketplace</h2>
              <p className="text-xs text-[#171C19]/70 dark:text-[#F7F7F0]/70">
                Buy &amp; sell from youth businesses · Pay with Paynow · EcoCash · Cash on Delivery
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => publishFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F5F2F] text-white text-xs font-bold"
              >
                <Plus className="w-3.5 h-3.5" /> Sell Something
              </button>
              <button
                type="button"
                onClick={() => setCartOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                Cart ({cartCount}){cartCount > 0 ? ` · $${cartTotalUsd.toFixed(2)}` : ''}
              </button>
            </div>
          </div>

          {cartOpen && (
            <div className="rounded-2xl border border-[#0F5F2F] bg-white dark:bg-[#171C19] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold">Your Cart ({cartCount} items)</h3>
                {safeCart.length > 0 && (
                  <button type="button" onClick={() => persistCart([])} className="text-xs underline opacity-75">
                    Clear Cart
                  </button>
                )}
              </div>
              {safeCart.length === 0 ? (
                <p className="text-xs opacity-70">Your cart is empty. Tap Add to Cart on any product below.</p>
              ) : (
                <>
                  <div className="divide-y divide-black/10 dark:divide-white/10 text-xs">
                    {safeCart.map((c) => (
                      <div key={c.id} className="py-2 flex items-center justify-between gap-3">
                        <div>
                          <p className="font-semibold">{c.title} × {c.qty}</p>
                          <p className="opacity-65">{c.businessName}</p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono-num font-bold">${(c.priceUsd * c.qty).toFixed(2)}</span>
                          <button type="button" onClick={() => removeFromCart(c.id)} aria-label="Remove item" className="text-red-500">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-black/10 dark:border-white/10">
                    <span className="text-xs font-bold font-mono-num">Total: ${cartTotalUsd.toFixed(2)} USD</span>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={checkoutCartViaWhatsApp}
                        className="px-4 py-2 rounded-xl bg-[#0F5F2F] text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" /> Checkout (Paynow / EcoCash / COD)
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              placeholder="Search products, services, or verified sellers..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 min-w-[220px] rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#171C19] px-4 py-2.5 text-sm"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setWishlistOnly((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                  wishlistOnly
                    ? 'bg-[#092A1A] text-[#B7F36B] border-[#092A1A]'
                    : 'bg-white dark:bg-[#171C19] border-black/10 dark:border-white/10'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${wishlistOnly ? 'fill-[#B7F36B]' : ''}`} />
                My Wishlist ({safeWishlistIds.length})
              </button>
              <div className="inline-flex p-1 rounded-xl bg-white dark:bg-[#171C19] border border-black/10 dark:border-white/10 text-xs font-semibold">
                {(['all', 'product', 'service'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setTypeFilter(f)}
                    className={`px-3 py-1.5 rounded-lg capitalize ${
                      typeFilter === f ? 'bg-[#0F5F2F] text-white' : ''
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {safeCompareIds.length > 0 && (
            <div className="rounded-2xl border border-[#0F5F2F] bg-white dark:bg-[#171C19] p-5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold">Comparing Offerings ({safeCompareIds.length}/2)</h3>
                <button onClick={() => setCompareIds([])} className="text-xs underline">Clear</button>
              </div>
              <div className="mt-3 grid sm:grid-cols-2 gap-4">
                {safeListings
                  .filter((l) => safeCompareIds.includes(l.id))
                  .map((l) => (
                    <div key={l.id} className="p-4 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] text-xs space-y-1">
                      <p className="font-bold text-sm">{l.title}</p>
                      <p>{l.businessName} · {l.location}</p>
                      <p className="font-mono-num font-bold text-[#0F5F2F] dark:text-[#B7F36B]">${l.priceUsd.toFixed(2)} USD</p>
                      <p>Rating: {l.ratingAvg} / 5 ({l.reviewCount} reviews)</p>
                    </div>
                  ))}
              </div>
            </div>
          )}

          <div className="grid md:grid-cols-3 gap-6">
            {filteredListings.map((item) => {
              const isSaved = safeWishlistIds.includes(item.id);
              const isMine = item.sellerUserId === profile?.id;
              const waNumber = sanitizeWhatsapp(item.sellerWhatsapp);
              const waText = encodeURIComponent(
                `Hi ${item.businessName}, I'd like to order "${item.title}" ($${item.priceUsd.toFixed(2)} USD) from Vusani Marketplace.`
              );
              return (
                <div
                  key={item.id}
                  className={`rounded-2xl border bg-white dark:bg-[#171C19] overflow-hidden flex flex-col justify-between ${
                    item.isBoosted ? 'border-[#0F5F2F]' : 'border-black/10 dark:border-white/10'
                  }`}
                >
                  <div>
                    <div className="relative h-44 bg-[#092A1A]/10 dark:bg-[#0D1310] overflow-hidden">
                      {item.imageUrl ? (
                        <img src={item.imageUrl} alt={item.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center bg-[#092A1A] text-[#B7F36B] p-4 text-center gap-1">
                          {item.emoji && <span className="text-4xl">{item.emoji}</span>}
                          <span className="font-display text-base font-bold">{item.businessName}</span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => handleToggleWishlist(item.id)}
                        aria-label="Save to Wishlist"
                        className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/90 dark:bg-[#092A1A]/90 flex items-center justify-center shadow"
                      >
                        <Heart className={`w-4 h-4 ${isSaved ? 'fill-red-500 text-red-500' : 'text-[#171C19] dark:text-white'}`} />
                      </button>
                    </div>
                    <div className="p-5">
                      <p className="text-xs text-[#0F5F2F] dark:text-[#B7F36B] font-medium">
                        {item.businessName} · {item.category}
                        {item.isVerifiedSeller ? ' · Verified' : ''}
                        {item.isBoosted ? ' · BOOSTED' : ''}
                      </p>
                      <h3 className="font-display text-base font-bold mt-1">{item.title}</h3>
                      <p className="text-xs text-[#171C19]/70 dark:text-[#F7F7F0]/70 mt-2 leading-relaxed">{item.description}</p>
                    </div>
                  </div>
                  <div className="px-5 pb-5 space-y-2.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-mono-num font-bold">${item.priceUsd.toFixed(2)}</span>
                      <span className="text-xs flex items-center gap-1">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                        {item.ratingAvg} ({item.reviewCount})
                      </span>
                    </div>

                    {/* Primary Zim Buyer Actions: Add to Cart, Pay with EcoCash & WhatsApp */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => addToCart(item)}
                        className="py-2 px-2.5 rounded-lg bg-[#0F5F2F] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                        Add to Cart
                      </button>
                      <button
                        type="button"
                        onClick={() => openEcoCashModal(item)}
                        className="py-2 px-2.5 rounded-lg bg-[#092A1A] text-[#B7F36B] text-xs font-semibold inline-flex items-center justify-center gap-1"
                      >
                        <CreditCard className="w-3.5 h-3.5 shrink-0" />
                        Pay with EcoCash
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <a
                        href={`https://wa.me/${waNumber}?text=${waText}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 py-1.5 rounded-lg border border-[#0F5F2F]/30 text-[#0F5F2F] dark:text-[#B7F36B] text-xs font-semibold inline-flex items-center justify-center gap-1"
                      >
                        <MessageCircle className="w-3 h-3 shrink-0" />
                        WhatsApp
                      </a>
                      <button
                        onClick={() => handleOrderListing(item.id, 'order')}
                        className="flex-1 py-1.5 rounded-lg border border-black/15 dark:border-white/15 text-xs font-semibold"
                      >
                        Track Order
                      </button>
                      <button
                        onClick={() =>
                          setCompareIds((prev) =>
                            prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev.slice(-1), item.id]
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-black/15 dark:border-white/15 text-xs"
                      >
                        Compare
                      </button>
                      <button
                        onClick={() => setReviewForm({ listingId: item.id, rating: 5, comment: '' })}
                        className="px-2.5 py-1.5 rounded-lg border border-black/15 dark:border-white/15 text-xs"
                      >
                        Review
                      </button>
                      {isMine && (
                        <button
                          type="button"
                          onClick={() => handleToggleBoost(item.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#B7F36B] text-[#092A1A] text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Zap className="w-3 h-3" />
                          {item.isBoosted ? 'Unboost' : 'Boost'}
                        </button>
                      )}
                      <button
                        onClick={() => handleReport('listing', item.id)}
                        aria-label="Report listing"
                        className="p-1.5 rounded-lg text-[#171C19]/40 hover:text-red-600"
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* EcoCash / InnBucks Payment Instructions & Proof Upload Modal */}
          {ecoModalListing && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
              <form
                onSubmit={handleSubmitEcoOrder}
                className="w-full max-w-md rounded-2xl bg-white dark:bg-[#171C19] border border-black/15 dark:border-white/15 p-6 space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#0F5F2F] dark:text-[#B7F36B]">Zimbabwe Local Checkout</p>
                    <h3 className="font-display text-lg font-bold">{ecoModalListing.title}</h3>
                  </div>
                  <button type="button" onClick={() => setEcoModalListing(null)} className="text-xs underline">
                    Close
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  {(['ecocash', 'innbucks'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setEcoMethod(m)}
                      className={`py-2 rounded-xl font-bold uppercase border ${
                        ecoMethod === m ? 'bg-[#092A1A] text-[#B7F36B] border-[#092A1A]' : 'border-black/15 dark:border-white/15'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>

                <div className="rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] p-4 text-xs space-y-1.5 border border-black/10 dark:border-white/10">
                  <p><strong>Send To ({ecoMethod.toUpperCase()}):</strong> <span className="font-mono-num">{ecoModalListing.sellerEcocash || '0771000248'}</span> ({ecoModalListing.businessName})</p>
                  <p><strong>Amount Due:</strong> <span className="font-mono-num font-bold text-[#0F5F2F] dark:text-[#B7F36B]">${(ecoModalListing.priceUsd * ecoQty).toFixed(2)} USD</span> (or ZiG equivalent)</p>
                  <p><strong>Payment Reference:</strong> <span className="font-mono-num font-bold">{ecoRef}</span></p>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <label>
                    Quantity
                    <input
                      type="number"
                      min={1}
                      value={ecoQty}
                      onChange={(e) => setEcoQty(Math.max(1, Number(e.target.value)))}
                      className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2"
                    />
                  </label>
                  <label>
                    EcoCash / InnBucks Ref
                    <input
                      type="text"
                      value={ecoRef}
                      onChange={(e) => setEcoRef(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 font-mono-num"
                    />
                  </label>
                </div>

                <div className="space-y-1.5 text-xs">
                  <label className="font-semibold flex items-center gap-1.5">
                    <Upload className="w-3.5 h-3.5 text-[#0F5F2F]" />
                    Upload Proof of Payment Photo / Screenshot
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleProofFileChange(e.target.files?.[0], setEcoProofDataUrl)}
                    className="w-full text-xs"
                  />
                  {ecoProofDataUrl && (
                    <img src={ecoProofDataUrl} alt="Proof preview" className="h-24 rounded-xl object-cover border border-black/10" />
                  )}
                </div>

                <button
                  type="submit"
                  disabled={ecoSubmitting}
                  className="w-full py-2.5 rounded-xl bg-[#0F5F2F] text-white text-xs font-bold"
                >
                  {ecoSubmitting ? 'Submitting Order...' : 'Confirm Order & Submit Proof'}
                </button>
              </form>
            </div>
          )}

          {reviewForm.listingId && (
            <form onSubmit={handleSubmitReview} className="rounded-2xl border border-[#0F5F2F] bg-white dark:bg-[#171C19] p-5 space-y-3 max-w-lg">
              <h4 className="font-display text-sm font-bold">Leave Seller Rating &amp; Review</h4>
              <select
                value={reviewForm.rating}
                onChange={(e) => setReviewForm({ ...reviewForm, rating: Number(e.target.value) })}
                className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              >
                {[5, 4, 3, 2, 1].map((r) => (
                  <option key={r} value={r}>{r} Stars</option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder="Share your feedback..."
                value={reviewForm.comment}
                onChange={(e) => setReviewForm({ ...reviewForm, comment: e.target.value })}
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F5F2F] text-white text-xs font-semibold">Post Review</button>
                <button type="button" onClick={() => setReviewForm({ listingId: null, rating: 5, comment: '' })} className="px-4 py-2 text-xs">Cancel</button>
              </div>
            </form>
          )}

          {/* Seller Listing Publisher & 4-Step Order Tracking */}
          <div className="grid lg:grid-cols-12 gap-6">
            <form ref={publishFormRef} onSubmit={handlePublishListing} className="lg:col-span-6 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-3">
              <h3 className="font-display text-base font-bold flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#0F5F2F]" />
                Seller Desk: Publish Product or Service
              </h3>
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Your Business Name"
                  value={newListing.businessName}
                  onChange={(e) => setNewListing({ ...newListing, businessName: e.target.value })}
                  className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
                />
                <select
                  value={newListing.listingType}
                  onChange={(e) => setNewListing({ ...newListing, listingType: e.target.value })}
                  className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
                >
                  <option value="product">Product</option>
                  <option value="service">Service</option>
                </select>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Listing Title"
                  value={newListing.title}
                  onChange={(e) => setNewListing({ ...newListing, title: e.target.value })}
                  className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  required
                  placeholder="Price (USD)"
                  value={newListing.priceUsd}
                  onChange={(e) => setNewListing({ ...newListing, priceUsd: e.target.value })}
                  className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  type="tel"
                  placeholder="WhatsApp Number (+263...)"
                  value={newListing.sellerWhatsapp}
                  onChange={(e) => setNewListing({ ...newListing, sellerWhatsapp: e.target.value })}
                  className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
                />
                <input
                  type="tel"
                  placeholder="EcoCash / InnBucks Number"
                  value={newListing.sellerEcocash}
                  onChange={(e) => setNewListing({ ...newListing, sellerEcocash: e.target.value })}
                  className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
                />
              </div>
              <textarea
                rows={2}
                required
                placeholder="Describe specifications, delivery terms, or service scope..."
                value={newListing.description}
                onChange={(e) => setNewListing({ ...newListing, description: e.target.value })}
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
              <label className="flex items-center gap-2 text-xs text-[#171C19]/80 dark:text-[#F7F7F0]/80">
                <input
                  type="checkbox"
                  disabled={!canBoost}
                  checked={newListing.isBoosted}
                  onChange={(e) => setNewListing({ ...newListing, isBoosted: e.target.checked })}
                />
                <span>
                  Boost Listing to Top {canBoost ? '(Unlocked via Pro / 500+ XP)' : '(Unlock with Vusani Pro $3/mo or 500 XP)'}
                </span>
              </label>
              <button type="submit" className="px-5 py-2.5 rounded-xl bg-[#0F5F2F] text-white text-xs font-semibold">
                Publish Listing (+80 XP)
              </button>
            </form>

            {/* 4-Step Order Tracking Panel */}
            <div className="lg:col-span-6 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
              <h3 className="font-display text-base font-bold flex items-center gap-2">
                <Package className="w-4 h-4 text-[#0F5F2F]" />
                Order Tracking ({safeOrders.length}) — New → Paid → Packed → Delivered
              </h3>
              <div className="mt-3 space-y-3 max-h-80 overflow-y-auto text-xs">
                {safeOrders.length === 0 ? (
                  <p className="text-[#171C19]/60 dark:text-[#F7F7F0]/60">No marketplace orders or enquiries submitted yet.</p>
                ) : (
                  safeOrders.map((o) => {
                    const currentStepIdx = ORDER_STEPS.indexOf(o.status as any);
                    return (
                      <div key={o.id} className="p-3.5 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] space-y-2 border border-black/5 dark:border-white/5">
                        <div className="flex flex-wrap justify-between items-center gap-2">
                          <div>
                            <p className="font-bold">
                              {o.listingTitle || `Order #${o.id}`} · Qty {o.quantity}
                            </p>
                            <p className="text-[11px] text-[#171C19]/60 dark:text-[#F7F7F0]/60">
                              {o.isSellerOrder ? 'SELLER INCOMING' : `BUYER (${o.sellerBusiness})`}
                              {o.paymentRef ? ` · Ref: ${o.paymentRef}` : ''}
                            </p>
                          </div>
                          <span className="font-mono-num font-bold text-[#0F5F2F] dark:text-[#B7F36B]">
                            ${o.totalUsd.toFixed(2)} USD
                          </span>
                        </div>

                        {/* 4-Step Progress Strip */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-1 text-[10px] font-semibold">
                          {ORDER_STEPS.map((st, idx) => {
                            const reached = currentStepIdx >= idx;
                            return (
                              <div
                                key={st}
                                className={`py-1 px-1.5 rounded text-center ${
                                  reached
                                    ? 'bg-[#0F5F2F] text-white'
                                    : 'bg-black/5 dark:bg-white/10 text-[#171C19]/50 dark:text-white/40'
                                }`}
                              >
                                {STEP_LABELS[st]}
                              </div>
                            );
                          })}
                        </div>

                        {o.proofOfPaymentUrl && (
                          <div className="flex items-center gap-2 pt-1">
                            <img src={o.proofOfPaymentUrl} alt="Payment proof" className="w-10 h-10 rounded object-cover border border-black/15" />
                            <span className="text-[11px] text-[#0F5F2F] dark:text-[#B7F36B] font-semibold">Proof of Payment attached</span>
                          </div>
                        )}

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {o.isSellerOrder && o.status !== 'delivered' && (
                            <>
                              {o.status === 'new' && (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateOrderStatus(o.id, { status: 'paid' })}
                                  className="px-2.5 py-1 rounded bg-[#0F5F2F] text-white font-semibold"
                                >
                                  Mark Paid
                                </button>
                              )}
                              {(o.status === 'new' || o.status === 'paid') && (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateOrderStatus(o.id, { status: 'packed' })}
                                  className="px-2.5 py-1 rounded bg-[#092A1A] text-[#B7F36B] font-semibold"
                                >
                                  Mark Packed
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleUpdateOrderStatus(o.id, { status: 'delivered' })}
                                className="px-2.5 py-1 rounded bg-[#B7F36B] text-[#092A1A] font-bold"
                              >
                                Mark Delivered
                              </button>
                            </>
                          )}
                          {!o.isSellerOrder && o.status === 'new' && (
                            <label className="cursor-pointer px-2.5 py-1 rounded border border-[#0F5F2F] text-[#0F5F2F] dark:text-[#B7F36B] font-semibold inline-flex items-center gap-1">
                              <Upload className="w-3 h-3" />
                              Upload Payment Proof
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) =>
                                  handleProofFileChange(e.target.files?.[0], (url) =>
                                    handleUpdateOrderStatus(o.id, { status: 'paid', proofOfPaymentUrl: url })
                                  )
                                }
                              />
                            </label>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* BUSINESS CONSULTANCY */}
      {subTab === 'consultancy' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            {safeServices.map((s) => (
              <div key={s.id} className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 flex flex-col sm:flex-row justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-[#0F5F2F] dark:text-[#B7F36B]">
                    {s.providerName} · {s.category} · {s.packageType}
                  </p>
                  <h3 className="font-display text-lg font-bold mt-1">{s.title}</h3>
                  <p className="text-sm text-[#171C19]/75 dark:text-[#F7F7F0]/75 mt-2">{s.description}</p>
                </div>
                <div className="shrink-0 text-right flex flex-col justify-between items-end">
                  <p className="font-mono-num text-xl font-bold">${s.priceUsd}</p>
                  <button
                    onClick={() => setBriefForm({ ...briefForm, serviceId: s.id, budgetUsd: String(s.priceUsd) })}
                    className="px-4 py-2 rounded-xl bg-[#0F5F2F] text-white text-xs font-semibold"
                  >
                    Select Package
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-5 space-y-5">
            <form onSubmit={handleConsultancySubmit} className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-3">
              <h3 className="font-display text-base font-bold">Submit Consultancy Brief</h3>
              <select
                value={briefForm.serviceId}
                onChange={(e) => setBriefForm({ ...briefForm, serviceId: Number(e.target.value) })}
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              >
                {safeServices.map((s) => (
                  <option key={s.id} value={s.id}>{s.title} (${s.priceUsd})</option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder="Project Title"
                value={briefForm.projectTitle}
                onChange={(e) => setBriefForm({ ...briefForm, projectTitle: e.target.value })}
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
              <textarea
                rows={3}
                required
                placeholder="Describe goals, deadlines, and deliverables..."
                value={briefForm.brief}
                onChange={(e) => setBriefForm({ ...briefForm, brief: e.target.value })}
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
              <input
                type="number"
                required
                placeholder="Proposed Budget (USD)"
                value={briefForm.budgetUsd}
                onChange={(e) => setBriefForm({ ...briefForm, budgetUsd: e.target.value })}
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
              <button type="submit" className="w-full py-2.5 rounded-xl bg-[#0F5F2F] text-white text-xs font-semibold">
                Request Quotation
              </button>
            </form>

            <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5">
              <h3 className="font-display text-sm font-bold">Active Requests ({safeConsultRequests.length})</h3>
              <div className="mt-3 space-y-2 text-xs">
                {safeConsultRequests.map((r) => (
                  <div key={r.id} className="p-3 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310]">
                    <p className="font-semibold">{r.projectTitle}</p>
                    <p className="text-[#171C19]/60 dark:text-[#F7F7F0]/60">Budget: ${r.budgetUsd} · Status: {r.status}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VUSANI CONNECT B2B (WITH 60s VOICE NOTES) */}
      {subTab === 'connect' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <form onSubmit={handleCreatePost} className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-3">
              <h3 className="font-display text-base font-bold">Post Collaboration or Partnership Opportunity</h3>
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Your Business Name"
                  value={postForm.businessName}
                  onChange={(e) => setPostForm({ ...postForm, businessName: e.target.value })}
                  className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
                />
                <select
                  value={postForm.postType}
                  onChange={(e) => setPostForm({ ...postForm, postType: e.target.value })}
                  className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
                >
                  <option value="partnership">Partnership Request</option>
                  <option value="collaboration">Collaboration</option>
                  <option value="announcement">Business Announcement</option>
                </select>
              </div>
              <input
                type="text"
                required
                placeholder="Headline"
                value={postForm.title}
                onChange={(e) => setPostForm({ ...postForm, title: e.target.value })}
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
              <textarea
                rows={2}
                required
                placeholder="Describe what you offer or seek..."
                value={postForm.content}
                onChange={(e) => setPostForm({ ...postForm, content: e.target.value })}
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
              <button type="submit" className="px-5 py-2 rounded-xl bg-[#0F5F2F] text-white text-xs font-semibold">
                Publish to Network
              </button>
            </form>

            {b2bPosts.map((p) => (
              <div key={p.id} className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-[#0F5F2F] dark:text-[#B7F36B]">
                    {p.businessName} · {p.postType.toUpperCase()} · {p.location}
                  </p>
                  <button onClick={() => handleReport('post', p.id)} aria-label="Report post" className="text-[#171C19]/40 hover:text-red-600">
                    <Flag className="w-3.5 h-3.5" />
                  </button>
                </div>
                <h4 className="font-display text-base font-bold mt-1">{p.title}</h4>
                <p className="text-sm text-[#171C19]/75 dark:text-[#F7F7F0]/75 mt-2">{p.content}</p>
                <div className="mt-4 flex items-center justify-between text-xs text-[#171C19]/60 dark:text-[#F7F7F0]/60">
                  <span>Posted by {p.authorName}</span>
                  <button
                    onClick={() => setMsgForm({ ...msgForm, recipientBusiness: p.businessName, subject: `Re: ${p.title}` })}
                    className="inline-flex items-center gap-1 font-semibold text-[#0F5F2F] dark:text-[#B7F36B]"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Message Business
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-5 space-y-5">
            <form onSubmit={handleSendMessage} className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-3">
              <h3 className="font-display text-base font-bold">Direct B2B Chat &amp; Voice Notes (60s)</h3>
              <input
                type="text"
                required
                placeholder="Recipient Business Name"
                value={msgForm.recipientBusiness}
                onChange={(e) => setMsgForm({ ...msgForm, recipientBusiness: e.target.value })}
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Subject"
                value={msgForm.subject}
                onChange={(e) => setMsgForm({ ...msgForm, subject: e.target.value })}
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
              <textarea
                rows={2}
                required={!voiceDataUrl}
                placeholder="Type a message or record a 60s voice note below..."
                value={msgForm.body}
                onChange={(e) => setMsgForm({ ...msgForm, body: e.target.value })}
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />

              {/* Voice Note Recorder */}
              <div className="rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] p-3 space-y-2 border border-black/10 dark:border-white/10 text-xs">
                <div className="flex items-center justify-between gap-2">
                  {!recording ? (
                    <button
                      type="button"
                      onClick={startVoiceRecording}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F5F2F] text-white font-semibold"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      Record Voice Note (max 60s)
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopVoiceRecording}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold"
                    >
                      <Square className="w-3.5 h-3.5" />
                      Stop Recording ({recordSeconds}s / 60s)
                    </button>
                  )}
                  {voiceDataUrl && !recording && (
                    <button
                      type="button"
                      onClick={() => {
                        setVoiceDataUrl('');
                        setVoiceDurationSec(0);
                      }}
                      className="text-red-600 underline"
                    >
                      Clear Audio
                    </button>
                  )}
                </div>
                {voiceDataUrl && (
                  <audio controls src={voiceDataUrl} className="w-full h-8" />
                )}
              </div>

              <button type="submit" className="w-full py-2.5 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold">
                Send Message {voiceDataUrl ? '& Voice Note' : ''}
              </button>
            </form>

            <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5">
              <h3 className="font-display text-sm font-bold">B2B Chat &amp; Voice History ({safeMessages.length})</h3>
              <div className="mt-3 space-y-2.5 text-xs max-h-80 overflow-y-auto">
                {safeMessages.map((m) => (
                  <div key={m.id} className="p-3 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] space-y-1.5">
                    <p className="font-semibold">
                      {m.senderName} → {m.recipientBusiness} · {m.subject}
                    </p>
                    <p className="text-[#171C19]/75 dark:text-[#F7F7F0]/75">{m.body}</p>
                    {m.voiceDataUrl && (
                      <div className="pt-1">
                        <audio controls src={m.voiceDataUrl} className="w-full h-8" />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VUSANI YOUTH MOVEMENT HUB */}
      {subTab === 'movement' && (
        <div className="space-y-6">
          {/* Flagship Podcast Card: Truth Behind GBV */}
          <div className="rounded-2xl bg-[#092A1A] text-white border border-[#0F5F2F] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-bold text-[#B7F36B] inline-flex items-center gap-1.5">
                <Headphones className="w-4 h-4" />
                Vusani Youth Movement Podcast · Featured Episode
              </p>
              <h2 className="font-display text-2xl font-bold">Truth Behind GBV — Safe Communities &amp; Youth Economic Power</h2>
              <p className="text-sm text-white/80 leading-relaxed">
                Real conversations led by Vusani Youth Movement voices on dismantling Gender-Based Violence, building financial independence, and creating respectful, thriving youth enterprises across Zimbabwe.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={togglePodcastBriefing}
                className="px-5 py-3 rounded-xl bg-[#B7F36B] text-[#092A1A] text-xs font-bold inline-flex items-center gap-2"
              >
                <Headphones className="w-4 h-4" />
                {playingPodcast ? 'Stop Episode Audio' : 'Listen to Episode Intro'}
              </button>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-6">
            {/* Meetups & Events */}
            <div className="lg:col-span-5 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4">
              <h3 className="font-display text-base font-bold flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#0F5F2F]" />
                Meetups &amp; Community Events
              </h3>
              <div className="space-y-3">
                {YOUTH_EVENTS.map((ev) => {
                  const going = rsvpEventIds.includes(ev.id);
                  return (
                    <div key={ev.id} className="p-4 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] space-y-2">
                      <p className="text-[11px] font-semibold text-[#0F5F2F] dark:text-[#B7F36B]">{ev.date}</p>
                      <h4 className="font-display text-sm font-bold">{ev.title}</h4>
                      <p className="text-xs text-[#171C19]/70 dark:text-[#F7F7F0]/70">{ev.location}</p>
                      <p className="text-xs text-[#171C19]/80 dark:text-[#F7F7F0]/80">{ev.topic}</p>
                      <button
                        type="button"
                        onClick={() => handleToggleRsvp(ev.id)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 ${
                          going
                            ? 'bg-[#0F5F2F] text-white'
                            : 'border border-black/15 dark:border-white/15'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {going ? 'Going (RSVP Confirmed)' : 'RSVP to Meetup'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Youth Stories */}
            <div className="lg:col-span-7 space-y-4">
              <form onSubmit={handlePublishYouthStory} className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-3">
                <h3 className="font-display text-base font-bold flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#0F5F2F]" />
                  Share a Youth Founder Story (+50 XP)
                </h3>
                <div className="grid sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    placeholder="Venture / Chapter Name"
                    value={storyForm.businessName}
                    onChange={(e) => setStoryForm({ ...storyForm, businessName: e.target.value })}
                    className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Story Headline"
                    value={storyForm.title}
                    onChange={(e) => setStoryForm({ ...storyForm, title: e.target.value })}
                    className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
                  />
                </div>
                <textarea
                  rows={2}
                  required
                  placeholder="Share a win, lesson learned, or community callout..."
                  value={storyForm.content}
                  onChange={(e) => setStoryForm({ ...storyForm, content: e.target.value })}
                  className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
                />
                <button type="submit" className="px-5 py-2 rounded-xl bg-[#0F5F2F] text-white text-xs font-semibold">
                  Publish Youth Story
                </button>
              </form>

              <div className="space-y-3">
                {youthStories.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-black/15 dark:border-white/15 p-8 text-center text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65">
                    Be the first founder to publish a Youth Story above — inspire fellow entrepreneurs across Harare, Bulawayo, and Africa!
                  </div>
                ) : (
                  youthStories.map((st) => (
                    <div key={st.id} className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5">
                      <p className="text-xs font-semibold text-[#0F5F2F] dark:text-[#B7F36B]">
                        {st.authorName} · {st.businessName} · {st.location}
                      </p>
                      <h4 className="font-display text-base font-bold mt-1">{st.title}</h4>
                      <p className="text-sm text-[#171C19]/80 dark:text-[#F7F7F0]/80 mt-2">{st.content}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VUSANI PAYMENTS HUB */}
      {subTab === 'payments' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={handleInitiatePayment} className="lg:col-span-5 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4">
            <h2 className="font-display text-lg font-bold">Vusani Payments Hub</h2>
            <p className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65 leading-relaxed">
              Centralized checkout for Vusani Pro ($3/mo), Business ($15/mo), consultancy, courses, and documents. Strictly separated from paper trading practice funds.
            </p>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() =>
                  setPayForm({
                    ...payForm,
                    serviceType: 'subscription',
                    description: 'Vusani Pro Monthly Plan ($3/mo)',
                    amountUsd: '3.00',
                  })
                }
                className="p-2.5 rounded-xl bg-[#092A1A] text-[#B7F36B] font-bold text-left"
              >
                Vusani Pro · $3/mo
              </button>
              <button
                type="button"
                onClick={() =>
                  setPayForm({
                    ...payForm,
                    serviceType: 'subscription',
                    description: 'Vusani Business SME Plan ($15/mo)',
                    amountUsd: '15.00',
                  })
                }
                className="p-2.5 rounded-xl border border-black/15 dark:border-white/15 font-bold text-left"
              >
                Business · $15/mo
              </button>
            </div>

            <div className="rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] p-3 text-xs space-y-1">
              <p>
                <strong>Paynow Zimbabwe (EcoCash / OneMoney / InnBucks):</strong>{' '}
                {gateways.paynowZimbabweConfigured ? 'Gateway Active' : 'Pending Merchant API Keys'}
              </p>
              <p>
                <strong>International Cards (Visa / Mastercard):</strong>{' '}
                {gateways.internationalCardsConfigured ? 'Gateway Active' : 'Pending Merchant API Keys'}
              </p>
            </div>

            <select
              value={payForm.serviceType}
              onChange={(e) => setPayForm({ ...payForm, serviceType: e.target.value })}
              className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
            >
              <option value="subscription">Vusani Pro / Business Subscription</option>
              <option value="consultancy">Consultancy Package</option>
              <option value="business_plan">Executive Business Plan</option>
              <option value="course">Academy Certification</option>
              <option value="marketplace">Marketplace Order</option>
              <option value="document_pack">Document Credits</option>
            </select>

            <input
              type="text"
              required
              placeholder="Payment Description"
              value={payForm.description}
              onChange={(e) => setPayForm({ ...payForm, description: e.target.value })}
              className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
            />

            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                step="0.01"
                required
                placeholder="Amount (USD)"
                value={payForm.amountUsd}
                onChange={(e) => setPayForm({ ...payForm, amountUsd: e.target.value })}
                className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm font-mono-num"
              />
              <select
                value={payForm.method}
                onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}
                className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              >
                <option value="ecocash">EcoCash (Paynow ZW)</option>
                <option value="onemoney">OneMoney (Paynow ZW)</option>
                <option value="innbucks">InnBucks (Merchant)</option>
                <option value="visa">Visa (Hosted Checkout)</option>
                <option value="mastercard">Mastercard (Hosted Checkout)</option>
              </select>
            </div>

            {['ecocash', 'onemoney', 'innbucks'].includes(payForm.method) && (
              <input
                type="tel"
                placeholder="Mobile Wallet Number (e.g. 077...)"
                value={payForm.mobileNumber}
                onChange={(e) => setPayForm({ ...payForm, mobileNumber: e.target.value })}
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
            )}

            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-[#0F5F2F] text-white text-sm font-semibold"
            >
              Create Checkout Reference
            </button>
          </form>

          <div className="lg:col-span-7 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
            <h3 className="font-display text-base font-bold">Payment History &amp; Receipts</h3>
            {safePaymentOrders.length === 0 ? (
              <p className="mt-4 text-sm text-[#171C19]/60 dark:text-[#F7F7F0]/60">No payment orders created yet.</p>
            ) : (
              <div className="mt-4 space-y-3">
                {safePaymentOrders.map((po) => (
                  <div key={po.id} className="p-4 rounded-xl border border-black/10 dark:border-white/10 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-mono-num text-xs font-bold">{po.reference}</p>
                        <p className="text-sm font-semibold">{po.description}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono-num font-bold">${po.amountUsd.toFixed(2)} USD</p>
                        <p className="text-xs text-[#0F5F2F] dark:text-[#B7F36B] uppercase">{po.status.replace(/_/g, ' ')}</p>
                      </div>
                    </div>
                    <p className="text-xs text-[#171C19]/70 dark:text-[#F7F7F0]/70">{po.gatewayNotice}</p>
                    <button
                      onClick={() =>
                        exportTextPDF(
                          `Payment Record — ${po.reference}`,
                          `Method: ${po.method.toUpperCase()} · Status: ${po.status}`,
                          [
                            {
                              heading: 'Transaction Details',
                              body: `Reference: ${po.reference}\nService: ${po.description}\nAmount: $${po.amountUsd.toFixed(2)} USD\nStatus: ${po.status}\nNotice: ${po.gatewayNotice}`,
                            },
                          ],
                          `${po.reference}.pdf`
                        )
                      }
                      className="text-xs font-semibold text-[#0F5F2F] dark:text-[#B7F36B] hover:underline"
                    >
                      Download Receipt Summary PDF
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
