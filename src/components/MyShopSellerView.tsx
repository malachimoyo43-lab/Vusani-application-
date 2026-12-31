import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Bell,
  Edit3,
  Eye,
  Layers,
  Minus,
  PauseCircle,
  PlayCircle,
  Plus,
  Share2,
  Store,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { shareToWhatsApp } from '../lib/whatsapp.ts';
import { getTapOrigin, MOTION, usePrefersReducedMotion } from '../lib/motion.ts';
import { BottomSheet, Card, EmptyState, GhostButton, Input, PrimaryButton } from './DesignSystem.tsx';
import { HoldToConfirmButton } from './HoldToConfirmButton.tsx';
import { MaskRise, NumberCountUp, ScrollReveal } from './MotionPrimitives.tsx';
import { ShopRailView, type ShopfrontStyle } from './ShopRailView.tsx';
import type { MarketplaceProduct } from './ProductDetailSheet.tsx';

interface SellerOrderLite {
  id: number;
  listingTitle: string;
  amountUsd: number;
  status: string;
  createdAt: string;
}

interface MyShopSellerViewProps {
  myProducts: MarketplaceProduct[];
  orders: SellerOrderLite[];
  sellerStats: {
    todaySalesUsd: number;
    todayDeliveryBonusUsd: number;
    totalProductEarningsUsd: number;
    totalDeliveryBonusUsd: number;
    totalSellerEarningsUsd: number;
    pendingPrepareCount: number;
  };
  onAddProduct: (origin: string) => void;
  onEditProduct: (product: MarketplaceProduct, origin: string) => void;
  onRefresh: () => void;
}

function money(val: number): string {
  return `$${Number(val || 0).toFixed(2)}`;
}

/** Sample dominant muted color from a real product photo via offscreen canvas. */
function useExtractedHeroColor(imageUrl: string, fallback: string): string {
  const [color, setColor] = useState(fallback);

  useEffect(() => {
    setColor(fallback);
    if (!imageUrl) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;
        let r = 0;
        let g = 0;
        let b = 0;
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          count += 1;
        }
        if (count > 0) {
          // Darken for legible white text overlay
          r = Math.round((r / count) * 0.55);
          g = Math.round((g / count) * 0.55);
          b = Math.round((b / count) * 0.55);
          setColor(`rgb(${r}, ${g}, ${b})`);
        }
      } catch {
        setColor(fallback);
      }
    };
    img.onerror = () => setColor(fallback);
    img.src = imageUrl;
  }, [imageUrl, fallback]);

  return color;
}

