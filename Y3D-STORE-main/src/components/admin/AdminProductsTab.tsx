import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Edit2,
  Eye,
  EyeOff,
  ImagePlus,
  MessageSquare,
  Package,
  Plus,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { ApiError, api, readFileAsDataUrl } from '../../lib/api.ts';
import { buildVariantStockKey, formatCurrencyJOD } from '../../lib/commerce.ts';
import type {
  Category,
  DiscountType,
  Product,
  ProductOptionGroup,
  ProductReview,
  ProductSpecification,
} from '../../lib/types.ts';
import { ImageWithFallback } from '../ImageWithFallback.tsx';

interface AdminProductsTabProps {
  products: Product[];
  categories: Category[];
  onRefresh: () => Promise<void>;
}

interface OptionGroupDraft {
  name: string;
  valuesText: string;
}

type InventoryFilter = 'all' | 'available' | 'low' | 'out';

function buildOptionCombinations(groups: ProductOptionGroup[]): Record<string, string>[] {
  if (groups.length === 0) return [];
  let combos: Record<string, string>[] = [{}];
  for (const group of groups) {
    if (group.values.length === 0) continue;
    const next: Record<string, string>[] = [];
    for (const base of combos) {
      for (const val of group.values) {
        next.push({ ...base, [group.name]: val });
      }
    }
    combos = next;
    if (combos.length > 24) return combos.slice(0, 24);
  }
  return combos;
}

