import { Sparkles } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatUtcDate } from '../../lib/commerce.ts';
import type { ProductSuggestion } from '../../lib/types.ts';

interface AdminSuggestionsTabProps {
  suggestions: ProductSuggestion[];
}

export function AdminSuggestionsTab({ suggestions }: AdminSuggestionsTabProps) {
  const { lang, t } = useApp();

  return (
    <div className="space-y-4">
      <h2 className="text-base font-bold text-[#141413]">{t.adminTabSuggestions}</h2>

      {suggestions.length === 0 ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-2">
          <Sparkles size={24} className="mx-auto text-[#8C857B]" />
          <p className="text-xs sm:text-sm text-[#6B655D]">{t.noAdminSuggestions}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {suggestions.map((item) => (
            <div
              key={item.id}
              className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h3 className="text-sm font-bold text-[#141413]">{item.productName}</h3>
                  <p className="text-xs text-[#787168]">
                    {t.suggestedBy}: <strong className="text-[#141413]">{item.customerName}</strong> ·{' '}
                    {formatUtcDate(item.createdAt, lang)}
                  </p>
                </div>

                {item.referenceImageUrl ? (
                  <div className="w-16 h-16 rounded-xl overflow-hidden border border-[#E8E4DC] bg-[#F3F0EA] shrink-0">
                    <img
                      src={item.referenceImageUrl}
                      alt={item.productName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : null}
              </div>

              <p className="text-xs sm:text-sm text-[#4A453F] leading-relaxed whitespace-pre-line">
                {item.description}
              </p>

              {item.additionalInfo ? (
                <p className="text-xs text-[#787168] border-t border-[#F3F0EA] pt-2">
                  {t.additionalInfoLabel}: {item.additionalInfo}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