export const MyShopSellerView: React.FC<MyShopSellerViewProps> = ({
  myProducts,
  orders,
  sellerStats,
  onAddProduct,
  onEditProduct,
  onRefresh,
}) => {
  const { profile, notify } = useAuth();
  const { theme: c, isDark } = useTheme();
  const navigate = useNavigate();
  const reduced = usePrefersReducedMotion();

  const [shopStyle, setShopStyle] = useState<ShopfrontStyle>('grid');
  const [styleSheetOpen, setStyleSheetOpen] = useState(false);
  const [previewStyle, setPreviewStyle] = useState<ShopfrontStyle>('grid');
  const [savingStyle, setSavingStyle] = useState(false);

  // Product Manage sheet
  const [manageProduct, setManageProduct] = useState<MarketplaceProduct | null>(null);
  const [manageOrigin, setManageOrigin] = useState('50% 60%');
  const [editingPrice, setEditingPrice] = useState(false);
  const [priceDraft, setPriceDraft] = useState('');
  const [editingStock, setEditingStock] = useState(false);
  const [stockDraft, setStockDraft] = useState('');
  const [analyticsRange, setAnalyticsRange] = useState<'week' | 'month'>('week');
  const [analyticsBuckets, setAnalyticsBuckets] = useState<Array<{ day: string; totalUsd: number; orderCount: number }>>([]);
  const [selectedBucket, setSelectedBucket] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  // Create Bundle sheet
  const [bundleOpen, setBundleOpen] = useState(false);
  const [bundleOrigin, setBundleOrigin] = useState('50% 80%');
  const [bundleSelection, setBundleSelection] = useState<Record<number, number>>({});
  const [bundleTitle, setBundleTitle] = useState('');
  const [bundleDiscount, setBundleDiscount] = useState<number>(10);
  const [customDiscount, setCustomDiscount] = useState('');
  const [savingBundle, setSavingBundle] = useState(false);

  // Activity bell drawer
  const [activityOpen, setActivityOpen] = useState(false);

  useEffect(() => {
    apiFetch<{ shopfrontStyle?: ShopfrontStyle }>('/api/shop/settings')
      .then((res) => {
        if (res?.shopfrontStyle) {
          setShopStyle(res.shopfrontStyle);
          setPreviewStyle(res.shopfrontStyle);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!manageProduct) return;
    setEditingPrice(false);
    setEditingStock(false);
    setConfirmDelete(false);
    setSelectedBucket(null);
    setPriceDraft(String(manageProduct.priceUsd || ''));
    setStockDraft(String(manageProduct.stock ?? 0));
    apiFetch<{ buckets?: Array<{ day: string; totalUsd: number; orderCount: number }> }>(
      `/api/marketplace/listings/${manageProduct.id}/analytics?range=${analyticsRange}`
    )
      .then((res) => setAnalyticsBuckets(Array.isArray(res?.buckets) ? res.buckets : []))
      .catch(() => setAnalyticsBuckets([]));
  }, [manageProduct, analyticsRange]);

  const heroProduct = useMemo(() => {
    const withPhoto = myProducts.filter((p) => Boolean(p.imageUrl));
    return withPhoto[0] || myProducts[0] || null;
  }, [myProducts]);

  const heroBg = useExtractedHeroColor(heroProduct?.imageUrl || '', c.primary);
  const subtleBorder = 'var(--border)';
  const totalViews = myProducts.reduce((s, p) => s + Number(p.views || 0), 0);
  const lowStockCount = myProducts.filter((p) => p.stock <= 2 && !p.isPaused).length;
  const unreadAlerts = Number(sellerStats.pendingPrepareCount || 0) + lowStockCount;

  const lastActivities = useMemo(() => {
    const items: Array<{ id: string; title: string; subtitle: string; tone: 'order' | 'stock' }> = [];
    orders.slice(0, 4).forEach((o) => {
      items.push({
        id: `ord-${o.id}`,
        title: `Order #${o.id} · ${o.listingTitle}`,
        subtitle: `${money(o.amountUsd)} · ${o.status}`,
        tone: 'order',
      });
    });
    myProducts
      .filter((p) => p.stock <= 2 && !p.isPaused)
      .slice(0, 3)
      .forEach((p) => {
        items.push({
          id: `stk-${p.id}`,
          title: p.stock === 0 ? `Out of stock: ${p.title}` : `Low stock (${p.stock}): ${p.title}`,
          subtitle: p.stock === 0 ? 'Buyers see Out of stock until restocked' : 'Consider restocking soon',
          tone: 'stock',
        });
      });
    return items.slice(0, 5);
  }, [orders, myProducts]);

  // Bundle computations
  const bundleItemsList = useMemo(() => {
    return Object.entries(bundleSelection)
      .filter(([, q]) => q > 0)
      .map(([idStr, qty]) => {
        const prod = myProducts.find((p) => p.id === Number(idStr));
        return prod ? { product: prod, qty } : null;
      })
      .filter(Boolean) as Array<{ product: MarketplaceProduct; qty: number }>;
  }, [bundleSelection, myProducts]);

  useEffect(() => {
    if (bundleItemsList.length >= 2 && !bundleTitle.trim()) {
      setBundleTitle(bundleItemsList.slice(0, 2).map((x) => x.product.title).join(' + '));
    }
  }, [bundleItemsList.length]);

  const effectiveDiscount =
    bundleDiscount === -1 ? Math.max(0, Math.min(70, Number(customDiscount || 0))) : bundleDiscount;
  const bundleOriginalTotal = bundleItemsList.reduce((s, x) => s + x.product.priceUsd * x.qty, 0);
  const bundleTotalCost = bundleItemsList.reduce((s, x) => s + Number(x.product.costUsd || 0) * x.qty, 0);
  const bundleFinalPrice = Math.max(0, bundleOriginalTotal * (1 - effectiveDiscount / 100));
  const belowCostWarning = bundleTotalCost > 0 && bundleFinalPrice < bundleTotalCost;

  const handleSaveShopStyle = async () => {
    setSavingStyle(true);
    try {
      await apiFetch('/api/shop/settings', {
        method: 'PATCH',
        body: JSON.stringify({ shopfrontStyle: previewStyle }),
      });
      setShopStyle(previewStyle);
      setStyleSheetOpen(false);
      notify(`Shopfront updated to ${previewStyle.toUpperCase()} view.`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not save shopfront style.', 'error');
    } finally {
      setSavingStyle(false);
    }
  };

  const handleInlineUpdate = async (patch: Record<string, any>, toastMsg: string) => {
    if (!manageProduct) return;
    setBusyAction(true);
    try {
      const res = await apiFetch<{ listing?: MarketplaceProduct }>(
        `/api/marketplace/listings/${manageProduct.id}`,
        { method: 'PATCH', body: JSON.stringify(patch) }
      );
      if (res?.listing) setManageProduct(res.listing);
      setEditingPrice(false);
      setEditingStock(false);
      onRefresh();
      notify(toastMsg, 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not update product.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteProduct = async () => {
    if (!manageProduct) return;
    setBusyAction(true);
    try {
      await apiFetch(`/api/marketplace/listings/${manageProduct.id}`, { method: 'DELETE' });
      setConfirmDelete(false);
      setManageProduct(null);
      onRefresh();
      notify('Product deleted.', 'info');
    } catch (err: any) {
      notify(err?.message || 'Could not delete product.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateBundle = async () => {
    if (bundleItemsList.length < 2 || savingBundle) return;
    setSavingBundle(true);
    try {
      await apiFetch('/api/marketplace/bundles', {
        method: 'POST',
        body: JSON.stringify({
          title: bundleTitle.trim() || bundleItemsList.map((x) => x.product.title).join(' + '),
          discountPct: effectiveDiscount,
          items: bundleItemsList.map((x) => ({ listingId: x.product.id, qty: x.qty })),
        }),
      });
      setBundleOpen(false);
      setBundleSelection({});
      setBundleTitle('');
      onRefresh();
      notify('Bundle published to Marketplace.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not create bundle.', 'error');
    } finally {
      setSavingBundle(false);
    }
  };

  const maxBucketUsd = Math.max(1, ...analyticsBuckets.map((b) => Number(b.totalUsd || 0)));
  const ownInStockProducts = myProducts.filter((p) => !p.isBundle && !p.isPaused && p.stock > 0);

  return (
    <div className="space-y-4">
      {/* Hero Card with photo-extracted color + dark overlay (no fake AI image!) */}
      <div
        className="rounded-[24px] p-5 relative overflow-hidden text-white shadow-sm"
        style={{ backgroundColor: heroBg }}
      >
        {heroProduct?.imageUrl && (
          <img
            src={heroProduct.imageUrl}
            alt=""
            className="absolute inset-0 w-full h-full object-cover opacity-30"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background: 'linear-gradient(120deg, rgba(0,0,0,0.68) 0%, rgba(0,0,0,0.38) 100%)',
          }}
        />
        <div className="relative flex items-start justify-between gap-3">
          <div className="space-y-2 min-w-0">
            <p className="text-[12px] font-medium text-white/80 flex items-center gap-1.5">
              <Store className="w-3.5 h-3.5" /> My Shop
            </p>
            <h2 className="text-[22px] font-semibold tracking-[-0.02em] truncate leading-tight">
              <MaskRise>{heroProduct ? heroProduct.title : profile?.displayName || 'Your Vusani Shop'}</MaskRise>
            </h2>
            {heroProduct && (
              <span className="inline-block px-3 py-1 rounded-full bg-white/20 backdrop-blur-xs text-[13px] font-semibold font-mono-num">
                {money(heroProduct.priceUsd)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setActivityOpen(true)}
            aria-label={`Notifications (${unreadAlerts})`}
            className="relative w-10 h-10 rounded-full bg-white/20 backdrop-blur-xs flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Bell className="w-4 h-4 text-white" />
            {unreadAlerts > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                {unreadAlerts}
              </span>
            )}
          </button>
        </div>

        <div className="relative mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPreviewStyle(shopStyle);
              setStyleSheetOpen(true);
            }}
            data-keep-light="true"
            className="px-3.5 h-9 rounded-full bg-white text-[12px] font-semibold cursor-pointer"
            style={{ color: 'var(--vusani-deep)' }}
          >
            Shopfront: {shopStyle.charAt(0).toUpperCase() + shopStyle.slice(1)}
          </button>
          {heroProduct && (
            <button
              type="button"
              onClick={() => setManageProduct(heroProduct)}
              className="px-3.5 h-9 rounded-full bg-white/20 text-white text-[12px] font-semibold cursor-pointer"
            >
              See all ({myProducts.length})
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              shareToWhatsApp(
                `Check out ${profile?.displayName || 'my'} Vusani Shop (${myProducts.length} items): ${window.location.origin}/market`
              )
            }
            className="px-3.5 h-9 rounded-full bg-white/20 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" /> Share Shop
          </button>
        </div>
      </div>

      {/* Primary Action Pair */}
      <div className="flex gap-2.5">
        <PrimaryButton
          fullWidth
          onClick={(e) => onAddProduct(getTapOrigin(e.currentTarget))}
        >
          <Plus className="w-4 h-4" /> Add Product
        </PrimaryButton>
        <GhostButton
          onClick={(e) => {
            setBundleOrigin(getTapOrigin(e.currentTarget));
            setBundleOpen(true);
          }}
        >
          <Layers className="w-4 h-4" /> Create Bundle
        </GhostButton>
      </div>

      {/* Open hairline-divided summary strip */}
      {(sellerStats.todaySalesUsd > 0 || orders.length > 0 || totalViews > 0) && (
        <div
          className="grid grid-cols-3 divide-x py-3 border-y"
          style={{ borderColor: subtleBorder }}
        >
          {sellerStats.todaySalesUsd > 0 && (
            <div className="px-2 text-center">
              <p className="text-[11.5px] font-medium" style={{ color: c.grey }}>Today sales</p>
              <p className="text-[18px] font-semibold font-mono-num tracking-[-0.02em]" style={{ color: c.primary }}>
                $<NumberCountUp value={sellerStats.todaySalesUsd} decimals={2} />
              </p>
            </div>
          )}
          {orders.length > 0 && (
            <div className="px-2 text-center">
              <p className="text-[11.5px] font-medium" style={{ color: c.grey }}>Orders</p>
              <p className="text-[18px] font-semibold font-mono-num tracking-[-0.02em]" style={{ color: c.text }}>
                <NumberCountUp value={orders.length} />
              </p>
            </div>
          )}
          {totalViews > 0 && (
            <div className="px-2 text-center">
              <p className="text-[11.5px] font-medium" style={{ color: c.grey }}>Views</p>
              <p className="text-[18px] font-semibold font-mono-num tracking-[-0.02em]" style={{ color: c.text }}>
                <NumberCountUp value={totalViews} />
              </p>
            </div>
          )}
        </div>
      )}

      {/* Product Rows */}
      <ScrollReveal>
      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[16px] font-semibold" style={{ color: c.text }}>
            Products ({myProducts.length})
          </h3>
        </div>
        {myProducts.length === 0 ? (
          <EmptyState
            icon={Store}
            title="No products yet"
            description="Tap Add Product to list your first real item with a photo and price."
          />
        ) : (
          <div className="divide-y" style={{ borderColor: subtleBorder }}>
            {myProducts.map((p) => {
              const low = p.stock <= 2 && p.stock > 0;
              const out = p.stock <= 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={(e) => {
                    setManageOrigin(getTapOrigin(e.currentTarget));
                    setManageProduct(p);
                  }}
                  className="w-full py-2.5 flex items-center gap-3 text-left cursor-pointer"
                >
                  <div className="w-14 h-14 rounded-[12px] overflow-hidden bg-[var(--bg)] border border-[var(--border)] shrink-0">
                    {p.imageUrl ? (
                      <img src={p.imageUrl} alt={p.title} className="w-full h-full object-cover" />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-semibold truncate" style={{ color: c.text }}>
                      {p.title} {p.isBundle ? '· Bundle' : ''}
                    </p>
                    <p className="text-[12px] flex items-center gap-2 mt-0.5" style={{ color: c.grey }}>
                      <span className="font-mono-num font-semibold" style={{ color: c.text }}>
                        {money(p.priceUsd)}
                      </span>
                      {out ? (
                        <span className="text-red-600 font-semibold">Out of stock</span>
                      ) : low ? (
                        <span className="text-amber-600 font-semibold">Low: {p.stock}</span>
                      ) : (
                        <span>{p.stock} in stock</span>
                      )}
                      {p.isPaused && <span className="text-amber-600">Paused</span>}
                    </p>
                  </div>
                  <Edit3 className="w-4 h-4 shrink-0" style={{ color: c.grey }} />
                </button>
              );
            })}
          </div>
        )}
      </Card>

      {/* Last Activity */}
      <Card className="space-y-3">
        <h3 className="text-[16px] font-semibold" style={{ color: c.text }}>
          Last Activity
        </h3>
        {lastActivities.length === 0 ? (
          <p className="text-[13px]" style={{ color: c.grey }}>
            Orders, payments, and stock alerts will appear here.
          </p>
        ) : (
          <div className="space-y-2">
            {lastActivities.map((act) => (
              <div
                key={act.id}
                className="p-3 rounded-[14px] border flex items-center justify-between gap-2 text-[13px]"
                style={{ borderColor: subtleBorder }}
              >
                <div className="min-w-0">
                  <p className="font-semibold truncate" style={{ color: c.text }}>{act.title}</p>
                  <p className="text-[12px]" style={{ color: c.grey }}>{act.subtitle}</p>
                </div>
                {act.tone === 'stock' && <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />}
              </div>
            ))}
          </div>
        )}
      </Card>
      </ScrollReveal>

      {/* Product Manage Sheet */}
      <BottomSheet
        open={Boolean(manageProduct)}
        onClose={() => setManageProduct(null)}
        origin={manageOrigin}
        fullHeight
        title={manageProduct?.title || 'Manage Product'}
        layer="sheet"
      >
        {manageProduct && (
          <div className="space-y-4">
            {manageProduct.imageUrl && (
              <div className="aspect-[4/3] w-full rounded-[18px] overflow-hidden border" style={{ borderColor: subtleBorder }}>
                <img src={manageProduct.imageUrl} alt={manageProduct.title} className="w-full h-full object-cover" />
              </div>
            )}

            {/* Tappable Price & Stock inline editors */}
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-[16px] border space-y-1.5" style={{ borderColor: subtleBorder }}>
                <p className="text-[12px]" style={{ color: c.grey }}>Price (tap to edit)</p>
                {editingPrice ? (
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={priceDraft}
                      onChange={(e) => setPriceDraft(e.target.value)}
                      style={{ height: 38 }}
                    />
                    <GhostButton
                      compact
                      disabled={busyAction}
                      onClick={() => {
                        const val = Number(priceDraft);
                        if (!val || val <= 0) return notify('Price must be above $0.', 'error');
                        void handleInlineUpdate({ priceUsd: val }, 'Price updated.');
                      }}
                    >
                      Save
                    </GhostButton>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditingPrice(true)}
                    className="text-[20px] font-bold font-mono-num cursor-pointer"
                    style={{ color: c.primary }}
                  >
                    {money(manageProduct.priceUsd)}
                  </button>
                )}
              </div>

              <div className="p-3 rounded-[16px] border space-y-1.5" style={{ borderColor: subtleBorder }}>
                <p className="text-[12px]" style={{ color: c.grey }}>Stock (tap to edit)</p>
                {editingStock ? (
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      min="0"
                      value={stockDraft}
                      onChange={(e) => setStockDraft(e.target.value)}
                      style={{ height: 38 }}
                    />
                    <GhostButton
                      compact
                      disabled={busyAction}
                      onClick={() => {
                        const val = Math.floor(Number(stockDraft));
                        if (!Number.isInteger(val) || val < 0) return notify('Stock must be 0 or higher.', 'error');
                        void handleInlineUpdate({ stock: val }, 'Stock updated.');
                      }}
                    >
                      Save
                    </GhostButton>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditingStock(true)}
                    className="text-[20px] font-bold font-mono-num cursor-pointer"
                    style={{ color: manageProduct.stock <= 0 ? '#DC2626' : c.text }}
                  >
                    {manageProduct.stock}
                  </button>
                )}
              </div>
            </div>

            {/* Week / Month sales chart */}
            <div className="p-3.5 rounded-[16px] border space-y-3" style={{ borderColor: subtleBorder }}>
              <div className="flex items-center justify-between">
                <p className="text-[14px] font-semibold" style={{ color: c.text }}>
                  Sales chart
                </p>
                <div className="flex items-center gap-1">
                  {(['week', 'month'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setAnalyticsRange(r)}
                      className="px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer capitalize"
                      style={{
                        backgroundColor: analyticsRange === r ? `${c.primary}1F` : 'transparent',
                        color: analyticsRange === r ? c.primary : c.grey,
                      }}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              {analyticsBuckets.length === 0 ? (
                <div className="text-center py-4 space-y-2">
                  <p className="text-[13px]" style={{ color: c.grey }}>
                    No sales yet in this period. Share on WhatsApp to get your first order.
                  </p>
                  <GhostButton
                    compact
                    onClick={() =>
                      shareToWhatsApp(`Check out ${manageProduct.title} for ${money(manageProduct.priceUsd)} on Vusani Market!`)
                    }
                  >
                    <Share2 className="w-3.5 h-3.5" /> Share on WhatsApp
                  </GhostButton>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-end gap-1.5 h-28 pt-2">
                    {analyticsBuckets.map((b, i) => {
                      const pct = Math.max(8, (Number(b.totalUsd || 0) / maxBucketUsd) * 100);
                      const active = selectedBucket === i;
                      return (
                        <button
                          key={b.day}
                          type="button"
                          onClick={() => setSelectedBucket(i)}
                          className="flex-1 flex flex-col items-center justify-end h-full cursor-pointer"
                          aria-label={`${b.day}: ${money(b.totalUsd)}`}
                        >
                          <motion.div
                            initial={{ height: reduced ? `${pct}%` : '4%' }}
                            animate={{ height: `${pct}%` }}
                            transition={{ duration: reduced ? 0.1 : 0.28, ease: MOTION.easing }}
                            className="w-full rounded-t-[6px]"
                            style={{ backgroundColor: active ? c.primary : `${c.primary}66` }}
                          />
                        </button>
                      );
                    })}
                  </div>
                  {selectedBucket !== null && analyticsBuckets[selectedBucket] && (
                    <p className="text-[12px] font-medium text-center" style={{ color: c.text }}>
                      {analyticsBuckets[selectedBucket].day}:{' '}
                      <span className="font-mono-num font-bold" style={{ color: c.primary }}>
                        {money(analyticsBuckets[selectedBucket].totalUsd)}
                      </span>{' '}
                      ({analyticsBuckets[selectedBucket].orderCount} orders)
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Action buttons */}
            <div className="grid grid-cols-2 gap-2.5">
              <GhostButton
                onClick={() => {
                  const p = manageProduct;
                  setManageProduct(null);
                  onEditProduct(p, manageOrigin);
                }}
              >
                <Edit3 className="w-4 h-4" /> Edit
              </GhostButton>
              <GhostButton
                onClick={() =>
                  shareToWhatsApp(`Buy ${manageProduct.title} — ${money(manageProduct.priceUsd)} on Vusani!`)
                }
              >
                <Share2 className="w-4 h-4" /> Share
              </GhostButton>
              <GhostButton
                disabled={busyAction}
                onClick={() =>
                  void handleInlineUpdate(
                    { isPaused: !manageProduct.isPaused },
                    manageProduct.isPaused ? 'Listing resumed.' : 'Listing paused.'
                  )
                }
              >
                {manageProduct.isPaused ? (
                  <>
                    <PlayCircle className="w-4 h-4" /> Resume
                  </>
                ) : (
                  <>
                    <PauseCircle className="w-4 h-4" /> Pause
                  </>
                )}
              </GhostButton>
              <GhostButton
                disabled={busyAction}
                onClick={() => setConfirmDelete(true)}
                style={{ color: '#B91C1C', borderColor: '#FCA5A5' }}
              >
                <Trash2 className="w-4 h-4" /> Delete
              </GhostButton>
            </div>

            {confirmDelete && (
              <div className="p-4 rounded-[16px] border border-red-200/80 bg-red-50/70 dark:bg-red-950/20 dark:border-red-900/40 space-y-3">
                <div className="space-y-0.5">
                  <p className="text-[14px] font-semibold text-red-700 dark:text-red-400">
                    Delete &ldquo;{manageProduct.title}&rdquo;?
                  </p>
                  <p className="text-[12.5px] text-red-600/80 dark:text-red-300/75">
                    Press and hold to confirm. This cannot be undone.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <HoldToConfirmButton
                    fullWidth
                    disabled={busyAction}
                    label="Hold to Delete"
                    holdingLabel="Keep holding to delete..."
                    hintLabel="Hold down to delete"
                    icon={<Trash2 className="w-4 h-4" />}
                    onConfirm={handleDeleteProduct}
                  />
                  <GhostButton compact onClick={() => setConfirmDelete(false)}>
                    Cancel
                  </GhostButton>
                </div>
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      {/* Shopfront Style Selector with Live Preview */}
      <BottomSheet
        open={styleSheetOpen}
        onClose={() => setStyleSheetOpen(false)}
        fullHeight
        title="Shopfront Style"
        layer="sheet"
        stickyFooter={
          <PrimaryButton fullWidth loading={savingStyle} onClick={handleSaveShopStyle}>
            Save {previewStyle.charAt(0).toUpperCase() + previewStyle.slice(1)} Style
          </PrimaryButton>
        }
      >
        <div className="space-y-4">
          <p className="text-[12px]" style={{ color: c.grey }}>
            Grid stays default for food, farming, electronics, and services. Rail is built for clothing &amp; fashion sellers.
          </p>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'grid', label: 'Grid', desc: 'Default all' },
                { id: 'rail', label: 'Rail', desc: 'Fashion only' },
                { id: 'shelf', label: 'Shelf', desc: 'Display' },
              ] as const
            ).map((opt) => {
              const active = previewStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPreviewStyle(opt.id)}
                  className="p-3 rounded-[14px] text-center cursor-pointer"
                  style={{
                    borderWidth: 1,
                    borderStyle: 'solid',
                    borderColor: active ? c.primary : subtleBorder,
                    backgroundColor: active ? `${c.primary}18` : 'transparent',
                  }}
                >
                  <p className="text-[13px] font-bold" style={{ color: active ? c.primary : c.text }}>
                    {opt.label}
                  </p>
                  <p className="text-[11px]" style={{ color: c.grey }}>
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>

          <div
            className="p-3 rounded-[18px]"
            style={{ borderWidth: 1, borderStyle: 'solid', borderColor: subtleBorder }}
          >
            <p className="text-[12px] font-semibold mb-2 flex items-center gap-1" style={{ color: c.grey }}>
              <Eye className="w-3.5 h-3.5" /> Live preview (save to apply)
            </p>
            <ShopRailView
              sellerName={profile?.displayName || 'My Shop'}
              sellerCity={profile?.city || 'Harare'}
              products={myProducts.slice(0, 6)}
              shopfrontStyle={previewStyle}
              allowStyleToggle={false}
              onOpenStudiosRemoveBg={() => {
                setStyleSheetOpen(false);
                navigate('/studios');
              }}
              onSelectProduct={() => {}}
            />
          </div>
        </div>
      </BottomSheet>

      {/* Create Bundle Sheet */}
      <BottomSheet
        open={bundleOpen}
        onClose={() => setBundleOpen(false)}
        origin={bundleOrigin}
        fullHeight
        title="Create Bundle"
        layer="sheet"
        stickyFooter={
          <PrimaryButton
            fullWidth
            loading={savingBundle}
            disabled={bundleItemsList.length < 2 || savingBundle}
            onClick={handleCreateBundle}
          >
            Create Bundle · {money(bundleFinalPrice)}
          </PrimaryButton>
        }
      >
        <div className="space-y-4">
          <p className="text-[13px]" style={{ color: c.grey }}>
            Pick 2 to 5 of your in-stock items. Stock is deducted automatically per item when ordered.
          </p>

          {ownInStockProducts.length < 2 ? (
            <EmptyState
              icon={Layers}
              title="Need at least 2 in-stock items"
              description="Add more products with stock above 0 to build a bundle."
            />
          ) : (
            <div className="space-y-2">
              {ownInStockProducts.map((p) => {
                const qty = bundleSelection[p.id] || 0;
                const maxed = bundleItemsList.length >= 5 && qty === 0;
                return (
                  <div
                    key={p.id}
                    className="p-3 rounded-[14px] border flex items-center justify-between gap-2"
                    style={{ borderColor: qty > 0 ? c.primary : subtleBorder }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {p.imageUrl && (
                        <img src={p.imageUrl} alt={p.title} className="w-11 h-11 rounded-[10px] object-cover shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold truncate" style={{ color: c.text }}>{p.title}</p>
                        <p className="text-[12px] font-mono-num" style={{ color: c.grey }}>
                          {money(p.priceUsd)} · {p.stock} left
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={qty <= 0}
                        onClick={() =>
                          setBundleSelection((prev) => ({ ...prev, [p.id]: Math.max(0, (prev[p.id] || 0) - 1) }))
                        }
                        className="w-8 h-8 rounded-full border flex items-center justify-center cursor-pointer disabled:opacity-35"
                        style={{ borderColor: subtleBorder }}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono-num text-[14px] font-bold w-4 text-center">{qty}</span>
                      <button
                        type="button"
                        disabled={qty >= p.stock || maxed}
                        onClick={() =>
                          setBundleSelection((prev) => ({ ...prev, [p.id]: Math.min(p.stock, (prev[p.id] || 0) + 1) }))
                        }
                        className="w-8 h-8 rounded-full border flex items-center justify-center cursor-pointer disabled:opacity-35"
                        style={{ borderColor: subtleBorder }}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {bundleItemsList.length >= 2 && (
            <div className="space-y-3 pt-2 border-t" style={{ borderColor: subtleBorder }}>
              <div>
                <label className="text-[12px] font-semibold block mb-1" style={{ color: c.text }}>
                  Bundle title
                </label>
                <Input value={bundleTitle} onChange={(e) => setBundleTitle(e.target.value)} />
              </div>

              <div className="space-y-1.5">
                <p className="text-[12px] font-semibold" style={{ color: c.text }}>
                  Discount
                </p>
                <div className="flex flex-wrap gap-2">
                  {[
                    { pct: 0, label: 'None' },
                    { pct: 10, label: '10%' },
                    { pct: 15, label: '15%' },
                    { pct: 20, label: '20%' },
                    { pct: -1, label: 'Custom' },
                  ].map((d) => (
                    <button
                      key={d.label}
                      type="button"
                      onClick={() => setBundleDiscount(d.pct)}
                      className="px-3 h-9 rounded-full border text-[12px] font-semibold cursor-pointer"
                      style={{
                        borderColor: bundleDiscount === d.pct ? c.primary : subtleBorder,
                        backgroundColor: bundleDiscount === d.pct ? `${c.primary}18` : 'transparent',
                        color: bundleDiscount === d.pct ? c.primary : c.text,
                      }}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
                {bundleDiscount === -1 && (
                  <Input
                    type="number"
                    min="0"
                    max="70"
                    value={customDiscount}
                    onChange={(e) => setCustomDiscount(e.target.value)}
                    placeholder="Enter discount % (0–70)"
                    style={{ height: 42 }}
                  />
                )}
              </div>

              <div className="p-3.5 rounded-[14px] border flex items-center justify-between" style={{ borderColor: subtleBorder }}>
                <div>
                  <p className="text-[12px]" style={{ color: c.grey }}>Bundle price</p>
                  <p className="text-[13px] line-through font-mono-num" style={{ color: c.grey }}>
                    {money(bundleOriginalTotal)}
                  </p>
                </div>
                <p className="text-[24px] font-extrabold font-mono-num" style={{ color: c.primary }}>
                  {money(bundleFinalPrice)}
                </p>
              </div>

              {belowCostWarning && (
                <div className="p-3 rounded-[12px] bg-amber-50 border border-amber-200 text-[12px] text-amber-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Warning: Bundle price ({money(bundleFinalPrice)}) is below your total cost ({money(bundleTotalCost)}).
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </BottomSheet>

      {/* Activity Bell Drawer */}
      <BottomSheet
        open={activityOpen}
        onClose={() => setActivityOpen(false)}
        title="Shop Alerts"
        layer="sheet"
      >
        {lastActivities.length === 0 ? (
          <p className="text-[13px] py-4" style={{ color: c.grey }}>
            You are all caught up. No pending orders or low-stock alerts.
          </p>
        ) : (
          <div className="space-y-2">
            {lastActivities.map((a) => (
              <div key={a.id} className="p-3 rounded-[14px] border" style={{ borderColor: subtleBorder }}>
                <p className="text-[14px] font-semibold" style={{ color: c.text }}>{a.title}</p>
                <p className="text-[12px]" style={{ color: c.grey }}>{a.subtitle}</p>
              </div>
            ))}
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
