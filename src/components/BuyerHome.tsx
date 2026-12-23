import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { popUp, screenMotion, spring, stagger, tap } from '../lib/marketMotion.ts';
import {
  ArrowRight,
  BriefcaseBusiness,
  Search as SearchIcon,
  ShoppingBag,
  ShoppingCart,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { setAppMode } from '../lib/appMode.ts';
import { getJobs, type VusaniJob } from '../lib/jobs.ts';
import { getAiCreditsState } from '../lib/aiCredits.ts';
import { getMukandoGroups } from '../lib/ecosystem.ts';
import { getTapOrigin, MOTION, usePrefersReducedMotion } from '../lib/motion.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { AppIcon } from './AppIcon.tsx';
import { ModeSwitch } from './ModeSwitch.tsx';
import { ProductDetailSheet, type MarketplaceProduct } from './ProductDetailSheet.tsx';
import { ShopRailView, type ShopfrontStyle } from './ShopRailView.tsx';
import { BottomSheet, Card, EmptyState, GhostButton, SkeletonCard } from './DesignSystem.tsx';

const BUYER_CATEGORIES = ['All', 'Food', 'Fashion', 'Tech', 'Beauty', 'Home', 'Agri', 'Jobs'] as const;

const ROOM_SEARCH_INDEX = [
  { label: 'Jobs Board', hint: 'Find work & riders', path: '/jobs', keys: 'job jobs work rider delivery hire' },
  { label: 'Tutorials', hint: 'Learn business skills', path: '/tutorials', keys: 'tutorial learn course guide video' },
  { label: 'Mukando', hint: 'Group savings', path: '/ecosystem', keys: 'mukando save savings group' },
  { label: 'Wallet', hint: 'Balance & EcoCash', path: '/ecosystem?tab=wallet', keys: 'wallet money balance cash withdraw ecocash' },
  { label: 'Credits', hint: 'AI credits balance', path: '/ecosystem?tab=credits', keys: 'credit credits points xp' },
  { label: 'My Orders', hint: 'Track your deliveries', path: '/market?tab=orders', keys: 'order orders delivery track' },
  { label: 'Saved Reels', hint: 'Videos you bookmarked', path: '/reels?saved=1', keys: 'saved bookmark reel video' },
  { label: 'Invoice Maker', hint: 'Switch to Selling', path: '/studios?tool=finance&sub=invoices', keys: 'invoice pdf receipt bill', switchToSelling: true },
  { label: 'Price Calculator', hint: 'Switch to Selling', path: '/studios?tool=finance&sub=calculator', keys: 'calculator price margin zig', switchToSelling: true },
];

function money(val: number): string {
  return `$${Number(val || 0).toFixed(2)}`;
}

/** Compact floating 3D green AI Partner orb — the ONLY AI entry on the Buyer side. */
const FloatingAIBall: React.FC<{ onPress: () => void }> = ({ onPress }) => (
  <motion.button
    type="button"
    onClick={onPress}
    aria-label="Open AI Partner"
    whileTap={{ scale: 0.9 }}
    className="fixed right-4 md:right-8 z-30 w-14 h-14 rounded-full flex items-center justify-center cursor-pointer shadow-[0_8px_22px_rgba(10,61,44,0.38)]"
    style={{
      bottom: 'max(96px, calc(env(safe-area-inset-bottom, 16px) + 78px))',
      background: 'radial-gradient(circle at 32% 28%, #86EFAC 0%, #22C55E 32%, #16A34A 68%, #064E3B 100%)',
    }}
  >
    <span
      aria-hidden="true"
      className="absolute rounded-full"
      style={{
        top: '15%',
        left: '21%',
        width: '30%',
        height: '18%',
        background: 'rgba(255,255,255,0.6)',
        transform: 'rotate(-24deg)',
        filter: 'blur(0.6px)',
      }}
    />
    <span aria-hidden="true" className="flex items-center gap-2 mt-1">
      <span className="w-1.5 h-2 rounded-full bg-[#052E16]" />
      <span className="w-1.5 h-2 rounded-full bg-[#052E16]" />
    </span>
  </motion.button>
);

export const BuyerHome: React.FC = () => {
  const { profile, notify } = useAuth();
  const { theme: c, isDark } = useTheme();
  const navigate = useNavigate();
  const reduced = usePrefersReducedMotion();
  const cartRef = useRef<HTMLButtonElement | null>(null);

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
  const [category, setCategory] = useState<(typeof BUYER_CATEGORIES)[number]>('All');
  const [selectedProduct, setSelectedProduct] = useState<MarketplaceProduct | null>(null);
  const [origin, setOrigin] = useState('50% 70%');
  const [cart, setCart] = useState<
    Array<{ product: MarketplaceProduct; qty: number; selectedSize?: string; selectedColour?: string }>
  >([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartPulse, setCartPulse] = useState(0);
  const [viewingSeller, setViewingSeller] = useState<{
    id: number;
    name: string;
    city?: string;
    shopfrontStyle: ShopfrontStyle;
    listings: MarketplaceProduct[];
  } | null>(null);

  const jobs = useMemo<VusaniJob[]>(() => getJobs().slice(0, 2), []);
  const credits = useMemo(() => getAiCreditsState().balance, []);
  const mukandoGroups = useMemo(() => getMukandoGroups(), []);
  const primaryMukando = mukandoGroups[0];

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
        // ignore quota errors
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
      const matchCat = category === 'All' || category === 'Jobs' || (p.category || '').toLowerCase() === category.toLowerCase();
      const matchQ =
        !q ||
        p.title.toLowerCase().includes(q) ||
        (p.businessName || '').toLowerCase().includes(q) ||
        (p.city || p.location || '').toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [products, category, search]);

  const matchedRooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q.length < 2) return [];
    return ROOM_SEARCH_INDEX.filter(
      (r) => r.label.toLowerCase().includes(q) || r.keys.includes(q)
    ).slice(0, 3);
  }, [search]);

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

  const handleAddToCart = (item: {
    product: MarketplaceProduct;
    qty: number;
    selectedSize?: string;
    selectedColour?: string;
  }) => {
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
    notify('Added to cart', 'success');
  };

  const cartCount = cart.reduce((s, x) => s + x.qty, 0);
  const cartSubtotal = cart.reduce((s, x) => s + Number(x.product.priceUsd || 0) * x.qty, 0);
  const initial = (profile?.displayName || profile?.email || 'M').slice(0, 1).toUpperCase();
  const subtleBorder = isDark ? c.line : '#E4EAE5';

  return (
    <AnimatePresence mode="wait" initial={false}>
      {viewingSeller ? (
        <motion.div
          key={`seller-${viewingSeller.id}`}
          {...(reduced ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.1 } } : screenMotion)}
          className="max-w-4xl mx-auto px-1 pt-1 pb-8 space-y-4"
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
            onOpenCart={() => setCartOpen(true)}
            onOpenStudiosRemoveBg={() => {
              setAppMode('selling');
              navigate('/studios');
            }}
            onSelectProduct={(prod, orig) => {
              setOrigin(orig);
              setSelectedProduct(prod);
            }}
          />
          <ProductDetailSheet
            product={selectedProduct}
            open={Boolean(selectedProduct)}
            origin={origin}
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
          className="w-full max-w-4xl mx-auto px-0.5 sm:px-2 pt-1 pb-10 space-y-5 min-w-0"
        >
      {/* 1. Top row: [Buying | Selling] switch, Cart icon, Profile initial */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <AppIcon size={30} />
          <ModeSwitch mode="buying" onChange={setAppMode} compact />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <motion.button
            ref={cartRef}
            key={cartPulse}
            type="button"
            onClick={() => setCartOpen(true)}
            aria-label={`Cart (${cartCount})`}
            initial={cartPulse > 0 && !reduced ? { scale: 1.2 } : undefined}
            animate={{ scale: 1 }}
            transition={{ duration: 0.25, ease: MOTION.easing }}
            className="relative w-10 h-10 rounded-full flex items-center justify-center cursor-pointer border"
            style={{ backgroundColor: c.card, borderColor: subtleBorder, color: c.text }}
          >
            <ShoppingCart className="w-4 h-4" />
            {cartCount > 0 && (
              <motion.span
                key={cartCount}
                initial={reduced ? false : { scale: 0.4 }}
                animate={{ scale: 1 }}
                transition={spring}
                className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center"
                style={{ backgroundColor: c.primary, color: c.onPrimary }}
              >
                {cartCount}
              </motion.span>
            )}
          </motion.button>
          <motion.button
            type="button"
            whileTap={reduced ? undefined : tap.whileTap}
            transition={spring}
            onClick={() => navigate('/me')}
            aria-label="Open Me page"
            className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-[14px] cursor-pointer border shrink-0"
            style={{ backgroundColor: c.card, borderColor: subtleBorder, color: c.text }}
          >
            {initial}
          </motion.button>
        </div>
      </div>

      {/* 2. Search bar: tomatoes, shoes, jobs... */}
      <div className="space-y-2">
        <div
          className="flex items-center gap-2 rounded-full pl-4 pr-1.5 h-[50px] border"
          style={{ backgroundColor: c.card, borderColor: subtleBorder }}
        >
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tomatoes, shoes, jobs..."
            aria-label="Search marketplace and rooms"
            className="flex-1 min-w-0 bg-transparent text-[15px] outline-none placeholder:opacity-60"
            style={{ color: c.text }}
          />
          <span
            aria-hidden="true"
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            style={{ backgroundColor: c.primary, color: c.onPrimary }}
          >
            <SearchIcon className="w-4 h-4" />
          </span>
        </div>

        {/* Hidden room shortcut results when searching */}
        {matchedRooms.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {matchedRooms.map((room) => (
              <button
                key={room.label}
                type="button"
                onClick={() => {
                  if (room.switchToSelling) setAppMode('selling');
                  navigate(room.path);
                }}
                className="px-3.5 h-9 rounded-full border text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                style={{ backgroundColor: c.card, borderColor: c.primary, color: c.primary }}
              >
                <span>{room.label}</span>
                <span className="opacity-70">· {room.hint}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 3. Category chips including Jobs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
        {BUYER_CATEGORIES.map((cat) => {
          const isJobs = cat === 'Jobs';
          const active = !isJobs && category === cat;
          return (
            <motion.button
              key={cat}
              type="button"
              whileTap={reduced ? undefined : { scale: 0.94 }}
              transition={spring}
              onClick={() => {
                triggerHaptic('light');
                if (isJobs) {
                  navigate('/jobs');
                  return;
                }
                setCategory(cat);
              }}
              aria-pressed={active}
              className="relative min-h-[38px] px-4 rounded-full border text-[13px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              style={
                active
                  ? { backgroundColor: 'transparent', color: c.onPrimary, borderColor: 'transparent' }
                  : { backgroundColor: c.card, color: c.text, borderColor: subtleBorder }
              }
            >
              {active && (
                <motion.span
                  layoutId="buyerHomeCatPill"
                  transition={reduced ? { duration: 0.1 } : spring}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full"
                  style={{ backgroundColor: c.primary }}
                />
              )}
              <span className="relative z-10">{cat}</span>
            </motion.button>
          );
        })}
      </div>

      {/* 4. Products FIRST */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-display text-[22px] font-bold tracking-tight" style={{ color: c.text }}>
            {category === 'All' ? 'Marketplace' : category}
          </h1>
          <button
            type="button"
            onClick={() => navigate('/market?tab=orders')}
            className="text-[13px] font-semibold cursor-pointer hover:underline"
            style={{ color: c.primary }}
          >
            My Orders
          </button>
        </div>

        {loading && products.length === 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <SkeletonCard variant="product" count={4} />
          </div>
        ) : filteredProducts.length === 0 ? (
          <EmptyState
            icon={ShoppingBag}
            title="No products found"
            description="Try another search or category."
            action={
              (search || category !== 'All') ? (
                <GhostButton
                  compact
                  onClick={() => {
                    setSearch('');
                    setCategory('All');
                  }}
                >
                  Clear filters
                </GhostButton>
              ) : undefined
            }
          />
        ) : (
          <motion.div
            key={`buyer-grid-${category}-${search ? 'q' : 'all'}`}
            variants={reduced ? undefined : stagger}
            initial={reduced ? false : 'initial'}
            animate="animate"
            className="grid grid-cols-2 sm:grid-cols-3 gap-3"
          >
            {filteredProducts.map((p) => (
              <motion.button
                key={p.id}
                type="button"
                variants={reduced ? undefined : popUp}
                layout={!reduced}
                whileTap={reduced ? undefined : { scale: 0.94 }}
                transition={spring}
                onClick={(e) => {
                  setOrigin(getTapOrigin(e.currentTarget));
                  setSelectedProduct(p);
                }}
                className="text-left flex flex-col cursor-pointer min-w-0"
              >
                <Card padded={false} className="overflow-hidden flex flex-col w-full h-full">
                  <div className="w-full aspect-[4/3] bg-black/5 flex items-center justify-center overflow-hidden">
                    {p.imageUrl ? (
                      <img
                        src={p.imageUrl}
                        alt={p.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ShoppingBag className="w-7 h-7" style={{ color: c.grey }} />
                    )}
                  </div>
                  <div className="p-3 space-y-1 flex-1 flex flex-col justify-between min-w-0">
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold truncate" style={{ color: c.text }}>
                        {p.title}
                      </p>
                      <p className="text-[12px] truncate" style={{ color: c.grey }}>
                        {p.city || p.businessName || 'Zimbabwe'}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[15px] font-bold tabular-nums" style={{ color: c.primary }}>
                        {money(p.priceUsd)}
                      </span>
                      <span className="text-[12px] tabular-nums" style={{ color: c.grey }}>
                        {p.stock > 0 ? `${p.stock} left` : 'Out'}
                      </span>
                    </div>
                  </div>
                </Card>
              </motion.button>
            ))}
          </motion.div>
        )}
      </section>

      {/* 5. Compact Credits | Mukando summary + Jobs card promoted AFTER product picks */}
      <Card className="space-y-3">
        <button
          type="button"
          onClick={() => navigate('/ecosystem')}
          className="w-full flex flex-wrap items-center gap-x-2 gap-y-1 text-left text-[13px] cursor-pointer"
          style={{ color: c.grey }}
        >
          <span className="font-semibold tabular-nums" style={{ color: c.text }}>
            Credits {credits}
          </span>
          <span aria-hidden="true">|</span>
          <span>
            {primaryMukando
              ? `Mukando US$${primaryMukando.contributionUsd}/${primaryMukando.cycle === 'weekly' ? 'wk' : 'mo'} · ${primaryMukando.name}`
              : 'Mukando · Start or join group savings'}
          </span>
        </button>

        <div className="pt-2.5 border-t space-y-2.5" style={{ borderColor: subtleBorder }}>
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-semibold flex items-center gap-2" style={{ color: c.text }}>
              <BriefcaseBusiness className="w-4 h-4 shrink-0" style={{ color: c.primary }} />
              Jobs
            </h2>
          </div>

          {jobs.length === 0 ? (
            <p className="text-[13px]" style={{ color: c.grey }}>
              Browse verified local work and rider openings.
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: subtleBorder }}>
              {jobs.map((job) => (
                <button
                  key={job.id}
                  type="button"
                  onClick={() => navigate('/jobs')}
                  className="w-full py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold truncate" style={{ color: c.text }}>
                      {job.title}
                    </p>
                    <p className="text-[12px] truncate" style={{ color: c.grey }}>
                      {job.city} · {job.companyName}
                    </p>
                  </div>
                  <ArrowRight className="w-4 h-4 shrink-0" style={{ color: c.grey }} />
                </button>
              ))}
            </div>
          )}

          <GhostButton fullWidth compact onClick={() => navigate('/jobs')}>
            See all jobs
          </GhostButton>
        </div>
      </Card>

      {/* Buyer AI Partner = floating ball ONLY */}
      <FloatingAIBall
        onPress={() => {
          triggerHaptic('light');
          navigate('/ai');
        }}
      />

      {/* Product Detail Sheet */}
      <ProductDetailSheet
        product={selectedProduct}
        open={Boolean(selectedProduct)}
        origin={origin}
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

      {/* Cart Sheet */}
      <BottomSheet open={cartOpen} onClose={() => setCartOpen(false)} title={`Cart (${cartCount})`} layer="sheet">
        {cart.length === 0 ? (
          <EmptyState
            icon={ShoppingCart}
            title="Your cart is empty"
            description="Tap any product to add it to your cart."
          />
        ) : (
          <div className="space-y-3">
            {cart.map((item, idx) => (
              <div
                key={`${item.product.id}-${idx}`}
                className="p-3 rounded-[14px] border flex items-center justify-between gap-2"
                style={{ borderColor: subtleBorder }}
              >
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold truncate">{item.product.title}</p>
                  <p className="text-[12px]" style={{ color: c.grey }}>
                    {item.qty} × {money(item.product.priceUsd)}
                    {item.selectedSize ? ` · ${item.selectedSize}` : ''}
                    {item.selectedColour ? ` · ${item.selectedColour}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <GhostButton
                    compact
                    onClick={() => {
                      setCartOpen(false);
                      setSelectedProduct(item.product);
                    }}
                  >
                    Buy
                  </GhostButton>
                  <button
                    type="button"
                    onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-[12px] text-red-600 font-semibold cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
            <div className="pt-2 border-t flex justify-between font-bold text-[15px]" style={{ borderColor: subtleBorder }}>
              <span>Subtotal</span>
              <span className="tabular-nums" style={{ color: c.primary }}>
                {money(cartSubtotal)}
              </span>
            </div>
          </div>
        )}
      </BottomSheet>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default BuyerHome;
