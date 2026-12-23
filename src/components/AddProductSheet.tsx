import React, { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, Trash2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { BottomSheet, GhostButton, Input, PrimaryButton, Select, Textarea } from './DesignSystem.tsx';
import type { MarketplaceProduct, ProductVariant } from './ProductDetailSheet.tsx';

const PRODUCT_CATEGORIES = ['Food', 'Fashion', 'Tech', 'Beauty', 'Home', 'Agri', 'Other'] as const;
const AREA_OPTIONS = ['Harare CBD', 'Avondale', 'Borrowdale', 'Mbare', 'Chitungwiza', 'Bulawayo', 'Mutare', 'Gweru', 'Masvingo'];
const DRAFT_KEY = 'vusani_add_product_draft_v1';

interface AddProductSheetProps {
  open: boolean;
  origin?: string;
  editingProduct?: MarketplaceProduct | null;
  onClose: () => void;
  onSaved: () => void;
}

/** Compress image to <= 960px wide JPEG before upload so low-data mobile users upload fast. */
async function compressImageFile(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Only JPEG, PNG, or WebP images are allowed.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image must be under 10MB.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read selected image.'));
    reader.readAsDataURL(file);
  });

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export const AddProductSheet: React.FC<AddProductSheetProps> = ({
  open,
  origin = '50% 80%',
  editingProduct,
  onClose,
  onSaved,
}) => {
  const { profile, notify } = useAuth();
  const { theme: c, isDark } = useTheme();
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLInputElement>(null);

  const [photoUrl, setPhotoUrl] = useState('');
  const [backPhotoUrl, setBackPhotoUrl] = useState('');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [costUsd, setCostUsd] = useState('');
  const [stock, setStock] = useState('1');
  const [category, setCategory] = useState('');
  const [location, setLocation] = useState(profile?.city || 'Harare CBD');
  const [description, setDescription] = useState('');
  const [rightsChecked, setRightsChecked] = useState(false);
  const [backgroundClean, setBackgroundClean] = useState(true);
  const [sizesEnabled, setSizesEnabled] = useState(false);
  const [variants, setVariants] = useState<ProductVariant[]>([
    { size: 'S', stock: 2 },
    { size: 'M', stock: 3 },
    { size: 'L', stock: 2 },
    { size: 'XL', stock: 1 },
  ]);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [priceCalcOpen, setPriceCalcOpen] = useState(false);
  const [calcTransport, setCalcTransport] = useState('1');
  const [calcMarginPct, setCalcMarginPct] = useState('30');

  useEffect(() => {
    if (!open) return;
    setErrors({});
    if (editingProduct) {
      setPhotoUrl(editingProduct.imageUrl || '');
      setBackPhotoUrl(editingProduct.backImageUrl || '');
      setName(editingProduct.title || '');
      setPrice(String(editingProduct.priceUsd || ''));
      setCostUsd(editingProduct.costUsd ? String(editingProduct.costUsd) : '');
      setStock(String(editingProduct.stock ?? 1));
      setCategory(editingProduct.category || '');
      setLocation(editingProduct.city || editingProduct.location || profile?.city || 'Harare CBD');
      setDescription(editingProduct.description || '');
      setRightsChecked(true);
      setBackgroundClean(editingProduct.backgroundClean !== false);
      if (Array.isArray(editingProduct.variants) && editingProduct.variants.length > 0) {
        setSizesEnabled(true);
        setVariants(editingProduct.variants);
      } else {
        setSizesEnabled(false);
      }
      return;
    }

    // Load draft if present, otherwise clean blank state (rights unchecked by default!)
    try {
      const saved = window.localStorage.getItem(DRAFT_KEY);
      if (saved) {
        const d = JSON.parse(saved);
        setPhotoUrl(d.photoUrl || '');
        setBackPhotoUrl(d.backPhotoUrl || '');
        setName(d.name || '');
        setPrice(d.price || '');
        setCostUsd(d.costUsd || '');
        setStock(d.stock || '1');
        setCategory(d.category || '');
        setLocation(d.location || profile?.city || 'Harare CBD');
        setDescription(d.description || '');
        setRightsChecked(false);
        return;
      }
    } catch {
      // ignore
    }
    setPhotoUrl('');
    setBackPhotoUrl('');
    setName('');
    setPrice('');
    setCostUsd('');
    setStock('1');
    setCategory('');
    setLocation(profile?.city || 'Harare CBD');
    setDescription('');
    setRightsChecked(false);
    setSizesEnabled(false);
  }, [open, editingProduct, profile?.city]);

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>, target: 'front' | 'back') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      if (target === 'front') {
        setPhotoUrl(compressed);
        setErrors((prev) => ({ ...prev, photo: '' }));
      } else {
        setBackPhotoUrl(compressed);
      }
      notify('Photo attached and compressed for fast upload.', 'success');
    } catch (err: any) {
      setErrors((prev) => ({ ...prev, photo: err?.message || 'Invalid image.' }));
    }
  };

  const handleSaveDraft = () => {
    try {
      window.localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ photoUrl, backPhotoUrl, name, price, costUsd, stock, category, location, description })
      );
      notify('Draft saved on this device.', 'info');
      onClose();
    } catch {
      notify('Draft is too large to save locally (try a smaller photo).', 'error');
    }
  };

  const validate = () => {
    const next: Record<string, string> = {};
    if (!photoUrl) next.photo = 'Add a real product photo before publishing.';
    if (name.trim().length < 2) next.name = 'Enter a product name (at least 2 characters).';
    const priceNum = Number(price);
    if (!price || !Number.isFinite(priceNum) || priceNum <= 0) next.price = 'Enter a valid price above $0.';
    const stockNum = Math.floor(Number(stock));
    if (!Number.isInteger(stockNum) || stockNum < 0) next.stock = 'Stock must be 0 or higher.';
    if (!category) next.category = 'Select a category.';
    if (!rightsChecked) next.rights = 'Please confirm you own the rights to sell this item.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const canPublish =
    Boolean(photoUrl) &&
    name.trim().length >= 2 &&
    Number(price) > 0 &&
    Boolean(category) &&
    rightsChecked &&
    !saving;

  const handlePublish = async () => {
    if (saving || !validate()) return;
    setSaving(true);
    try {
      const priceNum = Number(price);
      const stockNum = sizesEnabled
        ? variants.reduce((s, v) => s + Math.max(0, Math.floor(Number(v.stock || 0))), 0)
        : Math.max(0, Math.floor(Number(stock || 0)));

      if (editingProduct) {
        await apiFetch(`/api/marketplace/listings/${editingProduct.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: name.trim(),
            priceUsd: priceNum,
            costUsd: costUsd ? Number(costUsd) : 0,
            stock: stockNum,
            category,
            city: location,
            location,
            description: description.trim() || name.trim(),
            imageUrl: photoUrl,
            backImageUrl: backPhotoUrl,
            variants: sizesEnabled ? variants : [],
            backgroundClean,
          }),
        });
        notify('Product updated!', 'success');
      } else {
        const res = await apiFetch<{ listing?: { id: number } }>('/api/marketplace/listings', {
          method: 'POST',
          body: JSON.stringify({
            title: name.trim(),
            priceUsd: priceNum,
            stock: stockNum,
            category,
            city: location,
            location,
            description: description.trim() || name.trim(),
            imageUrl: photoUrl,
          }),
        });
        const createdId = Number(res?.listing?.id || 0);
        if (createdId > 0 && (backPhotoUrl || sizesEnabled || costUsd || !backgroundClean)) {
          await apiFetch(`/api/marketplace/listings/${createdId}`, {
            method: 'PATCH',
            body: JSON.stringify({
              backImageUrl: backPhotoUrl,
              variants: sizesEnabled ? variants : [],
              costUsd: costUsd ? Number(costUsd) : 0,
              backgroundClean,
            }),
          }).catch(() => {});
        }
        try {
          window.localStorage.removeItem(DRAFT_KEY);
        } catch {
          // ignore
        }
        notify('Product published to Marketplace!', 'success');
      }
      onSaved();
      onClose();
    } catch (err: any) {
      // Preserve typed data on failure!
      notify(err?.message || 'Could not publish right now. Your details are still saved.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const subtleBorder = isDark ? c.line : '#DDE5DF';

  return (
    <>
      <BottomSheet
        open={open}
        onClose={onClose}
        title={editingProduct ? 'Edit Product' : 'Add Product'}
        origin={origin}
        fullHeight
        hideHeader
        layer="sheet"
        stickyFooter={
          <div className="flex items-center gap-2.5 w-full">
            {!editingProduct && (
              <GhostButton disabled={saving} onClick={handleSaveDraft}>
                Save Draft
              </GhostButton>
            )}
            <PrimaryButton fullWidth loading={saving} disabled={!canPublish} onClick={handlePublish}>
              {editingProduct ? 'Save Changes' : 'Publish Product'}
            </PrimaryButton>
          </div>
        }
      >
        <div className="space-y-4">
          {/* Compact sheet header */}
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[20px] font-bold" style={{ color: c.text }}>
                {editingProduct ? 'Edit Product' : 'Add Product'}
              </h2>
              <p className="text-[12px]" style={{ color: c.grey }}>
                Real photos build trust with buyers
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close add product sheet"
              className="w-10 h-10 rounded-full flex items-center justify-center border cursor-pointer"
              style={{ borderColor: subtleBorder, color: c.text }}
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Photo upload area */}
          <div className="space-y-2">
            <label className="text-[13px] font-semibold block" style={{ color: c.text }}>
              Product photo *
            </label>
            <input ref={galleryRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => handleFilePick(e, 'front')} />
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => handleFilePick(e, 'front')} />
            <input ref={backRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => handleFilePick(e, 'back')} />

            {photoUrl ? (
              <div className="space-y-2">
                <div className="relative aspect-[4/3] w-full rounded-[18px] overflow-hidden border" style={{ borderColor: subtleBorder }}>
                  <img src={photoUrl} alt="Product preview" className="w-full h-full object-cover" />
                </div>
                <div className="flex items-center gap-2">
                  <GhostButton compact onClick={() => galleryRef.current?.click()}>
                    Change
                  </GhostButton>
                  <GhostButton compact onClick={() => setPhotoUrl('')} style={{ color: '#B91C1C' }}>
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </GhostButton>
                  {category === 'Fashion' && (
                    <GhostButton compact onClick={() => backRef.current?.click()}>
                      {backPhotoUrl ? 'Change Back Photo' : '+ Back Photo'}
                    </GhostButton>
                  )}
                </div>
                {category === 'Fashion' && (
                  <label className="flex items-center gap-2 text-[12px] cursor-pointer" style={{ color: c.grey }}>
                    <input
                      type="checkbox"
                      checked={backgroundClean}
                      onChange={(e) => setBackgroundClean(e.target.checked)}
                    />
                    Clean plain background (enables Rail hanger display)
                  </label>
                )}
              </div>
            ) : (
              <div
                className="rounded-[18px] border-2 border-dashed p-5 text-center space-y-3"
                style={{ borderColor: errors.photo ? '#DC2626' : subtleBorder, backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : '#F8FAF8' }}
              >
                <p className="text-[14px] font-semibold" style={{ color: c.text }}>
                  Add real product photo
                </p>
                <p className="text-[12px]" style={{ color: c.grey }}>
                  JPEG, PNG, or WebP · automatically compressed for fast upload
                </p>
                <div className="flex items-center justify-center gap-2">
                  <GhostButton compact onClick={() => cameraRef.current?.click()}>
                    <Camera className="w-4 h-4" /> Camera
                  </GhostButton>
                  <GhostButton compact onClick={() => galleryRef.current?.click()}>
                    <ImagePlus className="w-4 h-4" /> Gallery
                  </GhostButton>
                </div>
              </div>
            )}
            {errors.photo && <p className="text-[12px] text-red-600">{errors.photo}</p>}
          </div>

          {/* Product name */}
          <div className="space-y-1">
            <label className="text-[13px] font-semibold block" style={{ color: c.text }}>
              Product name *
            </label>
            <Input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (errors.name) setErrors((p) => ({ ...p, name: '' }));
              }}
              placeholder="e.g. Organic Honey 500g"
            />
            {errors.name && <p className="text-[12px] text-red-600">{errors.name}</p>}
          </div>

          {/* Price ($) & Stock side-by-side */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1">
                <label className="text-[13px] font-semibold" style={{ color: c.text }}>
                  Price ($) *
                </label>
                <button
                  type="button"
                  onClick={() => setPriceCalcOpen(true)}
                  className="text-[11px] font-semibold cursor-pointer hover:underline whitespace-nowrap"
                  style={{ color: c.primary }}
                >
                  Help me price this
                </button>
              </div>
              <Input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={price}
                onChange={(e) => {
                  setPrice(e.target.value);
                  if (errors.price) setErrors((p) => ({ ...p, price: '' }));
                }}
                placeholder="0.00"
              />
              {errors.price && <p className="text-[12px] text-red-600">{errors.price}</p>}
            </div>

            <div className="space-y-1">
              <label className="text-[13px] font-semibold block" style={{ color: c.text }}>
                Stock quantity *
              </label>
              <Input
                type="number"
                inputMode="numeric"
                min="0"
                value={stock}
                disabled={sizesEnabled}
                onChange={(e) => {
                  setStock(e.target.value);
                  if (errors.stock) setErrors((p) => ({ ...p, stock: '' }));
                }}
                placeholder="1"
              />
              {errors.stock && <p className="text-[12px] text-red-600">{errors.stock}</p>}
            </div>
          </div>

          {/* Category + Location */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[13px] font-semibold block" style={{ color: c.text }}>
                Category *
              </label>
              <Select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  if (errors.category) setErrors((p) => ({ ...p, category: '' }));
                }}
              >
                <option value="">Select category</option>
                {PRODUCT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </Select>
              {errors.category && <p className="text-[12px] text-red-600">{errors.category}</p>}
            </div>

            <div className="space-y-1">
              <label className="text-[13px] font-semibold block" style={{ color: c.text }}>
                Location / Area
              </label>
              <Select value={location} onChange={(e) => setLocation(e.target.value)}>
                {AREA_OPTIONS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {/* Optional wholesale cost for Bundle profit warnings */}
          <div className="space-y-1">
            <label className="text-[13px] font-semibold block" style={{ color: c.text }}>
              Cost per item ($) <span className="font-normal text-[12px]" style={{ color: c.grey }}>(optional, private)</span>
            </label>
            <Input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={costUsd}
              onChange={(e) => setCostUsd(e.target.value)}
              placeholder="Helps warn if bundle discount is below cost"
            />
          </div>

          {/* Fashion Size variants toggle */}
          {category === 'Fashion' && (
            <div className="p-3.5 rounded-[16px] border space-y-3" style={{ borderColor: subtleBorder }}>
              <label className="flex items-center justify-between cursor-pointer text-[13px] font-semibold" style={{ color: c.text }}>
                <span>Track stock by size (S / M / L / XL)</span>
                <input
                  type="checkbox"
                  checked={sizesEnabled}
                  onChange={(e) => setSizesEnabled(e.target.checked)}
                />
              </label>
              {sizesEnabled && (
                <div className="grid grid-cols-4 gap-2">
                  {variants.map((v, idx) => (
                    <div key={v.size || idx} className="space-y-1">
                      <label className="text-[11px] font-semibold block text-center" style={{ color: c.grey }}>
                        {v.size}
                      </label>
                      <Input
                        type="number"
                        min="0"
                        value={String(v.stock)}
                        onChange={(e) => {
                          const val = Math.max(0, Math.floor(Number(e.target.value || 0)));
                          setVariants((prev) => prev.map((it, i) => (i === idx ? { ...it, stock: val } : it)));
                        }}
                        className="text-center px-2"
                        style={{ height: 42 }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Description */}
          <div className="space-y-1">
            <label className="text-[13px] font-semibold block" style={{ color: c.text }}>
              Description
            </label>
            <Textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Size, condition, delivery area..."
            />
          </div>

          {/* Unchecked-by-default Rights checkbox */}
          <div className="space-y-1">
            <label className="flex items-start gap-2.5 text-[12px] cursor-pointer" style={{ color: c.text }}>
              <input
                type="checkbox"
                checked={rightsChecked}
                onChange={(e) => {
                  setRightsChecked(e.target.checked);
                  if (errors.rights) setErrors((p) => ({ ...p, rights: '' }));
                }}
                className="mt-0.5"
              />
              <span>
                I confirm this photo is real, I have the right to sell this item, and it follows Vusani{' '}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setRulesOpen(true);
                  }}
                  className="font-semibold underline cursor-pointer"
                  style={{ color: c.primary }}
                >
                  prohibited-items rules
                </button>
                .
              </span>
            </label>
            {errors.rights && <p className="text-[12px] text-red-600">{errors.rights}</p>}
          </div>
        </div>
      </BottomSheet>

      <BottomSheet
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
        title="Prohibited Items Rules"
        layer="modal"
      >
        <div className="text-[13px] leading-relaxed space-y-2" style={{ color: c.grey }}>
          <p>• No illegal goods, weapons, medicines, alcohol, or tobacco products.</p>
          <p>• No stolen, counterfeit, or misleading items.</p>
          <p>• Product photos must accurately show the real item you are selling.</p>
          <p>• Violations lead to listing removal or account suspension.</p>
        </div>
        <PrimaryButton fullWidth onClick={() => setRulesOpen(false)}>
          Got It
        </PrimaryButton>
      </BottomSheet>

      <BottomSheet
        open={priceCalcOpen}
        onClose={() => setPriceCalcOpen(false)}
        title="Price Calculator"
        subtitle="Protects your profit margin and 2% EcoCash fee"
        layer="modal"
      >
        {(() => {
          const base = Math.max(0, Number(costUsd || 0));
          const transport = Math.max(0, Number(calcTransport || 0));
          const margin = Math.max(0, Number(calcMarginPct || 0)) / 100;
          const totalCost = base + transport;
          const suggested = totalCost > 0 ? Math.ceil(((totalCost * (1 + margin)) / 0.98) * 100) / 100 : 0;
          const estProfit = Math.max(0, suggested * 0.98 - totalCost);
          return (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] font-semibold block mb-1" style={{ color: c.grey }}>
                    Item cost ($)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={costUsd}
                    onChange={(e) => setCostUsd(e.target.value)}
                    placeholder="5.00"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold block mb-1" style={{ color: c.grey }}>
                    Transport ($)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={calcTransport}
                    onChange={(e) => setCalcTransport(e.target.value)}
                    placeholder="1.00"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold block mb-1" style={{ color: c.grey }}>
                    Profit %
                  </label>
                  <Input
                    type="number"
                    min="0"
                    max="300"
                    value={calcMarginPct}
                    onChange={(e) => setCalcMarginPct(e.target.value)}
                    placeholder="30"
                  />
                </div>
              </div>

              <div
                className="p-4 rounded-[14px] border text-center space-y-1"
                style={{ borderColor: subtleBorder, backgroundColor: `${c.primary}10` }}
              >
                <p className="text-[12px]" style={{ color: c.grey }}>
                  Suggested selling price
                </p>
                <p className="text-[28px] font-bold tabular-nums" style={{ color: c.primary }}>
                  ${suggested.toFixed(2)}
                </p>
                <p className="text-[12px] tabular-nums" style={{ color: c.grey }}>
                  Est. profit after 2% fee: ${estProfit.toFixed(2)}
                </p>
              </div>

              <PrimaryButton
                fullWidth
                disabled={suggested <= 0}
                onClick={() => {
                  setPrice(suggested.toFixed(2));
                  setErrors((p) => ({ ...p, price: '' }));
                  setPriceCalcOpen(false);
                }}
              >
                Use ${suggested.toFixed(2)} Price
              </PrimaryButton>
            </div>
          );
        })()}
      </BottomSheet>
    </>
  );
};
