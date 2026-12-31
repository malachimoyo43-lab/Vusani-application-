import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ChevronLeft,
  ChevronRight,
  Grid2x2,
  Search,
  ShoppingCart,
  Sparkles,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext.tsx';
import { getDataUsageStats } from '../lib/videoQuality.ts';
import { getTapOrigin, MOTION, usePrefersReducedMotion } from '../lib/motion.ts';
import { GhostButton, Input } from './DesignSystem.tsx';
import type { MarketplaceProduct } from './ProductDetailSheet.tsx';

export type ShopfrontStyle = 'grid' | 'rail' | 'shelf';

interface ShopRailViewProps {
  sellerName: string;
  sellerCity?: string;
  products: MarketplaceProduct[];
  shopfrontStyle: ShopfrontStyle;
  cartCount?: number;
  cartPulse?: number;
  cartButtonRef?: React.RefObject<HTMLButtonElement | null>;
  selectedProductId?: number | null;
  allowStyleToggle?: boolean;
  onSelectProduct: (product: MarketplaceProduct, origin: string) => void;
  onOpenCart?: () => void;
  onOpenStudiosRemoveBg?: () => void;
  onBack?: () => void;
}

function money(val: number): string {
  return `$${Number(val || 0).toFixed(2)}`;
}

const RAIL_ITEM_WIDTH = 188;
const RAIL_ITEM_GAP = 16;
const RAIL_STEP = RAIL_ITEM_WIDTH + RAIL_ITEM_GAP;

/**
 * Seller Shopfront renderer supporting Grid (default for food, farming, electronics, services),
 * Rail (optional Clothing/Fashion hanger rail with momentum drag + swing physics),
 * and Shelf (warm display ledge). Falls back cleanly to Grid in low-data mode.
 */
