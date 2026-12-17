import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, History, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { api } from '../lib/api.ts';
import type { RecentlyViewedItem } from '../lib/types.ts';
import { ProductCard } from './ProductCard.tsx';

interface RecentlyViewedViewProps {
  onBack: () => void;
  onOpenProduct: (productId: number) => void;
  onCleared?: () => void;
}

export function RecentlyViewedView({
  onBack,
  onOpenProduct,
  onCleared,
}: RecentlyViewedViewProps) {
  const { lang, t, showToast } = useApp();
  const [items, setItems] = useState<RecentlyViewedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmingClear, setConfirmingClear] = useState(false);

  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getRecentlyViewed();
      setItems(res.items);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleConfirmClear = async () => {
    try {
      await api.clearRecentlyViewed();
      setItems([]);
      setConfirmingClear(false);
      onCleared?.();
    } catch {
      showToast(t.errGeneric);
    }
  };

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label={t.back}
            className="min-w-[44px] min-h-[44px] rounded-xl border border-[#E8E4DC] bg-white flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA]"
          >
            <BackIcon size={18} />
          </button>
          <h2 className="text-lg font-bold text-[#141413]">{t.recentlyViewedTitle}</h2>
        </div>

        {items.length > 0 ? (
          <button
            type="button"
            onClick={() => setConfirmingClear(true)}
            className="min-h-[40px] px-3 rounded-xl border border-rose-200 bg-white text-xs font-semibold text-rose-700 inline-flex items-center gap-1.5 hover:bg-rose-50"
          >
            <Trash2 size={14} />
            <span>{t.clearHistory}</span>
          </button>
        ) : null}
      </div>

      {confirmingClear ? (
        <div
          role="dialog"
          aria-modal="true"
          className="bg-white border border-rose-200 rounded-2xl p-4 space-y-3"
        >
          <p className="text-sm font-semibold text-[#141413]">{t.clearHistoryConfirm}</p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleConfirmClear}
              className="flex-1 min-h-[44px] rounded-xl bg-rose-700 text-white text-xs font-semibold hover:bg-rose-800"
            >
              {t.confirm}
            </button>
            <button
              type="button"
              onClick={() => setConfirmingClear(false)}
              className="flex-1 min-h-[44px] rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-semibold text-[#141413]"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center text-xs text-[#6B655D]">
          {t.loading}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-2.5">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F3F0EA] text-[#6B655D] flex items-center justify-center">
            <History size={22} />
          </div>
          <p className="text-sm font-semibold text-[#141413]">{t.recentlyViewedEmpty}</p>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2 sm:gap-3.5">
          {items.map((item) => (
            <ProductCard
              key={item.product.id}
              product={item.product}
              onSelect={onOpenProduct}
            />
          ))}
        </div>
      )}
    </div>
  );
}
