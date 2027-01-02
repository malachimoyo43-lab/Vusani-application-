import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Compass,
  Grid2x2,
  Home,
  Laptop,
  Leaf,
  Package,
  Plus,
  Search as SearchIcon,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Tag,
  Utensils,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { useAppMode } from '../lib/appMode.ts';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { getTapOrigin, usePrefersReducedMotion } from '../lib/motion.ts';
import { popUp, screenMotion, spring, stagger } from '../lib/marketMotion.ts';
import {
  BottomSheet,
  Card,
  EmptyState,
  ErrorState,
  GhostButton,
  Input,
  PrimaryButton,
  ScreenHeader,
  SkeletonCard,
  ToolPanel,
} from './DesignSystem.tsx';
import {
  CategoryHeader,
  CategorySheet,
  type CategoryNavItem,
} from './CategoryNav.tsx';
import { ProductDetailSheet, type MarketplaceProduct } from './ProductDetailSheet.tsx';
import { AddProductSheet } from './AddProductSheet.tsx';
import { ShopRailView, type ShopfrontStyle } from './ShopRailView.tsx';
import { MyShopSellerView } from './MyShopSellerView.tsx';
import { OrderEscrowSheet } from './OrderEscrowSheet.tsx';
import { AdminOperationsConsole } from './AdminOperationsConsole.tsx';

export type MarketplaceSubTab = 'listings' | 'orders' | 'payments' | string;

type ProductRow = MarketplaceProduct;

interface OrderRow {
  id: number;
  buyerUserId: number;
  sellerUserId: number | null;
  listingId: number;
  listingTitle: string;
  productImageUrl: string;
  productCity: string;
  sellerBusiness: string;
  quantity: number;
  amountUsd: number;
  deliveryFeeUsd: number;
  sellerDeliveryBonusUsd: number;
  vusaniDeliveryKeepUsd: number;
  totalUsd: number;
  deliveryAddress: string;
  status: string;
  isSellerOrder: boolean;
  createdAt: string;
}

interface SellerStats {
  todaySalesUsd: number;
  todayDeliveryBonusUsd: number;
  totalProductEarningsUsd: number;
  totalDeliveryBonusUsd: number;
  totalSellerEarningsUsd: number;
  pendingPrepareCount: number;
}

const CATEGORIES = ['All', 'Food', 'Fashion', 'Tech', 'Beauty', 'Home', 'Agri', 'Other'] as const;

const CATEGORY_CHIPS: Array<CategoryNavItem<(typeof CATEGORIES)[number]>> = [
  { id: 'All', label: 'All', icon: Grid2x2 },
  { id: 'Food', label: 'Food', icon: Utensils },
  { id: 'Fashion', label: 'Fashion', icon: Shirt },
  { id: 'Tech', label: 'Tech', icon: Laptop },
  { id: 'Beauty', label: 'Beauty', icon: Sparkles },
  { id: 'Home', label: 'Home', icon: Home },
  { id: 'Agri', label: 'Agri', icon: Leaf },
  { id: 'Other', label: 'Other', icon: Tag },
];

const STATUS_LABELS: Record<string, string> = {
  awaiting_payment: 'Awaiting payment',
  new: 'Paid',
  paid: 'Paid',
  preparing: 'Preparing',
  packed: 'Ready for pickup',
  ready_for_pickup: 'Ready for pickup',
  picked_up: 'Picked up',
  on_the_way: 'On the way',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  expired: 'Expired',
  refund_flagged: 'Refund review',
  refunded: 'Refunded',
};

