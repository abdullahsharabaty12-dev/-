import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Heart, ShoppingBag } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { ApiError, api } from '../lib/api.ts';
import { formatCurrencyJOD } from '../lib/commerce.ts';
import type { FavoriteItem, Product } from '../lib/types.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';

interface FavoritesViewProps {
  onBack: () => void;
  onOpenProduct: (productId: number) => void;
}

export function FavoritesView({ onBack, onOpenProduct }: FavoritesViewProps) {
  const { lang, t, setCart, toggleFavorite, showToast } = useApp();
  const [items, setItems] = useState<FavoriteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [addingId, setAddingId] = useState<number | null>(null);

  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;

  const loadFavorites = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getFavorites();
      setItems(res.items);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFavorites();
  }, [loadFavorites]);

  const handleRemoveFavorite = async (productId: number) => {
    await toggleFavorite(productId);
    setItems((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const handleQuickAddToCart = async (product: Product) => {
    if (!product.isAvailable) return;

    const autoSelected: Record<string, string> = {};
    let needsChoice = false;
    for (const group of product.options) {
      if (group.values.length === 1) {
        autoSelected[group.name] = group.values[0];
      } else if (group.values.length > 1) {
        needsChoice = true;
      }
    }

    if (needsChoice) {
      onOpenProduct(product.id);
      return;
    }

    setAddingId(product.id);
    try {
      const res = await api.addToCart(product.id, 1, autoSelected);
      setCart(res.items);
      showToast(t.addedToCart);
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === 'EXCEEDS_STOCK') {
        showToast(t.exceedsStockErr);
      } else {
        showToast(t.errGeneric);
      }
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={t.back}
          className="min-w-[44px] min-h-[44px] rounded-xl border border-[#E8E4DC] bg-white flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA]"
        >
          <BackIcon size={18} />
        </button>
        <h2 className="text-lg font-bold text-[#141413]">{t.favoritesTitle}</h2>
      </div>

      {loading ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center text-xs text-[#6B655D]">
          {t.loading}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-2.5">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F3F0EA] text-[#6B655D] flex items-center justify-center">
            <Heart size={22} />
          </div>
          <p className="text-sm font-semibold text-[#141413]">{t.favoritesEmpty}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {items.map(({ product }) => (
            <div
              key={product.id}
              className="bg-white border border-[#E8E4DC] rounded-2xl overflow-hidden flex flex-col"
            >
              <div className="flex gap-3.5 p-3.5">
                <button
                  type="button"
                  onClick={() => onOpenProduct(product.id)}
                  className="w-24 h-24 rounded-xl overflow-hidden bg-[#F3F0EA] border border-[#E8E4DC] shrink-0"
                >
                  <ImageWithFallback
                    src={product.images[0]}
                    alt={product.name}
                    className="w-full h-full object-cover"
                    iconSize={20}
                  />
                </button>

                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenProduct(product.id)}
                      className="text-start min-w-0"
                    >
                      <h3 className="text-sm font-semibold text-[#141413] line-clamp-2">
                        {product.name}
                      </h3>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRemoveFavorite(product.id)}
                      aria-label={t.removeFromFavorites}
                      className="min-w-[40px] min-h-[40px] -mt-1 -me-1 rounded-xl flex items-center justify-center text-rose-600 hover:bg-rose-50 shrink-0"
                    >
                      <Heart size={18} className="fill-rose-600" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-mono-num text-sm font-bold text-[#141413]">
                      {formatCurrencyJOD(product.effectivePrice, lang)}
                    </span>
                    {product.hasActiveDiscount ? (
                      <span className="font-mono-num text-xs text-[#8C857B] line-through">
                        {formatCurrencyJOD(product.price, lang)}
                      </span>
                    ) : null}
                  </div>

                  <span
                    className={`text-[11px] font-semibold ${
                      product.isAvailable ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {product.isAvailable ? t.available : t.unavailable}
                  </span>
                </div>
              </div>

              <div className="px-3.5 pb-3.5 pt-1 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenProduct(product.id)}
                  className="flex-1 min-h-[44px] rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-semibold text-[#141413] hover:bg-[#F3F0EA]"
                >
                  {t.viewDetails}
                </button>
                {product.isAvailable ? (
                  <button
                    type="button"
                    disabled={addingId === product.id}
                    onClick={() => handleQuickAddToCart(product)}
                    className="flex-1 min-h-[44px] rounded-xl bg-[#141413] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#2A2927] disabled:opacity-50"
                  >
                    <ShoppingBag size={14} />
                    <span>{t.addToCart}</span>
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
