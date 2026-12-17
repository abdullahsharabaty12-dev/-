import React, { useRef, useState } from 'react';
import { Edit2, Plus, Tag, Trash2, X } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatCurrencyJOD } from '../../lib/commerce.ts';
import type { Coupon, DiscountType } from '../../lib/types.ts';

interface AdminCouponsTabProps {
  coupons: Coupon[];
  onRefresh: () => Promise<void>;
}

export function AdminCouponsTab({ coupons, onRefresh }: AdminCouponsTabProps) {
  const { lang, t, showToast } = useApp();
  const [editing, setEditing] = useState<Coupon | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<DiscountType>('percentage');
  const [discountValue, setDiscountValue] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const [minOrderAmount, setMinOrderAmount] = useState('0');
  const [isActive, setIsActive] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const scrollToForm = () => {
    window.requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setDiscountType('percentage');
    setDiscountValue('');
    setStartDate('');
    setEndDate('');
    setMaxUses('');
    setMinOrderAmount('0');
    setIsActive(true);
    setError(null);
    setIsFormOpen(true);
    scrollToForm();
  };

  const openEdit = (coupon: Coupon) => {
    setEditing(coupon);
    setCode(coupon.code);
    setDiscountType(coupon.discountType);
    setDiscountValue(String(coupon.discountValue));
    setStartDate(coupon.startDate || '');
    setEndDate(coupon.endDate || '');
    setMaxUses(coupon.maxUses !== null ? String(coupon.maxUses) : '');
    setMinOrderAmount(String(coupon.minOrderAmount ?? 0));
    setIsActive(coupon.isActive);
    setError(null);
    setIsFormOpen(true);
    scrollToForm();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedValue = Number(discountValue);
    const parsedMinOrder = minOrderAmount.trim() ? Number(minOrderAmount) : 0;
    const parsedMaxUses = maxUses.trim() ? Number(maxUses) : null;

    if (
      !code.trim() ||
      !Number.isFinite(parsedValue) ||
      parsedValue <= 0 ||
      !Number.isFinite(parsedMinOrder) ||
      parsedMinOrder < 0 ||
      (parsedMaxUses !== null && (!Number.isFinite(parsedMaxUses) || parsedMaxUses < 1))
    ) {
      setError(t.errGeneric);
      return;
    }

    if (discountType === 'percentage' && parsedValue > 100) {
      setError(t.errCouponPercentageRange);
      return;
    }

    if (startDate.trim() && endDate.trim() && startDate.trim() > endDate.trim()) {
      setError(t.errPromoValidation);
      return;
    }

    const payload = {
      code: code.trim().toUpperCase(),
      discountType,
      discountValue: parsedValue,
      startDate: startDate.trim() || null,
      endDate: endDate.trim() || null,
      maxUses: parsedMaxUses !== null ? Math.floor(parsedMaxUses) : null,
      minOrderAmount: parsedMinOrder,
      isActive,
    };

    setSaving(true);
    try {
      if (editing) {
        await api.adminUpdateCoupon(editing.id, payload);
      } else {
        await api.adminCreateCoupon(payload);
      }
      await onRefresh();
      setIsFormOpen(false);
      showToast(t.save);
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === 'COUPON_EXISTS') {
        setError(t.errCouponExists);
      } else if (err instanceof ApiError && err.message) {
        setError(err.message);
      } else {
        setError(t.errGeneric);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (coupon: Coupon) => {
    try {
      await api.adminDeleteCoupon(coupon.id);
      await onRefresh();
      showToast(t.delete);
    } catch {
      showToast(t.errGeneric);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold text-[#141413]">{t.adminTabCoupons}</h2>
        <button
          type="button"
          onClick={openCreate}
          className="min-h-[44px] px-4 rounded-xl bg-[#141413] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#2A2927]"
        >
          <Plus size={16} />
          <span>{t.addCoupon}</span>
        </button>
      </div>

      {isFormOpen ? (
        <form
          ref={formRef}
          onSubmit={handleSave}
          className="scroll-mt-20 bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-[#F3F0EA] pb-3">
            <h3 className="text-sm font-bold text-[#141413]">
              {editing ? t.editCoupon : t.addCoupon}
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="coupon-code" className="block text-xs font-medium text-[#4A453F] mb-1">
                {t.couponCodeField} <span className="text-rose-600">*</span>
              </label>
              <input
                id="coupon-code"
                type="text"
                required
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="SAVE10"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] font-mono-num text-sm uppercase text-[#141413]"
              />
            </div>

            <div>
              <label htmlFor="coupon-type" className="block text-xs font-medium text-[#4A453F] mb-1">
                {t.discountTypeLabel}
              </label>
              <select
                id="coupon-type"
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as DiscountType)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-semibold text-[#141413]"
              >
                <option value="percentage">{t.discountTypePercentage}</option>
                <option value="fixed">{t.couponFixedCurrency}</option>
              </select>
            </div>

            <div>
              <label htmlFor="coupon-val" className="block text-xs font-medium text-[#4A453F] mb-1">
                {t.discountValueLabel} <span className="text-rose-600">*</span>
              </label>
              <input
                id="coupon-val"
                type="number"
                step="0.01"
                min="0.01"
                required
                dir="ltr"
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] font-mono-num text-sm text-[#141413]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="coupon-start" className="block text-xs font-medium text-[#4A453F] mb-1">
                {t.startDateLabel} ({t.optional})
              </label>
              <input
                id="coupon-start"
                type="date"
                dir="ltr"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] font-mono-num text-xs text-[#141413]"
              />
            </div>

            <div>
              <label htmlFor="coupon-end" className="block text-xs font-medium text-[#4A453F] mb-1">
                {t.endDateLabel} ({t.optional})
              </label>
              <input
                id="coupon-end"
                type="date"
                dir="ltr"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] font-mono-num text-xs text-[#141413]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="coupon-max" className="block text-xs font-medium text-[#4A453F] mb-1">
                {t.couponMaxUsesLabel}
              </label>
              <input
                id="coupon-max"
                type="number"
                min="1"
                dir="ltr"
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] font-mono-num text-sm text-[#141413]"
              />
            </div>

            <div>
              <label htmlFor="coupon-min" className="block text-xs font-medium text-[#4A453F] mb-1">
                {t.couponMinOrderLabel}
              </label>
              <input
                id="coupon-min"
                type="number"
                step="0.01"
                min="0"
                dir="ltr"
                value={minOrderAmount}
                onChange={(e) => setMinOrderAmount(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] font-mono-num text-sm text-[#141413]"
              />
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={() => setIsActive((prev) => !prev)}
                className={`w-full min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between ${
                  isActive
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                <span>{t.couponActiveLabel}</span>
                <span>{isActive ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[46px] rounded-xl bg-[#141413] text-white text-xs font-semibold hover:bg-[#2A2927] disabled:opacity-50"
            >
              {saving ? t.loading : t.save}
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

      {coupons.length === 0 ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-2">
          <Tag size={24} className="mx-auto text-[#8C857B]" />
          <p className="text-xs sm:text-sm text-[#6B655D]">{t.noAdminCoupons}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {coupons.map((c) => (
            <div
              key={c.id}
              className="bg-white border border-[#E8E4DC] rounded-2xl p-4 flex items-center justify-between gap-3"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono-num text-sm font-bold text-[#141413]">{c.code}</span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                      c.isActive
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    {c.isActive ? t.available : t.unavailable}
                  </span>
                </div>
                <p className="text-xs text-[#6B655D] font-mono-num">
                  {c.discountType === 'percentage'
                    ? `${c.discountValue}%`
                    : formatCurrencyJOD(c.discountValue, lang)}{' '}
                  · {t.couponUsesLabel}: {c.usedCount}
                  {c.maxUses !== null ? `/${c.maxUses}` : ''}
                  {c.minOrderAmount > 0
                    ? ` · Min ${formatCurrencyJOD(c.minOrderAmount, lang)}`
                    : ''}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openEdit(c)}
                  aria-label={`${t.edit} ${c.code}`}
                  className="min-w-[40px] min-h-[40px] rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA]"
                >
                  <Edit2 size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(c)}
                  aria-label={`${t.delete} ${c.code}`}
                  className="min-w-[40px] min-h-[40px] rounded-xl border border-rose-200 bg-white flex items-center justify-center text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