export function AdminProductsTab({ products, categories, onRefresh }: AdminProductsTabProps) {
  const { lang, t, showToast } = useApp();
  const [inventoryFilter, setInventoryFilter] = useState<InventoryFilter>('all');
  const [editing, setEditing] = useState<Product | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  // Basic fields
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [isAvailable, setIsAvailable] = useState(true);
  const [images, setImages] = useState<string[]>([]);
  const [optionDrafts, setOptionDrafts] = useState<OptionGroupDraft[]>([]);

  // Inventory fields
  const [stockQuantity, setStockQuantity] = useState('10');
  const [lowStockThreshold, setLowStockThreshold] = useState('3');
  const [variantStockDraft, setVariantStockDraft] = useState<Record<string, string>>({});

  // Specifications
  const [specs, setSpecs] = useState<ProductSpecification[]>([]);

  // Promotion
  const [promoEnabled, setPromoEnabled] = useState(false);
  const [promoType, setPromoType] = useState<DiscountType>('percentage');
  const [promoValue, setPromoValue] = useState('');
  const [promoStart, setPromoStart] = useState('');
  const [promoEnd, setPromoEnd] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingImages, setUploadingImages] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  // Reviews moderation modal
  const [reviewModalProduct, setReviewModalProduct] = useState<Product | null>(null);
  const [productReviews, setProductReviews] = useState<ProductReview[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(false);

  const scrollToForm = () => {
    window.requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const parsedOptionGroups: ProductOptionGroup[] = useMemo(
    () =>
      optionDrafts
        .map((draft) => ({
          name: draft.name.trim(),
          values: draft.valuesText
            .split(/[,،]/)
            .map((v) => v.trim())
            .filter(Boolean),
        }))
        .filter((opt) => opt.name && opt.values.length > 0),
    [optionDrafts]
  );

  const variantKeys = useMemo(() => {
    const combos = buildOptionCombinations(parsedOptionGroups);
    return combos.map((c) => buildVariantStockKey(c)).filter(Boolean);
  }, [parsedOptionGroups]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (inventoryFilter === 'available') return p.isAvailable && p.stockQuantity > 0;
      if (inventoryFilter === 'low') {
        return p.isAvailable && p.stockQuantity > 0 && p.stockQuantity <= p.lowStockThreshold;
      }
      if (inventoryFilter === 'out') return !p.isAvailable || p.stockQuantity <= 0;
      return true;
    });
  }, [products, inventoryFilter]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setPrice('');
    setCategoryId('');
    setIsAvailable(true);
    setImages([]);
    setOptionDrafts([]);
    setStockQuantity('10');
    setLowStockThreshold('3');
    setVariantStockDraft({});
    setSpecs([]);
    setPromoEnabled(false);
    setPromoType('percentage');
    setPromoValue('');
    setPromoStart('');
    setPromoEnd('');
    setError(null);
    setIsFormOpen(true);
    scrollToForm();
  };

  const openEdit = (product: Product) => {
    setEditing(product);
    setName(product.name);
    setDescription(product.description);
    setPrice(String(product.price));
    setCategoryId(product.categoryId !== null ? String(product.categoryId) : '');
    setIsAvailable(product.isAvailable);
    setImages(product.images);
    setOptionDrafts(
      product.options.map((opt) => ({
        name: opt.name,
        valuesText: opt.values.join(', '),
      }))
    );
    setStockQuantity(String(product.stockQuantity ?? 10));
    setLowStockThreshold(String(product.lowStockThreshold ?? 3));
    const vsDraft: Record<string, string> = {};
    for (const [k, v] of Object.entries(product.variantStock ?? {})) {
      vsDraft[k] = String(v);
    }
    setVariantStockDraft(vsDraft);
    setSpecs(product.specifications ?? []);
    setPromoEnabled(Boolean(product.promotion?.enabled));
    setPromoType(product.promotion?.discountType || 'percentage');
    setPromoValue(
      product.promotion?.discountValue !== null && product.promotion?.discountValue !== undefined
        ? String(product.promotion.discountValue)
        : ''
    );
    setPromoStart(product.promotion?.startDate || '');
    setPromoEnd(product.promotion?.endDate || '');
    setError(null);
    setIsFormOpen(true);
    scrollToForm();
  };

  const handleOpenReviews = async (product: Product) => {
    setReviewModalProduct(product);
    setLoadingReviews(true);
    try {
      const res = await api.getProductReviews(product.id);
      setProductReviews(res.reviews);
    } catch {
      setProductReviews([]);
    } finally {
      setLoadingReviews(false);
    }
  };

  const handleToggleReviewVisibility = async (review: ProductReview) => {
    try {
      await api.adminToggleReviewVisibility(review.id, !review.isHidden);
      setProductReviews((prev) =>
        prev.map((r) => (r.id === review.id ? { ...r, isHidden: !r.isHidden } : r))
      );
      await onRefresh();
    } catch {
      showToast(t.errGeneric);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setError(null);
    setUploadingImages(true);
    try {
      const uploaded: string[] = [];
      for (const file of files) {
        const dataUrl = await readFileAsDataUrl(file);
        const res = await api.adminUploadImage(dataUrl);
        uploaded.push(res.url);
      }
      setImages((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setError(err instanceof ApiError && err.message ? err.message : t.errGeneric);
    } finally {
      setUploadingImages(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || uploadingImages) return;
    setError(null);
    const parsedPrice = Number(price);
    const rawStock = Number(stockQuantity);
    const rawThreshold = Number(lowStockThreshold);
    const parsedStock = Number.isFinite(rawStock) ? Math.max(0, Math.floor(rawStock)) : NaN;
    const parsedThreshold = Number.isFinite(rawThreshold) ? Math.max(0, Math.floor(rawThreshold)) : 3;

    if (!name.trim() || !Number.isFinite(parsedPrice) || parsedPrice < 0 || Number.isNaN(parsedStock)) {
      setError(t.errGeneric);
      return;
    }

    if (promoEnabled) {
      const parsedPromoVal = Number(promoValue);
      if (
        !Number.isFinite(parsedPromoVal) ||
        parsedPromoVal <= 0 ||
        (promoType === 'percentage' && parsedPromoVal >= 100) ||
        (promoType === 'fixed' && parsedPromoVal >= parsedPrice) ||
        (promoStart.trim() && promoEnd.trim() && promoStart.trim() > promoEnd.trim())
      ) {
        setError(t.errPromoValidation);
        return;
      }
    }

    const cleanVariantStock: Record<string, number> = {};
    for (const key of variantKeys) {
      const raw = variantStockDraft[key];
      if (raw !== undefined && raw.trim() !== '') {
        const num = Math.floor(Number(raw));
        if (Number.isFinite(num) && num >= 0) {
          cleanVariantStock[key] = num;
        }
      }
    }

    const payload = {
      name: name.trim(),
      description: description.trim(),
      price: parsedPrice,
      categoryId: categoryId ? Number(categoryId) : null,
      isAvailable: isAvailable && parsedStock > 0,
      stockQuantity: parsedStock,
      lowStockThreshold: parsedThreshold,
      variantStock: cleanVariantStock,
      images,
      options: parsedOptionGroups,
      specifications: specs.filter(
        (s) => (s.nameEn.trim() || s.nameAr.trim()) && (s.valueEn.trim() || s.valueAr.trim())
      ),
      promotion: {
        enabled: promoEnabled,
        discountType: promoEnabled ? promoType : null,
        discountValue: promoEnabled && promoValue.trim() ? Number(promoValue) : null,
        startDate: promoEnabled && promoStart.trim() ? promoStart.trim() : null,
        endDate: promoEnabled && promoEnd.trim() ? promoEnd.trim() : null,
      },
    };

    setSaving(true);
    try {
      if (editing) {
        await api.adminUpdateProduct(editing.id, payload);
      } else {
        await api.adminCreateProduct(payload);
      }
      await onRefresh();
      setIsFormOpen(false);
      showToast(t.save);
    } catch (err) {
      if (err instanceof ApiError && err.message) {
        setError(err.message);
      } else {
        setError(t.errGeneric);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (product: Product) => {
    try {
      await api.adminDeleteProduct(product.id);
      await onRefresh();
      showToast(t.delete);
    } catch {
      showToast(t.errGeneric);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold text-[#141413]">{t.adminTabProducts}</h2>
        <button
          type="button"
          onClick={openCreate}
          className="min-h-[44px] px-4 rounded-xl bg-[#141413] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#2A2927] whitespace-nowrap shrink-0"
        >
          <Plus size={16} />
          <span>{t.addProduct}</span>
        </button>
      </div>

      {/* Inventory Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            ['all', t.inventoryFilterAll],
            ['available', t.inventoryFilterAvailable],
            ['low', t.inventoryFilterLow],
            ['out', t.inventoryFilterOut],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setInventoryFilter(key)}
            className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap transition-colors ${
              inventoryFilter === key
                ? 'bg-[#141413] text-white border-[#141413]'
                : 'bg-white text-[#4A453F] border-[#E8E4DC] hover:bg-[#F3F0EA]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {isFormOpen ? (
        <form
          ref={formRef}
          onSubmit={handleSave}
          className="scroll-mt-20 bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-[#F3F0EA] pb-3">
            <h3 className="text-sm font-bold text-[#141413]">
              {editing ? t.editProduct : t.addProduct}
            </h3>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              aria-label={t.close}
              className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-[#6B655D] hover:bg-[#F3F0EA]"
            >
              <X size={17} />
            </button>
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              {error}
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="prod-name" className="block text-xs font-medium text-[#4A453F] mb-1">
                {t.productNameLabel} <span className="text-rose-600">*</span>
              </label>
              <input
                id="prod-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] focus:outline-none focus:border-[#141413]"
              />
            </div>

            <div>
              <label htmlFor="prod-price" className="block text-xs font-medium text-[#4A453F] mb-1">
                {t.productPriceLabel} <span className="text-rose-600">*</span>
              </label>
              <input
                id="prod-price"
                type="number"
                step="0.01"
                min="0"
                required
                dir="ltr"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm font-mono-num text-[#141413] focus:outline-none focus:border-[#141413]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="prod-cat" className="block text-xs font-medium text-[#4A453F] mb-1">
                {t.productCategoryLabel}
              </label>
              <select
                id="prod-cat"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] focus:outline-none focus:border-[#141413]"
              >
                <option value="">{t.noCategory}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="block text-xs font-medium text-[#4A453F] mb-1">
                {t.availabilityLabel}
              </span>
              <button
                type="button"
                onClick={() => setIsAvailable((prev) => !prev)}
                className={`w-full min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold text-start flex items-center justify-between ${
                  isAvailable
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                <span>{isAvailable ? t.markAvailable : t.markUnavailable}</span>
                <span>{isAvailable ? t.available : t.unavailable}</span>
              </button>
            </div>
          </div>

          {/* Inventory Stock & Low-Stock Threshold */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="prod-stock" className="block text-xs font-medium text-[#4A453F] mb-1">
                {t.stockQuantityLabel}
              </label>
              <input
                id="prod-stock"
                type="number"
                min="0"
                step="1"
                dir="ltr"
                value={stockQuantity}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  const prevNum = Number(stockQuantity);
                  const nextNum = Number(nextVal);
                  setStockQuantity(nextVal);
                  if (Number.isFinite(prevNum) && prevNum <= 0 && Number.isFinite(nextNum) && nextNum > 0) {
                    setIsAvailable(true);
                  }
                }}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm font-mono-num text-[#141413] focus:outline-none focus:border-[#141413]"
              />
            </div>

            <div>
              <label htmlFor="prod-threshold" className="block text-xs font-medium text-[#4A453F] mb-1">
                {t.lowStockThresholdLabel}
              </label>
              <input
                id="prod-threshold"
                type="number"
                min="0"
                step="1"
                dir="ltr"
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm font-mono-num text-[#141413] focus:outline-none focus:border-[#141413]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="prod-desc" className="block text-xs font-medium text-[#4A453F] mb-1">
              {t.productDescLabel}
            </label>
            <textarea
              id="prod-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full p-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] focus:outline-none focus:border-[#141413]"
            />
          </div>

          {/* Product Images */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-[#4A453F]">{t.productImagesLabel}</span>
            <div className="flex flex-wrap items-center gap-2.5">
              {images.map((img, idx) => (
                <div
                  key={`${img}-${idx}`}
                  className="relative w-20 h-20 rounded-xl overflow-hidden border border-[#E8E4DC]"
                >
                  <img src={img} alt="" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label={t.removeImage}
                    className="absolute top-1 end-1 w-6 h-6 rounded-md bg-black/75 text-white flex items-center justify-center"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
              <label className="w-20 h-20 rounded-xl border border-dashed border-[#C9C1B4] bg-[#FAF9F6] flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-[#4A453F] cursor-pointer hover:bg-[#F3F0EA]">
                <ImagePlus size={18} />
                <span>{t.add}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleImageUpload}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          {/* Flexible Product Options Builder */}
          <div className="space-y-2.5 border-t border-[#F3F0EA] pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#4A453F]">{t.productOptionsLabel}</span>
              <button
                type="button"
                onClick={() =>
                  setOptionDrafts((prev) => [...prev, { name: '', valuesText: '' }])
                }
                className="min-h-[36px] px-3 rounded-lg border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-semibold text-[#141413] inline-flex items-center gap-1 hover:bg-[#F3F0EA]"
              >
                <Plus size={14} />
                <span>{t.addOptionGroup}</span>
              </button>
            </div>

            {optionDrafts.map((draft, idx) => (
              <div key={idx} className="flex items-start gap-2">
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) =>
                      setOptionDrafts((prev) =>
                        prev.map((d, i) => (i === idx ? { ...d, name: e.target.value } : d))
                      )
                    }
                    placeholder={t.optionGroupNamePlaceholder}
                    className="min-h-[42px] px-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs text-[#141413]"
                  />
                  <input
                    type="text"
                    value={draft.valuesText}
                    onChange={(e) =>
                      setOptionDrafts((prev) =>
                        prev.map((d, i) => (i === idx ? { ...d, valuesText: e.target.value } : d))
                      )
                    }
                    placeholder={t.optionValuesPlaceholder}
                    className="min-h-[42px] px-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs text-[#141413]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setOptionDrafts((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label={t.remove}
                  className="min-w-[40px] min-h-[42px] rounded-xl border border-[#E8E4DC] flex items-center justify-center text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}

            {/* Optional Per-Variation Stock */}
            {variantKeys.length > 0 ? (
              <div className="rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] p-3 space-y-2">
                <div>
                  <p className="text-xs font-semibold text-[#141413]">{t.variantStockSection}</p>
                  <p className="text-[11px] text-[#787168]">{t.variantStockHint}</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {variantKeys.map((vKey) => (
                    <div key={vKey} className="flex items-center justify-between gap-2 bg-white border border-[#E8E4DC] rounded-xl px-3 py-1.5">
                      <span className="text-xs text-[#141413] truncate">{vKey}</span>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        dir="ltr"
                        value={variantStockDraft[vKey] ?? ''}
                        onChange={(e) =>
                          setVariantStockDraft((prev) => ({ ...prev, [vKey]: e.target.value }))
                        }
                        placeholder="—"
                        className="w-20 min-h-[34px] px-2 rounded-lg border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-mono-num text-center"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* Feature 7: Detailed Specifications Builder */}
          <div className="space-y-2.5 border-t border-[#F3F0EA] pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#4A453F]">{t.specificationsSection}</span>
              <button
                type="button"
                onClick={() =>
                  setSpecs((prev) => [
                    ...prev,
                    { nameEn: '', nameAr: '', valueEn: '', valueAr: '' },
                  ])
                }
                className="min-h-[36px] px-3 rounded-lg border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-semibold text-[#141413] inline-flex items-center gap-1 hover:bg-[#F3F0EA]"
              >
                <Plus size={14} />
                <span>{t.addSpecRow}</span>
              </button>
            </div>

            {specs.map((spec, idx) => (
              <div key={idx} className="flex items-start gap-2">
                <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={spec.nameEn}
                    onChange={(e) =>
                      setSpecs((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, nameEn: e.target.value } : s))
                      )
                    }
                    placeholder={t.specNameEnPlaceholder}
                    className="min-h-[40px] px-2.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs"
                  />
                  <input
                    type="text"
                    value={spec.nameAr}
                    onChange={(e) =>
                      setSpecs((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, nameAr: e.target.value } : s))
                      )
                    }
                    placeholder={t.specNameArPlaceholder}
                    className="min-h-[40px] px-2.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs"
                  />
                  <input
                    type="text"
                    value={spec.valueEn}
                    onChange={(e) =>
                      setSpecs((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, valueEn: e.target.value } : s))
                      )
                    }
                    placeholder={t.specValueEnPlaceholder}
                    className="min-h-[40px] px-2.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs"
                  />
                  <input
                    type="text"
                    value={spec.valueAr}
                    onChange={(e) =>
                      setSpecs((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, valueAr: e.target.value } : s))
                      )
                    }
                    placeholder={t.specValueArPlaceholder}
                    className="min-h-[40px] px-2.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setSpecs((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label={t.remove}
                  className="min-w-[40px] min-h-[40px] rounded-xl border border-[#E8E4DC] flex items-center justify-center text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>

          {/* Feature 14: Discount & Promotion */}
          <div className="space-y-3 border-t border-[#F3F0EA] pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#141413] inline-flex items-center gap-1.5">
                <Tag size={14} className="text-[#8C6239]" />
                <span>{t.promotionSection}</span>
              </span>
              <button
                type="button"
                onClick={() => setPromoEnabled((prev) => !prev)}
                className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold ${
                  promoEnabled
                    ? 'bg-[#8C6239] text-white border-[#8C6239]'
                    : 'bg-[#FAF9F6] text-[#4A453F] border-[#E8E4DC]'
                }`}
              >
                {promoEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            {promoEnabled ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] p-3">
                <div>
                  <label htmlFor="promo-type" className="block text-[11px] font-medium text-[#4A453F] mb-1">
                    {t.discountTypeLabel}
                  </label>
                  <select
                    id="promo-type"
                    value={promoType}
                    onChange={(e) => setPromoType(e.target.value as DiscountType)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-[#E8E4DC] bg-white text-xs font-semibold"
                  >
                    <option value="percentage">{t.discountTypePercentage}</option>
                    <option value="fixed">{t.discountTypeFixed}</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="promo-val" className="block text-[11px] font-medium text-[#4A453F] mb-1">
                    {t.discountValueLabel}
                  </label>
                  <input
                    id="promo-val"
                    type="number"
                    step="0.01"
                    min="0.01"
                    dir="ltr"
                    value={promoValue}
                    onChange={(e) => setPromoValue(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-[#E8E4DC] bg-white font-mono-num text-xs"
                  />
                </div>

                <div>
                  <label htmlFor="promo-start" className="block text-[11px] font-medium text-[#4A453F] mb-1">
                    {t.startDateLabel} ({t.optional})
                  </label>
                  <input
                    id="promo-start"
                    type="date"
                    dir="ltr"
                    value={promoStart}
                    onChange={(e) => setPromoStart(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-[#E8E4DC] bg-white font-mono-num text-xs"
                  />
                </div>

                <div>
                  <label htmlFor="promo-end" className="block text-[11px] font-medium text-[#4A453F] mb-1">
                    {t.endDateLabel} ({t.optional})
                  </label>
                  <input
                    id="promo-end"
                    type="date"
                    dir="ltr"
                    value={promoEnd}
                    onChange={(e) => setPromoEnd(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-[#E8E4DC] bg-white font-mono-num text-xs"
                  />
                </div>
              </div>
            ) : null}
          </div>

          <p className="text-[11px] text-[#787168]">{t.conditionFixedNote}</p>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="submit"
              disabled={saving || uploadingImages}
              className="flex-1 min-h-[46px] rounded-xl bg-[#141413] text-white text-xs font-semibold hover:bg-[#2A2927] disabled:opacity-60"
            >
              {saving || uploadingImages ? t.loading : t.save}
            </button>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="min-h-[46px] px-4 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-medium text-[#4A453F]"
            >
              {t.cancel}
            </button>
          </div>
        </form>
      ) : null}

      {/* Review Moderation Modal */}
      {reviewModalProduct ? (
        <div
          role="dialog"
          aria-modal="true"
          className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between border-b border-[#F3F0EA] pb-2.5">
            <h3 className="text-sm font-bold text-[#141413]">
              {t.reviewsTitle}: {reviewModalProduct.name}
            </h3>
            <button
              type="button"
              onClick={() => setReviewModalProduct(null)}
              aria-label={t.close}
              className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-[#6B655D] hover:bg-[#F3F0EA]"
            >
              <X size={16} />
            </button>
          </div>

          {loadingReviews ? (
            <p className="text-xs text-[#6B655D]">{t.loading}</p>
          ) : productReviews.length === 0 ? (
            <p className="text-xs text-[#6B655D]">{t.noReviewsYet}</p>
          ) : (
            <div className="divide-y divide-[#F3F0EA]">
              {productReviews.map((rev) => (
                <div key={rev.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[#141413]">{rev.customerName}</span>
                      <span className="inline-flex items-center gap-0.5 font-mono-num text-amber-600 font-semibold">
                        <Star size={12} className="fill-amber-500 text-amber-500" />
                        {rev.rating}
                      </span>
                      {rev.isHidden ? (
                        <span className="text-[10px] font-semibold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded">
                          {t.hiddenReviewBadge}
                        </span>
                      ) : null}
                    </div>
                    {rev.comment ? <p className="text-[#4A453F]">{rev.comment}</p> : null}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleReviewVisibility(rev)}
                    className="min-h-[36px] px-3 rounded-lg border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-semibold text-[#141413] inline-flex items-center gap-1 shrink-0 hover:bg-[#F3F0EA]"
                  >
                    {rev.isHidden ? <Eye size={13} /> : <EyeOff size={13} />}
                    <span>{rev.isHidden ? t.unhideReview : t.hideReview}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* Products List */}
      {filteredProducts.length === 0 ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-2">
          <Package size={24} className="mx-auto text-[#8C857B]" />
          <p className="text-xs sm:text-sm text-[#6B655D]">{t.noAdminProducts}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredProducts.map((product) => {
            const isLowStock =
              product.isAvailable &&
              product.stockQuantity > 0 &&
              product.stockQuantity <= product.lowStockThreshold;
            const isOutOfStock = !product.isAvailable || product.stockQuantity <= 0;

            return (
              <div
                key={product.id}
                className="bg-white border border-[#E8E4DC] rounded-2xl p-3.5 flex flex-wrap items-center gap-3.5"
              >
                <div className="w-16 h-16 rounded-xl overflow-hidden bg-[#F3F0EA] border border-[#E8E4DC] shrink-0">
                  <ImageWithFallback
                    src={product.images[0]}
                    alt={product.name}
                    className="w-full h-full object-cover"
                    iconSize={18}
                  />
                </div>

                <div className="flex-1 min-w-[180px] space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-[#141413] truncate">
                      {product.name}
                    </h3>
                    {product.hasActiveDiscount ? (
                      <span className="px-1.5 py-0.5 rounded bg-[#8C6239] text-white font-mono-num text-[10px] font-bold">
                        -{product.discountPercentage}%
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#787168]">
                    <span className="font-mono-num font-semibold text-[#141413]">
                      {formatCurrencyJOD(product.effectivePrice, lang)}
                    </span>
                    {product.hasActiveDiscount ? (
                      <span className="font-mono-num line-through text-[11px]">
                        {formatCurrencyJOD(product.price, lang)}
                      </span>
                    ) : null}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">
                      {t.stockQuantityLabel}: {product.stockQuantity}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={product.isAvailable ? 'text-emerald-700' : 'text-rose-700'}>
                      {product.isAvailable ? t.available : t.unavailable}
                    </span>
                    {product.categoryName ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{product.categoryName}</span>
                      </>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {isOutOfStock ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700">
                        <AlertTriangle size={12} />
                        {t.outOfStockBadge}
                      </span>
                    ) : isLowStock ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                        <AlertTriangle size={12} />
                        {t.lowStockBadge}
                      </span>
                    ) : null}

                    {(product.waitingAlertsCount ?? 0) > 0 ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8C6239]">
                        <BellRing size={12} />
                        {t.waitingAlertsLabel}: {product.waitingAlertsCount}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpenReviews(product)}
                    aria-label={`${t.manageReviewsButton} ${product.name}`}
                    className="min-h-[40px] px-2.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-semibold text-[#141413] inline-flex items-center gap-1 hover:bg-[#F3F0EA]"
                  >
                    <MessageSquare size={14} />
                    <span className="font-mono-num">{product.reviewCount}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(product)}
                    aria-label={`${t.edit} ${product.name}`}
                    className="min-w-[40px] min-h-[40px] rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA]"
                  >
                    <Edit2 size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(product)}
                    aria-label={`${t.delete} ${product.name}`}
                    className="min-w-[40px] min-h-[40px] rounded-xl border border-rose-200 bg-white flex items-center justify-center text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
