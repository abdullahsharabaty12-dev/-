import { ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';

interface PrivacyPolicyViewProps {
  onBack: () => void;
}

export function PrivacyPolicyView({ onBack }: PrivacyPolicyViewProps) {
  const { lang, t, store } = useApp();
  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;
  const storeName =
    lang === 'ar' ? store?.nameAr || t.appNameFallback : store?.nameEn || t.appNameFallback;
  const pickupAddress =
    lang === 'ar' ? store?.pickupAddressAr || '' : store?.pickupAddressEn || '';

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
        <h2 className="text-lg font-bold text-[#141413]">{t.privacyPolicyTitle}</h2>
      </div>

      <article className="bg-white border border-[#E8E4DC] rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2.5 pb-3 border-b border-[#F3F0EA]">
          <div className="w-9 h-9 rounded-xl bg-[#F3F0EA] text-[#8C6239] flex items-center justify-center shrink-0">
            <ShieldCheck size={18} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#141413]">{storeName}</h3>
            <p className="text-xs text-[#6B655D]">{t.privacyIntro}</p>
          </div>
        </div>

        <section className="space-y-1.5">
          <h4 className="text-xs font-bold text-[#8C6239]">{t.privacySection1Title}</h4>
          <p className="text-xs text-[#4A453F] leading-relaxed">{t.privacySection1Body}</p>
        </section>

        <section className="space-y-1.5">
          <h4 className="text-xs font-bold text-[#8C6239]">{t.privacySection2Title}</h4>
          <p className="text-xs text-[#4A453F] leading-relaxed">{t.privacySection2Body}</p>
        </section>

        <section className="space-y-1.5">
          <h4 className="text-xs font-bold text-[#8C6239]">{t.privacySection3Title}</h4>
          <p className="text-xs text-[#4A453F] leading-relaxed">{t.privacySection3Body}</p>
        </section>

        {store?.phone || pickupAddress ? (
          <section className="space-y-1.5 pt-2 border-t border-[#F3F0EA]">
            <h4 className="text-xs font-bold text-[#8C6239]">{t.privacySection4Title}</h4>
            {store?.phone ? (
              <p className="text-xs text-[#4A453F]">
                <span dir="ltr">{store.phone}</span>
              </p>
            ) : null}
            {pickupAddress ? <p className="text-xs text-[#4A453F]">{pickupAddress}</p> : null}
          </section>
        ) : null}
      </article>
    </div>
  );
}
