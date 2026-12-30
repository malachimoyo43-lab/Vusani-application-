import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  MapPin,
  Minus,
  Plus,
  Share2,
  Star,
  Store,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { isServiceListing } from '../lib/listingKind.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { usePrefersReducedMotion } from '../lib/motion.ts';
import { spring } from '../lib/marketMotion.ts';
import { FullScreenSheet } from './FullScreenSheet.tsx';
import { GhostButton, Input, PrimaryButton, Textarea } from './DesignSystem.tsx';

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
  type?: string;
  listingType?: string;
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

const PAYMENT_METHODS = ['EcoCash', 'Paynow', 'OneMoney', 'InnBucks'] as const;
type PayMethod = (typeof PAYMENT_METHODS)[number];

function money(val: number): string {
  return `$${Number(val || 0).toFixed(2)}`;
}

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ord_${crypto.randomUUID()}`;
  }
  return `ord_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export const ProductDetailSheet: React.FC<ProductDetailSheetProps> = ({
  product,
  open,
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

  // Full-screen checkout & confirmation state
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [payMethod, setPayMethod] = useState<PayMethod>('EcoCash');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [ordering, setOrdering] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [orderDone, setOrderDone] = useState<{
    orderId: number;
    totalUsd: number;
    offlineQueued?: boolean;
  } | null>(null);

  // Notify Me state for physical out-of-stock products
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
    setCheckoutError(null);
    setOrderDone(null);
    setNotifySubscribed(false);
    setReportOpen(false);
    setReportReason('');
    setDeliveryAddress(profile?.city ? `${profile.city}, Zimbabwe` : '');

    const vars = Array.isArray(product.variants) ? product.variants : [];
    const firstAvailable = vars.find((v) => Number(v.stock || 0) > 0) || vars[0];
    setSelectedSize(firstAvailable?.size || '');
    setSelectedColour(firstAvailable?.colour || '');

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

  const isService = isServiceListing(product);
  const activeVariant =
    !isService && variants.length > 0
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
  // Services never show stock messages or out-of-stock blocks
  const outOfStock = !isService && availableStock <= 0;
  const effectiveQty = isService ? 1 : qty;
  const effectiveDelivery = isService ? 0 : deliveryFeeUsd;
  const subtotal = Number(product.priceUsd || 0) * effectiveQty;
  const totalUsd = subtotal + effectiveDelivery;
  const showRating = Number(product.reviewCount || 0) > 0 && Number(product.ratingAvg || 0) > 0;
  const hasLongDesc = (product.description || '').length > 160;
  const subtleBorder = isDark ? 'rgba(255,255,255,0.1)' : '#E5E9E6';
  const currentPhoto = photos[photoIdx]?.url || '';

  const handleShare = async () => {
    const text = `${product.title} — ${money(product.priceUsd)} on Vusani Market`;
    try {
      if (navigator.share) {
        await navigator.share({ title: product.title, text, url: window.location.href });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(`${text}\n${window.location.href}`);
        notify('Link copied.', 'success');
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

  const openCheckout = () => {
    setCheckoutError(null);
    setIdempotencyKey(createIdempotencyKey());
    setOrderDone(null);
    setCheckoutOpen(true);
  };

  const handlePlaceOrder = async () => {
    if (ordering || outOfStock) return;
    setCheckoutError(null);
    if (!isService && deliveryAddress.trim().length < 5) {
      setCheckoutError('Enter a shipping address (street, suburb, or landmark).');
      return;
    }

    const payload = {
      listingId: product.id,
      quantity: effectiveQty,
      deliveryAddress: isService ? (deliveryAddress.trim() || 'Service booking') : deliveryAddress.trim(),
      selectedSize: !isService ? selectedSize || undefined : undefined,
      selectedColour: !isService ? selectedColour || undefined : undefined,
      idempotencyKey: idempotencyKey || createIdempotencyKey(),
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setCheckoutError('You are offline. Reconnect to place this order.');
      return;
    }

    setOrdering(true);
    try {
      const res = await apiFetch<{
        order?: { id: number; totalUsd: number };
        replayed?: boolean;
      }>('/api/marketplace/orders/atomic', {
        method: 'POST',
        headers: { 'X-Idempotency-Key': payload.idempotencyKey },
        body: JSON.stringify({
          ...payload,
          paymentMethod: payMethod.toLowerCase(),
        }),
      });
      if (!res?.order?.id) {
        setCheckoutError('Order was not confirmed by the server. Please try again.');
        return;
      }
      triggerHaptic('success');
      setOrderDone({
        orderId: Number(res.order.id),
        totalUsd: Number(res.order.totalUsd ?? totalUsd),
      });
      notify(res.replayed ? 'Order already confirmed.' : 'Order placed.', 'success');
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (err?.status === 401 || /sign in|token|unauthorized/i.test(msg)) {
        setCheckoutError('Please login or create an account to complete payment.');
      } else {
        setCheckoutError(msg || 'Could not place order right now. Please try again.');
      }
    } finally {
      setOrdering(false);
    }
  };

  const handleReportSubmit = async () => {
    if (reportReason.trim().length < 4) {
      notify('Please describe the issue briefly.', 'error');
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
      notify('Report submitted.', 'success');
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

  return (
    <>
      <FullScreenSheet
        open={open}
        onClose={onClose}
        title={isService ? 'Service' : 'Product'}
        maxWidthClass="max-w-4xl"
        layer="sheet"
        headerRight={
          <button
            type="button"
            onClick={handleShare}
            aria-label="Share listing"
            className="w-10 h-10 rounded-full flex items-center justify-center cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
            style={{ color: c.text }}
          >
            <Share2 className="w-[18px] h-[18px]" />
          </button>
        }
        stickyFooter={
          isService ? (
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[11px] font-medium" style={{ color: c.grey }}>
                  Price
                </p>
                <p className="text-[20px] font-semibold font-mono-num" style={{ color: c.text }}>
                  {money(product.priceUsd)}
                </p>
              </div>
              <PrimaryButton
                onClick={openCheckout}
                className="flex-1 max-w-xs rounded-full"
                aria-label={`Book Now for ${money(product.priceUsd)}`}
              >
                Book Now
              </PrimaryButton>
            </div>
          ) : outOfStock ? (
            <div className="flex items-center justify-between gap-4">
              <p className="text-[14px] font-medium text-red-600">Out of stock</p>
              <GhostButton
                disabled={notifyBusy || notifySubscribed}
                onClick={handleNotifyMe}
                className="rounded-full"
              >
                {notifySubscribed ? 'Alert Saved' : notifyBusy ? 'Saving...' : 'Notify Me'}
              </GhostButton>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 shrink-0">
                <p className="text-[11px] font-medium" style={{ color: c.grey }}>
                  Total
                </p>
                <p className="text-[20px] font-semibold font-mono-num" style={{ color: c.text }}>
                  {money(subtotal)}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-1 justify-end max-w-sm">
                {onAddToCart ? (
                  <PrimaryButton
                    onClick={(e) =>
                      onAddToCart({
                        product,
                        qty: effectiveQty,
                        selectedSize: selectedSize || undefined,
                        selectedColour: selectedColour || undefined,
                        originEl: e.currentTarget,
                      })
                    }
                    className="flex-1 rounded-full"
                    aria-label={`Add ${product.title} to cart`}
                  >
                    Add to Cart
                  </PrimaryButton>
                ) : (
                  <PrimaryButton onClick={openCheckout} className="flex-1 rounded-full">
                    Checkout
                  </PrimaryButton>
                )}
                <GhostButton
                  compact
                  onClick={openCheckout}
                  className="rounded-full shrink-0"
                  aria-label="Buy now"
                >
                  Pay
                </GhostButton>
              </div>
            </div>
          )
        }
      >
        <div className="grid md:grid-cols-12 gap-6 md:gap-8">
          {/* Large image gallery */}
          <div className="md:col-span-7">
            <div className="relative aspect-[4/3] w-full rounded-[20px] bg-black/5 dark:bg-white/5 overflow-hidden">
              {currentPhoto ? (
                <motion.img
                  key={currentPhoto}
                  src={currentPhoto}
                  alt={product.title}
                  referrerPolicy="no-referrer"
                  initial={reduced ? { opacity: 0.7 } : { opacity: 0.7, scale: 1.03 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: reduced ? 0.1 : 0.35, ease: [0.22, 1, 0.36, 1] }}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[13px]" style={{ color: c.grey }}>
                  No photo
                </div>
              )}

              {photos.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous photo"
                    onClick={() => setPhotoIdx((i) => (i - 1 + photos.length) % photos.length)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/50 text-white flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next photo"
                    onClick={() => setPhotoIdx((i) => (i + 1) % photos.length)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/50 text-white flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5">
                    {photos.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        aria-label={`View photo ${idx + 1}`}
                        onClick={() => setPhotoIdx(idx)}
                        className="h-1.5 rounded-full transition-all cursor-pointer"
                        style={{
                          width: photoIdx === idx ? 20 : 6,
                          backgroundColor: photoIdx === idx ? '#FFFFFF' : 'rgba(255,255,255,0.5)',
                        }}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right column: crisp minimal hierarchy */}
          <div className="md:col-span-5 space-y-5">
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-3">
                <h1 className="text-[24px] leading-[1.2] font-semibold tracking-[-0.025em]" style={{ color: c.text }}>
                  {product.title}
                </h1>
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                <p className="text-[24px] font-semibold font-mono-num tracking-[-0.02em]" style={{ color: c.primary }}>
                  {money(product.priceUsd)}
                </p>
                {showRating && (
                  <span className="inline-flex items-center gap-1 text-[13px] font-medium" style={{ color: c.text }}>
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    {Number(product.ratingAvg).toFixed(1)}
                    <span style={{ color: c.grey }}>({product.reviewCount})</span>
                  </span>
                )}
              </div>
            </div>

            {product.description && (
              <div className="space-y-1">
                <p
                  className={`text-[14.5px] leading-relaxed ${expandedDesc ? '' : 'line-clamp-3'}`}
                  style={{ color: isDark ? 'rgba(246,246,242,0.82)' : '#343C37' }}
                >
                  {product.description}
                </p>
                {hasLongDesc && (
                  <button
                    type="button"
                    onClick={() => setExpandedDesc((v) => !v)}
                    className="text-[13px] font-medium cursor-pointer"
                    style={{ color: c.primary }}
                  >
                    {expandedDesc ? 'Show less' : 'Read more'}
                  </button>
                )}
              </div>
            )}

            {/* Seller row */}
            <button
              type="button"
              onClick={() => onOpenSellerShop?.(product.sellerUserId, product.businessName)}
              className="w-full flex items-center justify-between gap-3 py-3 border-y text-left cursor-pointer"
              style={{ borderColor: subtleBorder }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 font-semibold text-[14px]"
                  style={{ backgroundColor: `${c.primary}18`, color: c.primary }}
                >
                  {(product.businessName || 'V').slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="text-[14px] font-medium truncate" style={{ color: c.text }}>
                    {product.businessName || 'Vusani Seller'}
                  </p>
                  <p className="text-[12px] flex items-center gap-1 truncate" style={{ color: c.grey }}>
                    <MapPin className="w-3 h-3 shrink-0" />
                    {product.city || product.location || 'Harare'}
                  </p>
                </div>
              </div>
              <span className="text-[12.5px] font-medium shrink-0 inline-flex items-center gap-1" style={{ color: c.primary }}>
                <Store className="w-3.5 h-3.5" /> Shop
              </span>
            </button>

            {/* Physical product options only */}
            {!isService && sizes.length > 0 && (
              <div className="space-y-2">
                <p className="text-[13px] font-medium" style={{ color: c.text }}>
                  Size
                </p>
                <div className="flex flex-wrap gap-2">
                  {sizes.map((s) => {
                    const disabled = s.stock <= 0;
                    const active = selectedSize === s.size;
                    return (
                      <button
                        key={s.size}
                        type="button"
                        disabled={disabled}
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedSize(s.size);
                          setQty(1);
                        }}
                        className="min-w-[46px] h-10 px-3 rounded-xl border text-[13px] font-medium cursor-pointer disabled:opacity-35 disabled:line-through"
                        style={{
                          borderColor: active ? c.primary : subtleBorder,
                          backgroundColor: active ? c.primary : 'transparent',
                          color: active ? c.onPrimary : c.text,
                        }}
                      >
                        {s.size}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {!isService && colours.length > 0 && (
              <div className="space-y-2">
                <p className="text-[13px] font-medium" style={{ color: c.text }}>
                  Colour{selectedColour ? `: ${selectedColour}` : ''}
                </p>
                <div className="flex flex-wrap gap-2.5">
                  {colours.map((col) => {
                    const disabled = col.stock <= 0;
                    const active = selectedColour === col.colour;
                    return (
                      <button
                        key={col.colour}
                        type="button"
                        disabled={disabled}
                        aria-label={`Colour ${col.colour}`}
                        onClick={() => {
                          setSelectedColour(col.colour);
                          setQty(1);
                        }}
                        className="w-8 h-8 rounded-full p-0.5 border-2 cursor-pointer disabled:opacity-35"
                        style={{ borderColor: active ? c.primary : subtleBorder }}
                      >
                        <span
                          className="block w-full h-full rounded-full border border-black/10"
                          style={{ backgroundColor: col.hex }}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quantity selector — hidden for services */}
            {!isService && !outOfStock && (
              <div className="flex items-center justify-between pt-1">
                <p className="text-[13.5px] font-medium" style={{ color: c.text }}>
                  Quantity
                </p>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    disabled={qty <= 1}
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    className="w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer disabled:opacity-35"
                    style={{ borderColor: subtleBorder }}
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="font-mono-num text-[15px] font-semibold w-5 text-center">
                    {qty}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    disabled={qty >= availableStock}
                    onClick={() => setQty((q) => Math.min(availableStock, q + 1))}
                    className="w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer disabled:opacity-35"
                    style={{ borderColor: subtleBorder }}
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Quiet safety actions */}
            <div className="pt-3 flex flex-wrap items-center gap-4 text-[12px]" style={{ color: c.grey }}>
              <button
                type="button"
                onClick={() => setReportOpen((v) => !v)}
                className="inline-flex items-center gap-1 cursor-pointer hover:underline"
              >
                <Flag className="w-3.5 h-3.5" /> Report
              </button>
              <button
                type="button"
                disabled={safetyBusy}
                onClick={handleBlockSeller}
                className="inline-flex items-center gap-1 cursor-pointer hover:underline text-red-600"
              >
                <Ban className="w-3.5 h-3.5" /> Block seller
              </button>
            </div>

            {reportOpen && (
              <div className="space-y-2 pt-1">
                <Textarea
                  rows={2}
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  placeholder="Describe the issue..."
                />
                <div className="flex gap-2">
                  <PrimaryButton disabled={safetyBusy} onClick={handleReportSubmit}>
                    Submit
                  </PrimaryButton>
                  <GhostButton compact onClick={() => setReportOpen(false)}>
                    Cancel
                  </GhostButton>
                </div>
              </div>
            )}
          </div>
        </div>
      </FullScreenSheet>

      {/* Full-Screen Checkout & Order Confirmation */}
      <FullScreenSheet
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        title={orderDone ? 'Order Confirmed' : 'Checkout & Delivery'}
        layer="modal"
        noBounce
        maxWidthClass="max-w-xl"
        stickyFooter={
          orderDone ? undefined : (
            <PrimaryButton
              fullWidth
              loading={ordering}
              loadingLabel="Processing..."
              errorText={checkoutError}
              onClick={() => void handlePlaceOrder()}
              className="rounded-full"
            >
              {isService ? `Pay ${money(totalUsd)}` : `Pay ${money(totalUsd)}`}
            </PrimaryButton>
          )
        }
      >
        {orderDone ? (
          <div className="py-12 max-w-sm mx-auto text-center space-y-6">
            <motion.div
              initial={reduced ? false : { scale: 0.7, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={spring}
              className="w-16 h-16 mx-auto rounded-full flex items-center justify-center"
              style={{ backgroundColor: `${c.primary}16`, color: c.primary }}
            >
              <CheckCircle2 className="w-9 h-9" />
            </motion.div>

            <div className="space-y-2">
              <h1 className="text-[28px] font-semibold tracking-[-0.025em]" style={{ color: c.text }}>
                Order placed
              </h1>
              <p className="text-[15px] font-mono-num" style={{ color: c.grey }}>
                Order #{orderDone.orderId} · {money(orderDone.totalUsd)}
              </p>
            </div>

            <div className="space-y-2.5 pt-2">
              <PrimaryButton
                fullWidth
                className="rounded-full"
                onClick={() => {
                  setCheckoutOpen(false);
                  onClose();
                  onOrderSuccess?.();
                }}
              >
                Track Order
              </PrimaryButton>
              <GhostButton
                fullWidth
                className="rounded-full"
                onClick={() => {
                  setCheckoutOpen(false);
                  onClose();
                }}
              >
                Continue Shopping
              </GhostButton>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Item summary */}
            <div className="flex items-center gap-3 pb-4 border-b" style={{ borderColor: subtleBorder }}>
              {product.imageUrl && (
                <img
                  src={product.imageUrl}
                  alt={product.title}
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-xl object-cover shrink-0 bg-black/5"
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-medium truncate" style={{ color: c.text }}>
                  {product.title}
                </p>
                <p className="text-[13px] font-mono-num" style={{ color: c.grey }}>
                  {isService ? money(product.priceUsd) : `${effectiveQty} × ${money(product.priceUsd)}`}
                </p>
              </div>
            </div>

            {/* Pay with */}
            <div className="space-y-2.5">
              <p className="text-[13px] font-medium" style={{ color: c.grey }}>
                Pay with
              </p>
              <div className="grid grid-cols-2 gap-2">
                {PAYMENT_METHODS.map((m) => {
                  const active = payMethod === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPayMethod(m)}
                      className="h-12 px-4 rounded-xl border text-[14px] font-medium text-left cursor-pointer transition-colors"
                      style={{
                        borderColor: active ? c.primary : subtleBorder,
                        backgroundColor: active ? `${c.primary}12` : 'transparent',
                        color: active ? c.primary : c.text,
                      }}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Ship to (or Location for services) */}
            <div className="space-y-2">
              <label className="text-[13px] font-medium block" style={{ color: c.grey }}>
                {isService ? 'Location or note (optional)' : 'Ship to'}
              </label>
              <Input
                value={deliveryAddress}
                onChange={(e) => {
                  setDeliveryAddress(e.target.value);
                  if (checkoutError) setCheckoutError(null);
                }}
                placeholder={isService ? 'Address or preferred time' : 'Street, suburb, city'}
              />
            </div>

            {/* Totals: Delivery hidden for services */}
            <div className="space-y-2.5 pt-4 border-t text-[14.5px]" style={{ borderColor: subtleBorder }}>
              {!isService && (
                <div className="flex items-center justify-between">
                  <span style={{ color: c.grey }}>Delivery</span>
                  <span className="font-mono-num" style={{ color: c.text }}>
                    {money(effectiveDelivery)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-[18px] font-semibold">
                <span style={{ color: c.text }}>Total</span>
                <span className="font-mono-num" style={{ color: c.primary }}>
                  {money(totalUsd)}
                </span>
              </div>
            </div>
          </div>
        )}
      </FullScreenSheet>
    </>
  );
};