const ORDER_STEPS = ['paid', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way', 'delivered'];

export function isSellerAccountRole(role?: string): boolean {
  return role === 'seller' || role === 'business_owner' || role === 'service_provider';
}

function money(val: number): string {
  return `$${Number(val || 0).toFixed(2)}`;
}

export const MarketplaceHubView: React.FC<{ initialTab?: MarketplaceSubTab }> = ({ initialTab }) => {
  const { profile, notify } = useAuth();
  const { theme: c, isDark } = useTheme();
  const [appMode] = useAppMode();

  // Strictly determined by the active Buying | Selling switch (one account, two sides)
  const isAdmin = profile?.role === 'admin' && appMode !== 'buying';
  const isSeller = appMode === 'selling';

  const queryTab = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null;
  const [buyerTab, setBuyerTab] = useState<'browse' | 'orders'>(() =>
    initialTab === 'orders' || queryTab === 'orders' ? 'orders' : 'browse'
  );
  const [sellerTab, setSellerTab] = useState<'dashboard' | 'products' | 'orders' | 'earnings'>(() =>
    initialTab === 'orders' || queryTab === 'orders' ? 'orders' : initialTab === 'payments' ? 'earnings' : 'dashboard'
  );
  const [navSheetOpen, setNavSheetOpen] = useState(false);

  // Real DB data only — no fake arrays
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [myProducts, setMyProducts] = useState<ProductRow[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [deliveryFee, setDeliveryFee] = useState<number>(2);
  const [sellerStats, setSellerStats] = useState<SellerStats>({
    todaySalesUsd: 0,
    todayDeliveryBonusUsd: 0,
    totalProductEarningsUsd: 0,
    totalDeliveryBonusUsd: 0,
    totalSellerEarningsUsd: 0,
    pendingPrepareCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [slowNotice, setSlowNotice] = useState(false);

  // Buyer browse filters
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');

  // Product detail sheet (Buyers only)
  const [selectedProduct, setSelectedProduct] = useState<ProductRow | null>(null);
  const [checkoutOrigin, setCheckoutOrigin] = useState<string>('50% 80%');

  // Cart & Seller Shopfront view (Buyers only)
  const navigate = useNavigate();
  const reduced = usePrefersReducedMotion();
  const headerCartRef = useRef<HTMLButtonElement | null>(null);
  const shopCartRef = useRef<HTMLButtonElement | null>(null);
  const [cartPulse, setCartPulse] = useState(0);
  const [flyingItem, setFlyingItem] = useState<{
    id: number;
    imageUrl: string;
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
  } | null>(null);
  const [cart, setCart] = useState<
    Array<{ product: ProductRow; qty: number; selectedSize?: string; selectedColour?: string }>
  >([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartToastVisible, setCartToastVisible] = useState(false);
  const [viewingSeller, setViewingSeller] = useState<{
    id: number;
    name: string;
    city?: string;
    shopfrontStyle: ShopfrontStyle;
    listings: ProductRow[];
  } | null>(null);

  // Seller add/edit product sheet (Sellers only)
  const [addOpen, setAddOpen] = useState(false);
  const [addOrigin, setAddOrigin] = useState<string>('50% 80%');
  const [editingProduct, setEditingProduct] = useState<ProductRow | null>(null);

  // Selected order for escrow, Paynow Express, 6-digit handover codes & dispute sheet
  const [escrowSheetOrder, setEscrowSheetOrder] = useState<{ order: OrderRow; role: 'buyer' | 'seller' } | null>(null);
  const [buyerRefunds, setBuyerRefunds] = useState<Array<{
    id: number;
    reference: string;
    order_id: number;
    amount_usd: number;
    status: string;
    reason?: string;
    method?: string;
  }>>([]);
  const [sellerPayouts, setSellerPayouts] = useState<Array<{
    id: number;
    reference: string;
    order_id: number;
    amount_usd: number;
    status: string;
    method?: string;
    destination_phone_masked?: string;
  }>>([]);

  const subtleBorder = 'var(--border)';

  const loadMarketplace = useCallback(async () => {
    setLoadError(null);
    setSlowNotice(false);
    const slowTimer = window.setTimeout(() => setSlowNotice(true), 8000);
    try {
      const [res, catalogRes, myShopRes] = await Promise.all([
        apiFetch<{
          listings?: ProductRow[];
          myListings?: ProductRow[];
          orders?: OrderRow[];
          sellerStats?: SellerStats;
          deliveryFeeUsd?: number;
        }>('/api/marketplace'),
        apiFetch<{ listings?: ProductRow[] }>('/api/shop/catalog/all').catch(() => ({ listings: undefined })),
        isSeller
          ? apiFetch<{ listings?: ProductRow[] }>('/api/shop/my/listings').catch(() => ({ listings: undefined }))
          : Promise.resolve({ listings: undefined }),
      ]);
      const nextListings = Array.isArray(catalogRes?.listings)
        ? catalogRes!.listings!
        : Array.isArray(res?.listings)
          ? res.listings
          : [];
      setProducts(nextListings);
      setMyProducts(
        Array.isArray(myShopRes?.listings)
          ? myShopRes!.listings!
          : Array.isArray(res?.myListings)
            ? res.myListings
            : []
      );
      setOrders(Array.isArray(res?.orders) ? res.orders : []);
      if (res?.sellerStats) setSellerStats(res.sellerStats);
      if (typeof res?.deliveryFeeUsd === 'number') setDeliveryFee(res.deliveryFeeUsd);
      void apiFetch<{ refunds?: any[] }>('/api/buyer/refunds')
        .then((r) => setBuyerRefunds(Array.isArray(r?.refunds) ? r.refunds : []))
        .catch(() => setBuyerRefunds([]));
      if (isSeller) {
        void apiFetch<{ payouts?: any[] }>('/api/seller/payouts')
          .then((p) => setSellerPayouts(Array.isArray(p?.payouts) ? p.payouts : []))
          .catch(() => setSellerPayouts([]));
      }
      try {
        window.localStorage.setItem('vusani_cache_marketplace', JSON.stringify(nextListings.slice(0, 40)));
      } catch {
        // ignore quota errors
      }
    } catch (err: any) {
      if (!isBackendUnavailableError(err)) {
        setLoadError(err?.message || 'Could not load marketplace right now.');
      } else {
        try {
          const cached = window.localStorage.getItem('vusani_cache_marketplace');
          if (cached) setProducts(JSON.parse(cached));
        } catch {
          // ignore
        }
      }
    } finally {
      window.clearTimeout(slowTimer);
      setSlowNotice(false);
      setLoading(false);
    }
  }, [isSeller]);

  // Auto-sync queued offline orders when connectivity returns
  useEffect(() => {
    const syncOfflineOrders = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const key = 'vusani_offline_order_queue';
      let queue: any[] = [];
      try {
        const raw = window.localStorage.getItem(key);
        queue = raw ? JSON.parse(raw) : [];
      } catch {
        return;
      }
      if (!Array.isArray(queue) || queue.length === 0) return;
      const remaining: any[] = [];
      let synced = 0;
      for (const ord of queue) {
        try {
          await apiFetch('/api/marketplace/orders/atomic', {
            method: 'POST',
            headers: { 'X-Idempotency-Key': ord.idempotencyKey },
            body: JSON.stringify({
              listingId: ord.listingId,
              quantity: ord.quantity,
              deliveryAddress: ord.deliveryAddress,
              selectedSize: ord.selectedSize,
              selectedColour: ord.selectedColour,
              idempotencyKey: ord.idempotencyKey,
            }),
          });
          synced += 1;
        } catch (err: any) {
          const msg = String(err?.message || '');
          if (/sold out|unavailable|not found|paused|invalid/i.test(msg)) {
            notify(`Queued order for ${ord.productTitle || 'item'} could not complete: ${msg}`, 'error');
          } else {
            remaining.push(ord);
          }
        }
      }
      try {
        window.localStorage.setItem(key, JSON.stringify(remaining));
      } catch {
        // ignore
      }
      if (synced > 0) {
        notify(`${synced} offline ${synced === 1 ? 'order' : 'orders'} synced!`, 'success');
        void loadMarketplace();
      }
    };

    void syncOfflineOrders();
    window.addEventListener('online', syncOfflineOrders);
    return () => window.removeEventListener('online', syncOfflineOrders);
  }, [loadMarketplace, notify]);

  useEffect(() => {
    try {
      const cached = window.localStorage.getItem('vusani_cache_marketplace');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) setProducts(parsed);
      }
    } catch {
      // ignore
    }
    void loadMarketplace();
  }, [loadMarketplace]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchCat = category === 'All' || (p.category || '').toLowerCase() === category.toLowerCase();
      const matchQ =
        !q ||
        p.title.toLowerCase().includes(q) ||
        (p.businessName || '').toLowerCase().includes(q) ||
        (p.city || p.location || '').toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [products, category, search]);

  const buyerOrders = useMemo(
    () => orders.filter((o) => o.buyerUserId === profile?.id),
    [orders, profile?.id]
  );

  const sellerOrders = useMemo(
    () => orders.filter((o) => o.isSellerOrder),
    [orders]
  );

  const buyerChips: Array<CategoryNavItem<'browse' | 'orders'>> = [
    { id: 'browse', label: 'Explore', icon: Compass },
    { id: 'orders', label: `My Orders (${buyerOrders.length})`, icon: Package },
  ];

  const sellerChips: Array<CategoryNavItem<'dashboard' | 'products' | 'orders' | 'earnings'>> = [
    { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
    { id: 'products', label: `My Products (${myProducts.length})`, icon: ShoppingBag },
    { id: 'orders', label: `Orders (${sellerOrders.length})`, icon: ClipboardList },
    { id: 'earnings', label: 'Earnings', icon: Wallet },
  ];

  const handleOpenSellerShop = async (sellerId: number, sellerName: string) => {
    setSelectedProduct(null);
    const cacheKey = `vusani_cache_shop_${sellerId}`;
    try {
      const res = await apiFetch<{
        seller?: { id: number; name: string; city?: string; shopfrontStyle?: ShopfrontStyle };
        listings?: ProductRow[];
      }>(`/api/shop/${sellerId}`);
      const shopData = {
        id: sellerId,
        name: res?.seller?.name || sellerName,
        city: res?.seller?.city,
        shopfrontStyle: (res?.seller?.shopfrontStyle || 'grid') as ShopfrontStyle,
        listings: Array.isArray(res?.listings)
          ? res.listings
          : products.filter((p) => p.sellerUserId === sellerId),
      };
      setViewingSeller(shopData);
      try {
        window.localStorage.setItem(cacheKey, JSON.stringify(shopData));
      } catch {
        // ignore quota errors
      }
    } catch {
      try {
        const cached = window.localStorage.getItem(cacheKey);
        if (cached) {
          setViewingSeller(JSON.parse(cached));
          notify('Showing cached shop offline.', 'info');
          return;
        }
      } catch {
        // ignore
      }
      setViewingSeller({
        id: sellerId,
        name: sellerName,
        shopfrontStyle: 'grid',
        listings: products.filter((p) => p.sellerUserId === sellerId),
      });
    }
  };

  const handleAddToCart = (item: {
    product: ProductRow;
    qty: number;
    selectedSize?: string;
    selectedColour?: string;
    originEl?: HTMLElement | null;
  }) => {
    // Clamp strictly against matching variant stock when variants exist
    const vars = Array.isArray(item.product.variants) ? item.product.variants : [];
    const matchedVar =
      vars.length > 0
        ? vars.find(
            (v) =>
              (!item.selectedSize || v.size === item.selectedSize) &&
              (!item.selectedColour || v.colour === item.selectedColour)
          )
        : undefined;
    const maxStock = Math.max(0, matchedVar ? Number(matchedVar.stock || 0) : Number(item.product.stock || 0));
    if (maxStock <= 0) {
      notify('Selected option is out of stock.', 'error');
      return;
    }

    // Launch shrink-into-cart fly animation
    if (!reduced && item.originEl) {
      const targetEl = viewingSeller ? shopCartRef.current || headerCartRef.current : headerCartRef.current;
      if (targetEl) {
        const src = item.originEl.getBoundingClientRect();
        const dst = targetEl.getBoundingClientRect();
        const flyId = Date.now();
        setFlyingItem({
          id: flyId,
          imageUrl: item.product.imageUrl || '',
          fromX: src.left + src.width / 2,
          fromY: src.top + src.height / 2,
          toX: dst.left + dst.width / 2,
          toY: dst.top + dst.height / 2,
        });
        window.setTimeout(() => {
          setFlyingItem((cur) => (cur?.id === flyId ? null : cur));
          setCartPulse((n) => n + 1);
        }, 360);
      } else {
        setCartPulse((n) => n + 1);
      }
    } else {
      setCartPulse((n) => n + 1);
    }

    setCart((prev) => {
      const key = `${item.product.id}_${item.selectedSize || ''}_${item.selectedColour || ''}`;
      const existingIdx = prev.findIndex(
        (c) => `${c.product.id}_${c.selectedSize || ''}_${c.selectedColour || ''}` === key
      );
      if (existingIdx >= 0) {
        return prev.map((c, i) =>
          i === existingIdx ? { ...c, qty: Math.min(maxStock, c.qty + item.qty) } : c
        );
      }
      return [
        ...prev,
        {
          product: item.product,
          qty: Math.min(maxStock, item.qty),
          selectedSize: item.selectedSize,
          selectedColour: item.selectedColour,
        },
      ];
    });
    triggerHaptic('success');
    setCartToastVisible(true);
    window.setTimeout(() => setCartToastVisible(false), 3600);
  };

  const handleReadyForPickup = async (orderId: number) => {
    try {
      await apiFetch(`/api/marketplace/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'ready_for_pickup' }),
      });
      triggerHaptic('success');
      notify('Marked Ready for Vusani pickup.', 'success');
      await loadMarketplace();
    } catch (err: any) {
      notify(err?.message || 'Could not update order.', 'error');
    }
  };

  const cartCount = cart.reduce((s, item) => s + item.qty, 0);
  const cartSubtotal = cart.reduce((s, item) => s + item.product.priceUsd * item.qty, 0);

  const headerTitle = isAdmin
    ? 'Marketplace Dispatch'
    : isSeller
      ? sellerChips.find((i) => i.id === sellerTab)?.label || 'Seller Dashboard'
      : buyerTab === 'orders'
        ? `My Orders (${buyerOrders.length})`
        : category !== 'All'
          ? category
          : 'Marketplace';

  return (
    <div className="space-y-4 min-w-0">
      {isAdmin ? (
        <ScreenHeader
          title={headerTitle}
          subtitle="Order status and delivery dispatch management."
          subdivision="market"
          action={
            <span className="text-[13px] font-semibold" style={{ color: c.primary }}>
              Admin
            </span>
          }
        />
      ) : (
        <CategoryHeader
          subdivision="market"
          title={headerTitle}
          onOpenSwitcher={() => setNavSheetOpen(true)}
          switcherAriaLabel="Switch marketplace view"
          action={
            <div className="flex items-center gap-2">
              {!isSeller && (
                <motion.button
                  ref={headerCartRef}
                  key={cartPulse}
                  type="button"
                  onClick={() => setCartOpen(true)}
                  aria-label={`Open cart (${cartCount} items)`}
                  initial={cartPulse > 0 && !reduced ? { scale: 1.24 } : undefined}
                  animate={{ scale: 1 }}
                  whileTap={reduced ? undefined : { scale: 0.94 }}
                  transition={spring}
                  className="relative w-9 h-9 rounded-full flex items-center justify-center cursor-pointer"
                  style={{
                    backgroundColor: 'var(--vusani-stone)',
                    color: c.text,
                  }}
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
              )}
            </div>
          }
        />
      )}

      {!isAdmin && !isSeller && (
        <CategorySheet
          open={navSheetOpen}
          onClose={() => setNavSheetOpen(false)}
          title="Marketplace"
          items={buyerChips}
          activeId={buyerTab}
          onSelect={(id) => {
            setBuyerTab(id);
            if (id !== 'browse') setViewingSeller(null);
          }}
          footer={
            <div className="space-y-1">
              <p className="text-[12px] font-semibold uppercase tracking-[0.06em] pb-1" style={{ color: c.grey }}>
                Categories
              </p>
              {CATEGORY_CHIPS.map((catItem) => {
                const CatIcon = catItem.icon;
                const active = category === catItem.id;
                return (
                  <button
                    key={catItem.id}
                    type="button"
                    onClick={() => {
                      setCategory(catItem.id);
                      setBuyerTab('browse');
                      setViewingSeller(null);
                      setNavSheetOpen(false);
                    }}
                    className="w-full min-h-[44px] py-2 flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <CatIcon
                        className="w-4 h-4 shrink-0"
                        strokeWidth={active ? 2.2 : 1.7}
                      />
                      <span
                        className="text-[15px] truncate"
                        style={{
                          color: active ? c.primary : c.text,
                          fontWeight: active ? 600 : 400,
                        }}
                      >
                        {catItem.label}
                      </span>
                    </span>
                    {active && (
                      <span className="text-[12px] font-semibold" style={{ color: c.primary }}>
                        Selected
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          }
        />
      )}

      {!isAdmin && isSeller && (
        <CategorySheet
          open={navSheetOpen}
          onClose={() => setNavSheetOpen(false)}
          title="Seller Dashboard"
          items={sellerChips}
          activeId={sellerTab}
          onSelect={(id) => setSellerTab(id)}
        />
      )}

      {/* =========================== BUYER VIEW (Buyers only) =========================== */}
      {!isSeller && !isAdmin && (
        <div className="space-y-4">

          <AnimatePresence mode="wait" initial={false}>
          {buyerTab === 'browse' && viewingSeller ? (
            <motion.div
              key={`mkt-shop-${viewingSeller.id}`}
              {...(reduced ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.1 } } : screenMotion)}
            >
              <ShopRailView
                sellerName={viewingSeller.name}
                sellerCity={viewingSeller.city}
                products={viewingSeller.listings}
                shopfrontStyle={viewingSeller.shopfrontStyle}
                cartCount={cartCount}
                cartPulse={cartPulse}
                cartButtonRef={shopCartRef}
                selectedProductId={selectedProduct?.id ?? null}
                onBack={() => setViewingSeller(null)}
                onOpenCart={() => setCartOpen(true)}
                onOpenStudiosRemoveBg={() => navigate('/studios')}
                onSelectProduct={(prod, orig) => {
                  setCheckoutOrigin(orig);
                  setSelectedProduct(prod);
                }}
              />
            </motion.div>
          ) : buyerTab === 'browse' ? (
            <motion.div
              key="mkt-buyer-browse"
              {...(reduced ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.1 } } : screenMotion)}
              className="space-y-3"
            >
              <div className="relative">
                <SearchIcon
                  className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: c.grey }}
                />
                <Input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search products, sellers, city..."
                  className="pl-10 border-transparent"
                  style={{
                    backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#ECEAE3',
                    borderColor: 'transparent',
                  }}
                />
              </div>

              {loading && products.length === 0 ? (
                <div className="space-y-3">
                  {slowNotice && (
                    <p className="text-[12px] text-center" style={{ color: c.grey }}>
                      Connection is slow — still loading products...
                    </p>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <SkeletonCard variant="product" count={4} />
                  </div>
                </div>
              ) : loadError && products.length === 0 ? (
                <ErrorState
                  title="Could not load products"
                  message={loadError}
                  code="MKT-LOAD"
                  onRetry={() => {
                    setLoading(true);
                    void loadMarketplace();
                  }}
                />
              ) : filteredProducts.length === 0 ? (
                <EmptyState
                  icon={ShoppingBag}
                  title="No products found"
                  description="Products published by sellers will appear here automatically."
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
                  key={`mkt-grid-${category}-${search ? 'q' : 'all'}`}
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
                        setCheckoutOrigin(getTapOrigin(e.currentTarget));
                        setSelectedProduct(p);
                      }}
                      className="text-left flex flex-col cursor-pointer min-w-0"
                    >
                      <Card padded={false} className="overflow-hidden flex flex-col w-full h-full">
                        <div className="w-full aspect-[4/3] bg-black/5 flex items-center justify-center overflow-hidden relative">
                          {p.imageUrl ? (
                            <img src={p.imageUrl} alt={p.title} loading="lazy" className="w-full h-full object-cover" />
                          ) : (
                            <ShoppingBag className="w-7 h-7" style={{ color: c.grey }} />
                          )}
                          {p.isBundle && Number(p.bundleDiscountPct || 0) > 0 && (
                            <span
                              className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-bold"
                              style={{ backgroundColor: c.primary, color: c.onPrimary }}
                            >
                              Save {p.bundleDiscountPct}%
                            </span>
                          )}
                        </div>
                        <div className="p-3 space-y-1 flex-1 flex flex-col justify-between min-w-0">
                          <div className="min-w-0">
                            <p className="text-[14px] font-semibold truncate" style={{ color: c.text }}>
                              {p.title}
                            </p>
                            <p className="text-[12px] truncate" style={{ color: c.grey }}>
                              {p.businessName} · {p.city || p.location}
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
            </motion.div>
          ) : (
            <motion.div
              key="mkt-buyer-orders"
              {...(reduced ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.1 } } : screenMotion)}
              className="space-y-3"
            >
              {buyerOrders.length === 0 ? (
                <EmptyState
                  icon={Package}
                  title="No orders yet"
                  description="Orders you place will show delivery status updates here."
                  action={
                    <GhostButton compact onClick={() => setBuyerTab('browse')}>
                      Explore Marketplace
                    </GhostButton>
                  }
                />
              ) : (
                <div className="space-y-6">
                {buyerOrders.map((o) => {
                  const stepIdx = Math.max(
                    0,
                    ORDER_STEPS.indexOf(o.status === 'packed' ? 'ready_for_pickup' : o.status)
                  );
                  return (
                    <div key={o.id} className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[17px] font-medium truncate" style={{ color: c.text }}>
                            #{o.id} · {o.listingTitle} × {o.quantity}
                          </p>
                          <p className="text-[14px]" style={{ color: c.grey }}>
                            Product {money(o.amountUsd)} + Delivery {money(o.deliveryFeeUsd)} ={' '}
                            <strong style={{ color: c.text }}>{money(o.totalUsd)}</strong>
                          </p>
                          {o.deliveryAddress && (
                            <p className="text-[13px] mt-0.5 truncate" style={{ color: c.grey }}>
                              Delivery to: {o.deliveryAddress}
                            </p>
                          )}
                        </div>
                        <span
                          className="text-[14px] font-semibold shrink-0"
                          style={{ color: c.primary }}
                        >
                          {STATUS_LABELS[o.status] || o.status}
                        </span>
                      </div>

                      <div className="grid grid-cols-5 gap-1.5">
                        {['Paid', 'Preparing', 'Picked up', 'On the way', 'Delivered'].map((label, idx) => {
                          const filled =
                            idx === 0
                              ? stepIdx >= 0
                              : idx === 1
                                ? stepIdx >= 1
                                : idx === 2
                                  ? stepIdx >= 3
                                  : idx === 3
                                    ? stepIdx >= 4
                                    : stepIdx >= 5;
                          return (
                            <div key={label} className="space-y-1">
                              <div
                                className="h-1.5 rounded-full overflow-hidden"
                                style={{ backgroundColor: subtleBorder }}
                              >
                                <motion.div
                                  initial={reduced ? false : { width: 0 }}
                                  animate={{ width: filled ? '100%' : '0%' }}
                                  transition={{
                                    delay: reduced ? 0 : 0.15 + idx * 0.16,
                                    duration: reduced ? 0.1 : 0.48,
                                    ease: 'easeOut',
                                  }}
                                  className="h-full rounded-full"
                                  style={{ backgroundColor: c.primary }}
                                />
                              </div>
                              <p className="text-[11px] truncate" style={{ color: filled ? c.text : c.grey }}>
                                {label}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                      <div className="pt-1 flex flex-wrap items-center gap-2">
                        <GhostButton
                          compact
                          onClick={() => setEscrowSheetOrder({ order: o, role: 'buyer' })}
                        >
                          {o.status === 'awaiting_payment'
                            ? 'Pay now (USD)'
                            : 'Delivery code & escrow'}
                        </GhostButton>
                      </div>
                    </div>
                  );
                })}
                </div>
              )}

              {buyerRefunds.length > 0 && (
                <div className="pt-4 space-y-2" style={{ borderTop: '1px solid var(--border)' }}>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                    My refunds
                  </p>
                  {buyerRefunds.map((rf, idx) => (
                    <div
                      key={rf.id}
                      className="py-2 flex items-center justify-between gap-2 text-[14px]"
                      style={{
                        borderBottom: idx < buyerRefunds.length - 1 ? '1px solid var(--border)' : 'none',
                      }}
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate" style={{ color: c.text }}>
                          Order #{rf.order_id} · {rf.reference}
                        </p>
                        {rf.reason && (
                          <p className="text-[12px] truncate" style={{ color: c.grey }}>
                            {rf.reason}
                          </p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-semibold tabular-nums" style={{ color: c.text }}>
                          {money(rf.amount_usd)} USD
                        </p>
                        <p className="text-[12px]" style={{ color: c.primary }}>
                          {rf.status.replace(/_/g, ' ')}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
          </AnimatePresence>
        </div>
      )}

      {/* =========================== SELLER VIEW (Sellers only) =========================== */}
      {isSeller && !isAdmin && (
        <div className="space-y-4">

          <AnimatePresence mode="wait" initial={false}>
          {(sellerTab === 'dashboard' || sellerTab === 'products') && (
            <motion.div
              key="seller-my-shop"
              {...(reduced ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.1 } } : screenMotion)}
            >
              <MyShopSellerView
                myProducts={myProducts}
                orders={sellerOrders}
                sellerStats={sellerStats}
                onAddProduct={(orig) => {
                  setEditingProduct(null);
                  setAddOrigin(orig);
                  setAddOpen(true);
                }}
                onEditProduct={(prod, orig) => {
                  setEditingProduct(prod);
                  setAddOrigin(orig);
                  setAddOpen(true);
                }}
                onRefresh={() => void loadMarketplace()}
              />
            </motion.div>
          )}

          {sellerTab === 'orders' && (
            <motion.div
              key="seller-orders"
              {...(reduced ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.1 } } : screenMotion)}
              className="space-y-3"
            >
              {sellerOrders.length === 0 ? (
                <EmptyState
                  icon={ClipboardList}
                  title="No customer orders yet"
                  description="Incoming buyer orders will appear here ready for pickup."
                />
              ) : (
                <div className="space-y-6">
                {sellerOrders.map((o) => {
                  const canMarkReady = ['new', 'paid', 'preparing'].includes(o.status);
                  return (
                    <div key={o.id} className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-[17px] font-medium" style={{ color: c.text }}>
                            Order #{o.id} · {o.listingTitle} × {o.quantity}
                          </p>
                          <p className="text-[14px]" style={{ color: c.grey }}>
                            Product {money(o.amountUsd)} + Delivery bonus 10% {money(o.sellerDeliveryBonusUsd)}
                          </p>
                        </div>
                        <span
                          className="text-[14px] font-semibold"
                          style={{ color: c.primary }}
                        >
                          {STATUS_LABELS[o.status] || o.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        {canMarkReady ? (
                          <PrimaryButton onClick={() => handleReadyForPickup(o.id)}>
                            <CheckCircle2 className="w-4 h-4" />
                            Ready for Vusani pickup
                          </PrimaryButton>
                        ) : (
                          <p className="text-[13px] w-full" style={{ color: c.grey }}>
                            Vusani internal rider handles pickup and delivery.
                          </p>
                        )}
                        <GhostButton
                          compact
                          onClick={() => setEscrowSheetOrder({ order: o, role: 'seller' })}
                        >
                          Pickup code & escrow
                        </GhostButton>
                        <GhostButton compact onClick={() => navigate('/studios?tool=finance&sub=invoices')}>
                          Make Invoice
                        </GhostButton>
                        <GhostButton compact onClick={() => navigate('/planner')}>
                          Plan Delivery
                        </GhostButton>
                      </div>
                    </div>
                  );
                })}
                </div>
              )}
            </motion.div>
          )}

          {sellerTab === 'earnings' && (
            <motion.div
              key="seller-earnings"
              {...(reduced ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.1 } } : screenMotion)}
              className="space-y-5"
            >
              <div className="space-y-1">
                <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                  Total seller earnings
                </p>
                <p className="text-[32px] font-bold tabular-nums leading-none" style={{ color: c.text }}>
                  {money(sellerStats.totalSellerEarningsUsd)}
                </p>
              </div>

              <div className="space-y-4 text-[15px]">
                <div>
                  <p className="text-[12px] font-medium" style={{ color: c.grey }}>Product money</p>
                  <p className="text-[20px] font-semibold tabular-nums" style={{ color: c.text }}>
                    {money(sellerStats.totalProductEarningsUsd)}
                  </p>
                </div>
                <div>
                  <p className="text-[12px] font-medium" style={{ color: c.grey }}>10% delivery bonus</p>
                  <p className="text-[20px] font-semibold tabular-nums" style={{ color: c.primary }}>
                    + {money(sellerStats.totalDeliveryBonusUsd)}
                  </p>
                </div>
              </div>

              <p className="text-[13px] leading-[19px]" style={{ color: c.grey }}>
                Example: Product $10.00 + Delivery $2.00 = $12.00 paid. Seller receives product money + $0.20 delivery bonus. Vusani keeps $1.80.
              </p>

              <div className="pt-4 space-y-2" style={{ borderTop: '1px solid var(--border)' }}>
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                  Payout history
                </p>
                {sellerPayouts.length === 0 ? (
                  <p className="text-[14px]" style={{ color: c.grey }}>
                    No payouts recorded yet. Completed deliveries appear here once verified.
                  </p>
                ) : (
                  sellerPayouts.map((sp, idx) => (
                    <div
                      key={sp.id}
                      className="py-2.5 flex items-center justify-between gap-2 text-[14px]"
                      style={{
                        borderBottom: idx < sellerPayouts.length - 1 ? '1px solid var(--border)' : 'none',
                      }}
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate" style={{ color: c.text }}>
                          Order #{sp.order_id} · {sp.reference}
                        </p>
                        <p className="text-[12px]" style={{ color: c.grey }}>
                          {sp.method}
                          {sp.destination_phone_masked ? ` · ${sp.destination_phone_masked}` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-semibold tabular-nums" style={{ color: c.text }}>
                          {money(sp.amount_usd)} USD
                        </p>
                        <p className="text-[12px]" style={{ color: sp.status === 'paid' ? c.grey : c.primary }}>
                          {sp.status.replace(/_/g, ' ')}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          )}
          </AnimatePresence>
        </div>
      )}

      {/* =========================== ADMIN OPERATIONS VIEW (Admin only) =========================== */}
      {isAdmin && (
        <AdminOperationsConsole
          orders={orders}
          onRefreshOrders={() => void loadMarketplace()}
        />
      )}

      {/* ==================== PRODUCT DETAIL SHEET (Buyers only) ==================== */}
      <ProductDetailSheet
        product={selectedProduct}
        open={!isSeller && !isAdmin && Boolean(selectedProduct)}
        origin={checkoutOrigin}
        deliveryFeeUsd={deliveryFee}
        onClose={() => setSelectedProduct(null)}
        onOpenSellerShop={handleOpenSellerShop}
        onAddToCart={handleAddToCart}
        onOrderSuccess={() => {
          void loadMarketplace();
          setBuyerTab('orders');
        }}
        onBlockedSeller={(blockedId) => {
          setProducts((prev) => prev.filter((p) => p.sellerUserId !== blockedId));
        }}
      />

      {/* ==================== CART SHEET (Buyers only) ==================== */}
      <BottomSheet
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        title={`Cart (${cartCount})`}
        layer="sheet"
      >
        {cart.length === 0 ? (
          <EmptyState
            icon={ShoppingCart}
            title="Your cart is empty"
            description="Tap + Cart on any product to collect items here."
          />
        ) : (
          <div className="space-y-3">
            <div className="space-y-3">
            {cart.map((item, idx) => (
              <div
                key={`${item.product.id}-${idx}`}
                className="py-1.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-[15px] font-medium truncate">{item.product.title}</p>
                  <p className="text-[13px]" style={{ color: c.grey }}>
                    {item.qty} × {money(item.product.priceUsd)}
                    {item.selectedSize ? ` · ${item.selectedSize}` : ''}
                    {item.selectedColour ? ` · ${item.selectedColour}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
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
                    className="text-[13px] text-red-600 font-medium cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
            </div>
            <div className="pt-2 flex justify-between font-bold text-[17px] px-1">
              <span>Subtotal</span>
              <span className="font-mono-num" style={{ color: c.primary }}>
                {money(cartSubtotal)}
              </span>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Flying thumbnail shrinking into Cart icon */}
      <AnimatePresence>
        {flyingItem && (
          <motion.div
            key={flyingItem.id}
            initial={{
              x: flyingItem.fromX - 20,
              y: flyingItem.fromY - 20,
              scale: 1,
              opacity: 1,
            }}
            animate={{
              x: flyingItem.toX - 20,
              y: flyingItem.toY - 20,
              scale: 0.22,
              opacity: 0.35,
            }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35, ease: 'easeInOut' }}
            className="fixed top-0 left-0 w-10 h-10 rounded-full overflow-hidden shadow-lg pointer-events-none"
            style={{
              zIndex: 140,
              backgroundColor: c.primary,
              borderWidth: 2,
              borderStyle: 'solid',
              borderColor: '#FFFFFF',
            }}
          >
            {flyingItem.imageUrl ? (
              <img src={flyingItem.imageUrl} alt="" className="w-full h-full object-cover" />
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Toast prompt after adding to cart */}
      {cartToastVisible && (
        <div
          className="fixed bottom-24 left-1/2 -translate-x-1/2 px-4 py-2.5 rounded-full shadow-lg flex items-center gap-3 text-[13px] font-semibold"
          style={{ backgroundColor: '#1C1917', color: '#FFFFFF', zIndex: 100 }}
        >
          <span>Added to cart</span>
          <button
            type="button"
            onClick={() => {
              setCartToastVisible(false);
              setCartOpen(true);
            }}
            className="underline cursor-pointer"
            style={{ color: '#F6F1E9' }}
          >
            View Cart
          </button>
        </div>
      )}

      {/* ==================== SELLER ADD / EDIT PRODUCT SHEET ==================== */}
      <AddProductSheet
        open={isSeller && !isAdmin && addOpen}
        origin={addOrigin}
        editingProduct={editingProduct}
        onClose={() => {
          setAddOpen(false);
          setEditingProduct(null);
        }}
        onSaved={() => {
          void loadMarketplace();
        }}
      />
      {/* ==================== ORDER ESCROW, PAYNOW & CODE SHEET ==================== */}
      <OrderEscrowSheet
        order={escrowSheetOrder?.order || null}
        role={escrowSheetOrder?.role || 'buyer'}
        open={Boolean(escrowSheetOrder)}
        onClose={() => setEscrowSheetOrder(null)}
        onUpdated={() => {
          void loadMarketplace();
        }}
      />
    </div>
  );
};

export default MarketplaceHubView;
