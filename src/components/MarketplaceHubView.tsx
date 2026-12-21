import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Sparkles,
  Tag,
  Upload,
  Utensils,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { getTapOrigin } from '../lib/motion.ts';
import {
  BottomSheet,
  Card,
  EmptyState,
  GhostButton,
  Input,
  PrimaryButton,
  ScreenHeader,
  Select,
  Textarea,
  ToolChipItem,
  ToolChips,
  ToolPanel,
} from './DesignSystem.tsx';

export type MarketplaceSubTab = 'listings' | 'orders' | 'payments' | string;

interface ProductRow {
  id: number;
  sellerUserId: number;
  businessName: string;
  title: string;
  category: string;
  city: string;
  location: string;
  priceUsd: number;
  stock: number;
  description: string;
  imageUrl: string;
  createdAt: string;
}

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

const CATEGORY_CHIPS: Array<ToolChipItem<(typeof CATEGORIES)[number]>> = [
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
  new: 'Paid',
  paid: 'Paid',
  preparing: 'Preparing',
  packed: 'Ready for pickup',
  ready_for_pickup: 'Ready for pickup',
  picked_up: 'Picked up',
  on_the_way: 'On the way',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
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

  // Strictly determined by the logged-in account role — no in-market role switcher
  const isAdmin = profile?.role === 'admin';
  const isSeller = isSellerAccountRole(profile?.role);

  const [buyerTab, setBuyerTab] = useState<'browse' | 'orders'>(() =>
    initialTab === 'orders' ? 'orders' : 'browse'
  );
  const [sellerTab, setSellerTab] = useState<'dashboard' | 'products' | 'orders' | 'earnings'>(() =>
    initialTab === 'orders' ? 'orders' : initialTab === 'payments' ? 'earnings' : 'dashboard'
  );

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

  // Buyer browse filters
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');

  // Product detail / checkout sheet (Buyers only)
  const [selectedProduct, setSelectedProduct] = useState<ProductRow | null>(null);
  const [checkoutOrigin, setCheckoutOrigin] = useState<string>('50% 80%');
  const [checkoutQty, setCheckoutQty] = useState(1);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [ordering, setOrdering] = useState(false);

  // Seller add product sheet (Sellers only)
  const [addOpen, setAddOpen] = useState(false);
  const [addOrigin, setAddOrigin] = useState<string>('50% 80%');
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newStock, setNewStock] = useState('1');
  const [newCategory, setNewCategory] = useState('Food');
  const [newCity, setNewCity] = useState(profile?.city || 'Harare');
  const [newDesc, setNewDesc] = useState('');
  const [newPhotoUrl, setNewPhotoUrl] = useState('');
  const [confirmOwnership, setConfirmOwnership] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  // Admin internal rider status dispatch (Admin only)
  const [adminBusyOrderId, setAdminBusyOrderId] = useState<number | null>(null);

  const subtleBorder = isDark ? c.line : '#E8EDE9';

  const loadMarketplace = useCallback(async () => {
    try {
      const res = await apiFetch<{
        listings?: ProductRow[];
        myListings?: ProductRow[];
        orders?: OrderRow[];
        sellerStats?: SellerStats;
        deliveryFeeUsd?: number;
      }>('/api/marketplace');
      setProducts(Array.isArray(res?.listings) ? res.listings : []);
      setMyProducts(Array.isArray(res?.myListings) ? res.myListings : []);
      setOrders(Array.isArray(res?.orders) ? res.orders : []);
      if (res?.sellerStats) setSellerStats(res.sellerStats);
      if (typeof res?.deliveryFeeUsd === 'number') setDeliveryFee(res.deliveryFeeUsd);
    } catch (err: any) {
      if (!isBackendUnavailableError(err)) {
        notify(err?.message || 'Could not load marketplace.', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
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

  const buyerChips: Array<ToolChipItem<'browse' | 'orders'>> = [
    { id: 'browse', label: 'Explore', icon: Compass },
    { id: 'orders', label: `My Orders (${buyerOrders.length})`, icon: Package },
  ];

  const sellerChips: Array<ToolChipItem<'dashboard' | 'products' | 'orders' | 'earnings'>> = [
    { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
    { id: 'products', label: `My Products (${myProducts.length})`, icon: ShoppingBag },
    { id: 'orders', label: `Orders (${sellerOrders.length})`, icon: ClipboardList },
    { id: 'earnings', label: 'Earnings', icon: Wallet },
  ];

  const handlePhotoUpload = (file: File | null) => {
    if (!file) return;
    if (file.size > 1_800_000) {
      notify('Please pick a photo smaller than 1.8 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setNewPhotoUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceNum = Number(newPrice);
    if (!newName.trim() || !Number.isFinite(priceNum) || priceNum <= 0) {
      notify('Enter a product name and valid price.', 'error');
      return;
    }
    if (!confirmOwnership) {
      notify('Please confirm you own the rights to this product listing and photo.', 'error');
      return;
    }
    setSavingProduct(true);
    try {
      await apiFetch('/api/marketplace/listings', {
        method: 'POST',
        body: JSON.stringify({
          businessName: profile?.displayName || 'Vusani Seller',
          title: newName.trim(),
          category: newCategory,
          city: newCity.trim() || 'Harare',
          priceUsd: priceNum,
          stock: Math.max(0, Math.floor(Number(newStock || 1))),
          description: newDesc.trim() || newName.trim(),
          imageUrl: newPhotoUrl,
        }),
      });
      triggerHaptic('success');
      notify('Product published to Marketplace.', 'success');
      setAddOpen(false);
      setNewName('');
      setNewPrice('');
      setNewStock('1');
      setNewDesc('');
      setNewPhotoUrl('');
      setConfirmOwnership(false);
      await loadMarketplace();
      setSellerTab('products');
    } catch (err: any) {
      notify(err?.message || 'Could not add product.', 'error');
    } finally {
      setSavingProduct(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (!selectedProduct) return;
    setOrdering(true);
    try {
      const res = await apiFetch<{ order: OrderRow }>('/api/marketplace/orders', {
        method: 'POST',
        body: JSON.stringify({
          listingId: selectedProduct.id,
          quantity: checkoutQty,
          deliveryAddress: deliveryAddress.trim(),
        }),
      });
      triggerHaptic('success');
      notify(`Order #${res.order.id} placed. Check status in My Orders.`, 'success');
      setSelectedProduct(null);
      setCheckoutQty(1);
      setDeliveryAddress('');
      await loadMarketplace();
      setBuyerTab('orders');
    } catch (err: any) {
      notify(err?.message || 'Could not place order.', 'error');
    } finally {
      setOrdering(false);
    }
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

  const handleAdminDispatch = async (orderId: number, nextStatus: 'picked_up' | 'on_the_way' | 'delivered') => {
    setAdminBusyOrderId(orderId);
    try {
      await apiFetch(`/api/marketplace/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      notify(`Order #${orderId} marked ${STATUS_LABELS[nextStatus]}.`, 'success');
      await loadMarketplace();
    } catch (err: any) {
      notify(err?.message || 'Dispatch update failed.', 'error');
    } finally {
      setAdminBusyOrderId(null);
    }
  };

  const checkoutProductTotal = selectedProduct ? Number(selectedProduct.priceUsd) * checkoutQty : 0;
  const checkoutTotal = checkoutProductTotal + deliveryFee;

  const headerTitle = isAdmin
    ? 'Marketplace Dispatch'
    : isSeller
      ? 'Seller Dashboard'
      : 'Marketplace';

  const headerSubtitle = isAdmin
    ? 'Internal rider order status management'
    : isSeller
      ? 'Products, orders to prepare, and 10% delivery bonus'
      : 'Browse products and track deliveries';

  return (
    <div className="space-y-4 min-w-0">
      <ScreenHeader
        title={headerTitle}
        subtitle={headerSubtitle}
        action={
          <span
            className="h-[34px] px-3 rounded-full text-[12px] font-medium inline-flex items-center border"
            style={{
              backgroundColor: `${c.primary}18`,
              color: c.primary,
              borderColor: `${c.primary}40`,
            }}
          >
            {isAdmin ? 'Admin' : isSeller ? 'Seller' : 'Buyer'}
          </span>
        }
      />

      {/* =========================== BUYER VIEW (Buyers only) =========================== */}
      {!isSeller && !isAdmin && (
        <div className="space-y-4">
          <ToolChips items={buyerChips} value={buyerTab} onChange={setBuyerTab} ariaLabel="Buyer views" />

          {buyerTab === 'browse' && (
            <ToolPanel panelKey="buyer-browse" className="space-y-3">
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
                  className="pl-10"
                />
              </div>

              <ToolChips
                items={CATEGORY_CHIPS}
                value={category}
                onChange={setCategory}
                ariaLabel="Product categories"
              />

              {loading ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {[0, 1, 2, 3].map((i) => (
                    <Card key={i} className="h-52 animate-pulse" />
                  ))}
                </div>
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
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {filteredProducts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={(e) => {
                        setCheckoutOrigin(getTapOrigin(e.currentTarget));
                        setSelectedProduct(p);
                        setCheckoutQty(1);
                      }}
                      className="text-left flex flex-col cursor-pointer min-w-0 transition-transform duration-200 ease-out active:scale-[0.98]"
                    >
                      <Card padded={false} className="overflow-hidden flex flex-col w-full h-full">
                        <div className="w-full aspect-[4/3] bg-black/5 flex items-center justify-center overflow-hidden">
                          {p.imageUrl ? (
                            <img src={p.imageUrl} alt={p.title} className="w-full h-full object-cover" />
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
                    </button>
                  ))}
                </div>
              )}
            </ToolPanel>
          )}

          {buyerTab === 'orders' && (
            <ToolPanel panelKey="buyer-orders" className="space-y-3">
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
                buyerOrders.map((o) => {
                  const stepIdx = Math.max(
                    0,
                    ORDER_STEPS.indexOf(o.status === 'packed' ? 'ready_for_pickup' : o.status)
                  );
                  return (
                    <Card key={o.id} className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[16px] font-semibold truncate" style={{ color: c.text }}>
                            #{o.id} · {o.listingTitle} × {o.quantity}
                          </p>
                          <p className="text-[12px]" style={{ color: c.grey }}>
                            Product {money(o.amountUsd)} + Delivery {money(o.deliveryFeeUsd)} ={' '}
                            <strong style={{ color: c.text }}>{money(o.totalUsd)}</strong>
                          </p>
                          {o.deliveryAddress && (
                            <p className="text-[12px] mt-0.5 truncate" style={{ color: c.grey }}>
                              Delivery to: {o.deliveryAddress}
                            </p>
                          )}
                        </div>
                        <span
                          className="text-[12px] font-semibold px-3 py-1 rounded-full shrink-0"
                          style={{ backgroundColor: `${c.primary}1A`, color: c.primary }}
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
                                className="h-1.5 rounded-full"
                                style={{ backgroundColor: filled ? c.primary : subtleBorder }}
                              />
                              <p className="text-[11px] truncate" style={{ color: filled ? c.text : c.grey }}>
                                {label}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </Card>
                  );
                })
              )}
            </ToolPanel>
          )}
        </div>
      )}

      {/* =========================== SELLER VIEW (Sellers only) =========================== */}
      {isSeller && !isAdmin && (
        <div className="space-y-4">
          <ToolChips items={sellerChips} value={sellerTab} onChange={setSellerTab} ariaLabel="Seller views" />

          {sellerTab === 'dashboard' && (
            <ToolPanel panelKey="seller-dashboard" className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Card>
                  <p className="text-[12px]" style={{ color: c.grey }}>
                    Today sales
                  </p>
                  <p className="text-[24px] font-bold tabular-nums mt-1" style={{ color: c.text }}>
                    {money(sellerStats.todaySalesUsd)}
                  </p>
                </Card>
                <Card>
                  <p className="text-[12px]" style={{ color: c.grey }}>
                    Delivery bonus 10%
                  </p>
                  <p className="text-[24px] font-bold tabular-nums mt-1" style={{ color: c.primary }}>
                    {money(sellerStats.todayDeliveryBonusUsd)}
                  </p>
                </Card>
              </div>

              <PrimaryButton
                fullWidth
                onClick={(e) => {
                  setAddOrigin(getTapOrigin(e.currentTarget));
                  setAddOpen(true);
                }}
              >
                <Plus className="w-4 h-4" />
                Add product
              </PrimaryButton>

              <Card className="space-y-2 text-[14px]">
                <p className="text-[16px] font-semibold">How every sale pays you</p>
                <div className="grid grid-cols-2 gap-y-1.5 text-[13px]">
                  <span style={{ color: c.grey }}>Product</span>
                  <span className="text-right font-medium tabular-nums">$10.00</span>
                  <span style={{ color: c.grey }}>Delivery</span>
                  <span className="text-right font-medium tabular-nums">$2.00</span>
                  <span style={{ color: c.grey }}>Customer pays</span>
                  <span className="text-right font-semibold tabular-nums">$12.00</span>
                  <span style={{ color: c.primary }}>Seller gets</span>
                  <span className="text-right font-semibold tabular-nums" style={{ color: c.primary }}>
                    $10.00 + $0.20 bonus
                  </span>
                  <span style={{ color: c.grey }}>Vusani keeps delivery</span>
                  <span className="text-right font-medium tabular-nums">$1.80</span>
                </div>
              </Card>

              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between">
                  <p className="text-[16px] font-semibold" style={{ color: c.text }}>
                    Orders to prepare ({sellerStats.pendingPrepareCount})
                  </p>
                  <GhostButton compact onClick={() => setSellerTab('orders')}>
                    View all
                  </GhostButton>
                </div>
                {sellerOrders.filter((o) => ['new', 'paid', 'preparing'].includes(o.status)).length === 0 ? (
                  <Card>
                    <p className="text-[14px]" style={{ color: c.grey }}>
                      No orders waiting to be prepared right now.
                    </p>
                  </Card>
                ) : (
                  sellerOrders
                    .filter((o) => ['new', 'paid', 'preparing'].includes(o.status))
                    .slice(0, 3)
                    .map((o) => (
                      <Card key={o.id} className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[14px] font-semibold" style={{ color: c.text }}>
                            Order #{o.id} · {o.listingTitle} × {o.quantity}
                          </p>
                          <p className="text-[12px]" style={{ color: c.grey }}>
                            Product {money(o.amountUsd)} + Bonus {money(o.sellerDeliveryBonusUsd)}
                          </p>
                        </div>
                        <PrimaryButton onClick={() => handleReadyForPickup(o.id)}>
                          Ready for pickup
                        </PrimaryButton>
                      </Card>
                    ))
                )}
              </div>
            </ToolPanel>
          )}

          {sellerTab === 'products' && (
            <ToolPanel panelKey="seller-products" className="space-y-3">
              <PrimaryButton
                onClick={(e) => {
                  setAddOrigin(getTapOrigin(e.currentTarget));
                  setAddOpen(true);
                }}
              >
                <Plus className="w-4 h-4" />
                Add product
              </PrimaryButton>

              {myProducts.length === 0 ? (
                <EmptyState
                  icon={ShoppingBag}
                  title="No products listed yet"
                  description="Add your first product with a real photo, price, and stock count."
                />
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {myProducts.map((p) => (
                    <Card key={p.id} padded={false} className="overflow-hidden flex flex-col">
                      <div className="w-full aspect-[4/3] bg-black/5 flex items-center justify-center overflow-hidden">
                        {p.imageUrl ? (
                          <img src={p.imageUrl} alt={p.title} className="w-full h-full object-cover" />
                        ) : (
                          <ShoppingBag className="w-6 h-6" style={{ color: c.grey }} />
                        )}
                      </div>
                      <div className="p-3 space-y-0.5">
                        <p className="text-[14px] font-semibold truncate" style={{ color: c.text }}>
                          {p.title}
                        </p>
                        <p className="text-[14px] font-bold tabular-nums" style={{ color: c.primary }}>
                          {money(p.priceUsd)}
                        </p>
                        <p className="text-[12px]" style={{ color: c.grey }}>
                          Stock: {p.stock} · {p.city || p.location}
                        </p>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </ToolPanel>
          )}

          {sellerTab === 'orders' && (
            <ToolPanel panelKey="seller-orders" className="space-y-3">
              {sellerOrders.length === 0 ? (
                <EmptyState
                  icon={ClipboardList}
                  title="No customer orders yet"
                  description="Incoming buyer orders will appear here ready for pickup."
                />
              ) : (
                sellerOrders.map((o) => {
                  const canMarkReady = ['new', 'paid', 'preparing'].includes(o.status);
                  return (
                    <Card key={o.id} className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-[16px] font-semibold" style={{ color: c.text }}>
                            Order #{o.id} · {o.listingTitle} × {o.quantity}
                          </p>
                          <p className="text-[12px]" style={{ color: c.grey }}>
                            Product {money(o.amountUsd)} + Delivery bonus 10% {money(o.sellerDeliveryBonusUsd)}
                          </p>
                        </div>
                        <span
                          className="text-[12px] font-semibold px-3 py-1 rounded-full"
                          style={{ backgroundColor: `${c.primary}1A`, color: c.primary }}
                        >
                          {STATUS_LABELS[o.status] || o.status}
                        </span>
                      </div>
                      {canMarkReady ? (
                        <PrimaryButton onClick={() => handleReadyForPickup(o.id)}>
                          <CheckCircle2 className="w-4 h-4" />
                          Ready for Vusani pickup
                        </PrimaryButton>
                      ) : (
                        <p className="text-[12px]" style={{ color: c.grey }}>
                          Vusani internal rider handles pickup and delivery.
                        </p>
                      )}
                    </Card>
                  );
                })
              )}
            </ToolPanel>
          )}

          {sellerTab === 'earnings' && (
            <ToolPanel panelKey="seller-earnings" className="space-y-3">
              <Card className="space-y-3">
                <p className="text-[12px]" style={{ color: c.grey }}>
                  Total seller earnings
                </p>
                <p className="text-[28px] font-bold tabular-nums leading-none" style={{ color: c.text }}>
                  {money(sellerStats.totalSellerEarningsUsd)}
                </p>
                <div className="pt-3 border-t space-y-2 text-[14px]" style={{ borderColor: subtleBorder }}>
                  <div className="flex items-center justify-between">
                    <span style={{ color: c.grey }}>Product money</span>
                    <span className="font-semibold tabular-nums" style={{ color: c.text }}>
                      {money(sellerStats.totalProductEarningsUsd)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: c.primary }}>10% delivery bonus</span>
                    <span className="font-semibold tabular-nums" style={{ color: c.primary }}>
                      + {money(sellerStats.totalDeliveryBonusUsd)}
                    </span>
                  </div>
                </div>
              </Card>

              <Card className="space-y-1 text-[14px]">
                <p className="text-[16px] font-semibold" style={{ color: c.text }}>
                  Example order breakdown
                </p>
                <p style={{ color: c.grey }}>Product $10.00 · Delivery $2.00 · Customer pays $12.00</p>
                <p style={{ color: c.primary }}>Seller gets product money + $0.20 delivery bonus</p>
                <p style={{ color: c.grey }}>Vusani keeps $1.80 delivery</p>
              </Card>
            </ToolPanel>
          )}
        </div>
      )}

      {/* =========================== ADMIN DISPATCH VIEW (Admin only) =========================== */}
      {isAdmin && (
        <Card className="space-y-3">
          <p className="text-[16px] font-semibold" style={{ color: c.text }}>
            Internal Rider Dispatch
          </p>
          {orders.length === 0 ? (
            <EmptyState
              icon={Package}
              title="No active orders"
              description="Orders awaiting rider dispatch will appear here."
            />
          ) : (
            <div className="space-y-3">
              {orders.map((o) => (
                <div
                  key={o.id}
                  className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b last:border-b-0 last:pb-0 text-[12px]"
                  style={{ borderColor: subtleBorder }}
                >
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold truncate" style={{ color: c.text }}>
                      #{o.id} · {o.listingTitle} × {o.quantity}
                    </p>
                    <p style={{ color: c.grey }}>
                      Status: {STATUS_LABELS[o.status] || o.status}
                      {o.deliveryAddress ? ` · ${o.deliveryAddress}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(['picked_up', 'on_the_way', 'delivered'] as const).map((st) => (
                      <GhostButton
                        key={st}
                        compact
                        disabled={adminBusyOrderId === o.id}
                        onClick={() => handleAdminDispatch(o.id, st)}
                      >
                        {STATUS_LABELS[st]}
                      </GhostButton>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* ==================== CHECKOUT BOTTOM SHEET (Buyers only) ==================== */}
      <BottomSheet
        open={!isSeller && !isAdmin && Boolean(selectedProduct)}
        onClose={() => setSelectedProduct(null)}
        title="Checkout"
        subtitle={
          selectedProduct
            ? `${selectedProduct.businessName} · ${selectedProduct.city || selectedProduct.location}`
            : undefined
        }
        origin={checkoutOrigin}
      >
        {selectedProduct && (
          <div className="space-y-4">
            {selectedProduct.imageUrl && (
              <img
                src={selectedProduct.imageUrl}
                alt={selectedProduct.title}
                className="w-full h-48 object-cover rounded-[16px]"
              />
            )}

            <div>
              <h3 className="text-[18px] font-bold" style={{ color: c.text }}>
                {selectedProduct.title}
              </h3>
              <p className="text-[12px]" style={{ color: c.grey }}>
                {selectedProduct.stock} in stock
              </p>
              {selectedProduct.description && (
                <p className="text-[14px] mt-1.5 leading-relaxed" style={{ color: c.text }}>
                  {selectedProduct.description}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-[14px] font-medium">Quantity</span>
              <div className="inline-flex items-center gap-3">
                <GhostButton
                  compact
                  aria-label="Decrease quantity"
                  onClick={() => setCheckoutQty((q) => Math.max(1, q - 1))}
                >
                  −
                </GhostButton>
                <span className="font-semibold tabular-nums min-w-[20px] text-center">{checkoutQty}</span>
                <GhostButton
                  compact
                  aria-label="Increase quantity"
                  onClick={() =>
                    setCheckoutQty((q) =>
                      selectedProduct.stock > 0 ? Math.min(selectedProduct.stock, q + 1) : q + 1
                    )
                  }
                >
                  +
                </GhostButton>
              </div>
            </div>

            <Input
              type="text"
              maxLength={240}
              placeholder="Delivery address / landmark"
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
            />

            <Card className="space-y-1.5 text-[14px]">
              <div className="flex justify-between">
                <span style={{ color: c.grey }}>Product</span>
                <span className="tabular-nums font-medium">{money(checkoutProductTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: c.grey }}>Delivery fee</span>
                <span className="tabular-nums font-medium">{money(deliveryFee)}</span>
              </div>
              <div
                className="flex justify-between pt-2 border-t font-bold text-[15px]"
                style={{ borderColor: subtleBorder }}
              >
                <span>Total</span>
                <span className="tabular-nums" style={{ color: c.primary }}>
                  {money(checkoutTotal)}
                </span>
              </div>
            </Card>

            <PrimaryButton
              fullWidth
              disabled={ordering || selectedProduct.stock <= 0}
              onClick={handlePlaceOrder}
            >
              {selectedProduct.stock <= 0
                ? 'Out of stock'
                : ordering
                  ? 'Placing order...'
                  : `Place Order · ${money(checkoutTotal)}`}
            </PrimaryButton>
          </div>
        )}
      </BottomSheet>

      {/* ==================== SELLER ADD PRODUCT SHEET (Sellers only) ==================== */}
      <BottomSheet
        open={isSeller && !isAdmin && addOpen}
        onClose={() => setAddOpen(false)}
        title="Add product"
        subtitle="Upload a real photo, set price, and publish stock"
        origin={addOrigin}
      >
        <form onSubmit={handleAddProduct} className="space-y-3">
          <input
            ref={photoInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => handlePhotoUpload(e.target.files?.[0] || null)}
          />
          <button
            type="button"
            onClick={() => photoInputRef.current?.click()}
            style={{ borderColor: isDark ? c.line : '#DDE5DF' }}
            className="w-full h-36 rounded-[14px] border border-dashed flex flex-col items-center justify-center overflow-hidden gap-1.5 cursor-pointer"
          >
            {newPhotoUrl ? (
              <img src={newPhotoUrl} alt="Product preview" className="w-full h-full object-cover" />
            ) : (
              <>
                <Upload className="w-5 h-5" style={{ color: c.primary }} />
                <span className="text-[13px] font-medium" style={{ color: c.grey }}>
                  Upload JPEG, PNG, or WebP photo
                </span>
              </>
            )}
          </button>

          <Input
            type="text"
            required
            maxLength={120}
            placeholder="Product name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />

          <div className="grid grid-cols-2 gap-3">
            <Input
              type="number"
              required
              min="0.01"
              step="0.01"
              placeholder="Price ($)"
              value={newPrice}
              onChange={(e) => setNewPrice(e.target.value)}
            />
            <Input
              type="number"
              required
              min="0"
              step="1"
              placeholder="Stock"
              value={newStock}
              onChange={(e) => setNewStock(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Select
              aria-label="Product category"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
            >
              {CATEGORIES.filter((k) => k !== 'All').map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </Select>
            <Input
              type="text"
              maxLength={80}
              placeholder="City"
              value={newCity}
              onChange={(e) => setNewCity(e.target.value)}
            />
          </div>

          <Textarea
            rows={2}
            maxLength={1500}
            placeholder="Short description (optional)"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
          />

          <label className="flex items-start gap-2.5 text-[12px] cursor-pointer" style={{ color: c.grey }}>
            <input
              type="checkbox"
              checked={confirmOwnership}
              onChange={(e) => setConfirmOwnership(e.target.checked)}
              className="mt-0.5 w-4 h-4 shrink-0"
            />
            <span>
              I confirm I own the rights to this product photo and description, and it follows Vusani prohibited-items rules.
            </span>
          </label>

          <PrimaryButton type="submit" fullWidth disabled={savingProduct}>
            {savingProduct ? 'Publishing...' : 'Publish product'}
          </PrimaryButton>
        </form>
      </BottomSheet>
    </div>
  );
};

export default MarketplaceHubView;
