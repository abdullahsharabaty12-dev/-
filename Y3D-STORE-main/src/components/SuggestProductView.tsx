import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, ImagePlus, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { ApiError, api, readFileAsDataUrl } from '../lib/api.ts';

interface SuggestProductViewProps {
  onBack: () => void;
}

export function SuggestProductView({ onBack }: SuggestProductViewProps) {
  const { lang, t } = useApp();
  const [productName, setProductName] = useState('');
  const [description, setDescription] = useState('');
  const [additionalInfo, setAdditionalInfo] = useState('');
  const [referenceImage, setReferenceImage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setReferenceImage(dataUrl);
    } catch {
      setError(t.errGeneric);
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!productName.trim() || !description.trim()) {
      setError(t.errSuggestionFields);
      return;
    }

    setSubmitting(true);
    try {
      await api.submitSuggestion({
        productName: productName.trim(),
        description: description.trim(),
        referenceImage,
        additionalInfo: additionalInfo.trim(),
      });
      setSubmitted(true);
      setProductName('');
      setDescription('');
      setAdditionalInfo('');
      setReferenceImage('');
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === 'SUGGESTION_FIELDS_REQUIRED') {
        setError(t.errSuggestionFields);
      } else {
        setError(t.errGeneric);
      }
    } finally {
      setSubmitting(false);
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
        <div>
          <h2 className="text-lg font-bold text-[#141413]">{t.suggestProductTitle}</h2>
          <p className="text-xs text-[#6B655D]">{t.suggestProductSubtitle}</p>
        </div>
      </div>

      {submitted ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <CheckCircle2 size={24} />
          </div>
          <p className="text-sm font-semibold text-[#141413]">{t.suggestionSubmitted}</p>
          <div className="pt-1 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => setSubmitted(false)}
              className="min-h-[44px] px-4 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-semibold text-[#141413]"
            >
              {t.suggestProductTitle}
            </button>
            <button
              type="button"
              onClick={onBack}
              className="min-h-[44px] px-4 rounded-xl bg-[#141413] text-white text-xs font-semibold"
            >
              {t.back}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-4">
          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              {error}
            </div>
          ) : null}

          <div>
            <label htmlFor="suggest-name" className="block text-xs font-medium text-[#4A453F] mb-1.5">
              {t.suggestedNameLabel} <span className="text-rose-600">*</span>
            </label>
            <input
              id="suggest-name"
              type="text"
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              placeholder={t.suggestedNamePlaceholder}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] placeholder:text-[#9A938A] focus:outline-none focus:border-[#141413]"
            />
          </div>

          <div>
            <label htmlFor="suggest-details" className="block text-xs font-medium text-[#4A453F] mb-1.5">
              {t.suggestedDetailsLabel} <span className="text-rose-600">*</span>
            </label>
            <textarea
              id="suggest-details"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t.suggestedDetailsPlaceholder}
              className="w-full p-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] placeholder:text-[#9A938A] focus:outline-none focus:border-[#141413]"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-[#4A453F] mb-1.5">
              {t.referenceImageLabel}{' '}
              <span className="text-[#8C857B] font-normal">({t.optional})</span>
            </span>

            {referenceImage ? (
              <div className="relative w-32 h-32 rounded-xl overflow-hidden border border-[#E8E4DC]">
                <img
                  src={referenceImage}
                  alt={t.referenceImageLabel}
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setReferenceImage('')}
                  aria-label={t.removeImage}
                  className="absolute top-1.5 end-1.5 w-7 h-7 rounded-lg bg-black/70 text-white flex items-center justify-center"
                >
                  <X size={14} />
                </button>
              </div>
            ) : (
              <label className="min-h-[48px] px-4 rounded-xl border border-dashed border-[#C9C1B4] bg-[#FAF9F6] inline-flex items-center gap-2 text-xs font-medium text-[#4A453F] cursor-pointer hover:bg-[#F3F0EA]">
                <ImagePlus size={16} />
                <span>{t.uploadImage}</span>
                <input type="file" accept="image/*" onChange={handleImagePick} className="sr-only" />
              </label>
            )}
          </div>

          <div>
            <label htmlFor="suggest-info" className="block text-xs font-medium text-[#4A453F] mb-1.5">
              {t.additionalInfoLabel}{' '}
              <span className="text-[#8C857B] font-normal">({t.optional})</span>
            </label>
            <input
              id="suggest-info"
              type="text"
              value={additionalInfo}
              onChange={(e) => setAdditionalInfo(e.target.value)}
              placeholder={t.additionalInfoPlaceholder}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] placeholder:text-[#9A938A] focus:outline-none focus:border-[#141413]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[48px] rounded-xl bg-[#141413] text-white text-sm font-semibold hover:bg-[#2A2927] transition-all disabled:opacity-60"
          >
            {submitting ? t.loading : t.submitSuggestion}
          </button>
        </form>
      )}
    </div>
  );
}
