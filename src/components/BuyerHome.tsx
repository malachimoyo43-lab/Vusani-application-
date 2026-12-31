import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Plus,
  Search as SearchIcon,
  ShoppingBag,
  ShoppingCart,
  Star,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { setAppMode } from '../lib/appMode.ts';
import { getFirstName } from '../lib/displayName.ts';
import { isServiceListing } from '../lib/listingKind.ts';
import { getJobs, type VusaniJob } from '../lib/jobs.ts';
import { screenMotion, spring } from '../lib/marketMotion.ts';
import { usePrefersReducedMotion } from '../lib/motion.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { ModeSwitch } from './ModeSwitch.tsx';
import { GuestGateSheet } from './GuestGateSheet.tsx';
import { FullScreenSheet } from './FullScreenSheet.tsx';
import { ProductDetailSheet, type MarketplaceProduct } from './ProductDetailSheet.tsx';
import { ShopRailView, type ShopfrontStyle } from './ShopRailView.tsx';
import { EmptyState, GhostButton, Input, PrimaryButton, SkeletonCard } from './DesignSystem.tsx';

const FILTER_CHIPS = ['All', 'Products', 'Services', 'Jobs'] as const;
type FilterChip = (typeof FILTER_CHIPS)[number];

const PAYMENT_METHODS = ['EcoCash', 'Paynow', 'OneMoney', 'InnBucks'] as const;
type PayMethod = (typeof PAYMENT_METHODS)[number];

interface CartEntry {
  product: MarketplaceProduct;
  qty: number;
  selectedSize?: string;
  selectedColour?: string;
}

function money(val: number): string {
  return `$${Number(val || 0).toFixed(2)}`;
}

function createIdempotencyKey(seed: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `cart_${crypto.randomUUID()}`;
  }
  return `cart_${Date.now()}_${seed}_${Math.random().toString(36).slice(2, 8)}`;
}

