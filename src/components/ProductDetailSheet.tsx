import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useMotionValue, useTransform } from 'motion/react';
import {
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  MapPin,
  Minus,
  Plus,
  Share2,
  ShieldCheck,
  Star,
  Store,
  Truck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { getTapOrigin, LAYERS, usePrefersReducedMotion } from '../lib/motion.ts';
import { spring } from '../lib/marketMotion.ts';
import { BottomSheet, GhostButton, Input, PrimaryButton, Textarea } from './DesignSystem.tsx';

export interface ProductVariant {
  size?: string;
  colour?: string;
  colorHex?: string;
  stock: number;
}

export interface MarketplaceProduct {
  id: number;
  sellerUserId: number;
  businessName: string;
  title: string;
  category: string;
  city: string;
  location: string;
  priceUsd: number;
  costUsd?: number;
  stock: number;
  description: string;
  imageUrl: string;
  backImageUrl?: string;
  variants?: ProductVariant[];
  views?: number;
  isPaused?: boolean;
  isBundle?: boolean;
  bundleItems?: Array<{ listingId: number; title?: string; qty: number; imageUrl?: string; unitPrice?: number }>;
  bundleDiscountPct?: number;
  backgroundClean?: boolean;
  ratingAvg?: number;
  reviewCount?: number;
  createdAt: string;
}

interface ProductDetailSheetProps {
  product: MarketplaceProduct | null;
  open: boolean;
  origin?: string;
  deliveryFeeUsd: number;
  onClose: () => void;
  onOpenSellerShop?: (sellerId: number, sellerName: string) => void;
  onAddToCart?: (item: {
    product: MarketplaceProduct;
    qty: number;
    selectedSize?: string;
    selectedColour?: string;
    originEl?: HTMLElement | null;
  }) => void;
  onOrderSuccess?: () => void;
  onBlockedSeller?: (sellerId: number) => void;
}

function money(val: number): string {
  return `$${Number(val || 0).toFixed(2)}`;
}

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ord_${crypto.randomUUID()}`;
  }
  return `ord_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

const SwipeToPay: React.FC<{
  totalUsd: number;
  busy: boolean;
  paid: boolean;
  primaryColor: string;
  accentLime: string;
  reduced: boolean;
  onConfirm: () => void;
}> = ({ totalUsd, busy, paid, primaryColor, accentLime, reduced, onConfirm }) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [maxDrag, setMaxDrag] = useState(240);
  const x = useMotionValue(0);
  const bg = useTransform(x, [0, Math.max(120, maxDrag * 0.85)], [primaryColor, '#1B7A3D']);
  const textOpacity = useTransform(x, [0, Math.max(80, maxDrag * 0.5)], [1, 0.25]);

  useEffect(() => {
    const measure = () => {
      const width = trackRef.current?.offsetWidth || 300;
      setMaxDrag(Math.max(140, width - 64));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  useEffect(() => {
    if (!paid && !busy) {
      x.set(0);
    }
  }, [paid, busy, x]);

  const label = paid
    ? `Paid · ${money(totalUsd)}`
    : busy
      ? 'Confirming order...'
      : `Swipe to pay ${money(totalUsd)} ›››`;

  return (
    <motion.div
      ref={trackRef}
      style={{ background: paid ? accentLime : bg }}
      className="relative w-full h-16 rounded-full overflow-hidden flex items-center justify-center select-none"
    >
      <motion.span
        style={{ opacity: paid ? 1 : textOpacity, color: paid ? '#0A3D2C' : '#FFFFFF' }}
        className="font-bold text-[15px] px-14 text-center truncate"
      >
        {label}
      </motion.span>
      {!paid && (
        <motion.button
          type="button"
          drag={reduced || busy ? false : 'x'}
          dragConstraints={{ left: 0, right: maxDrag }}
          dragElastic={0.04}
          dragSnapToOrigin
          style={{ x, backgroundColor: accentLime, color: '#0A3D2C' }}
          onDragEnd={(_, info) => {
            if (busy) return;
            if (info.offset.x > maxDrag * 0.68) {
              triggerHaptic('success');
              onConfirm();
            }
          }}
          onClick={() => {
            if (reduced && !busy) onConfirm();
          }}
          whileTap={reduced ? undefined : { scale: 0.92 }}
          transition={spring}
          aria-label={`Confirm order for ${money(totalUsd)}`}
          className="absolute left-2 w-12 h-12 rounded-full flex items-center justify-center shadow-lg cursor-grab active:cursor-grabbing"
        >
          <ArrowRight className="w-5 h-5" />
        </motion.button>
      )}
      {paid && (
        <motion.span
          initial={reduced ? false : { scale: 0, rotate: -30 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={spring}
          className="absolute left-3 w-11 h-11 bg-white rounded-full flex items-center justify-center"
        >
          <Check className="w-6 h-6" style={{ color: primaryColor }} />
        </motion.span>
      )}
    </motion.div>
  );
};

export const ProductDetailSheet: React.FC<ProductDetailSheetProps> = ({
  product,
  open,
  origin = '50% 80%',
  deliveryFeeUsd,
  onClose,
  onOpenSellerShop,
  onAddToCart,
  onOrderSuccess,
  onBlockedSeller,
}) => {
  const { notify, profile } = useAuth();
  const { theme: c, isDark } = useTheme();
  const reduced = usePrefersReducedMotion();

  const [photoIdx, setPhotoIdx] = useState(0);
  const [expandedDesc, setExpandedDesc] = useState(false);
  const [qty, setQty] = useState(1);
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [selectedColour, setSelectedColour] = useState<string>('');

  // Checkout sub-sheet (opens ONLY after tapping Buy Now)
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutOrigin, setCheckoutOrigin] = useState('50% 90%');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [ordering, setOrdering] = useState(false);
  const [orderDone, setOrderDone] = useState<{ orderId: number; totalUsd: number } | null>(null);

  // Notify Me state for stock=0
  const [notifyBusy, setNotifyBusy] = useState(false);
  const [notifySubscribed, setNotifySubscribed] = useState(false);

  // Safety menu (Report + Block)
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [safetyBusy, setSafetyBusy] = useState(false);

  useEffect(() => {
    if (!open || !product) return;
    setPhotoIdx(0);
    setExpandedDesc(false);
    setQty(1);
    setCheckoutOpen(false);
    setOrderDone(null);
    setNotifySubscribed(false);
    setReportOpen(false);
    setReportReason('');
    setDeliveryAddress(profile?.city ? `${profile.city}, Zimbabwe` : '');

    // Pick first in-stock variant automatically if variants exist
    const vars = Array.isArray(product.variants) ? product.variants : [];
    const firstAvailable = vars.find((v) => Number(v.stock || 0) > 0) || vars[0];
    setSelectedSize(firstAvailable?.size || '');
    setSelectedColour(firstAvailable?.colour || '');

    // Fire view tracker silently
    apiFetch(`/api/marketplace/listings/${product.id}/view`, { method: 'POST' }).catch(() => {});
  }, [open, product?.id, profile?.city]);

  const photos = useMemo(() => {
    if (!product) return [];
    const list: Array<{ url: string; label: string }> = [];
    if (product.imageUrl) list.push({ url: product.imageUrl, label: product.backImageUrl ? 'Front' : 'Photo' });
    if (product.backImageUrl) list.push({ url: product.backImageUrl, label: 'Back' });
    if (product.isBundle && Array.isArray(product.bundleItems)) {
      product.bundleItems.forEach((bi, idx) => {
        if (bi.imageUrl && bi.imageUrl !== product.imageUrl) {
          list.push({ url: bi.imageUrl, label: bi.title || `Item ${idx + 1}` });
        }
      });
    }
    return list;
  }, [product]);

  const variants = useMemo(() => (Array.isArray(product?.variants) ? product!.variants! : []), [product]);
  const hasColours = useMemo(() => variants.some((v) => Boolean(v.colour)), [variants]);
  const hasSizes = useMemo(() => variants.some((v) => Boolean(v.size)), [variants]);

  const sizes = useMemo(() => {
    const map = new Map<string, number>();
    variants.forEach((v) => {
      if (!v.size) return;
      const matchesColour = !hasColours || !selectedColour || v.colour === selectedColour;
      const cur = map.get(v.size) || 0;
      map.set(v.size, cur + (matchesColour ? Number(v.stock || 0) : 0));
    });
    return Array.from(map.entries()).map(([size, stock]) => ({ size, stock }));
  }, [variants, hasColours, selectedColour]);

  const colours = useMemo(() => {
    const map = new Map<string, { hex: string; stock: number }>();
    variants.forEach((v) => {
      if (!v.colour) return;
      const matchesSize = !hasSizes || !selectedSize || v.size === selectedSize;
      const prev = map.get(v.colour);
      map.set(v.colour, {
        hex: v.colorHex || prev?.hex || c.primary,
        stock: (prev?.stock || 0) + (matchesSize ? Number(v.stock || 0) : 0),
      });
    });
    return Array.from(map.entries()).map(([colour, info]) => ({ colour, ...info }));
  }, [variants, hasSizes, selectedSize, c.primary]);

  if (!product) return null;

  const activeVariant =
    variants.length > 0
      ? variants.find(
          (v) =>
            (!selectedSize || v.size === selectedSize) &&
            (!selectedColour || v.colour === selectedColour)
        )
      : undefined;

  const availableStock = Math.max(
    0,
    activeVariant ? Number(activeVariant.stock || 0) : Number(product.stock || 0)
  );
  const outOfStock = availableStock <= 0;
  const subtotal = Number(product.priceUsd || 0) * qty;
  const totalUsd = subtotal + deliveryFeeUsd;
  const showRating = Number(product.reviewCount || 0) > 0 && Number(product.ratingAvg || 0) > 0;
  const hasLongDesc = (product.description || '').length > 130;

  const handleShare = async () => {
    const text = `${product.title} — ${money(product.priceUsd)} on Vusani Market (${product.businessName})`;
    try {
      if (navigator.share) {
        await navigator.share({ title: product.title, text, url: window.location.href });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(`${text}\n${window.location.href}`);
        notify('Product link copied!', 'success');
      }
    } catch {
      // user cancelled share
    }
  };

  const handleNotifyMe = async () => {
    setNotifyBusy(true);
    try {
      await apiFetch(`/api/marketplace/listings/${product.id}/notify`, { method: 'POST' });
      setNotifySubscribed(true);
      notify('We will notify you when back in stock.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Sign in to get restock alerts.', 'error');
    } finally {
      setNotifyBusy(false);
    }
  };

  const openCheckout = (e: React.MouseEvent<HTMLButtonElement>) => {
    setCheckoutOrigin(getTapOrigin(e.currentTarget));
    setIdempotencyKey(createIdempotencyKey());
    setOrderDone(null);
    setCheckoutOpen(true);
  };

  const handlePlaceOrder = async () => {
    if (ordering || outOfStock) return;
    if (deliveryAddress.trim().length < 5) {
      notify('Enter a delivery address (street, suburb, or landmark).', 'error');
      return;
    }
    const payload = {
      listingId: product.id,
      quantity: qty,
      deliveryAddress: deliveryAddress.trim(),
      selectedSize: selectedSize || undefined,
      selectedColour: selectedColour || undefined,
      idempotencyKey: idempotencyKey || createIdempotencyKey(),
      productTitle: product.title,
      totalUsd,
      queuedAt: new Date().toISOString(),
    };

    const queueOrderOffline = () => {
      try {
        const key = 'vusani_offline_order_queue';
        const existing = JSON.parse(window.localStorage.getItem(key) || '[]');
        if (!Array.isArray(existing) || !existing.some((o: any) => o.idempotencyKey === payload.idempotencyKey)) {
          const next = Array.isArray(existing) ? [...existing, payload] : [payload];
          window.localStorage.setItem(key, JSON.stringify(next));
        }
      } catch {
        // ignore storage quota
      }
      triggerHaptic('success');
      setOrderDone({ orderId: 0, totalUsd });
      notify('Offline — order saved and will sync automatically when you reconnect.', 'info');
    };

    setOrdering(true);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        queueOrderOffline();
        return;
      }
      const res = await apiFetch<{
        order?: { id: number; totalUsd: number };
        replayed?: boolean;
      }>('/api/marketplace/orders/atomic', {
        method: 'POST',
        headers: { 'X-Idempotency-Key': payload.idempotencyKey },
        body: JSON.stringify({
          listingId: payload.listingId,
          quantity: payload.quantity,
          deliveryAddress: payload.deliveryAddress,
          selectedSize: payload.selectedSize,
          selectedColour: payload.selectedColour,
          idempotencyKey: payload.idempotencyKey,
        }),
      });
      triggerHaptic('success');
      setOrderDone({
        orderId: Number(res?.order?.id || 0),
        totalUsd: Number(res?.order?.totalUsd ?? totalUsd),
      });
      notify(res?.replayed ? 'Order already confirmed.' : 'Order placed successfully!', 'success');
      onOrderSuccess?.();
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        /failed to fetch|network|offline|timed out/i.test(msg)
      ) {
        queueOrderOffline();
      } else {
        notify(msg || 'Could not place order right now.', 'error');
      }
    } finally {
      setOrdering(false);
    }
  };

  const handleReportSubmit = async () => {
    if (reportReason.trim().length < 4) {
      notify('Please tell us briefly what is wrong.', 'error');
      return;
    }
    setSafetyBusy(true);
    try {
      await apiFetch('/api/moderation/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'listing',
          targetId: product.id,
          reason: reportReason.trim(),
        }),
      });
      notify('Report submitted for review.', 'success');
      setReportOpen(false);
      setReportReason('');
    } catch (err: any) {
      notify(err?.message || 'Sign in to submit a report.', 'error');
    } finally {
      setSafetyBusy(false);
    }
  };

  const handleBlockSeller = async () => {
    setSafetyBusy(true);
    try {
      await apiFetch('/api/safety/block', {
        method: 'POST',
        body: JSON.stringify({ blockedUserId: product.sellerUserId }),
      });
      notify(`Blocked ${product.businessName || 'this seller'}.`, 'info');
      onBlockedSeller?.(product.sellerUserId);
      onClose();
    } catch (err: any) {
      notify(err?.message || 'Sign in to block a seller.', 'error');
    } finally {
      setSafetyBusy(false);
    }
  };

  const subtleBorder = isDark ? c.line : '#E8EDE9';
  const currentPhoto = photos[photoIdx]?.url || '';

  return (
    <>
      <BottomSheet
        open={open}
        onClose={onClose}
        title={product.title}
        origin={origin}
        fullHeight
        hideHeader
        layer="sheet"
        stickyFooter={
          <div className="flex items-center justify-between gap-3 w-full">
            {outOfStock ? (
              <>
                <div>
                  <p className="text-[13px] font-semibold text-red-600">Out of stock</p>
                  <p className="text-[11px]" style={{ color: c.grey }}>
                    Get an alert on restock
                  </p>
                </div>
                <GhostButton
                  disabled={notifyBusy || notifySubscribed}
                  onClick={handleNotifyMe}
                  style={{ minWidth: 140 }}
                >
                  {notifySubscribed ? 'Alert Saved' : notifyBusy ? 'Saving...' : 'Notify Me'}
                </GhostButton>
              </>
            ) : (
              <>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium" style={{ color: c.grey }}>
                    Total incl. delivery
                  </p>
                  <p className="text-[18px] font-bold font-mono-num" style={{ color: c.text }}>
                    {money(totalUsd)}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {onAddToCart && (
                    <GhostButton
                      compact
                      aria-label={`Add ${product.title}${selectedSize ? `, size ${selectedSize}` : ''} to cart`}
                      onClick={(e) =>
                        onAddToCart({
                          product,
                          qty,
                          selectedSize: selectedSize || undefined,
                          selectedColour: selectedColour || undefined,
                          originEl: e.currentTarget,
                        })
                      }
                    >
                      Add to Cart
                    </GhostButton>
                  )}
                  <PrimaryButton
                    onClick={openCheckout}
                    aria-label={`Order now for ${money(totalUsd)}`}
                    style={{ minWidth: 120 }}
                  >
                    Order Now
                  </PrimaryButton>
                </div>
              </>
            )}
          </div>
        }
      >
        {/* 4:3 Photo hero with Close X & Share strictly OVER top-right */}
        <div className="-mx-4 -mt-4 relative aspect-[4/3] w-[calc(100%+2rem)] bg-[#EEF2EF] dark:bg-white/5 overflow-hidden">
          {currentPhoto ? (
            <motion.img
              key={currentPhoto}
              src={currentPhoto}
              alt={product.title}
              initial={reduced ? { opacity: 0.6 } : { scale: 1.12, opacity: 0.6 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: reduced ? 0.1 : 0.55, ease: [0.22, 1, 0.36, 1] }}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[13px]" style={{ color: c.grey }}>
              No photo provided
            </div>
          )}

          {/* Top-right overlaid Share + Close X (never floating over content/Buy button) */}
          <div className="absolute top-3 right-3 flex items-center gap-2">
            <button
              type="button"
              onClick={handleShare}
              aria-label="Share product"
              className="w-10 h-10 rounded-full flex items-center justify-center bg-black/50 text-white backdrop-blur-sm cursor-pointer active:scale-95 transition-transform"
            >
              <Share2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close product details"
              className="w-10 h-10 rounded-full flex items-center justify-center bg-black/55 text-white backdrop-blur-sm cursor-pointer active:scale-95 transition-transform"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Front / Back or gallery arrows + swipe dots */}
          {photos.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous photo"
                onClick={() => setPhotoIdx((i) => (i - 1 + photos.length) % photos.length)}
                className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/45 text-white flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="Next photo"
                onClick={() => setPhotoIdx((i) => (i + 1) % photos.length)}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/45 text-white flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>

              {product.backImageUrl && (
                <div className="absolute bottom-3 left-3 flex items-center gap-1 bg-black/55 p-1 rounded-full backdrop-blur-xs">
                  {photos.slice(0, 2).map((ph, i) => (
                    <button
                      key={ph.label}
                      type="button"
                      onClick={() => setPhotoIdx(i)}
                      className="px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-colors"
                      style={{
                        backgroundColor: photoIdx === i ? '#FFFFFF' : 'transparent',
                        color: photoIdx === i ? '#111827' : '#FFFFFF',
                      }}
                    >
                      {ph.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5">
                {photos.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`View photo ${idx + 1}`}
                    onClick={() => setPhotoIdx(idx)}
                    className="h-2 rounded-full transition-all cursor-pointer"
                    style={{
                      width: photoIdx === idx ? 18 : 7,
                      backgroundColor: photoIdx === idx ? '#FFFFFF' : 'rgba(255,255,255,0.55)',
                    }}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        {/* Main product details: BIG PRICE FIRST */}
        <div className="space-y-4 pt-1">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[28px] font-extrabold font-mono-num tracking-tight leading-none" style={{ color: c.text }}>
                {money(product.priceUsd)}
              </p>
              <span
                className="px-2.5 py-1 rounded-full text-[12px] font-semibold"
                style={{
                  backgroundColor: outOfStock
                    ? '#FEE2E2'
                    : availableStock <= 3
                      ? '#FEF3C7'
                      : `${c.primary}18`,
                  color: outOfStock ? '#B91C1C' : availableStock <= 3 ? '#B45309' : c.primary,
                }}
              >
                {outOfStock
                  ? 'Out of stock'
                  : availableStock <= 3
                    ? `Only ${availableStock} left`
                    : `${availableStock} in stock`}
              </span>
            </div>

            <h2 className="text-[20px] font-bold leading-snug" style={{ color: c.text }}>
              {product.title}
            </h2>

            {product.isBundle && Number(product.bundleDiscountPct || 0) > 0 && (
              <p className="text-[12px] font-semibold" style={{ color: c.primary }}>
                Bundle saves {product.bundleDiscountPct}% on {product.bundleItems?.length || 2} items
              </p>
            )}
          </div>

          {/* Seller row */}
          <button
            type="button"
            onClick={() => onOpenSellerShop?.(product.sellerUserId, product.businessName)}
            className="w-full flex items-center justify-between gap-3 p-3 rounded-[16px] border text-left cursor-pointer"
            style={{ borderColor: subtleBorder, backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAF8' }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 font-bold text-[15px]"
                style={{ backgroundColor: `${c.primary}20`, color: c.primary }}
              >
                {(product.businessName || 'V').slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-semibold truncate flex items-center gap-1.5" style={{ color: c.text }}>
                  {product.businessName || 'Vusani Seller'}
                </p>
                <p className="text-[12px] flex items-center gap-1 truncate" style={{ color: c.grey }}>
                  <MapPin className="w-3 h-3 shrink-0" />
                  {product.city || product.location || 'Harare'}
                </p>
              </div>
            </div>
            <span className="text-[12px] font-semibold shrink-0 flex items-center gap-1" style={{ color: c.primary }}>
              <Store className="w-3.5 h-3.5" /> Visit shop
            </span>
          </button>

          {/* Bundle contents if applicable */}
          {product.isBundle && Array.isArray(product.bundleItems) && product.bundleItems.length > 0 && (
            <div className="p-3.5 rounded-[16px] border space-y-2" style={{ borderColor: subtleBorder }}>
              <p className="text-[13px] font-semibold" style={{ color: c.text }}>
                Included in this bundle
              </p>
              {product.bundleItems.map((bi, i) => (
                <div key={`${bi.listingId}-${i}`} className="flex items-center justify-between text-[13px]">
                  <span style={{ color: c.text }}>
                    {bi.qty}× {bi.title || `Item #${bi.listingId}`}
                  </span>
                  {bi.unitPrice ? (
                    <span className="font-mono-num text-[12px]" style={{ color: c.grey }}>
                      {money(bi.unitPrice * bi.qty)}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          )}

          {/* Size chips */}
          {sizes.length > 0 && (
            <div className="space-y-2">
              <p className="text-[13px] font-semibold" style={{ color: c.text }}>
                Size
              </p>
              <div className="flex flex-wrap gap-2">
                {sizes.map((s) => {
                  const disabled = s.stock <= 0;
                  const active = selectedSize === s.size;
                  return (
                    <motion.button
                      key={s.size}
                      type="button"
                      disabled={disabled}
                      aria-label={`Size ${s.size}, ${disabled ? 'out of stock' : `${s.stock} in stock`}`}
                      aria-pressed={active}
                      whileTap={reduced || disabled ? undefined : { scale: 0.94 }}
                      transition={spring}
                      onClick={() => {
                        setSelectedSize(s.size);
                        setQty(1);
                      }}
                      className="min-w-[48px] h-10 px-3 rounded-[12px] text-[13px] font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:line-through disabled:cursor-not-allowed"
                      style={{
                        borderWidth: 1,
                        borderStyle: 'solid',
                        borderColor: active ? c.primary : subtleBorder,
                        backgroundColor: active ? `${c.primary}18` : 'transparent',
                        color: active ? c.primary : c.text,
                      }}
                    >
                      {s.size}
                    </motion.button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Colour dots */}
          {colours.length > 0 && (
            <div className="space-y-2">
              <p className="text-[13px] font-semibold" style={{ color: c.text }}>
                Colour{selectedColour ? `: ${selectedColour}` : ''}
              </p>
              <div className="flex flex-wrap gap-2.5">
                {colours.map((col) => {
                  const disabled = col.stock <= 0;
                  const active = selectedColour === col.colour;
                  return (
                    <motion.button
                      key={col.colour}
                      type="button"
                      disabled={disabled}
                      aria-label={`Colour ${col.colour}${disabled ? ' (out of stock)' : ''}`}
                      whileTap={reduced || disabled ? undefined : { scale: 0.94 }}
                      transition={spring}
                      onClick={() => {
                        setSelectedColour(col.colour);
                        setQty(1);
                      }}
                      className="w-9 h-9 rounded-full p-0.5 border-2 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                      style={{ borderColor: active ? c.primary : subtleBorder }}
                    >
                      <span
                        className="block w-full h-full rounded-full border border-black/10"
                        style={{ backgroundColor: col.hex }}
                      />
                    </motion.button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Description max 3 lines + Read more */}
          {product.description && (
            <div className="space-y-1">
              <p
                className={`text-[14px] leading-relaxed ${expandedDesc ? '' : 'line-clamp-3'}`}
                style={{ color: isDark ? c.text : '#374151' }}
              >
                {product.description}
              </p>
              {hasLongDesc && (
                <button
                  type="button"
                  onClick={() => setExpandedDesc((v) => !v)}
                  className="text-[13px] font-semibold cursor-pointer"
                  style={{ color: c.primary }}
                >
                  {expandedDesc ? 'Show less' : 'Read more'}
                </button>
              )}
            </div>
          )}

          {/* Quantity stepper (disabled when out of stock; no delivery address here!) */}
          {!outOfStock && (
            <div
              className="flex items-center justify-between p-3.5 rounded-[16px] border"
              style={{ borderColor: subtleBorder }}
            >
              <div>
                <p className="text-[14px] font-semibold" style={{ color: c.text }}>
                  Quantity
                </p>
                <p className="text-[12px]" style={{ color: c.grey }}>
                  {money(product.priceUsd)} each · {money(deliveryFeeUsd)} delivery
                </p>
              </div>
              <div className="flex items-center gap-3">
                <motion.button
                  type="button"
                  aria-label="Decrease quantity"
                  disabled={qty <= 1}
                  whileTap={reduced || qty <= 1 ? undefined : { scale: 0.94 }}
                  transition={spring}
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  className="w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer disabled:opacity-40"
                  style={{ borderColor: subtleBorder }}
                >
                  <Minus className="w-4 h-4" />
                </motion.button>
                <div className="w-7 h-6 flex items-center justify-center overflow-hidden">
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.b
                      key={qty}
                      initial={reduced ? { opacity: 0 } : { y: 10, opacity: 0, scale: 0.8 }}
                      animate={{ y: 0, opacity: 1, scale: 1 }}
                      exit={reduced ? { opacity: 0 } : { y: -10, opacity: 0 }}
                      transition={spring}
                      className="font-mono-num text-[16px] font-bold text-center inline-block"
                    >
                      {qty}
                    </motion.b>
                  </AnimatePresence>
                </div>
                <motion.button
                  type="button"
                  aria-label="Increase quantity"
                  disabled={qty >= availableStock}
                  whileTap={reduced || qty >= availableStock ? undefined : { scale: 0.94 }}
                  transition={spring}
                  onClick={() => setQty((q) => Math.min(availableStock, q + 1))}
                  className="w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer disabled:opacity-40"
                  style={{ borderColor: subtleBorder }}
                >
                  <Plus className="w-4 h-4" />
                </motion.button>
              </div>
            </div>
          )}

          {/* Trust row (rating ONLY if reviewCount > 0) */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-[12px]" style={{ color: c.grey }}>
            <span className="inline-flex items-center gap-1.5">
              <Truck className="w-3.5 h-3.5" style={{ color: c.primary }} />
              Vusani Delivery
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" style={{ color: c.primary }} />
              Pay with EcoCash / Paynow
            </span>
            {showRating && (
              <span className="inline-flex items-center gap-1 font-semibold" style={{ color: c.text }}>
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                {Number(product.ratingAvg).toFixed(1)} ({product.reviewCount})
              </span>
            )}
          </div>

          {/* Safety actions (Report / Block) */}
          <div className="pt-2 border-t flex flex-wrap items-center gap-4 text-[12px]" style={{ borderColor: subtleBorder }}>
            <button
              type="button"
              onClick={() => setReportOpen((v) => !v)}
              className="inline-flex items-center gap-1 font-medium cursor-pointer hover:underline"
              style={{ color: c.grey }}
            >
              <Flag className="w-3.5 h-3.5" /> Report listing
            </button>
            <button
              type="button"
              disabled={safetyBusy}
              onClick={handleBlockSeller}
              className="inline-flex items-center gap-1 font-medium cursor-pointer hover:underline text-red-600"
            >
              <Ban className="w-3.5 h-3.5" /> Block seller
            </button>
          </div>

          {reportOpen && (
            <div className="p-3 rounded-[14px] border space-y-2" style={{ borderColor: subtleBorder }}>
              <Textarea
                rows={2}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Describe why you are reporting this listing (scam, prohibited item, wrong info)..."
              />
              <div className="flex gap-2">
                <PrimaryButton disabled={safetyBusy} onClick={handleReportSubmit}>
                  Submit Report
                </PrimaryButton>
                <GhostButton compact onClick={() => setReportOpen(false)}>
                  Cancel
                </GhostButton>
              </div>
            </div>
          )}
        </div>
      </BottomSheet>

      {/* Checkout modal sheet (grows from Buy Now button; delivery address lives ONLY here) */}
      <BottomSheet
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        origin={checkoutOrigin}
        title={orderDone ? 'Order Confirmed' : 'Checkout & Delivery'}
        layer="modal"
      >
        {orderDone ? (
          <div className="py-4 text-center space-y-3">
            <motion.div
              initial={reduced ? false : { scale: 0, rotate: -30 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={spring}
              className="w-14 h-14 mx-auto rounded-full flex items-center justify-center"
              style={{ backgroundColor: `${c.primary}1A`, color: c.primary }}
            >
              <CheckCircle2 className="w-8 h-8" />
            </motion.div>
            <h3 className="text-[18px] font-bold" style={{ color: c.text }}>
              {orderDone.orderId > 0 ? `Order #${orderDone.orderId} Confirmed` : 'Order Queued Offline'}
            </h3>
            <p className="text-[13px]" style={{ color: c.grey }}>
              {orderDone.orderId > 0 ? (
                <>
                  Total paid: <span className="font-mono-num font-semibold">{money(orderDone.totalUsd)}</span>. You can track delivery inside Orders.
                </>
              ) : (
                <>
                  Saved for <span className="font-mono-num font-semibold">{money(orderDone.totalUsd)}</span>. It will submit automatically once you reconnect.
                </>
              )}
            </p>
            <PrimaryButton
              fullWidth
              onClick={() => {
                setCheckoutOpen(false);
                onClose();
              }}
            >
              Done
            </PrimaryButton>
          </div>
        ) : (
          <div className="space-y-4">
            <div
              className="p-3.5 rounded-[14px] border text-[13px] space-y-1.5"
              style={{ borderColor: subtleBorder }}
            >
              <div className="flex justify-between">
                <span style={{ color: c.grey }}>
                  Product ({qty}× {product.title})
                </span>
                <span className="font-mono-num font-semibold">{money(subtotal)}</span>
              </div>
              {(selectedSize || selectedColour) && (
                <p className="text-[12px]" style={{ color: c.grey }}>
                  Option: {[selectedSize, selectedColour].filter(Boolean).join(' · ')}
                </p>
              )}
              <div className="flex justify-between">
                <span style={{ color: c.grey }}>Vusani Delivery</span>
                <span className="font-mono-num font-semibold">{money(deliveryFeeUsd)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t text-[15px] font-bold" style={{ borderColor: subtleBorder }}>
                <span>Total</span>
                <span className="font-mono-num" style={{ color: c.primary }}>
                  {money(totalUsd)}
                </span>
              </div>
            </div>

            <div>
              <label className="text-[13px] font-semibold block mb-1.5" style={{ color: c.text }}>
                Delivery address
              </label>
              <Input
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="Street, house number, suburb or landmark"
              />
            </div>

            <div style={{ zIndex: LAYERS.modal }}>
              <SwipeToPay
                totalUsd={totalUsd}
                busy={ordering}
                paid={Boolean(orderDone)}
                primaryColor={c.primary}
                accentLime="#D9FF70"
                reduced={reduced}
                onConfirm={() => void handlePlaceOrder()}
              />
            </div>
            <p className="text-[11px] text-center" style={{ color: c.grey }}>
              Stock is reserved atomically to prevent double-selling. Protected by idempotency key.
            </p>
          </div>
        )}
      </BottomSheet>
    </>
  );
};
