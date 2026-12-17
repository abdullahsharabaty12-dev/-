import { Heart, Scale, Star } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { formatCurrencyJOD } from '../lib/commerce.ts';
import type { Product } from '../lib/types.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';

interface ProductCardProps {
  product: Product;
  onSelect: (productId: number) => void;
}

export function ProductCard({ product, onSelect }: ProductCardProps) {
  const { lang, t, favoriteIds, comparisonIds, toggleFavorite, toggleComparison } = useApp();

  const isFavorite = favoriteIds.has(product.id);
  const isCompared = comparisonIds.has(product.id);

  return (
    <article className="group relative w-full bg-white border border-[#E8E4DC] rounded-xl sm:rounded-2xl overflow-hidden flex flex-col hover:border-[#C9C1B4] transition-all duration-200">
      {/* Top Floating Quick Action Buttons (Sibling to main open button — no nested buttons) */}
      <div className="absolute top-1.5 end-1.5 sm:top-2 sm:end-2 z-10 flex items-center gap-1 sm:gap-1.5">
        <button
          type="button"
          onClick={() => toggleComparison(product.id)}
          aria-label={`${t.compareButton} ${product.name}`}
          aria-pressed={isCompared}
          className={`w-7 h-7 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl border backdrop-blur-sm flex items-center justify-center transition-colors ${
            isCompared
              ? 'bg-[#141413] text-white border-[#141413]'
              : 'bg-white/90 text-[#4A453F] border-[#E8E4DC] hover:text-[#141413]'
          }`}
        >
          <Scale size={13} className="sm:w-[15px] sm:h-[15px]" />
        </button>

        <button
          type="button"
          onClick={() => toggleFavorite(product.id)}
          aria-label={
            isFavorite
              ? `${t.removeFromFavorites} ${product.name}`
              : `${t.addToFavorites} ${product.name}`
          }
          aria-pressed={isFavorite}
          className={`w-7 h-7 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl border backdrop-blur-sm flex items-center justify-center transition-colors ${
            isFavorite
              ? 'bg-rose-50/95 text-rose-600 border-rose-200'
              : 'bg-white/90 text-[#4A453F] border-[#E8E4DC] hover:text-rose-600'
          }`}
        >
          <Heart size={13} className={`sm:w-[15px] sm:h-[15px] ${isFavorite ? 'fill-rose-600' : ''}`} />
        </button>
      </div>

      {/* Main Clickable Card Body */}
      <button
        type="button"
        onClick={() => onSelect(product.id)}
        aria-label={product.name}
        className="w-full text-start flex-1 flex flex-col active:scale-[0.99] transition-transform"
      >
        <div className="w-full aspect-[4/3] bg-[#F3F0EA] overflow-hidden relative">
          <ImageWithFallback
            src={product.images[0]}
            alt={product.name}
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
          />
          {product.hasActiveDiscount ? (
            <span className="absolute bottom-1.5 start-1.5 sm:bottom-2 sm:start-2 z-10 px-1.5 py-0.5 rounded-md sm:rounded-lg bg-[#8C6239] text-white font-mono-num text-[10px] sm:text-[11px] font-bold">
              -{product.discountPercentage}%
            </span>
          ) : null}
        </div>

        <div className="p-2 sm:p-3.5 flex-1 w-full flex flex-col justify-between gap-1.5 sm:gap-2">
          <div>
            <div className="flex items-center gap-1 text-[10px] sm:text-[11px] text-[#787168] truncate">
              {product.categoryName ? (
                <span className="truncate">{product.categoryName}</span>
              ) : (
                <span className="shrink-0">{t.conditionNew}</span>
              )}
              {!product.isAvailable ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-rose-700 font-medium shrink-0">{t.unavailable}</span>
                </>
              ) : null}
            </div>

            <h3 className="mt-0.5 sm:mt-1 text-xs sm:text-sm font-semibold text-[#141413] line-clamp-2 leading-snug">
              {product.name}
            </h3>

            {product.reviewCount > 0 ? (
              <div className="mt-1 inline-flex items-center gap-1 text-[10px] sm:text-[11px] text-[#6B655D]">
                <Star size={11} className="fill-amber-500 text-amber-500" />
                <span className="font-mono-num font-semibold text-[#141413]">
                  {product.averageRating.toFixed(1)}
                </span>
                <span className="font-mono-num">({product.reviewCount})</span>
              </div>
            ) : null}
          </div>

          <div className="pt-0.5 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-0.5 sm:gap-2">
            <div className="min-w-0">
              <span className="font-mono-num text-xs sm:text-sm font-semibold text-[#141413] block truncate">
                {formatCurrencyJOD(product.effectivePrice, lang)}
              </span>
              {product.hasActiveDiscount ? (
                <span className="font-mono-num text-[10px] sm:text-[11px] text-[#8C857B] line-through block truncate">
                  {formatCurrencyJOD(product.price, lang)}
                </span>
              ) : null}
            </div>
            {product.isAvailable ? (
              <span className="text-[10px] sm:text-[11px] font-medium text-emerald-700 shrink-0">
                {t.available}
              </span>
            ) : null}
          </div>
        </div>
      </button>
    </article>
  );
}