export const BuyerHome: React.FC = () => {
  const { profile, notify } = useAuth();
  const { theme: c, isDark } = useTheme();
  const navigate = useNavigate();
  const reduced = usePrefersReducedMotion();

  const [products, setProducts] = useState<MarketplaceProduct[]>(() => {
    try {
      const cached = window.localStorage.getItem('vusani_cache_marketplace');
      const parsed = cached ? JSON.parse(cached) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [loading, setLoading] = useState(products.length === 0);
  const [deliveryFee, setDeliveryFee] = useState(2);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterChip>('All');
  const [selectedProduct, setSelectedProduct] = useState<MarketplaceProduct | null>(null);
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartStage, setCartStage] = useState<'cart' | 'checkout' | 'done'>('cart');
  const [cartAddress, setCartAddress] = useState('');
  const [cartPayMethod, setCartPayMethod] = useState<PayMethod>('EcoCash');
  const [cartBusy, setCartBusy] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);
  const [cartOrderResult, setCartOrderResult] = useState<{ orderIds: number[]; totalUsd: number } | null>(null);
  const [cartPulse, setCartPulse] = useState(0);
  const [sellerGateOpen, setSellerGateOpen] = useState(false);
  const [viewingSeller, setViewingSeller] = useState<{
    id: number;
    name: string;
    city?: string;
    shopfrontStyle: ShopfrontStyle;
    listings: MarketplaceProduct[];
  } | null>(null);

  const jobs = useMemo<VusaniJob[]>(() => getJobs(), []);

  useEffect(() => {
    if (profile?.city && !cartAddress) {
      setCartAddress(`${profile.city}, Zimbabwe`);
    }
  }, [profile?.city, cartAddress]);

  const loadProducts = useCallback(async () => {
    try {
      const [res, catRes] = await Promise.all([
        apiFetch<{ listings?: MarketplaceProduct[]; deliveryFeeUsd?: number }>('/api/marketplace'),
        apiFetch<{ listings?: MarketplaceProduct[] }>('/api/shop/catalog/all').catch(() => ({ listings: undefined })),
      ]);
      const list = Array.isArray(catRes?.listings)
        ? catRes!.listings!
        : Array.isArray(res?.listings)
          ? res.listings
          : [];
      setProducts(list);
      if (typeof res?.deliveryFeeUsd === 'number') setDeliveryFee(res.deliveryFeeUsd);
      try {
        window.localStorage.setItem('vusani_cache_marketplace', JSON.stringify(list.slice(0, 40)));
      } catch {
        // ignore storage quota errors
      }
    } catch (err) {
      if (!isBackendUnavailableError(err)) {
        // keep cached list gracefully
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const isService = isServiceListing(p);
      const matchFilter =
        filter === 'All' ||
        (filter === 'Services' && isService) ||
        (filter === 'Products' && !isService);
      if (!matchFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.businessName || '').toLowerCase().includes(q) ||
        (p.city || p.location || '').toLowerCase().includes(q)
      );
    });
  }, [products, filter, search]);

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs.filter((j) => {
      if (!q) return true;
      return (
        j.title.toLowerCase().includes(q) ||
        j.companyName.toLowerCase().includes(q) ||
        j.city.toLowerCase().includes(q)
      );
    });
  }, [jobs, search]);

  const handleOpenSellerShop = async (sellerId: number, sellerName: string) => {
    setSelectedProduct(null);
    try {
      const res = await apiFetch<{
        seller?: { id: number; name: string; city?: string; shopfrontStyle?: ShopfrontStyle };
        listings?: MarketplaceProduct[];
      }>(`/api/shop/${sellerId}`);
      setViewingSeller({
        id: sellerId,
        name: res?.seller?.name || sellerName,
        city: res?.seller?.city,
        shopfrontStyle: (res?.seller?.shopfrontStyle || 'grid') as ShopfrontStyle,
        listings: Array.isArray(res?.listings)
          ? res.listings
          : products.filter((p) => p.sellerUserId === sellerId),
      });
    } catch {
      setViewingSeller({
        id: sellerId,
        name: sellerName,
        shopfrontStyle: 'grid',
        listings: products.filter((p) => p.sellerUserId === sellerId),
      });
    }
  };

  const handleAddToCart = (item: CartEntry) => {
    setCartPulse((n) => n + 1);
    setCart((prev) => {
      const key = `${item.product.id}_${item.selectedSize || ''}_${item.selectedColour || ''}`;
      const idx = prev.findIndex(
        (x) => `${x.product.id}_${x.selectedSize || ''}_${x.selectedColour || ''}` === key
      );
      if (idx >= 0) {
        return prev.map((x, i) => (i === idx ? { ...x, qty: x.qty + item.qty } : x));
      }
      return [...prev, item];
    });
    triggerHaptic('success');
    notify(isServiceListing(item.product) ? 'Added booking to cart' : 'Added to cart', 'success');
  };

  const quickAddOrBook = (p: MarketplaceProduct, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isServiceListing(p)) {
      setSelectedProduct(p);
      return;
    }
    handleAddToCart({ product: p, qty: 1 });
  };

  const cartCount = cart.reduce((s, x) => s + x.qty, 0);
  const cartSubtotal = cart.reduce((s, x) => s + Number(x.product.priceUsd || 0) * x.qty, 0);
  const cartHasPhysical = cart.some((x) => !isServiceListing(x.product));
  const cartDelivery = cart.length > 0 && cartHasPhysical ? deliveryFee : 0;
  const cartTotal = cartSubtotal + cartDelivery;

  const handleCartPay = async () => {
    if (cartBusy || cart.length === 0) return;
    setCartError(null);
    if (cartHasPhysical && cartAddress.trim().length < 5) {
      setCartError('Enter a shipping address (street, suburb, or landmark).');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setCartError('You are offline. Reconnect to complete payment.');
      return;
    }

    setCartBusy(true);
    const confirmedIds: number[] = [];
    let confirmedTotal = 0;

    try {
      for (const entry of cart) {
        const res = await apiFetch<{ order?: { id: number; totalUsd: number } }>(
          '/api/marketplace/orders/atomic',
          {
            method: 'POST',
            headers: { 'X-Idempotency-Key': createIdempotencyKey(String(entry.product.id)) },
            body: JSON.stringify({
              listingId: entry.product.id,
              quantity: isServiceListing(entry.product) ? 1 : entry.qty,
              deliveryAddress: cartHasPhysical ? cartAddress.trim() : (cartAddress.trim() || 'Service booking'),
              selectedSize: entry.selectedSize || undefined,
              selectedColour: entry.selectedColour || undefined,
              paymentMethod: cartPayMethod.toLowerCase(),
            }),
          }
        );
        if (!res?.order?.id) {
          throw new Error(`Order for "${entry.product.title}" was not confirmed.`);
        }
        confirmedIds.push(Number(res.order.id));
        confirmedTotal += Number(res.order.totalUsd ?? Number(entry.product.priceUsd) * entry.qty);
      }

      triggerHaptic('success');
      setCartOrderResult({ orderIds: confirmedIds, totalUsd: confirmedTotal });
      setCart([]);
      setCartStage('done');
      void loadProducts();
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (err?.status === 401 || /sign in|token|unauthorized/i.test(msg)) {
        setCartError('Please login or create an account to complete payment.');
      } else {
        setCartError(msg || 'Payment could not be completed. Please try again.');
      }
    } finally {
      setCartBusy(false);
    }
  };

  const firstName = useMemo(() => getFirstName(profile, 'Guest'), [profile]);
  const subtleBorder = isDark ? 'rgba(255,255,255,0.1)' : '#E5E9E6';

  const featured = filter !== 'Jobs' && filteredProducts.length > 0 ? filteredProducts[0] : null;
  const gridListings = featured ? filteredProducts.slice(1) : filteredProducts;

  return (
    <AnimatePresence mode="wait" initial={false}>
      {viewingSeller ? (
        <motion.div
          key={`seller-${viewingSeller.id}`}
          {...(reduced ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.1 } } : screenMotion)}
          className="max-w-4xl mx-auto px-0.5 pt-1 pb-8 space-y-4"
        >
          <ShopRailView
            sellerName={viewingSeller.name}
            sellerCity={viewingSeller.city}
            products={viewingSeller.listings}
            shopfrontStyle={viewingSeller.shopfrontStyle}
            cartCount={cartCount}
            cartPulse={cartPulse}
            selectedProductId={selectedProduct?.id ?? null}
            onBack={() => setViewingSeller(null)}
            onOpenCart={() => {
              setCartStage('cart');
              setCartError(null);
              setCartOpen(true);
            }}
            onOpenStudiosRemoveBg={() => {
              setAppMode('selling');
              navigate('/studios');
            }}
            onSelectProduct={(prod) => setSelectedProduct(prod)}
          />
          <ProductDetailSheet
            product={selectedProduct}
            open={Boolean(selectedProduct)}
            deliveryFeeUsd={deliveryFee}
            onClose={() => setSelectedProduct(null)}
            onOpenSellerShop={handleOpenSellerShop}
            onAddToCart={handleAddToCart}
            onOrderSuccess={() => {
              void loadProducts();
              navigate('/market?tab=orders');
            }}
            onBlockedSeller={(blockedId) => setProducts((prev) => prev.filter((p) => p.sellerUserId !== blockedId))}
          />
        </motion.div>
      ) : (
        <motion.div
          key="buyer-home"
          {...(reduced ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.1 } } : screenMotion)}
          className="w-full max-w-4xl mx-auto pt-1 pb-10 space-y-6 min-w-0"
        >
          {/* Header: always-visible top-right Buying/Selling pill + Cart, clean first-name greeting */}
          <header className="space-y-3 sm:space-y-0 sm:flex sm:items-start sm:justify-between sm:gap-4">
            <div className="flex items-center justify-end gap-2 sm:order-2 shrink-0">
              <ModeSwitch
                mode="buying"
                onChange={setAppMode}
                compact
                onGuestSellingTap={() => setSellerGateOpen(true)}
              />
              <motion.button
                key={cartPulse}
                type="button"
                onClick={() => {
                  setCartStage('cart');
                  setCartError(null);
                  setCartOpen(true);
                }}
                aria-label={`Cart (${cartCount})`}
                initial={cartPulse > 0 && !reduced ? { scale: 1.15 } : undefined}
                animate={{ scale: 1 }}
                transition={{ duration: 0.2 }}
                className="relative w-10 h-10 rounded-full border flex items-center justify-center cursor-pointer shrink-0"
                style={{ backgroundColor: c.card, borderColor: subtleBorder, color: c.text }}
              >
                <ShoppingCart className="w-[18px] h-[18px]" />
                {cartCount > 0 && (
                  <motion.span
                    key={cartCount}
                    initial={reduced ? false : { scale: 0.5 }}
                    animate={{ scale: 1 }}
                    transition={spring}
                    className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-semibold flex items-center justify-center"
                    style={{ backgroundColor: 'var(--primary)', color: 'var(--on-primary)' }}
                  >
                    {cartCount}
                  </motion.span>
                )}
              </motion.button>
            </div>

            <div className="min-w-0 sm:order-1 space-y-1">
              <h1
                className="text-[28px] sm:text-[32px] leading-[1.1] font-semibold tracking-[-0.03em] truncate max-w-full"
                style={{ color: c.text }}
              >
                Hello, {firstName}
              </h1>
              <p className="text-[14.5px]" style={{ color: c.grey }}>
                Let&apos;s find your Perfect Deal Today.
              </p>
            </div>
          </header>

          {/* Search bar */}
          <div
            className="flex items-center gap-2.5 rounded-full px-4 h-[48px] border"
            style={{
              backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#F1F2EE',
              borderColor: 'transparent',
            }}
          >
            <SearchIcon className="w-4 h-4 shrink-0 opacity-50" style={{ color: c.text }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products, services, jobs"
              aria-label="Search marketplace"
              className="flex-1 min-w-0 bg-transparent text-[14.5px] outline-none placeholder:opacity-55"
              style={{ color: c.text }}
            />
          </div>

          {/* Filter chips: All | Products | Services | Jobs */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            {FILTER_CHIPS.map((chip) => {
              const active = filter === chip;
              return (
                <button
                  key={chip}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    triggerHaptic('light');
                    setFilter(chip);
                  }}
                  className="h-10 px-5 rounded-full text-[13.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer border transition-colors"
                  style={
                    active
                      ? { backgroundColor: c.primary, color: c.onPrimary, borderColor: c.primary }
                      : { backgroundColor: 'transparent', color: c.text, borderColor: subtleBorder }
                  }
                >
                  {chip}
                </button>
              );
            })}
          </div>

          {/* Jobs view */}
          {filter === 'Jobs' ? (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[18px] font-semibold tracking-[-0.015em]" style={{ color: c.text }}>
                  Jobs
                </h2>
                <button
                  type="button"
                  onClick={() => navigate('/jobs')}
                  className="text-[13px] font-medium cursor-pointer hover:underline"
                  style={{ color: c.primary }}
                >
                  View all
                </button>
              </div>
              {filteredJobs.length === 0 ? (
                <EmptyState
                  icon={ShoppingBag}
                  title="No jobs found"
                  description="Try a different search."
                />
              ) : (
                <div className="grid sm:grid-cols-2 gap-3">
                  {filteredJobs.map((job) => (
                    <button
                      key={job.id}
                      type="button"
                      onClick={() => navigate('/jobs')}
                      className="p-4 rounded-[18px] border text-left space-y-1.5 cursor-pointer transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
                      style={{ backgroundColor: c.card, borderColor: subtleBorder }}
                    >
                      <p className="text-[15px] font-semibold truncate" style={{ color: c.text }}>
                        {job.title}
                      </p>
                      <p className="text-[13px] truncate" style={{ color: c.grey }}>
                        {job.companyName} · {job.city}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </section>
          ) : loading && products.length === 0 ? (
            <div className="grid grid-cols-2 gap-3">
              <SkeletonCard variant="product" count={4} />
            </div>
          ) : filteredProducts.length === 0 ? (
            <EmptyState
              icon={ShoppingBag}
              title="No listings found"
              description="Try another filter or search term."
              action={
                (search || filter !== 'All') ? (
                  <GhostButton
                    compact
                    onClick={() => {
                      setSearch('');
                      setFilter('All');
                    }}
                  >
                    Reset
                  </GhostButton>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-6">
              {/* ONE large featured listing card */}
              {featured && (
                <article
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedProduct(featured)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedProduct(featured);
                    }
                  }}
                  className="group relative w-full rounded-[22px] overflow-hidden border cursor-pointer"
                  style={{ borderColor: subtleBorder, backgroundColor: c.card }}
                >
                  <div className="relative aspect-[16/10] sm:aspect-[16/8] w-full bg-black/5 dark:bg-white/5 overflow-hidden">
                    {featured.imageUrl ? (
                      <img
                        src={featured.imageUrl}
                        alt={featured.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <ShoppingBag className="w-10 h-10 opacity-30" style={{ color: c.text }} />
                      </div>
                    )}
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(0,0,0,0) 40%, rgba(10,20,15,0.78) 100%)',
                      }}
                    />
                    <div className="absolute inset-x-0 bottom-0 p-4 sm:p-6 flex items-end justify-between gap-4 text-white">
                      <div className="min-w-0 space-y-1">
                        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-white/75">
                          Featured
                        </p>
                        <h2 className="text-[20px] sm:text-[24px] leading-tight font-semibold truncate">
                          {featured.title}
                        </h2>
                        <div className="flex items-center gap-3 text-[15px]">
                          <span className="font-semibold font-mono-num">
                            {money(featured.priceUsd)}
                          </span>
                          {Number(featured.reviewCount || 0) > 0 && Number(featured.ratingAvg || 0) > 0 && (
                            <span className="inline-flex items-center gap-1 text-[13px] text-white/90">
                              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                              {Number(featured.ratingAvg).toFixed(1)}
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        data-keep-light="true"
                        onClick={(e) => quickAddOrBook(featured, e)}
                        className="shrink-0 h-10 px-5 rounded-full bg-white text-[13.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
                        style={{ color: 'var(--primary)' }}
                      >
                        {isServiceListing(featured) ? (
                          'Book Now'
                        ) : (
                          <>
                            <Plus className="w-4 h-4" /> Add
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              )}

              {/* Clean two-column listing grid */}
              {gridListings.length > 0 && (
                <div className="grid grid-cols-2 gap-3.5 sm:gap-4">
                  {gridListings.map((p) => {
                    const isService = isServiceListing(p);
                    return (
                      <article
                        key={p.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedProduct(p)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedProduct(p);
                          }
                        }}
                        className="flex flex-col rounded-[18px] border overflow-hidden cursor-pointer min-w-0"
                        style={{ backgroundColor: c.card, borderColor: subtleBorder }}
                      >
                        <div className="aspect-square w-full bg-black/5 dark:bg-white/5 overflow-hidden">
                          {p.imageUrl ? (
                            <img
                              src={p.imageUrl}
                              alt={p.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <ShoppingBag className="w-7 h-7 opacity-30" style={{ color: c.text }} />
                            </div>
                          )}
                        </div>
                        <div className="p-3 flex-1 flex flex-col justify-between gap-2.5 min-w-0">
                          <div className="space-y-1 min-w-0">
                            <p className="text-[14px] font-medium leading-snug line-clamp-2" style={{ color: c.text }}>
                              {p.title}
                            </p>
                            <p className="text-[15px] font-semibold font-mono-num" style={{ color: c.primary }}>
                              {money(p.priceUsd)}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => quickAddOrBook(p, e)}
                            className="w-full h-9 rounded-full border text-[13px] font-medium flex items-center justify-center gap-1 cursor-pointer active:scale-[0.98] transition-transform"
                            style={{
                              borderColor: c.primary,
                              color: isService ? c.onPrimary : c.primary,
                              backgroundColor: isService ? c.primary : 'transparent',
                            }}
                          >
                            {isService ? 'Book Now' : 'Add'}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Full-screen Product / Service Detail Flow */}
          <ProductDetailSheet
            product={selectedProduct}
            open={Boolean(selectedProduct)}
            deliveryFeeUsd={deliveryFee}
            onClose={() => setSelectedProduct(null)}
            onOpenSellerShop={handleOpenSellerShop}
            onAddToCart={handleAddToCart}
            onOrderSuccess={() => {
              void loadProducts();
              navigate('/market?tab=orders');
            }}
            onBlockedSeller={(blockedId) => setProducts((prev) => prev.filter((p) => p.sellerUserId !== blockedId))}
          />

          {/* Full-screen Cart -> Checkout -> Order Confirmation */}
          <FullScreenSheet
            open={cartOpen}
            onClose={() => setCartOpen(false)}
            title={
              cartStage === 'done'
                ? 'Order Confirmed'
                : cartStage === 'checkout'
                  ? 'Checkout'
                  : 'Cart'
            }
            maxWidthClass="max-w-xl"
            noBounce
            stickyFooter={
              cartStage === 'cart' && cart.length > 0 ? (
                <PrimaryButton
                  fullWidth
                  className="rounded-full"
                  onClick={() => {
                    setCartError(null);
                    setCartStage('checkout');
                  }}
                >
                  Checkout · {money(cartTotal)}
                </PrimaryButton>
              ) : cartStage === 'checkout' ? (
                <PrimaryButton
                  fullWidth
                  loading={cartBusy}
                  loadingLabel="Processing..."
                  errorText={cartError}
                  className="rounded-full"
                  onClick={() => void handleCartPay()}
                >
                  Pay {money(cartTotal)}
                </PrimaryButton>
              ) : undefined
            }
          >
            {cartStage === 'done' && cartOrderResult ? (
              <div className="py-12 max-w-sm mx-auto text-center space-y-6">
                <div
                  className="w-16 h-16 mx-auto rounded-full flex items-center justify-center"
                  style={{ backgroundColor: `${c.primary}16`, color: c.primary }}
                >
                  <CheckCircle2 className="w-9 h-9" />
                </div>
                <div className="space-y-2">
                  <h2 className="text-[28px] font-semibold tracking-[-0.025em]" style={{ color: c.text }}>
                    Order placed
                  </h2>
                  <p className="text-[14.5px] font-mono-num" style={{ color: c.grey }}>
                    {cartOrderResult.orderIds.length === 1
                      ? `Order #${cartOrderResult.orderIds[0]}`
                      : `Orders #${cartOrderResult.orderIds.join(', #')}`}{' '}
                    · {money(cartOrderResult.totalUsd)}
                  </p>
                </div>
                <div className="space-y-2.5 pt-2">
                  <PrimaryButton
                    fullWidth
                    className="rounded-full"
                    onClick={() => {
                      setCartOpen(false);
                      navigate('/market?tab=orders');
                    }}
                  >
                    Track Order
                  </PrimaryButton>
                  <GhostButton
                    fullWidth
                    className="rounded-full"
                    onClick={() => {
                      setCartOpen(false);
                      setCartStage('cart');
                    }}
                  >
                    Continue Shopping
                  </GhostButton>
                </div>
              </div>
            ) : cartStage === 'checkout' ? (
              <div className="space-y-6">
                <div className="space-y-2.5">
                  <p className="text-[13px] font-medium" style={{ color: c.grey }}>
                    Pay with
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {PAYMENT_METHODS.map((m) => {
                      const active = cartPayMethod === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setCartPayMethod(m)}
                          className="h-12 px-4 rounded-xl border text-[14px] font-medium text-left cursor-pointer"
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

                <div className="space-y-2">
                  <label className="text-[13px] font-medium block" style={{ color: c.grey }}>
                    {cartHasPhysical ? 'Ship to' : 'Location or note (optional)'}
                  </label>
                  <Input
                    value={cartAddress}
                    onChange={(e) => {
                      setCartAddress(e.target.value);
                      if (cartError) setCartError(null);
                    }}
                    placeholder={cartHasPhysical ? 'Street, suburb, city' : 'Address or preferred time'}
                  />
                </div>

                <div className="pt-4 border-t space-y-2.5 text-[14.5px]" style={{ borderColor: subtleBorder }}>
                  {cartHasPhysical && (
                    <div className="flex items-center justify-between">
                      <span style={{ color: c.grey }}>Delivery</span>
                      <span className="font-mono-num" style={{ color: c.text }}>
                        {money(cartDelivery)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[18px] font-semibold">
                    <span style={{ color: c.text }}>Total</span>
                    <span className="font-mono-num" style={{ color: c.primary }}>
                      {money(cartTotal)}
                    </span>
                  </div>
                </div>
              </div>
            ) : cart.length === 0 ? (
              <div className="py-16">
                <EmptyState
                  icon={ShoppingCart}
                  title="Your cart is empty"
                  description="Add items from the marketplace."
                  action={
                    <GhostButton compact onClick={() => setCartOpen(false)}>
                      Continue Shopping
                    </GhostButton>
                  }
                />
              </div>
            ) : (
              <div className="space-y-6">
                {/* Items */}
                <div className="divide-y" style={{ borderColor: subtleBorder }}>
                  {cart.map((item, idx) => (
                    <div
                      key={`${item.product.id}-${idx}`}
                      className="py-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {item.product.imageUrl && (
                          <img
                            src={item.product.imageUrl}
                            alt={item.product.title}
                            referrerPolicy="no-referrer"
                            className="w-14 h-14 rounded-xl object-cover shrink-0 bg-black/5"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="text-[14.5px] font-medium truncate" style={{ color: c.text }}>
                            {item.product.title}
                          </p>
                          <p className="text-[13px] font-mono-num" style={{ color: c.grey }}>
                            {item.qty} × {money(item.product.priceUsd)}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${item.product.title}`}
                        onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                        className="w-9 h-9 rounded-full flex items-center justify-center text-red-600 cursor-pointer hover:bg-red-500/10 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Summary: ONLY Items, Subtotal, Delivery, Total */}
                <div className="pt-4 border-t space-y-2.5 text-[14.5px]" style={{ borderColor: subtleBorder }}>
                  <div className="flex items-center justify-between">
                    <span style={{ color: c.grey }}>Subtotal</span>
                    <span className="font-mono-num" style={{ color: c.text }}>
                      {money(cartSubtotal)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: c.grey }}>Delivery</span>
                    <span className="font-mono-num" style={{ color: c.text }}>
                      {money(cartDelivery)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t text-[17px] font-semibold" style={{ borderColor: subtleBorder }}>
                    <span style={{ color: c.text }}>Total</span>
                    <span className="font-mono-num" style={{ color: c.primary }}>
                      {money(cartTotal)}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </FullScreenSheet>
          <GuestGateSheet
            open={sellerGateOpen}
            actionLabel="open your shop and start selling"
            onClose={() => setSellerGateOpen(false)}
            onSuccess={() => setAppMode('selling')}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default BuyerHome;