export const ShopRailView: React.FC<ShopRailViewProps> = ({
  sellerName,
  sellerCity,
  products,
  shopfrontStyle,
  cartCount = 0,
  cartPulse = 0,
  cartButtonRef,
  selectedProductId = null,
  allowStyleToggle = true,
  onSelectProduct,
  onOpenCart,
  onOpenStudiosRemoveBg,
  onBack,
}) => {
  const { theme: c, isDark } = useTheme();
  const reduced = usePrefersReducedMotion();
  const isLowData = useMemo(() => {
    try {
      const q = getDataUsageStats().watchQuality;
      return q === '360p' || q === 'audio';
    } catch {
      return false;
    }
  }, []);

  const [buyerOverrideGrid, setBuyerOverrideGrid] = useState(false);
  const [search, setSearch] = useState('');
  const [activeCat, setActiveCat] = useState<string>('All');
  const [activeIndex, setActiveIndex] = useState(0);

  // Continuous horizontal drag + momentum + hanger swing state
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [swingDeg, setSwingDeg] = useState(0);
  const dragState = useRef<{
    pointerId: number;
    startX: number;
    lastX: number;
    lastTime: number;
    velocityPxMs: number;
    moved: boolean;
  } | null>(null);
  const swingTimers = useRef<number[]>([]);
  const suppressClickRef = useRef(false);

  const effectiveStyle: ShopfrontStyle =
    isLowData || buyerOverrideGrid ? 'grid' : shopfrontStyle;

  // Build category story circles: All, New arrivals, then real product categories with photos
  const categories = useMemo(() => {
    const map = new Map<string, { id: string; label: string; photo: string }>();
    products.forEach((p) => {
      const cat = (p.category || 'Other').trim();
      if (!map.has(cat)) {
        map.set(cat, { id: cat, label: cat, photo: p.imageUrl || '' });
      }
    });
    const newest = [...products].sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    )[0];

    const list: Array<{ id: string; label: string; photo: string }> = [
      { id: 'All', label: 'All', photo: products[0]?.imageUrl || '' },
    ];
    if (products.length > 0) {
      list.push({ id: '__new__', label: 'New arrivals', photo: newest?.imageUrl || products[0]?.imageUrl || '' });
    }
    list.push(...Array.from(map.values()));
    return list;
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = products;
    if (activeCat === '__new__') {
      list = [...products]
        .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
        .slice(0, 12);
    } else if (activeCat !== 'All') {
      list = products.filter((p) => (p.category || 'Other').trim() === activeCat);
    }
    if (!q) return list;
    return list.filter(
      (p) => p.title.toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q)
    );
  }, [products, search, activeCat]);

  useEffect(() => {
    if (activeIndex >= filtered.length && filtered.length > 0) {
      setActiveIndex(filtered.length - 1);
    } else if (filtered.length === 0 && activeIndex !== 0) {
      setActiveIndex(0);
    }
  }, [filtered.length, activeIndex]);

  useEffect(() => {
    return () => {
      swingTimers.current.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  const triggerSwing = useCallback(
    (velocityPxMs: number) => {
      if (reduced) {
        setSwingDeg(0);
        return;
      }
      swingTimers.current.forEach((t) => window.clearTimeout(t));
      swingTimers.current = [];
      const clamped = Math.max(-10, Math.min(10, -velocityPxMs * 14));
      setSwingDeg(clamped);
      swingTimers.current.push(
        window.setTimeout(() => setSwingDeg(-clamped * 0.42), 140),
        window.setTimeout(() => setSwingDeg(clamped * 0.14), 260),
        window.setTimeout(() => setSwingDeg(0), 380)
      );
    },
    [reduced]
  );

  const goIndex = useCallback(
    (nextIdx: number, velocityHint?: number) => {
      if (filtered.length === 0) return;
      const target = Math.max(0, Math.min(filtered.length - 1, nextIdx));
      const delta = target - activeIndex;
      setActiveIndex(target);
      if (velocityHint !== undefined) {
        triggerSwing(velocityHint);
      } else if (delta !== 0) {
        triggerSwing(delta > 0 ? -0.45 : 0.45);
      }
    },
    [activeIndex, filtered.length, triggerSwing]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (filtered.length <= 1) return;
    suppressClickRef.current = false;
    dragState.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      lastX: e.clientX,
      lastTime: performance.now(),
      velocityPxMs: 0,
      moved: false,
    };
    setIsDragging(true);
    setDragOffsetPx(0);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragState.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const now = performance.now();
    const dt = Math.max(8, now - st.lastTime);
    const dxStep = e.clientX - st.lastX;
    const instV = dxStep / dt;
    st.velocityPxMs = st.velocityPxMs * 0.55 + instV * 0.45;
    st.lastX = e.clientX;
    st.lastTime = now;

    const totalDx = e.clientX - st.startX;
    if (Math.abs(totalDx) > 8) {
      st.moved = true;
      suppressClickRef.current = true;
    }

    // Soft rubber-band resistance at rail edges
    const atStart = activeIndex === 0 && totalDx > 0;
    const atEnd = activeIndex === filtered.length - 1 && totalDx < 0;
    const resisted = atStart || atEnd ? totalDx * 0.32 : totalDx;
    setDragOffsetPx(resisted);

    if (!reduced) {
      setSwingDeg(Math.max(-9, Math.min(9, -st.velocityPxMs * 11)));
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragState.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const totalDx = e.clientX - st.startX;
    const v = st.velocityPxMs;
    dragState.current = null;
    setIsDragging(false);
    setDragOffsetPx(0);

    // Momentum projection for natural ease-out settle & snap to nearest item center
    const projectedDx = totalDx + v * 180;
    const stepShift = Math.round(-projectedDx / RAIL_STEP);
    if (stepShift !== 0) {
      goIndex(activeIndex + stepShift, v);
    } else if (Math.abs(totalDx) > 48) {
      goIndex(activeIndex + (totalDx < 0 ? 1 : -1), v);
    } else {
      triggerSwing(v * 0.5);
    }

    if (st.moved) {
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);
    }
  };

  const subtleBorder = 'var(--border)';
  const hasMessyFashionBg = filtered.some(
    (p) => p.category === 'Fashion' && p.backgroundClean === false
  );
  const railOpenFocus = selectedProductId !== null;

  return (
    <div className="space-y-4">
      {/* Shop header: seller logo/name, Grid toggle, Cart */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to marketplace"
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
          )}
          <div
            className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-[16px] shrink-0"
            style={{ backgroundColor: `${c.primary}1F`, color: c.primary }}
          >
            {(sellerName || 'S').slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <h2 className="text-[18px] font-bold truncate" style={{ color: c.text }}>
              {sellerName}
            </h2>
            {sellerCity && (
              <p className="text-[12px] truncate" style={{ color: c.grey }}>
                {sellerCity} · {filtered.length} {filtered.length === 1 ? 'item' : 'items'}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {allowStyleToggle && shopfrontStyle !== 'grid' && !isLowData && (
            <GhostButton
              compact
              onClick={() => setBuyerOverrideGrid((v) => !v)}
              aria-label={buyerOverrideGrid ? 'Switch to shop style' : 'Switch to grid view'}
            >
              <Grid2x2 className="w-3.5 h-3.5" />
              {buyerOverrideGrid ? 'Shop View' : 'Grid'}
            </GhostButton>
          )}
          {onOpenCart && (
            <motion.button
              ref={cartButtonRef}
              key={cartPulse}
              type="button"
              onClick={onOpenCart}
              aria-label={`Open cart (${cartCount} items)`}
              initial={cartPulse > 0 && !reduced ? { scale: 1.24 } : undefined}
              animate={{ scale: 1 }}
              transition={{ duration: 0.28, ease: MOTION.easing }}
              className="relative w-10 h-10 rounded-full flex items-center justify-center cursor-pointer"
              style={{
                borderWidth: 1,
                borderStyle: 'solid',
                borderColor: subtleBorder,
                color: c.text,
              }}
            >
              <ShoppingCart className="w-4 h-4" />
              {cartCount > 0 && (
                <span
                  className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center"
                  style={{ backgroundColor: c.primary, color: c.onPrimary }}
                >
                  {cartCount}
                </span>
              )}
            </motion.button>
          )}
        </div>
      </div>

      {/* Search */}
      <div className="relative">
        <Search
          className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          style={{ color: c.grey }}
        />
        <Input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setActiveIndex(0);
          }}
          placeholder={`Search ${sellerName}...`}
          aria-label={`Search ${sellerName}`}
          className="pl-10"
          style={{ height: 46 }}
        />
      </div>

      {/* Category Story Circles */}
      {categories.length > 1 && (
        <div
          data-no-swipe-back="true"
          className="flex gap-3 overflow-x-auto pb-1 no-scrollbar"
          role="tablist"
          aria-label="Shop categories"
        >
          {categories.map((cat) => {
            const active = activeCat === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveCat(cat.id);
                  setActiveIndex(0);
                }}
                className="flex flex-col items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <div
                  className="w-14 h-14 rounded-full p-0.5 transition-colors"
                  style={{
                    borderWidth: 2,
                    borderStyle: 'solid',
                    borderColor: active ? c.primary : subtleBorder,
                  }}
                >
                  {cat.photo ? (
                    <img
                      src={cat.photo}
                      alt={cat.label}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full rounded-full object-cover"
                    />
                  ) : (
                    <div
                      className="w-full h-full rounded-full flex items-center justify-center text-[11px] font-bold"
                      style={{ backgroundColor: `${c.primary}15`, color: c.primary }}
                    >
                      {cat.label.slice(0, 2)}
                    </div>
                  )}
                </div>
                <span
                  className="text-[11px] font-medium max-w-[70px] truncate"
                  style={{ color: active ? c.primary : c.grey }}
                >
                  {cat.label}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Low-data notice if active */}
      {isLowData && shopfrontStyle !== 'grid' && (
        <p className="text-[12px]" style={{ color: c.grey }}>
          Low-data mode active (360p) — showing lightweight Grid view.
        </p>
      )}

      {/* Messy background prompt */}
      {effectiveStyle === 'rail' && hasMessyFashionBg && (
        <div
          className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-[14px] text-[12px]"
          style={{
            borderWidth: 1,
            borderStyle: 'solid',
            borderColor: subtleBorder,
            backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAF8',
          }}
        >
          <span style={{ color: c.grey }}>
            Items with messy backgrounds fall back to clean cards — never rough cutouts.
          </span>
          {onOpenStudiosRemoveBg && (
            <button
              type="button"
              onClick={onOpenStudiosRemoveBg}
              className="font-semibold shrink-0 inline-flex items-center gap-1 cursor-pointer"
              style={{ color: c.primary }}
            >
              <Sparkles className="w-3.5 h-3.5" /> Clean in Studios
            </button>
          )}
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="text-[14px] py-10 text-center" style={{ color: c.grey }}>
          No items match this filter.
        </p>
      ) : effectiveStyle === 'rail' ? (
        /* CLOTHING RAIL VIEW — Continuous Momentum Drag + Swing Physics */
        <div className="space-y-3">
          <div
            data-no-swipe-back="true"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                goIndex(activeIndex - 1);
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                goIndex(activeIndex + 1);
              }
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            className="relative rounded-[24px] pt-6 pb-7 overflow-hidden select-none touch-pan-y cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2"
            style={{
              borderWidth: 1,
              borderStyle: 'solid',
              borderColor: subtleBorder,
              backgroundColor: isDark ? '#141916' : '#F7F9F7',
              ['--tw-ring-color' as any]: c.primary,
            }}
            aria-label={`Clothing rail carousel, item ${activeIndex + 1} of ${filtered.length}. Swipe left or right or use arrow keys.`}
          >
            {/* Horizontal metallic rail bar */}
            <div
              className="absolute left-4 right-4 top-10 h-1.5 rounded-full pointer-events-none"
              style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.22)' : '#CBD5CE' }}
            />

            {/* Centered horizontal track moving continuously with drag offset */}
            <div className="relative h-[328px] overflow-hidden">
              <motion.div
                className="flex items-start absolute top-0 left-1/2"
                style={{
                  gap: RAIL_ITEM_GAP,
                  marginLeft: -RAIL_ITEM_WIDTH / 2,
                }}
                animate={{
                  x: -activeIndex * RAIL_STEP + dragOffsetPx,
                }}
                transition={
                  isDragging
                    ? { duration: 0 }
                    : reduced
                      ? { duration: MOTION.reducedMs / 1000 }
                      : { type: 'spring', stiffness: 260, damping: 28, mass: 0.9 }
                }
              >
                {filtered.map((item, idx) => {
                  const dist = Math.abs(idx - activeIndex);
                  const isCenter = dist === 0;
                  const isCleanCutout = item.backgroundClean !== false;
                  const isFocusedOpen = selectedProductId === item.id;
                  // When a product view is open, fade non-selected items out smoothly (300ms / 200ms)
                  const targetOpacity = railOpenFocus
                    ? isFocusedOpen
                      ? 1
                      : 0
                    : isCenter
                      ? 1
                      : dist === 1
                        ? 0.68
                        : 0.32;

                  const itemSwing = reduced
                    ? 0
                    : isCenter
                      ? swingDeg
                      : swingDeg * Math.max(0.25, 0.7 - dist * 0.2);

                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      aria-label={`${item.title}, ${money(item.priceUsd)}${
                        item.stock <= 0 ? ', out of stock' : ''
                      }${isCenter ? ', centered, tap to view details' : ''}`}
                      onClick={(e) => {
                        if (suppressClickRef.current) return;
                        if (!isCenter) {
                          goIndex(idx);
                        } else {
                          onSelectProduct(item, getTapOrigin(e.currentTarget));
                        }
                      }}
                      animate={{
                        scale: isFocusedOpen ? 1.05 : isCenter ? 1 : 0.84,
                        opacity: targetOpacity,
                        rotate: itemSwing,
                      }}
                      transition={
                        reduced
                          ? { duration: MOTION.reducedMs / 1000 }
                          : {
                              duration: railOpenFocus ? 0.3 : isDragging ? 0.08 : 0.26,
                              ease: MOTION.easing,
                            }
                      }
                      style={{
                        width: RAIL_ITEM_WIDTH,
                        transformOrigin: 'top center',
                      }}
                      className="flex flex-col items-center shrink-0 cursor-pointer focus:outline-none"
                    >
                      {/* Hanger hook & shoulders */}
                      <div className="flex flex-col items-center mb-0.5 pointer-events-none">
                        <div
                          className="w-3 h-4 rounded-t-full"
                          style={{
                            borderTopWidth: 2,
                            borderLeftWidth: 2,
                            borderRightWidth: 2,
                            borderBottomWidth: 0,
                            borderStyle: 'solid',
                            borderColor: isDark ? '#9CA3AF' : '#6B7280',
                          }}
                        />
                        <div
                          className="w-16 h-2 rounded-t-full"
                          style={{ backgroundColor: isDark ? '#4B5563' : '#9CA3AF' }}
                        />
                      </div>

                      {/* Garment card / cutout (clean fallback card if messy background) */}
                      <div
                        className={`w-full aspect-[3/4] overflow-hidden relative ${
                          isCleanCutout ? 'rounded-[20px] shadow-md' : 'rounded-[18px] shadow-xs'
                        }`}
                        style={{
                          backgroundColor: isDark ? '#1A1E1B' : '#FFFFFF',
                          borderWidth: isCleanCutout ? 0 : 1,
                          borderStyle: 'solid',
                          borderColor: subtleBorder,
                        }}
                      >
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.title}
                            loading="lazy"
                            decoding="async"
                            draggable={false}
                            className={`w-full h-full pointer-events-none ${
                              isCleanCutout ? 'object-contain p-1.5' : 'object-cover'
                            }`}
                          />
                        ) : (
                          <div
                            className="w-full h-full flex items-center justify-center text-[12px]"
                            style={{ color: c.grey }}
                          >
                            No photo
                          </div>
                        )}

                        {item.stock <= 0 && (
                          <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-600 text-white">
                            Sold out
                          </span>
                        )}

                        {/* Hanging price tag pill */}
                        <span
                          className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full text-[12px] font-bold font-mono-num shadow-sm"
                          style={{ backgroundColor: c.primary, color: c.onPrimary }}
                        >
                          {money(item.priceUsd)}
                        </span>
                      </div>

                      <p
                        className="text-[13px] font-semibold mt-2 text-center truncate w-full px-1"
                        style={{ color: c.text }}
                      >
                        {item.title}
                      </p>
                    </motion.button>
                  );
                })}
              </motion.div>
            </div>

            {/* Accessible Prev / Next rail controls */}
            <div className="mt-2 flex items-center justify-center gap-4">
              <button
                type="button"
                aria-label="Previous item on rail"
                disabled={activeIndex <= 0}
                onClick={(e) => {
                  e.stopPropagation();
                  goIndex(activeIndex - 1);
                }}
                className="w-10 h-10 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-35"
                style={{
                  borderWidth: 1,
                  borderStyle: 'solid',
                  borderColor: subtleBorder,
                  backgroundColor: isDark ? c.card : '#FFFFFF',
                  color: c.text,
                }}
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <span
                className="text-[12px] font-mono-num font-medium"
                aria-live="polite"
                style={{ color: c.grey }}
              >
                {activeIndex + 1} / {filtered.length}
              </span>
              <button
                type="button"
                aria-label="Next item on rail"
                disabled={activeIndex >= filtered.length - 1}
                onClick={(e) => {
                  e.stopPropagation();
                  goIndex(activeIndex + 1);
                }}
                className="w-10 h-10 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-35"
                style={{
                  borderWidth: 1,
                  borderStyle: 'solid',
                  borderColor: subtleBorder,
                  backgroundColor: isDark ? c.card : '#FFFFFF',
                  color: c.text,
                }}
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      ) : effectiveStyle === 'shelf' ? (
        /* DISPLAY SHELF VIEW */
        <div className="space-y-4">
          {Array.from({ length: Math.ceil(filtered.length / 3) }).map((_, rowIdx) => {
            const rowItems = filtered.slice(rowIdx * 3, rowIdx * 3 + 3);
            return (
              <div key={rowIdx} className="space-y-1.5">
                <div className="grid grid-cols-3 gap-2.5 px-1">
                  {rowItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      aria-label={`${item.title}, ${money(item.priceUsd)}`}
                      onClick={(e) => onSelectProduct(item, getTapOrigin(e.currentTarget))}
                      className="text-left group cursor-pointer active:scale-[0.97] transition-transform"
                    >
                      <div
                        className="aspect-square rounded-[14px] overflow-hidden shadow-xs"
                        style={{
                          borderWidth: 1,
                          borderStyle: 'solid',
                          borderColor: subtleBorder,
                          backgroundColor: isDark ? c.card : '#FFFFFF',
                        }}
                      >
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.title}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div
                            className="w-full h-full flex items-center justify-center text-[11px]"
                            style={{ color: c.grey }}
                          >
                            No photo
                          </div>
                        )}
                      </div>
                      <p className="text-[12px] font-semibold mt-1 truncate" style={{ color: c.text }}>
                        {item.title}
                      </p>
                      <p className="text-[12px] font-mono-num font-bold" style={{ color: c.primary }}>
                        {money(item.priceUsd)}
                      </p>
                    </button>
                  ))}
                </div>
                <div
                  className="h-2.5 rounded-full shadow-inner"
                  style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : '#DCE4DE' }}
                />
              </div>
            );
          })}
        </div>
      ) : (
        /* STANDARD GRID VIEW (Default for food, farming, electronics, services, and low-data) */
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-label={`${item.title}, ${money(item.priceUsd)}${
                item.stock <= 0 ? ', out of stock' : ''
              }`}
              onClick={(e) => onSelectProduct(item, getTapOrigin(e.currentTarget))}
              className="rounded-[20px] overflow-hidden text-left cursor-pointer active:scale-[0.98] transition-transform"
              style={{
                borderWidth: 1,
                borderStyle: 'solid',
                borderColor: subtleBorder,
                backgroundColor: isDark ? c.card : '#FFFFFF',
              }}
            >
              <div className="aspect-[4/3] bg-[var(--bg)] border border-[var(--border)] overflow-hidden relative">
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div
                    className="w-full h-full flex items-center justify-center text-[11px]"
                    style={{ color: c.grey }}
                  >
                    No photo
                  </div>
                )}
                {item.stock <= 0 && (
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-600 text-white">
                    Out of stock
                  </span>
                )}
              </div>
              <div className="p-3 space-y-1">
                <p className="text-[14px] font-bold font-mono-num" style={{ color: c.text }}>
                  {money(item.priceUsd)}
                </p>
                <p className="text-[13px] font-medium truncate" style={{ color: c.text }}>
                  {item.title}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
