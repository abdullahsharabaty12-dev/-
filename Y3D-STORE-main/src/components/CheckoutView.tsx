import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  CheckCircle2,
  MapPin,
  Store,
  Tag,
  Truck,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { ApiError, api } from '../lib/api.ts';
import { computeCartTotals, formatCurrencyJOD, validateCheckoutInput } from '../lib/commerce.ts';
import type { Coupon, FulfillmentMethod, Order } from '../lib/types.ts';

interface CheckoutViewProps {
  onBack: () => void;
  onOrderConfirmed: (order: Order) => void;
}

export function CheckoutView({ onBack, onOrderConfirmed }: CheckoutViewProps) {
  const { lang, t, user, store, cart, setCart, showToast } = useApp();
  const [customerName, setCustomerName] = useState(user?.displayName || '');
  const [customerPhone, setCustomerPhone] = useState('');
  const [fulfillmentMethod, setFulfillmentMethod] = useState<FulfillmentMethod>('delivery');
  const [deliveryAddress, setDeliveryAddress] = useState(user?.location || '');
  const [orderNotes, setOrderNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Coupon state
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    coupon: Coupon;
    discountAmount: number;
    finalTotal: number;
  } | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);

  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;
  const totals = computeCartTotals(cart);
  const pickupAddress =
    lang === 'ar' ? store?.pickupAddressAr || '' : store?.pickupAddressEn || '';

  const effectiveTotal = appliedCoupon ? appliedCoupon.finalTotal : totals.totalAmount;

  const mapCouponError = (err: ApiError): string => {
    switch (err.errorCode) {
      case 'COUPON_NOT_FOUND':
        return t.couponErrNotFound;
      case 'COUPON_INACTIVE':
        return t.couponErrInactive;
      case 'COUPON_NOT_STARTED':
        return t.couponErrNotStarted;
      case 'COUPON_EXPIRED':
        return t.couponErrExpired;
      case 'COUPON_USAGE_LIMIT':
        return t.couponErrUsageLimit;
      case 'COUPON_MIN_ORDER':
        return `${t.couponErrMinOrder} ${formatCurrencyJOD(err.minOrderAmount ?? 0, lang)}`;
      default:
        return t.couponErrNotFound;
    }
  };

  const handleApplyCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    setCouponError(null);
    setValidatingCoupon(true);
    try {
      const res = await api.validateCoupon(code);
      setAppliedCoupon({
        coupon: res.coupon,
        discountAmount: res.discountAmount,
        finalTotal: res.finalTotal,
      });
      setCouponInput(res.coupon.code);
      showToast(t.couponApplied);
    } catch (err) {
      setAppliedCoupon(null);
      if (err instanceof ApiError) {
        setCouponError(mapCouponError(err));
      } else {
        setCouponError(t.errGeneric);
      }
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const validation = validateCheckoutInput({
      customerName,
      customerPhone,
      fulfillmentMethod,
      deliveryAddress,
    });

    if (!validation.valid) {
      if (validation.field === 'customerName') setError(t.errNameRequired);
      else if (validation.field === 'customerPhone') setError(t.errPhoneRequired);
      else setError(t.errDeliveryAddressRequired);
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.placeOrder({
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        fulfillmentMethod,
        deliveryAddress: fulfillmentMethod === 'delivery' ? deliveryAddress.trim() : '',
        orderNotes: orderNotes.trim(),
        couponCode: appliedCoupon?.coupon.code || undefined,
      });
      setCart([]);
      onOrderConfirmed(res.order);
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === 'EMPTY_CART') {
        setError(t.emptyCartTitle);
      } else if (err instanceof ApiError && err.errorCode === 'CART_HAS_UNAVAILABLE') {
        setError(t.cartHasUnavailable);
      } else if (
        err instanceof ApiError &&
        (err.errorCode === 'EXCEEDS_STOCK' || err.errorCode === 'INSUFFICIENT_STOCK')
      ) {
        setError(t.exceedsStockErr);
      } else if (err instanceof ApiError && err.errorCode === 'CHECKOUT_CUSTOMERNAME') {
        setError(t.errNameRequired);
      } else if (err instanceof ApiError && err.errorCode === 'CHECKOUT_CUSTOMERPHONE') {
        setError(t.errPhoneRequired);
      } else if (err instanceof ApiError && err.errorCode === 'CHECKOUT_DELIVERYADDRESS') {
        setError(t.errDeliveryAddressRequired);
      } else if (err instanceof ApiError && err.errorCode?.startsWith('COUPON_')) {
        setError(mapCouponError(err));
        setAppliedCoupon(null);
      } else {
        setError(t.errGeneric);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5 pb-8" noValidate>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={t.back}
          className="min-w-[44px] min-h-[44px] rounded-xl border border-[#E8E4DC] bg-white flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA]"
        >
          <BackIcon size={18} />
        </button>
        <h2 className="text-lg font-bold text-[#141413]">{t.checkoutTitle}</h2>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
        >
          {error}
        </div>
      ) : null}

      {/* Customer Information */}
      <section className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-3.5">
        <h3 className="text-sm font-bold text-[#141413]">{t.customerInfoSection}</h3>

        <div>
          <label htmlFor="checkout-name" className="block text-xs font-medium text-[#4A453F] mb-1.5">
            {t.fullNameLabel} <span className="text-rose-600">*</span>
          </label>
          <input
            id="checkout-name"
            type="text"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] focus:outline-none focus:border-[#141413]"
          />
        </div>

        <div>
          <label htmlFor="checkout-phone" className="block text-xs font-medium text-[#4A453F] mb-1.5">
            {t.phoneLabel} <span className="text-rose-600">*</span>
          </label>
          <input
            id="checkout-phone"
            type="tel"
            dir="ltr"
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            placeholder={t.phonePlaceholder}
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] placeholder:text-[#9A938A] focus:outline-none focus:border-[#141413]"
          />
        </div>
      </section>

      {/* Fulfillment Method */}
      <section className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-3.5">
        <h3 className="text-sm font-bold text-[#141413]">{t.fulfillmentSection}</h3>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setFulfillmentMethod('delivery')}
            className={`min-h-[48px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
              fulfillmentMethod === 'delivery'
                ? 'bg-[#141413] text-white border-[#141413]'
                : 'bg-[#FAF9F6] text-[#141413] border-[#E8E4DC] hover:bg-[#F3F0EA]'
            }`}
          >
            <Truck size={16} />
            <span>{t.homeDelivery}</span>
          </button>

          <button
            type="button"
            onClick={() => setFulfillmentMethod('pickup')}
            className={`min-h-[48px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
              fulfillmentMethod === 'pickup'
                ? 'bg-[#141413] text-white border-[#141413]'
                : 'bg-[#FAF9F6] text-[#141413] border-[#E8E4DC] hover:bg-[#F3F0EA]'
            }`}
          >
            <Store size={16} />
            <span>{t.storePickup}</span>
          </button>
        </div>

        {fulfillmentMethod === 'delivery' ? (
          <div>
            <label
              htmlFor="checkout-address"
              className="block text-xs font-medium text-[#4A453F] mb-1.5"
            >
              {t.deliveryAddressLabel} <span className="text-rose-600">*</span>
            </label>
            <textarea
              id="checkout-address"
              rows={2}
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
              placeholder={t.deliveryAddressPlaceholder}
              className="w-full p-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] placeholder:text-[#9A938A] focus:outline-none focus:border-[#141413]"
            />
          </div>
        ) : (
          <div className="rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] p-3 flex items-start gap-2.5 text-xs text-[#4A453F]">
            <MapPin size={16} className="text-[#8C6239] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-[#141413]">{t.pickupAddressInfo}</p>
              <p className="mt-0.5">{pickupAddress || '-'}</p>
            </div>
          </div>
        )}

        <div>
          <label htmlFor="checkout-notes" className="block text-xs font-medium text-[#4A453F] mb-1.5">
            {t.orderNotesLabel}{' '}
            <span className="text-[#8C857B] font-normal">({t.optional})</span>
          </label>
          <input
            id="checkout-notes"
            type="text"
            value={orderNotes}
            onChange={(e) => setOrderNotes(e.target.value)}
            placeholder={t.orderNotesPlaceholder}
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] placeholder:text-[#9A938A] focus:outline-none focus:border-[#141413]"
          />
        </div>
      </section>

      {/* Feature 15: Discount Coupon */}
      <section className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-3">
        <label htmlFor="checkout-coupon" className="text-sm font-bold text-[#141413] inline-flex items-center gap-1.5">
          <Tag size={15} className="text-[#8C6239]" />
          <span>{t.couponCodeLabel}</span>
          <span className="text-xs font-normal text-[#8C857B]">({t.optional})</span>
        </label>

        <div className="flex items-center gap-2">
          <input
            id="checkout-coupon"
            type="text"
            dir="ltr"
            disabled={Boolean(appliedCoupon)}
            value={couponInput}
            onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
            placeholder={t.couponCodePlaceholder}
            className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] font-mono-num text-sm uppercase text-[#141413] placeholder:normal-case placeholder:text-[#9A938A] focus:outline-none focus:border-[#141413] disabled:opacity-75"
          />
          {appliedCoupon ? (
            <button
              type="button"
              onClick={handleRemoveCoupon}
              className="min-h-[44px] px-4 rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 inline-flex items-center gap-1"
            >
              <X size={14} />
              <span>{t.removeCoupon}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={validatingCoupon || !couponInput.trim()}
              onClick={handleApplyCoupon}
              className="min-h-[44px] px-4 rounded-xl bg-[#141413] text-white text-xs font-semibold hover:bg-[#2A2927] disabled:opacity-50"
            >
              {validatingCoupon ? t.loading : t.applyCoupon}
            </button>
          )}
        </div>

        {couponError ? (
          <p role="alert" className="text-xs font-medium text-rose-700">
            {couponError}
          </p>
        ) : null}

        {appliedCoupon ? (
          <p className="text-xs font-semibold text-emerald-700">
            {t.couponApplied}: {appliedCoupon.coupon.code} (-{formatCurrencyJOD(appliedCoupon.discountAmount, lang)})
          </p>
        ) : null}
      </section>

      {/* Payment Method (COD Only) */}
      <section className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-2">
        <h3 className="text-sm font-bold text-[#141413]">{t.paymentMethodSection}</h3>
        <div className="rounded-xl border border-[#141413] bg-[#FAF9F6] p-3.5 flex items-center gap-3">
          <Banknote size={20} className="text-[#8C6239] shrink-0" />
          <div>
            <p className="text-sm font-semibold text-[#141413]">{t.cashOnDelivery}</p>
            <p className="text-xs text-[#6B655D]">{t.codDescription}</p>
          </div>
        </div>
      </section>

      {/* Order Summary */}
      <section className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-3">
        <h3 className="text-sm font-bold text-[#141413]">{t.orderSummarySection}</h3>

        <div className="divide-y divide-[#F3F0EA]">
          {cart.map((item) => {
            const opts = Object.entries(item.selectedOptions);
            return (
              <div key={item.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-[#141413]">
                    {item.productName}{' '}
                    <span className="font-mono-num text-[#787168]">× {item.quantity}</span>
                  </p>
                  {opts.length > 0 ? (
                    <p className="text-[#787168] mt-0.5">
                      {opts.map(([k, v]) => `${k}: ${v}`).join(' · ')}
                    </p>
                  ) : null}
                </div>
                <span className="font-mono-num font-semibold text-[#141413] shrink-0">
                  {formatCurrencyJOD(item.price * item.quantity, lang)}
                </span>
              </div>
            );
          })}
        </div>

        <div className="border-t border-[#E8E4DC] pt-3 space-y-1.5 text-xs text-[#6B655D]">
          <div className="flex justify-between">
            <span>{t.fulfillmentLabel}</span>
            <span className="font-medium text-[#141413]">
              {fulfillmentMethod === 'delivery' ? t.homeDelivery : t.storePickup}
            </span>
          </div>
          <div className="flex justify-between">
            <span>{t.paymentLabel}</span>
            <span className="font-medium text-[#141413]">{t.cashOnDelivery}</span>
          </div>

          {appliedCoupon ? (
            <>
              <div className="flex justify-between">
                <span>{t.subtotalLabel}</span>
                <span className="font-mono-num text-[#141413]">
                  {formatCurrencyJOD(totals.totalAmount, lang)}
                </span>
              </div>
              <div className="flex justify-between text-emerald-700 font-semibold">
                <span>
                  {t.discountAmountLabel} ({appliedCoupon.coupon.code})
                </span>
                <span className="font-mono-num">
                  -{formatCurrencyJOD(appliedCoupon.discountAmount, lang)}
                </span>
              </div>
            </>
          ) : null}

          <div className="flex justify-between pt-1.5 text-sm font-bold text-[#141413]">
            <span>{t.totalAmount}</span>
            <span className="font-mono-num">{formatCurrencyJOD(effectiveTotal, lang)}</span>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting || cart.length === 0}
          className="w-full min-h-[48px] rounded-xl bg-[#141413] text-white text-sm font-semibold hover:bg-[#2A2927] active:scale-[0.99] transition-all disabled:opacity-60"
        >
          {submitting ? t.placingOrder : t.placeOrder}
        </button>
      </section>
    </form>
  );
}

