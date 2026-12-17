import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Lock,
  MapPin,
  Package,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { ApiError, api } from '../lib/api.ts';
import {
  canCustomerCancelOrder,
  formatCurrencyJOD,
  formatUtcDateTime,
  isOrderTerminalStatus,
} from '../lib/commerce.ts';
import { getStatusLabel } from '../lib/i18n.ts';
import type { Order, OrderStatus } from '../lib/types.ts';

interface OrderTrackingViewProps {
  order: Order;
  onBack: () => void;
  onReorderedToCart: () => void;
  onOrderUpdated?: (order: Order) => void;
}

const PROGRESS_STEPS: OrderStatus[] = [
  'New',
  'Confirmed',
  'Preparing',
  'Ready',
  'Completed',
];

export function OrderTrackingView({
  order,
  onBack,
  onReorderedToCart,
  onOrderUpdated,
}: OrderTrackingViewProps) {
  const { lang, t, setCart, showToast } = useApp();
  const [reordering, setReordering] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;
  const activeStepIdx = PROGRESS_STEPS.indexOf(order.status);
  const canCancel = canCustomerCancelOrder(order.status);
  const isLocked = isOrderTerminalStatus(order.status);

  useEffect(() => {
    if (isLocked || !onOrderUpdated) return;
    let active = true;
    const syncOrder = async () => {
      try {
        const res = await api.getMyOrders();
        if (!active) return;
        const latest = res.orders.find((o) => o.id === order.id);
        if (
          latest &&
          (latest.status !== order.status ||
            latest.statusHistory.length !== order.statusHistory.length)
        ) {
          onOrderUpdated(latest);
        }
      } catch {
        // ignore transient refresh failure
      }
    };

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        syncOrder();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncOrder();
      }
    }, 6000);

    return () => {
      active = false;
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.clearInterval(timer);
    };
  }, [isLocked, onOrderUpdated, order.id, order.status, order.statusHistory.length]);

  const getTimestampForStatus = (status: OrderStatus): string | null => {
    const found = order.statusHistory.find((entry) => entry.status === status);
    return found ? found.changedAt : null;
  };

  const handleReorder = async () => {
    setReordering(true);
    try {
      const res = await api.reorderOrder(order.id);
      setCart(res.items);

      if (res.warnings.length > 0) {
        const first = res.warnings[0];
        if (first.reason === 'UNAVAILABLE') {
          showToast(`${t.reorderUnavailableWarning} ${first.productName}`);
        } else if (first.reason === 'OPTION_MISSING') {
          showToast(`${t.reorderOptionWarning} ${first.productName}`);
        } else {
          showToast(`${t.reorderStockWarning} ${first.productName}`);
        }
      } else if (res.addedCount > 0) {
        showToast(t.reorderSuccess);
      } else {
        showToast(t.reorderNoneAdded);
      }

      if (res.addedCount > 0) {
        onReorderedToCart();
      }
    } catch {
      showToast(t.errGeneric);
    } finally {
      setReordering(false);
    }
  };

  const handleCancelOrder = async () => {
    setCancelling(true);
    try {
      const res = await api.cancelOrder(order.id);
      setConfirmCancel(false);
      showToast(t.orderCancelledSuccess);
      onOrderUpdated?.(res.order);
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.errorCode === 'ORDER_STATUS_LOCKED' || err.errorCode === 'ORDER_READY_CANCEL_LOCKED')
      ) {
        showToast(
          err.errorCode === 'ORDER_READY_CANCEL_LOCKED'
            ? t.errOrderReadyCancelLocked
            : t.errOrderStatusLocked
        );
        setConfirmCancel(false);
        try {
          const refreshed = await api.getMyOrders();
          const latest = refreshed.orders.find((o) => o.id === order.id);
          if (latest) onOrderUpdated?.(latest);
        } catch {
          // ignore
        }
      } else {
        showToast(t.errGeneric);
      }
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-5 pb-8">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={t.back}
          className="min-w-[44px] min-h-[44px] rounded-xl border border-[#E8E4DC] bg-white flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA]"
        >
          <BackIcon size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-[#141413]">{t.orderTrackingTitle}</h2>
          <p className="font-mono-num text-xs text-[#787168]">{order.orderNumber}</p>
        </div>
        {!isLocked && order.inventoryDeducted ? (
          <span className="px-2.5 py-1 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-semibold shrink-0">
            {t.stockReservedBadge}
          </span>
        ) : isLocked ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E8E4DC] bg-[#F3F0EA] text-[#4A453F] text-[11px] font-semibold shrink-0">
            <Lock size={12} />
            <span>{t.orderStatusLockedBadge}</span>
          </span>
        ) : null}
      </div>

      {/* Visual Status Progress Timeline */}
      <section className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-4">
        <h3 className="text-sm font-bold text-[#141413]">{t.orderStatusHistoryTitle}</h3>

        {order.status === 'Cancelled' ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex items-start gap-3">
            <XCircle size={20} className="text-rose-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-rose-800">{t.statusCancelled}</p>
              <p className="text-xs text-rose-700">{t.orderCancelledNotice}</p>
              {getTimestampForStatus('Cancelled') ? (
                <p className="text-[11px] text-rose-600 font-mono-num">
                  {formatUtcDateTime(getTimestampForStatus('Cancelled')!, lang)}
                </p>
              ) : null}
            </div>
          </div>
        ) : (
          <ol className="space-y-3">
            {PROGRESS_STEPS.map((step, idx) => {
              const reached = activeStepIdx >= idx;
              const isCurrent = activeStepIdx === idx;
              const ts = getTimestampForStatus(step);
              return (
                <li key={step} className="flex items-start gap-3">
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 border ${
                      reached
                        ? 'bg-[#141413] text-white border-[#141413]'
                        : 'bg-[#FAF9F6] text-[#8C857B] border-[#E8E4DC]'
                    }`}
                  >
                    {reached ? <CheckCircle2 size={14} /> : <Clock size={13} />}
                  </div>
                  <div className="flex-1 min-w-0 pt-0.5">
                    <p
                      className={`text-xs font-semibold ${
                        isCurrent
                          ? 'text-[#8C6239]'
                          : reached
                          ? 'text-[#141413]'
                          : 'text-[#8C857B]'
                      }`}
                    >
                      {getStatusLabel(step, lang)}
                    </p>
                    {ts ? (
                      <p className="text-[11px] text-[#787168] font-mono-num mt-0.5">
                        {formatUtcDateTime(ts, lang)}
                      </p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Order Details */}
      <section className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-[#6B655D]">{t.fulfillmentLabel}</span>
          <span className="font-semibold text-[#141413]">
            {order.fulfillmentMethod === 'delivery' ? t.homeDelivery : t.storePickup}
          </span>
        </div>

        {order.deliveryAddress ? (
          <div className="flex items-start justify-between gap-4">
            <span className="text-[#6B655D] inline-flex items-center gap-1 shrink-0">
              <MapPin size={13} className="text-[#8C6239]" />
              {t.deliveryAddressLabel}
            </span>
            <span className="font-medium text-[#141413] text-end">{order.deliveryAddress}</span>
          </div>
        ) : null}

        <div className="flex items-center justify-between">
          <span className="text-[#6B655D]">{t.paymentLabel}</span>
          <span className="font-semibold text-[#141413]">{t.cashOnDelivery}</span>
        </div>

        <div className="border-t border-[#F3F0EA] pt-3 space-y-2">
          {order.items.map((item) => {
            const opts = Object.entries(item.selectedOptions);
            return (
              <div key={item.id} className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <Package size={14} className="text-[#8C857B] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-semibold text-[#141413]">
                      {item.productName} × {item.quantity}
                    </p>
                    {opts.length > 0 ? (
                      <p className="text-[11px] text-[#787168]">
                        {opts.map(([k, v]) => `${k}: ${v}`).join(' · ')}
                      </p>
                    ) : null}
                  </div>
                </div>
                <span className="font-mono-num font-semibold text-[#141413] shrink-0">
                  {formatCurrencyJOD(item.lineTotal, lang)}
                </span>
              </div>
            );
          })}
        </div>

        <div className="border-t border-[#F3F0EA] pt-3 space-y-1.5">
          {order.discountAmount > 0 ? (
            <>
              <div className="flex justify-between text-[#6B655D]">
                <span>{t.subtotalLabel}</span>
                <span className="font-mono-num">{formatCurrencyJOD(order.subtotalAmount, lang)}</span>
              </div>
              <div className="flex justify-between text-emerald-700 font-medium">
                <span>
                  {t.discountAmountLabel}
                  {order.couponCode ? ` (${order.couponCode})` : ''}
                </span>
                <span className="font-mono-num">-{formatCurrencyJOD(order.discountAmount, lang)}</span>
              </div>
            </>
          ) : null}
          <div className="flex justify-between text-sm font-bold text-[#141413]">
            <span>{t.totalAmount}</span>
            <span className="font-mono-num">{formatCurrencyJOD(order.totalAmount, lang)}</span>
          </div>
        </div>
      </section>

      {canCancel ? (
        confirmCancel ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 space-y-3">
            <div className="space-y-1">
              <p className="text-sm font-bold text-rose-900">{t.cancelOrderConfirmTitle}</p>
              <p className="text-xs text-rose-800 leading-relaxed">{t.cancelOrderConfirmBody}</p>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setConfirmCancel(false)}
                className="flex-1 min-h-[44px] rounded-xl border border-[#E8E4DC] bg-white text-xs font-semibold text-[#141413] hover:bg-[#FAF9F6]"
              >
                {t.keepOrderButton}
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={handleCancelOrder}
                className="flex-1 min-h-[44px] rounded-xl bg-rose-700 text-white text-xs font-semibold hover:bg-rose-800 disabled:opacity-60"
              >
                {cancelling ? t.loading : t.cancelOrderConfirmAction}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmCancel(true)}
            className="w-full min-h-[48px] rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-rose-100"
          >
            <XCircle size={16} />
            <span>{t.cancelOrderButton}</span>
          </button>
        )
      ) : order.status === 'Ready' ? (
        <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-3 text-xs text-teal-800 flex items-center gap-2">
          <Lock size={14} className="shrink-0" />
          <span>{t.orderReadyCancelLockedHint}</span>
        </div>
      ) : null}

      {order.status === 'Completed' ? (
        <button
          type="button"
          disabled={reordering}
          onClick={handleReorder}
          className="w-full min-h-[48px] rounded-xl bg-[#141413] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#2A2927] disabled:opacity-50"
        >
          <RefreshCw size={16} />
          <span>{reordering ? t.loading : t.reorderButton}</span>
        </button>
      ) : null}
    </div>
  );
}
