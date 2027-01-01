import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Camera, ImagePlus, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { MOTION, usePrefersReducedMotion } from '../lib/motion.ts';
import { FullScreenSheet } from './FullScreenSheet.tsx';
import { GhostButton, Input, PrimaryButton, Select, Textarea } from './DesignSystem.tsx';
import { ToggleSwitch } from './ToggleSwitch.tsx';
import type { MarketplaceProduct, ProductVariant } from './ProductDetailSheet.tsx';

const STEPS = ['Photo', 'Name', 'Price', 'Category', 'Publish'] as const;
const PRODUCT_CATEGORIES = ['Food', 'Fashion', 'Tech', 'Beauty', 'Home', 'Agri', 'Services', 'Other'] as const;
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
  const mime = (file.type || '').toLowerCase();
  const isImageByExt = /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i.test(file.name || '');
  const isAllowedImage =
    mime === 'image/jpeg' ||
    mime === 'image/jpg' ||
    mime === 'image/png' ||
    mime === 'image/webp' ||
    mime === 'image/gif' ||
    mime.startsWith('image/') ||
    (!mime && isImageByExt);

  if (!isAllowedImage) {
    throw new Error('Only image files (JPEG, PNG, or WebP) are allowed.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image must be under 10MB.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error('Photo read timed out. Please try again.'));
    }, 10000);
    const reader = new FileReader();
    reader.onload = () => {
      window.clearTimeout(timer);
      const result = String(reader.result || '');
      if (!result) {
        reject(new Error('Could not read selected image.'));
        return;
      }
      resolve(result);
    };
    reader.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('Could not read selected image.'));
    };
    reader.readAsDataURL(file);
  });

  return new Promise<string>((resolve) => {
    const timer = window.setTimeout(() => resolve(dataUrl), 8000);
    const img = new Image();
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const maxDim = 960;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((img.width || maxDim) * scale));
        canvas.height = Math.max(1, Math.round((img.height || maxDim) * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(dataUrl);
    };
    img.src = dataUrl;
  });
}