interface OrderConfirmationViewProps {
  order: Order;
  onContinueShopping: () => void;
  onViewOrders: () => void;
}

export function OrderConfirmationView({
  order,
  onContinueShopping,
  onViewOrders,
}: OrderConfirmationViewProps) {
  const { lang, t } = useApp();

  return (
    <div className="py-4 space-y-5">
      <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-3">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
          <CheckCircle2 size={28} />
        </div>
        <h2 className="text-xl font-bold text-[#141413]">{t.orderConfirmedTitle}</h2>
        <p className="text-sm text-[#6B655D] max-w-sm mx-auto">{t.orderConfirmedSubtitle}</p>

        <div className="inline-block rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] px-4 py-2.5">
          <p className="text-[11px] text-[#787168]">{t.orderNumberLabel}</p>
          <p className="font-mono-num text-base font-bold text-[#141413]">{order.orderNumber}</p>
        </div>
      </div>

      <div className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-2.5 text-xs">
        <div className="flex justify-between">
          <span className="text-[#6B655D]">{t.customerLabel}</span>
          <span className="font-medium text-[#141413]">{order.customerName}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#6B655D]">{t.fulfillmentLabel}</span>
          <span className="font-medium text-[#141413]">
            {order.fulfillmentMethod === 'delivery' ? t.homeDelivery : t.storePickup}
          </span>
        </div>
        {order.deliveryAddress ? (
          <div className="flex justify-between gap-4">
            <span className="text-[#6B655D] shrink-0">{t.deliveryAddressLabel}</span>
            <span className="font-medium text-[#141413] text-end">{order.deliveryAddress}</span>
          </div>
        ) : null}
        <div className="flex justify-between">
          <span className="text-[#6B655D]">{t.paymentLabel}</span>
          <span className="font-medium text-[#141413]">{t.cashOnDelivery}</span>
        </div>
        {order.discountAmount > 0 ? (
          <div className="flex justify-between text-emerald-700 font-semibold">
            <span>
              {t.discountAmountLabel} ({order.couponCode})
            </span>
            <span className="font-mono-num">-{formatCurrencyJOD(order.discountAmount, lang)}</span>
          </div>
        ) : null}
        <div className="flex justify-between pt-2 border-t border-[#F3F0EA] text-sm font-bold text-[#141413]">
          <span>{t.totalAmount}</span>
          <span className="font-mono-num">{formatCurrencyJOD(order.totalAmount, lang)}</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={onViewOrders}
          className="min-h-[48px] rounded-xl border border-[#E8E4DC] bg-white text-xs font-semibold text-[#141413] hover:bg-[#F3F0EA]"
        >
          {t.viewMyOrders}
        </button>
        <button
          type="button"
          onClick={onContinueShopping}
          className="min-h-[48px] rounded-xl bg-[#141413] text-white text-xs font-semibold hover:bg-[#2A2927]"
        >
          {t.continueShopping}
        </button>
      </div>
    </div>
  );
}
