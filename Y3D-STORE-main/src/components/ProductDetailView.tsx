import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  Check,
  ChevronLeft,
  ChevronRight,
  Expand,
  Heart,
  Minus,
  Plus,
  RotateCcw,
  Scale,
  ShoppingBag,
  Star,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { ApiError, api } from '../lib/api.ts';
import {
  formatCurrencyJOD,
  formatUtcDate,
  getAvailableStockForProduct,
  validateProductOptionsSelection,
} from '../lib/commerce.ts';
import type { Product, ProductReview } from '../lib/types.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';

interface ProductDetailViewProps {
  product: Product;
  onBack: () => void;
}

export function ProductDetailView({ product, onBack }: ProductDetailViewProps) {
  const {
    lang,
    t,
    user,
    setCart,
    favoriteIds,
    comparisonIds,
    waitingAlertIds,
    toggleFavorite,
    toggleComparison,
    requestAvailabilityAlert,
    showToast,
  } = useApp();

  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [requestingAlert, setRequestingAlert] = useState(false);

  // Reviews state
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [canReview, setCanReview] = useState(false);
  const [myReview, setMyReview] = useState<ProductReview | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [savingReview, setSavingReview] = useState(false);
  const [avgRating, setAvgRating] = useState(product.averageRating);
  const [reviewCount, setReviewCount] = useState(product.reviewCount);

  // Swipe & pinch refs
  const pointerStartX = useRef<number | null>(null);
  const pinchStartDist = useRef<number | null>(null);
  const pinchStartScale = useRef<number>(1);
  const lastTapTime = useRef<number>(0);
  const prevProductIdRef = useRef<number | null>(null);

  const loadReviews = useCallback(async (isCancelled?: () => boolean) => {
    try {
      const res = await api.getProductReviews(product.id);
      if (isCancelled?.()) return;
      setReviews(res.reviews);
      setCanReview(res.canReview);
      setMyReview(res.myReview);
      if (res.myReview) {
        setReviewRating(res.myReview.rating);
        setReviewComment(res.myReview.comment);
      } else {
        setReviewRating(5);
        setReviewComment('');
      }
      const visible = res.reviews.filter((r) => !r.isHidden);
      if (visible.length > 0) {
        const sum = visible.reduce((acc, r) => acc + r.rating, 0);
        setAvgRating(Number((sum / visible.length).toFixed(1)));
        setReviewCount(visible.length);
      } else {
        setAvgRating(0);
        setReviewCount(0);
      }
    } catch {
      // ignore
    }
  }, [product.id]);

  const availableStock = getAvailableStockForProduct(product, selectedOptions);

  useEffect(() => {
    if (prevProductIdRef.current !== product.id) {
      prevProductIdRef.current = product.id;
      setActiveImageIdx(0);
      setLightboxOpen(false);
      setZoomScale(1);
      setQuantity(1);
      setError(null);
      setReviews([]);
      setCanReview(false);
      setMyReview(null);
      setReviewRating(5);
      setReviewComment('');
      setAvgRating(product.averageRating);
      setReviewCount(product.reviewCount);

      const initial: Record<string, string> = {};
      for (const group of product.options) {
        if (group.values.length === 1) {
          initial[group.name] = group.values[0];
        }
      }
      setSelectedOptions(initial);
    } else if (availableStock > 0) {
      setQuantity((q) => Math.min(q, availableStock));
    }
  }, [product, availableStock]);

  useEffect(() => {
    let cancelled = false;
    loadReviews(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadReviews]);

  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;
  const images = product.images.length > 0 ? product.images : [''];
  const isFavorite = favoriteIds.has(product.id);
  const isCompared = comparisonIds.has(product.id);
  const isWaitingAlert = waitingAlertIds.has(product.id);

  const goToNextImage = () => {
    setActiveImageIdx((prev) => (prev + 1) % images.length);
    setZoomScale(1);
  };

  const goToPrevImage = () => {
    setActiveImageIdx((prev) => (prev - 1 + images.length) % images.length);
    setZoomScale(1);
  };

  const handleGalleryPointerDown = (e: React.PointerEvent) => {
    pointerStartX.current = e.clientX;
  };

  const handleGalleryPointerUp = (e: React.PointerEvent) => {
    if (pointerStartX.current === null || images.length <= 1) return;
    const dx = e.clientX - pointerStartX.current;
    pointerStartX.current = null;
    if (Math.abs(dx) < 40) return;

    if (lang === 'ar') {
      if (dx > 0) goToNextImage();
      else goToPrevImage();
    } else {
      if (dx < 0) goToNextImage();
      else goToPrevImage();
    }
  };

  const handleLightboxTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDist.current = Math.hypot(dx, dy);
      pinchStartScale.current = zoomScale;
    } else if (e.touches.length === 1) {
      pointerStartX.current = e.touches[0].clientX;
    }
  };

  const handleLightboxTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartDist.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const nextScale = Math.min(3, Math.max(1, pinchStartScale.current * (dist / pinchStartDist.current)));
      setZoomScale(Number(nextScale.toFixed(2)));
    }
  };

  const handleLightboxTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2) {
      pinchStartDist.current = null;
    }
    if (e.changedTouches.length === 1 && zoomScale === 1 && pointerStartX.current !== null && images.length > 1) {
      const dx = e.changedTouches[0].clientX - pointerStartX.current;
      pointerStartX.current = null;
      if (Math.abs(dx) >= 45) {
        if (lang === 'ar') {
          if (dx > 0) goToNextImage();
          else goToPrevImage();
        } else {
          if (dx < 0) goToNextImage();
          else goToPrevImage();
        }
      }
    }
  };

  const handleDoubleTapZoom = () => {
    const now = Date.now();
    if (now - lastTapTime.current < 300) {
      setZoomScale((prev) => (prev > 1 ? 1 : 2));
    }
    lastTapTime.current = now;
  };

  const handleSelectOption = (groupName: string, value: string) => {
    setError(null);
    setSelectedOptions((prev) => ({ ...prev, [groupName]: value }));
  };

  const handleAddToCart = async () => {
    if (!product.isAvailable || availableStock <= 0) {
      setError(t.unavailableNotice);
      return;
    }

    const validation = validateProductOptionsSelection(product.options, selectedOptions);
    if (!validation.valid) {
      setError(`${t.selectAllOptionsErr} ${validation.missingGroup}`);
      return;
    }

    if (quantity > availableStock) {
      setError(t.exceedsStockErr);
      return;
    }

    setError(null);
    setAdding(true);
    try {
      const res = await api.addToCart(product.id, quantity, selectedOptions);
      setCart(res.items);
      showToast(t.addedToCart);
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === 'PRODUCT_UNAVAILABLE') {
        setError(t.unavailableNotice);
      } else if (err instanceof ApiError && err.errorCode === 'EXCEEDS_STOCK') {
        setError(t.exceedsStockErr);
      } else if (err instanceof ApiError && err.errorCode === 'MISSING_OPTION') {
        setError(`${t.selectAllOptionsErr} ${err.missingGroup || ''}`);
      } else {
        setError(t.errGeneric);
      }
    } finally {
      setAdding(false);
    }
  };

  const handleRequestAlert = async () => {
    if (isWaitingAlert || requestingAlert) return;
    setRequestingAlert(true);
    try {
      await requestAvailabilityAlert(product.id);
    } finally {
      setRequestingAlert(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingReview(true);
    try {
      await api.submitProductReview(product.id, reviewRating, reviewComment.trim());
      await loadReviews();
      showToast(t.reviewSaved);
    } catch {
      showToast(t.errGeneric);
    } finally {
      setSavingReview(false);
    }
  };

  const handleToggleReviewHidden = async (rev: ProductReview) => {
    try {
      await api.adminToggleReviewVisibility(rev.id, !rev.isHidden);
      await loadReviews();
    } catch {
      showToast(t.errGeneric);
    }
  };

  return (
    <div className="space-y-5 pb-6">
      {/* Top Back Bar + Favorite / Compare Actions */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label={t.back}
            className="min-w-[44px] min-h-[44px] rounded-xl border border-[#E8E4DC] bg-white flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA] shrink-0"
          >
            <BackIcon size={18} />
          </button>
          <span className="text-sm font-semibold text-[#141413] truncate">{product.name}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => toggleComparison(product.id)}
            aria-label={t.compareButton}
            aria-pressed={isCompared}
            className={`min-w-[44px] min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              isCompared
                ? 'bg-[#141413] text-white border-[#141413]'
                : 'bg-white text-[#141413] border-[#E8E4DC] hover:bg-[#F3F0EA]'
            }`}
          >
            <Scale size={16} />
            <span className="hidden sm:inline">{t.compareButton}</span>
          </button>

          <button
            type="button"
            onClick={() => toggleFavorite(product.id)}
            aria-label={isFavorite ? t.removeFromFavorites : t.addToFavorites}
            aria-pressed={isFavorite}
            className={`min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center transition-colors ${
              isFavorite
                ? 'bg-rose-50 text-rose-600 border-rose-200'
                : 'bg-white text-[#141413] border-[#E8E4DC] hover:bg-[#F3F0EA]'
            }`}
          >
            <Heart size={18} className={isFavorite ? 'fill-rose-600' : ''} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
        {/* Advanced Product Gallery (Swipe + Dots + Full-Screen Zoom Lightbox) */}
        <div className="space-y-2.5">
          <div
            onPointerDown={handleGalleryPointerDown}
            onPointerUp={handleGalleryPointerUp}
            className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden border border-[#E8E4DC] bg-white select-none touch-pan-y"
          >
            <div
              className="w-full h-full flex transition-transform duration-300 ease-out"
              style={{
                transform: `translateX(${(lang === 'ar' ? 1 : -1) * activeImageIdx * 100}%)`,
              }}
            >
              {images.map((img, idx) => (
                <div key={`${img}-${idx}`} className="w-full h-full shrink-0">
                  <ImageWithFallback
                    src={img}
                    alt={`${product.name} ${idx + 1}`}
                    iconSize={36}
                    className="w-full h-full object-cover"
                  />
                </div>
              ))}
            </div>

            {product.hasActiveDiscount ? (
              <span className="absolute top-3 start-3 px-2.5 py-1 rounded-lg bg-[#8C6239] text-white font-mono-num text-xs font-bold">
                -{product.discountPercentage}% {t.offBadge}
              </span>
            ) : null}

            <button
              type="button"
              onClick={() => {
                setZoomScale(1);
                setLightboxOpen(true);
              }}
              aria-label={t.openFullscreen}
              className="absolute bottom-3 end-3 min-w-[40px] min-h-[40px] rounded-xl bg-black/70 text-white flex items-center justify-center hover:bg-black/85"
            >
              <Expand size={16} />
            </button>

            {images.length > 1 ? (
              <>
                <button
                  type="button"
                  onClick={goToPrevImage}
                  aria-label={t.previousImage}
                  className="absolute top-1/2 -translate-y-1/2 start-2 w-9 h-9 rounded-full bg-white/85 text-[#141413] flex items-center justify-center shadow-sm hover:bg-white"
                >
                  {lang === 'ar' ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
                </button>
                <button
                  type="button"
                  onClick={goToNextImage}
                  aria-label={t.nextImage}
                  className="absolute top-1/2 -translate-y-1/2 end-2 w-9 h-9 rounded-full bg-white/85 text-[#141413] flex items-center justify-center shadow-sm hover:bg-white"
                >
                  {lang === 'ar' ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
                </button>

                {/* Navigation Dots */}
                <div className="absolute bottom-3 inset-x-0 flex justify-center pointer-events-none">
                  <div className="flex items-center gap-1.5 bg-black/45 px-2.5 py-1 rounded-full pointer-events-auto">
                    {images.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setActiveImageIdx(idx)}
                        aria-label={`${idx + 1} / ${images.length}`}
                        className={`h-2 rounded-full transition-all ${
                          activeImageIdx === idx ? 'w-5 bg-white' : 'w-2 bg-white/55'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </>
            ) : null}
          </div>

          {images.length > 1 ? (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {images.map((img, idx) => (
                <button
                  key={`${img}-${idx}`}
                  type="button"
                  onClick={() => setActiveImageIdx(idx)}
                  aria-label={`${product.name} ${idx + 1}`}
                  className={`w-16 h-16 rounded-xl overflow-hidden border shrink-0 transition-all ${
                    activeImageIdx === idx
                      ? 'border-[#141413] ring-2 ring-[#141413]/15'
                      : 'border-[#E8E4DC] opacity-75 hover:opacity-100'
                  }`}
                >
                  <ImageWithFallback
                    src={img}
                    alt={`${product.name} ${idx + 1}`}
                    className="w-full h-full object-cover"
                    iconSize={16}
                  />
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* Contiguous Purchase Module */}
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-5 space-y-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#787168]">
              {product.categoryName ? (
                <>
                  <span>{product.categoryName}</span>
                  <span aria-hidden="true">·</span>
                </>
              ) : null}
              <span>
                {t.conditionLabel}: <strong className="font-semibold text-[#141413]">{t.conditionNew}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={`font-semibold ${
                  product.isAvailable && availableStock > 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {product.isAvailable && availableStock > 0 ? t.available : t.unavailable}
              </span>
              {product.isAvailable && availableStock > 0 && availableStock <= product.lowStockThreshold ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-amber-700 font-mono-num">
                    {availableStock} {t.unitsLeft}
                  </span>
                </>
              ) : null}
            </div>

            <h1 className="text-xl font-bold text-[#141413] leading-snug">{product.name}</h1>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-2.5">
                <p className="font-mono-num text-xl font-bold text-[#8C6239]">
                  {formatCurrencyJOD(product.effectivePrice, lang)}
                </p>
                {product.hasActiveDiscount ? (
                  <p className="font-mono-num text-sm text-[#8C857B] line-through">
                    {formatCurrencyJOD(product.price, lang)}
                  </p>
                ) : null}
              </div>

              {reviewCount > 0 ? (
                <div className="inline-flex items-center gap-1 text-xs font-semibold text-[#141413]">
                  <Star size={14} className="fill-amber-500 text-amber-500" />
                  <span className="font-mono-num">{avgRating.toFixed(1)}</span>
                  <span className="text-[#787168] font-normal">
                    ({reviewCount} {reviewCount === 1 ? t.reviewSingular : t.reviewsCountLabel})
                  </span>
                </div>
              ) : null}
            </div>
          </div>

          <div className="border-t border-[#F3F0EA] pt-4">
            <p className="text-sm text-[#4A453F] leading-relaxed whitespace-pre-line">
              {product.description || t.noDescription}
            </p>
          </div>

          {/* Product Options */}
          {product.options.length > 0 ? (
            <div className="space-y-4 border-t border-[#F3F0EA] pt-4">
              {product.options.map((group) => (
                <div key={group.name} className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#141413]">{group.name}</span>
                    {selectedOptions[group.name] ? (
                      <span className="text-[#8C6239] font-medium">
                        {selectedOptions[group.name]}
                      </span>
                    ) : (
                      <span className="text-[#8C857B]">{t.selectOption}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {group.values.map((val) => {
                      const active = selectedOptions[group.name] === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => handleSelectOption(group.name, val)}
                          className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                            active
                              ? 'bg-[#141413] text-white border-[#141413]'
                              : 'bg-[#FAF9F6] text-[#141413] border-[#E8E4DC] hover:bg-[#F3F0EA]'
                          }`}
                        >
                          {active ? <Check size={14} /> : null}
                          <span>{val}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* Quantity Selector */}
          <div className="border-t border-[#F3F0EA] pt-4 flex items-center justify-between">
            <span className="text-sm font-semibold text-[#141413]">{t.quantity}</span>
            <div className="inline-flex items-center border border-[#E8E4DC] rounded-xl bg-[#FAF9F6]">
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                aria-label="Decrease quantity"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA] rounded-s-xl"
              >
                <Minus size={16} />
              </button>
              <span className="w-10 text-center font-mono-num text-sm font-semibold">
                {quantity}
              </span>
              <button
                type="button"
                disabled={availableStock > 0 && quantity >= availableStock}
                onClick={() =>
                  setQuantity((q) => (availableStock > 0 ? Math.min(availableStock, q + 1) : q + 1))
                }
                aria-label="Increase quantity"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA] rounded-e-xl disabled:opacity-40"
              >
                <Plus size={16} />
              </button>
            </div>
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              {error}
            </div>
          ) : null}

          {!product.isAvailable || availableStock <= 0 ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] px-4 py-3 text-xs font-medium text-[#6B655D]">
                {t.unavailableNotice}
              </div>

              {user?.role === 'customer' ? (
                <button
                  type="button"
                  disabled={isWaitingAlert || requestingAlert}
                  onClick={handleRequestAlert}
                  className={`w-full min-h-[48px] rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                    isWaitingAlert
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-[#8C6239] bg-white text-[#8C6239] hover:bg-[#FAF9F6]'
                  }`}
                >
                  <BellRing size={16} />
                  <span>
                    {isWaitingAlert ? t.availabilityAlertActive : t.notifyMeWhenAvailable}
                  </span>
                </button>
              ) : null}
            </div>
          ) : null}

          <button
            type="button"
            disabled={!product.isAvailable || availableStock <= 0 || adding}
            onClick={handleAddToCart}
            className="w-full min-h-[48px] rounded-xl bg-[#141413] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#2A2927] active:scale-[0.99] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <ShoppingBag size={18} />
            <span>{adding ? t.loading : t.addToCart}</span>
          </button>
        </div>
      </div>

      {/* Feature 7: Detailed Product Specifications */}
      {product.specifications.length > 0 ? (
        <section className="bg-white border border-[#E8E4DC] rounded-2xl p-5 space-y-3">
          <h2 className="text-base font-bold text-[#141413]">{t.specificationsTitle}</h2>
          <div className="divide-y divide-[#F3F0EA] text-xs">
            {product.specifications.map((spec, idx) => {
              const label =
                lang === 'ar'
                  ? spec.nameAr || spec.nameEn
                  : spec.nameEn || spec.nameAr;
              const value =
                lang === 'ar'
                  ? spec.valueAr || spec.valueEn
                  : spec.valueEn || spec.valueAr;
              return (
                <div key={idx} className="py-2.5 flex items-start justify-between gap-4">
                  <span className="font-medium text-[#6B655D]">{label}</span>
                  <span className="font-semibold text-[#141413] text-end">{value}</span>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Feature 13: Ratings & Reviews */}
      <section className="bg-white border border-[#E8E4DC] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[#141413]">{t.reviewsTitle}</h2>
          {reviewCount > 0 ? (
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#141413]">
              <Star size={14} className="fill-amber-500 text-amber-500" />
              <span className="font-mono-num">{avgRating.toFixed(1)}</span>
              <span className="text-[#787168] font-normal">
                ({reviewCount} {reviewCount === 1 ? t.reviewSingular : t.reviewsCountLabel})
              </span>
            </div>
          ) : null}
        </div>

        {/* Review Submission / Edit Form (Eligible Customers Only) */}
        {canReview ? (
          <form
            onSubmit={handleSubmitReview}
            className="rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] p-3.5 space-y-3"
          >
            <p className="text-xs font-bold text-[#141413]">
              {myReview ? t.editYourReviewTitle : t.writeReviewTitle}
            </p>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setReviewRating(star)}
                  aria-label={`${t.ratingLabel} ${star}`}
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg hover:bg-white"
                >
                  <Star
                    size={20}
                    className={
                      star <= reviewRating
                        ? 'fill-amber-500 text-amber-500'
                        : 'text-[#C9C1B4]'
                    }
                  />
                </button>
              ))}
            </div>

            <textarea
              rows={2}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder={t.reviewCommentPlaceholder}
              className="w-full p-3 rounded-xl border border-[#E8E4DC] bg-white text-xs text-[#141413] placeholder:text-[#9A938A] focus:outline-none focus:border-[#141413]"
            />

            <button
              type="submit"
              disabled={savingReview}
              className="min-h-[42px] px-4 rounded-xl bg-[#141413] text-white text-xs font-semibold hover:bg-[#2A2927] disabled:opacity-50"
            >
              {savingReview ? t.loading : t.submit}
            </button>
          </form>
        ) : user?.role === 'customer' ? (
          <p className="text-xs text-[#787168] bg-[#FAF9F6] border border-[#E8E4DC] rounded-xl px-3.5 py-2.5">
            {t.reviewEligibilityNote}
          </p>
        ) : null}

        {reviews.length === 0 ? (
          <p className="text-xs text-[#6B655D]">{t.noReviewsYet}</p>
        ) : (
          <div className="divide-y divide-[#F3F0EA]">
            {reviews.map((rev) => (
              <div key={rev.id} className="py-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[#141413]">{rev.customerName}</span>
                    {rev.isHidden ? (
                      <span className="text-[10px] font-semibold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-md">
                        {t.hiddenReviewBadge}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star
                          key={s}
                          size={12}
                          className={
                            s <= rev.rating
                              ? 'fill-amber-500 text-amber-500'
                              : 'text-[#DED8CE]'
                          }
                        />
                      ))}
                    </div>
                    {user?.role === 'administrator' ? (
                      <button
                        type="button"
                        onClick={() => handleToggleReviewHidden(rev)}
                        className="text-[11px] font-semibold text-[#8C6239] hover:underline"
                      >
                        {rev.isHidden ? t.unhideReview : t.hideReview}
                      </button>
                    ) : null}
                  </div>
                </div>
                {rev.comment ? (
                  <p className="text-xs text-[#4A453F] leading-relaxed">{rev.comment}</p>
                ) : null}
                <p className="text-[10px] text-[#8C857B]">
                  {formatUtcDate(rev.updatedAt, lang)}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Full-Screen Zoom Lightbox Viewer */}
      {lightboxOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={product.name}
          className="fixed inset-0 z-50 bg-black/95 text-white flex flex-col"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/15">
            <span className="font-mono-num text-xs text-white/80">
              {activeImageIdx + 1} / {images.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setZoomScale((s) => Math.max(1, Number((s - 0.5).toFixed(2))))}
                aria-label={t.zoomOut}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 flex items-center justify-center hover:bg-white/20"
              >
                <ZoomOut size={18} />
              </button>
              <button
                type="button"
                onClick={() => setZoomScale(1)}
                aria-label={t.resetZoom}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 flex items-center justify-center hover:bg-white/20"
              >
                <RotateCcw size={16} />
              </button>
              <button
                type="button"
                onClick={() => setZoomScale((s) => Math.min(3, Number((s + 0.5).toFixed(2))))}
                aria-label={t.zoomIn}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 flex items-center justify-center hover:bg-white/20"
              >
                <ZoomIn size={18} />
              </button>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                aria-label={t.close}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white/15 flex items-center justify-center hover:bg-white/25"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div
            onTouchStart={handleLightboxTouchStart}
            onTouchMove={handleLightboxTouchMove}
            onTouchEnd={handleLightboxTouchEnd}
            onClick={handleDoubleTapZoom}
            className="relative flex-1 flex items-center justify-center overflow-hidden p-4 touch-none"
          >
            <img
              src={images[activeImageIdx]}
              alt={product.name}
              style={{ transform: `scale(${zoomScale})` }}
              className="max-w-full max-h-full object-contain transition-transform duration-150 select-none"
            />

            {images.length > 1 ? (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToPrevImage();
                  }}
                  aria-label={t.previousImage}
                  className="absolute start-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/15 text-white flex items-center justify-center hover:bg-white/30"
                >
                  {lang === 'ar' ? <ChevronRight size={22} /> : <ChevronLeft size={22} />}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToNextImage();
                  }}
                  aria-label={t.nextImage}
                  className="absolute end-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/15 text-white flex items-center justify-center hover:bg-white/30"
                >
                  {lang === 'ar' ? <ChevronLeft size={22} /> : <ChevronRight size={22} />}
                </button>
              </>
            ) : null}
          </div>

          {images.length > 1 ? (
            <div className="pb-5 flex items-center justify-center gap-2">
              {images.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setActiveImageIdx(idx);
                    setZoomScale(1);
                  }}
                  aria-label={`${idx + 1} / ${images.length}`}
                  className={`h-2 rounded-full transition-all ${
                    activeImageIdx === idx ? 'w-6 bg-white' : 'w-2 bg-white/40'
                  }`}
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
