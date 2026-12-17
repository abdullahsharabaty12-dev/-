import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Scale, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { api } from '../lib/api.ts';
import { formatCurrencyJOD } from '../lib/commerce.ts';
import type { Product } from '../lib/types.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';

interface ComparisonViewProps {
  onBack: () => void;
  onOpenProduct: (productId: number) => void;
}

export function ComparisonView({ onBack, onOpenProduct }: ComparisonViewProps) {
  const { lang, t, toggleComparison, refreshSignals, showToast } = useApp();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;

  const loadComparison = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getComparison();
      setProducts(res.products);
    } catch {
      setProducts([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadComparison();
  }, [loadComparison]);

  const handleRemoveItem = async (productId: number) => {
    await toggleComparison(productId);
    setProducts((prev) => prev.filter((p) => p.id !== productId));
  };

  const handleClearAll = async () => {
    try {
      await api.clearComparison();
      setProducts([]);
      await refreshSignals();
    } catch {
      showToast(t.errGeneric);
    }
  };

  // Collect all distinct specification labels across compared products
  const specKeys: string[] = [];
  for (const product of products) {
    for (const spec of product.specifications) {
      const label =
        lang === 'ar'
          ? spec.nameAr || spec.nameEn
          : spec.nameEn || spec.nameAr;
      if (label && !specKeys.includes(label)) {
        specKeys.push(label);
      }
    }
  }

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
          <h2 className="text-lg font-bold text-[#141413]">{t.compareTitle}</h2>
        </div>

        {products.length > 0 ? (
          <button
            type="button"
            onClick={handleClearAll}
            className="min-h-[40px] px-3 rounded-xl border border-rose-200 bg-white text-xs font-semibold text-rose-700 inline-flex items-center gap-1.5 hover:bg-rose-50 whitespace-nowrap shrink-0"
          >
            <Trash2 size={14} className="shrink-0" />
            <span>{t.clearComparison}</span>
          </button>
        ) : null}
      </div>

      {loading ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center text-xs text-[#6B655D]">
          {t.loading}
        </div>
      ) : products.length === 0 ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-2.5">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F3F0EA] text-[#6B655D] flex items-center justify-center">
            <Scale size={22} />
          </div>
          <p className="text-xs sm:text-sm text-[#6B655D] max-w-sm mx-auto leading-relaxed">
            {t.compareEmpty}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl overflow-x-auto">
          <table className="w-full text-start border-collapse min-w-[350px]">
            <thead>
              <tr className="border-b border-[#E8E4DC]">
                <th className="p-2.5 text-xs font-semibold text-[#787168] text-start w-24 align-top">
                  {t.compareAttribute}
                </th>
                {products.map((product) => (
                  <th key={product.id} className="p-2.5 text-start align-top min-w-[125px]">
                    <div className="space-y-2">
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => onOpenProduct(product.id)}
                          className="w-full aspect-[4/3] rounded-xl overflow-hidden bg-[#F3F0EA] border border-[#E8E4DC] block"
                        >
                          <ImageWithFallback
                            src={product.images[0]}
                            alt={product.name}
                            className="w-full h-full object-cover"
                            iconSize={20}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(product.id)}
                          aria-label={`${t.remove} ${product.name}`}
                          className="absolute top-1.5 end-1.5 w-7 h-7 rounded-lg bg-black/75 text-white flex items-center justify-center"
                        >
                          <X size={13} />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenProduct(product.id)}
                        className="text-xs font-bold text-[#141413] hover:underline text-start line-clamp-2"
                      >
                        {product.name}
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3F0EA] text-xs">
              <tr>
                <td className="p-3 font-semibold text-[#6B655D]">{t.comparePrice}</td>
                {products.map((p) => (
                  <td key={p.id} className="p-3 font-mono-num">
                    <span className="font-bold text-[#141413]">
                      {formatCurrencyJOD(p.effectivePrice, lang)}
                    </span>
                    {p.hasActiveDiscount ? (
                      <span className="block text-[11px] text-[#8C857B] line-through">
                        {formatCurrencyJOD(p.price, lang)}
                      </span>
                    ) : null}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-3 font-semibold text-[#6B655D]">{t.compareAvailability}</td>
                {products.map((p) => (
                  <td key={p.id} className="p-3">
                    <span
                      className={`font-semibold ${
                        p.isAvailable ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {p.isAvailable ? t.available : t.unavailable}
                    </span>
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-3 font-semibold text-[#6B655D]">{t.compareCondition}</td>
                {products.map((p) => (
                  <td key={p.id} className="p-3 text-[#141413]">
                    {t.conditionNew}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-3 font-semibold text-[#6B655D]">{t.compareOptions}</td>
                {products.map((p) => (
                  <td key={p.id} className="p-3 text-[#4A453F]">
                    {p.options.length === 0 ? (
                      <span className="text-[#8C857B]">{t.compareNoOptions}</span>
                    ) : (
                      <div className="space-y-1">
                        {p.options.map((opt) => (
                          <div key={opt.name}>
                            <span className="font-semibold text-[#141413]">{opt.name}:</span>{' '}
                            <span>{opt.values.join(', ')}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-3 font-semibold text-[#6B655D] align-top">{t.compareDescription}</td>
                {products.map((p) => (
                  <td key={p.id} className="p-3 text-[#4A453F] align-top leading-relaxed">
                    <span className="line-clamp-3">{p.description || t.noDescription}</span>
                  </td>
                ))}
              </tr>
              {specKeys.map((specLabel) => (
                <tr key={specLabel}>
                  <td className="p-3 font-semibold text-[#6B655D]">{specLabel}</td>
                  {products.map((p) => {
                    const matched = p.specifications.find(
                      (s) =>
                        (lang === 'ar' ? s.nameAr || s.nameEn : s.nameEn || s.nameAr) === specLabel
                    );
                    const val = matched
                      ? lang === 'ar'
                        ? matched.valueAr || matched.valueEn
                        : matched.valueEn || matched.valueAr
                      : '—';
                    return (
                      <td key={p.id} className="p-3 text-[#141413]">
                        {val}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