export const AddProductSheet: React.FC<AddProductSheetProps> = ({
  open,
  editingProduct,
  onClose,
  onSaved,
}) => {
  const { profile, notify } = useAuth();
  const { theme: c, isDark } = useTheme();
  const reduced = usePrefersReducedMotion();
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState(0); // 0..4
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
  const [photoUploading, setPhotoUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [priceCalcOpen, setPriceCalcOpen] = useState(false);
  const [calcTransport, setCalcTransport] = useState('1');
  const [calcMarginPct, setCalcMarginPct] = useState('30');
  const prevOpenRef = useRef(false);
  const prevEditIdRef = useRef<number | null>(null);

  const hasPhoto = photoUrl.trim().length > 0;

  useEffect(() => {
    const currentEditId = editingProduct?.id ?? null;
    const justOpened = open && !prevOpenRef.current;
    const editTargetChanged = open && currentEditId !== prevEditIdRef.current;
    prevOpenRef.current = open;
    prevEditIdRef.current = currentEditId;

    if (!open) {
      setPhotoUploading(false);
      return;
    }
    if (!justOpened && !editTargetChanged) return;

    setStep(0);
    setErrors({});
    setPhotoUploading(false);
    setRulesOpen(false);
    setPriceCalcOpen(false);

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
    if (target === 'front') {
      setPhotoUploading(true);
      setErrors((prev) => ({ ...prev, photo: '' }));
    }
    try {
      const compressed = await compressImageFile(file);
      if (target === 'front') {
        setPhotoUrl(compressed);
        setErrors((prev) => ({ ...prev, photo: '' }));
      } else {
        setBackPhotoUrl(compressed);
      }
      notify('Photo added.', 'success');
    } catch (err: any) {
      setErrors((prev) => ({ ...prev, photo: err?.message || 'Could not add photo. Try another image.' }));
    } finally {
      if (target === 'front') {
        setPhotoUploading(false);
      }
    }
  };

  const handleSaveDraft = () => {
    try {
      window.localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ photoUrl, backPhotoUrl, name, price, costUsd, stock, category, location, description })
      );
      notify('Draft saved.', 'info');
      onClose();
    } catch {
      notify('Draft is too large to save locally (try a smaller photo).', 'error');
    }
  };

  const validateStep = (idx: number): boolean => {
    const next: Record<string, string> = {};
    if (idx === 0 && !hasPhoto) {
      next.photo = 'Add a photo before continuing.';
    }
    if (idx === 1 && name.trim().length < 2) {
      next.name = 'Enter a product name.';
    }
    if (idx === 2) {
      const priceNum = Number(price);
      if (!price || !Number.isFinite(priceNum) || priceNum <= 0) {
        next.price = 'Enter a price above $0.';
      }
      const stockNum = Math.floor(Number(stock));
      if (!sizesEnabled && (!Number.isInteger(stockNum) || stockNum < 0)) {
        next.stock = 'Stock must be 0 or higher.';
      }
    }
    if (idx === 3 && !category) {
      next.category = 'Choose a category.';
    }
    if (idx === 4 && !rightsChecked) {
      next.rights = 'Confirm ownership before publishing.';
    }
    setErrors((prev) => ({ ...prev, ...next }));
    return Object.keys(next).length === 0;
  };

  const handleNext = () => {
    if (step === 0 && photoUploading) return;
    if (!validateStep(step)) return;
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const handleBack = () => {
    if (step > 0) {
      setStep((s) => s - 1);
    } else {
      onClose();
    }
  };

  const handlePublish = async () => {
    for (let i = 0; i < STEPS.length; i += 1) {
      if (!validateStep(i)) {
        setStep(i);
        return;
      }
    }
    if (saving) return;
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
        notify('Product updated.', 'success');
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
        notify('Product published.', 'success');
      }
      onSaved();
      onClose();
    } catch (err: any) {
      notify(err?.message || 'Could not publish right now. Your details are saved.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const subtleBorder = isDark ? 'rgba(255,255,255,0.1)' : '#E5E9E6';
  const progressPct = ((step + 1) / STEPS.length) * 100;

  return (
    <>
      <FullScreenSheet
        open={open}
        onClose={handleBack}
        title={editingProduct ? 'Edit Product' : 'Add Product'}
        subtitle={`Step ${step + 1} of ${STEPS.length} · ${STEPS[step]}`}
        maxWidthClass="max-w-xl"
        headerRight={
          !editingProduct ? (
            <button
              type="button"
              onClick={handleSaveDraft}
              className="text-[13.5px] font-medium px-2 h-10 cursor-pointer hover:underline"
              style={{ color: c.primary }}
            >
              Save draft
            </button>
          ) : undefined
        }
        stickyFooter={
          step < STEPS.length - 1 ? (
            <div className="flex items-center gap-2.5">
              {step > 0 && (
                <GhostButton onClick={handleBack} className="rounded-full shrink-0">
                  Back
                </GhostButton>
              )}
              <PrimaryButton
                fullWidth
                loading={step === 0 && photoUploading}
                loadingLabel="Uploading..."
                disabled={step === 0 && !photoUploading && !hasPhoto}
                disabledReason={step === 0 && !hasPhoto ? 'Add a photo before continuing.' : undefined}
                onClick={handleNext}
                className="rounded-full"
              >
                Continue to {STEPS[step + 1]}
              </PrimaryButton>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              <GhostButton onClick={handleBack} className="rounded-full shrink-0">
                Back
              </GhostButton>
              <PrimaryButton
                fullWidth
                loading={saving}
                disabled={!rightsChecked || saving}
                onClick={handlePublish}
                className="rounded-full"
              >
                {editingProduct ? 'Save Changes' : 'Publish'}
              </PrimaryButton>
            </div>
          )
        }
      >
        <input ref={galleryRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => handleFilePick(e, 'front')} />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => handleFilePick(e, 'front')} />
        <input ref={backRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => handleFilePick(e, 'back')} />

        {/* Clean 5-step progress indicator */}
        <div className="mb-8 space-y-2.5">
          <div className="w-full h-1 rounded-full bg-black/[0.08] dark:bg-white/10 overflow-hidden">
            <div
              className="h-full origin-left rounded-full"
              style={{
                backgroundColor: c.primary,
                transform: `scaleX(${progressPct / 100})`,
                transition: reduced ? 'none' : 'transform 260ms cubic-bezier(0.22,1,0.36,1)',
              }}
            />
          </div>
          <div className="grid grid-cols-5 text-[11px] font-medium">
            {STEPS.map((label, i) => (
              <button
                key={label}
                type="button"
                onClick={() => {
                  if (i <= step) setStep(i);
                }}
                className="text-left cursor-pointer disabled:cursor-default"
                style={{
                  color: i === step ? c.primary : i < step ? c.text : c.grey,
                  fontWeight: i === step ? 600 : 500,
                }}
              >
                {i + 1}. {label}
              </button>
            ))}
          </div>
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={`step-${step}`}
            initial={reduced ? { opacity: 0 } : { opacity: 0, x: 14 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, x: -10 }}
            transition={{ duration: reduced ? MOTION.reduced : 0.2, ease: MOTION.easing }}
            className="space-y-5"
          >
            {/* Step 1: Photo */}
            {step === 0 && (
              <div className="space-y-4">
                <div className="space-y-1">
                  <h1 className="text-[26px] font-semibold tracking-[-0.025em]" style={{ color: c.text }}>
                    Add a photo
                  </h1>
                  <p className="text-[14px]" style={{ color: c.grey }}>
                    Clear, real photos sell faster.
                  </p>
                </div>

                {photoUrl ? (
                  <div className="space-y-3">
                    <div className="relative aspect-[4/3] w-full rounded-[20px] overflow-hidden border" style={{ borderColor: subtleBorder }}>
                      <img src={photoUrl} alt="Product preview" className="w-full h-full object-cover" />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <GhostButton compact disabled={photoUploading} onClick={() => galleryRef.current?.click()}>
                        {photoUploading ? 'Uploading...' : 'Change'}
                      </GhostButton>
                      <GhostButton compact onClick={() => backRef.current?.click()}>
                        {backPhotoUrl ? 'Change back photo' : '+ Back photo'}
                      </GhostButton>
                      <GhostButton compact onClick={() => setPhotoUrl('')} style={{ color: '#B91C1C' }}>
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </GhostButton>
                    </div>
                  </div>
                ) : (
                  <div
                    className="rounded-[20px] border-2 border-dashed p-10 text-center space-y-4"
                    style={{
                      borderColor: errors.photo ? '#DC2626' : subtleBorder,
                      backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : '#F8FAF8',
                    }}
                  >
                    <p className="text-[15px] font-medium" style={{ color: c.text }}>
                      {photoUploading ? 'Uploading photo...' : 'Take or choose a photo'}
                    </p>
                    <div className="flex items-center justify-center gap-2.5">
                      <PrimaryButton
                        loading={photoUploading}
                        loadingLabel="Uploading..."
                        onClick={() => cameraRef.current?.click()}
                        className="rounded-full"
                      >
                        <Camera className="w-4 h-4" /> Camera
                      </PrimaryButton>
                      <GhostButton
                        disabled={photoUploading}
                        onClick={() => galleryRef.current?.click()}
                        className="rounded-full"
                      >
                        <ImagePlus className="w-4 h-4" /> Gallery
                      </GhostButton>
                    </div>
                  </div>
                )}
                {errors.photo && <p className="text-[13px] text-red-600">{errors.photo}</p>}
              </div>
            )}

            {/* Step 2: Name */}
            {step === 1 && (
              <div className="space-y-5">
                <div className="space-y-1">
                  <h1 className="text-[26px] font-semibold tracking-[-0.025em]" style={{ color: c.text }}>
                    Name your listing
                  </h1>
                  <p className="text-[14px]" style={{ color: c.grey }}>
                    Keep it short and clear.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[13px] font-medium block" style={{ color: c.grey }}>
                    Name
                  </label>
                  <Input
                    autoFocus
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (errors.name) setErrors((p) => ({ ...p, name: '' }));
                    }}
                    placeholder="e.g. Organic Honey 500g"
                  />
                  {errors.name && <p className="text-[13px] text-red-600">{errors.name}</p>}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[13px] font-medium block" style={{ color: c.grey }}>
                    Short description (optional)
                  </label>
                  <Textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Size, condition, or what is included"
                  />
                </div>
              </div>
            )}

            {/* Step 3: Price */}
            {step === 2 && (
              <div className="space-y-5">
                <div className="space-y-1">
                  <h1 className="text-[26px] font-semibold tracking-[-0.025em]" style={{ color: c.text }}>
                    Set your price
                  </h1>
                  <p className="text-[14px]" style={{ color: c.grey }}>
                    In USD. Update anytime.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[13px] font-medium" style={{ color: c.grey }}>
                      Price ($)
                    </label>
                    <button
                      type="button"
                      onClick={() => setPriceCalcOpen(true)}
                      className="text-[12.5px] font-medium cursor-pointer hover:underline"
                      style={{ color: c.primary }}
                    >
                      Price Calculator
                    </button>
                  </div>
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    autoFocus
                    value={price}
                    onChange={(e) => {
                      setPrice(e.target.value);
                      if (errors.price) setErrors((p) => ({ ...p, price: '' }));
                    }}
                    placeholder="0.00"
                  />
                  {errors.price && <p className="text-[13px] text-red-600">{errors.price}</p>}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[13px] font-medium block" style={{ color: c.grey }}>
                      Quantity available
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
                    {errors.stock && <p className="text-[13px] text-red-600">{errors.stock}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[13px] font-medium block" style={{ color: c.grey }}>
                      Your cost (optional)
                    </label>
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      value={costUsd}
                      onChange={(e) => setCostUsd(e.target.value)}
                      placeholder="0.00"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Step 4: Category */}
            {step === 3 && (
              <div className="space-y-5">
                <div className="space-y-1">
                  <h1 className="text-[26px] font-semibold tracking-[-0.025em]" style={{ color: c.text }}>
                    Choose a category
                  </h1>
                  <p className="text-[14px]" style={{ color: c.grey }}>
                    Helps buyers find your listing.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {PRODUCT_CATEGORIES.map((cat) => {
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setCategory(cat);
                          if (errors.category) setErrors((p) => ({ ...p, category: '' }));
                        }}
                        className="h-12 px-4 rounded-xl border text-[14.5px] font-medium text-left cursor-pointer transition-colors"
                        style={{
                          borderColor: active ? c.primary : subtleBorder,
                          backgroundColor: active ? c.primary : 'transparent',
                          color: active ? c.onPrimary : c.text,
                        }}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
                {errors.category && <p className="text-[13px] text-red-600">{errors.category}</p>}

                <div className="space-y-1.5 pt-2">
                  <label className="text-[13px] font-medium block" style={{ color: c.grey }}>
                    Area
                  </label>
                  <Select value={location} onChange={(e) => setLocation(e.target.value)}>
                    {AREA_OPTIONS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </Select>
                </div>

                {category === 'Fashion' && (
                  <div className="p-4 rounded-2xl border space-y-3" style={{ borderColor: subtleBorder }}>
                    <div
                      onClick={() => setSizesEnabled(!sizesEnabled)}
                      className="flex items-center justify-between gap-3 cursor-pointer select-none text-[13.5px] font-medium"
                      style={{ color: c.text }}
                    >
                      <span>Track stock by size (S–XL)</span>
                      <ToggleSwitch
                        checked={sizesEnabled}
                        onChange={(next) => setSizesEnabled(next)}
                        label="Track stock by size (S–XL)"
                      />
                    </div>
                    {sizesEnabled && (
                      <div className="grid grid-cols-4 gap-2">
                        {variants.map((v, idx) => (
                          <div key={v.size || idx} className="space-y-1">
                            <label className="text-[11px] font-medium block text-center" style={{ color: c.grey }}>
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
                    <div
                      onClick={() => setBackgroundClean(!backgroundClean)}
                      className="flex items-center gap-2.5 text-[12.5px] cursor-pointer select-none"
                      style={{ color: c.grey }}
                    >
                      <ToggleSwitch
                        checked={backgroundClean}
                        onChange={(next) => setBackgroundClean(next)}
                        label="Clean background (Rail display)"
                      />
                      <span>Clean background (Rail display)</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Step 5: Publish */}
            {step === 4 && (
              <div className="space-y-5">
                <div className="space-y-1">
                  <h1 className="text-[26px] font-semibold tracking-[-0.025em]" style={{ color: c.text }}>
                    Ready to publish
                  </h1>
                  <p className="text-[14px]" style={{ color: c.grey }}>
                    Review your listing before going live.
                  </p>
                </div>

                <div className="space-y-3">
                  {photoUrl && (
                    <div className="aspect-[16/10] w-full rounded-[12px] bg-black/5 overflow-hidden">
                      <img src={photoUrl} alt={name} className="w-full h-full object-cover" />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-[18px] font-semibold truncate" style={{ color: c.text }}>
                        {name || 'Untitled'}
                      </p>
                      <p className="text-[18px] font-semibold font-mono-num shrink-0" style={{ color: c.primary }}>
                        ${Number(price || 0).toFixed(2)}
                      </p>
                    </div>
                    <p className="text-[13px]" style={{ color: c.grey }}>
                      {category || 'Uncategorized'} · {location}
                    </p>
                    {description && (
                      <p className="text-[13.5px] pt-1" style={{ color: isDark ? 'rgba(246,246,242,0.8)' : '#343C37' }}>
                        {description}
                      </p>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div
                    onClick={() => {
                      const next = !rightsChecked;
                      setRightsChecked(next);
                      if (errors.rights) setErrors((p) => ({ ...p, rights: '' }));
                    }}
                    className="flex items-start gap-2.5 text-[13px] cursor-pointer select-none"
                    style={{ color: c.text }}
                  >
                    <ToggleSwitch
                      checked={rightsChecked}
                      onChange={(next) => {
                        setRightsChecked(next);
                        if (errors.rights) setErrors((p) => ({ ...p, rights: '' }));
                      }}
                      label="Confirm listing ownership and marketplace rules"
                      className="mt-0.5"
                    />
                    <span>
                      This photo is real, I have the right to sell this listing, and it follows{' '}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setRulesOpen(true);
                        }}
                        className="underline font-medium cursor-pointer"
                        style={{ color: c.primary }}
                      >
                        marketplace rules
                      </button>
                      .
                    </span>
                  </div>
                  {errors.rights && <p className="text-[13px] text-red-600">{errors.rights}</p>}
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </FullScreenSheet>

      <FullScreenSheet
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
        title="Marketplace Rules"
        layer="modal"
        maxWidthClass="max-w-lg"
        stickyFooter={
          <PrimaryButton fullWidth onClick={() => setRulesOpen(false)} className="rounded-full">
            Got it
          </PrimaryButton>
        }
      >
        <div className="text-[14.5px] leading-relaxed space-y-3" style={{ color: c.grey }}>
          <p>No illegal goods, weapons, medicines, alcohol, or tobacco products.</p>
          <p>No stolen, counterfeit, or misleading items.</p>
          <p>Photos must accurately show the real item or service you offer.</p>
        </div>
      </FullScreenSheet>

      <FullScreenSheet
        open={priceCalcOpen}
        onClose={() => setPriceCalcOpen(false)}
        title="Price Calculator"
        layer="modal"
        maxWidthClass="max-w-lg"
      >
        {(() => {
          const base = Math.max(0, Number(costUsd || 0));
          const transport = Math.max(0, Number(calcTransport || 0));
          const margin = Math.max(0, Number(calcMarginPct || 0)) / 100;
          const totalCost = base + transport;
          const suggested = totalCost > 0 ? Math.ceil(((totalCost * (1 + margin)) / 0.98) * 100) / 100 : 0;
          const estProfit = Math.max(0, suggested * 0.98 - totalCost);
          return (
            <div className="space-y-5">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                    Cost ($)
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
                  <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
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
                  <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                    Margin %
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

              <div className="p-6 rounded-2xl border text-center space-y-1.5" style={{ borderColor: subtleBorder }}>
                <p className="text-[13px]" style={{ color: c.grey }}>
                  Suggested price
                </p>
                <p className="text-[36px] font-semibold font-mono-num" style={{ color: c.primary }}>
                  ${suggested.toFixed(2)}
                </p>
                <p className="text-[13px] font-mono-num" style={{ color: c.grey }}>
                  Est. profit: ${estProfit.toFixed(2)}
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
                className="rounded-full"
              >
                Use ${suggested.toFixed(2)}
              </PrimaryButton>
            </div>
          );
        })()}
      </FullScreenSheet>
    </>
  );
};
