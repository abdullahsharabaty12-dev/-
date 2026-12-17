import { useState } from 'react';
import { ClipboardList, Lock, MapPin, Phone } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { ApiError, api } from '../../lib/api.ts';
import {
  formatCurrencyJOD,
  formatUtcDateTime,
  isOrderTerminalStatus,
} from '../../lib/commerce.ts';
import { getStatusLabel } from '../../lib/i18n.ts';
import type { Order, OrderStatus } from '../../lib/types.ts';

interface AdminOrdersTabProps {
  orders: Order[];
  onRefresh: () => Promise<void>;
}

const ORDER_STATUSES: OrderStatus[] = [
  'New',
  'Confirmed',
  'Preparing',
  'Ready',
  'Completed',
  'Cancelled',
];

export function AdminOrdersTab({ orders, onRefresh }: AdminOrdersTabProps) {
  const { lang, t, showToast } = useApp();
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleStatusChange = async (orderId: number, status: OrderStatus) => {
    setErrorMsg(null);
    setUpdatingId(orderId);
    try {
      await api.adminUpdateOrderStatus(orderId, status);
      await onRefresh();
      showToast(getStatusLabel(status, lang));
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === 'INSUFFICIENT_STOCK') {
        setErrorMsg(t.insufficientStockErr);
        showToast(t.insufficientStockErr);
      } else if (err instanceof ApiError && err.errorCode === 'ORDER_STATUS_LOCKED') {
        setErrorMsg(t.errOrderStatusLocked);
        showToast(t.errOrderStatusLocked);
        await onRefresh();
      } else {
        showToast(t.errGeneric);
      }
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <h2 className="text-base font-bold text-[#141413]">{t.adminTabOrders}</h2>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
        >
          {errorMsg}
        </div>
      ) : null}

      {orders.length === 0 ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-2">
          <ClipboardList size={24} className="mx-auto text-[#8C857B]" />
          <p className="text-xs sm:text-sm text-[#6B655D]">{t.noAdminOrders}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const locked = isOrderTerminalStatus(order.status);
            const isReservedActive = !locked && order.inventoryDeducted;
            const isFinalDeducted = order.status === 'Completed' && order.inventoryDeducted;

            return (
              <div
                key={order.id}
                className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F3F0EA] pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-mono-num text-sm font-bold text-[#141413]">
                        {order.orderNumber}
                      </p>
                      {isReservedActive ? (
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">
                          {t.stockReservedBadge}
                        </span>
                      ) : isFinalDeducted ? (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                          {t.inventoryDeductedBadge}
                        </span>
                      ) : null}
                      {locked ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F3F0EA] text-[#4A453F] text-[10px] font-semibold">
                          <Lock size={10} />
                          <span>{t.orderStatusLockedBadge}</span>
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[11px] text-[#787168]">
                      {formatUtcDateTime(order.createdAt, lang)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <label htmlFor={`order-status-${order.id}`} className="sr-only">
                      {t.orderStatusLabel}
                    </label>
                    <select
                      id={`order-status-${order.id}`}
                      disabled={locked || updatingId === order.id}
                      title={locked ? t.orderStatusLockedHint : undefined}
                      value={order.status}
                      onChange={(e) => handleStatusChange(order.id, e.target.value as OrderStatus)}
                      className="min-h-[40px] px-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-semibold text-[#141413] focus:outline-none focus:border-[#141413] disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {ORDER_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {getStatusLabel(st, lang)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

              {/* Customer Details */}
              <div className="space-y-1.5 text-xs text-[#4A453F]">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="font-semibold text-[#141413]">
                    {t.customerLabel}: {order.customerName}
                  </span>
                  <span className="inline-flex items-center gap-1" dir="ltr">
                    <Phone size={12} className="text-[#8C6239]" />
                    <span>{order.customerPhone}</span>
                  </span>
                </div>

                {order.customerLocation || order.deliveryAddress ? (
                  <div className="flex items-start gap-1.5 text-[#6B655D]">
                    <MapPin size={13} className="text-[#8C6239] shrink-0 mt-0.5" />
                    <span>{order.deliveryAddress || order.customerLocation}</span>
                  </div>
                ) : null}

                {order.orderNotes ? (
                  <p className="text-[#6B655D]">
                    {t.notesLabel}: {order.orderNotes}
                  </p>
                ) : null}
              </div>

              {/* Ordered Items */}
              <div className="border-t border-[#F3F0EA] pt-2.5 space-y-2">
                {order.items.map((item) => {
                  const opts = Object.entries(item.selectedOptions);
                  return (
                    <div key={item.id} className="flex justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-[#141413]">
                          {item.productName}{' '}
                          <span className="font-mono-num text-[#787168]">
                            ({formatCurrencyJOD(item.unitPrice, lang)} × {item.quantity})
                          </span>
                        </p>
                        {opts.length > 0 ? (
                          <p className="text-[11px] text-[#787168]">
                            {opts.map(([k, v]) => `${k}: ${v}`).join(' · ')}
                          </p>
                        ) : null}
                      </div>
                      <span className="font-mono-num font-semibold text-[#141413] shrink-0">
                        {formatCurrencyJOD(item.lineTotal, lang)}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Footer Totals & Methods */}
              <div className="border-t border-[#F3F0EA] pt-2.5 space-y-1 text-xs">
                {order.discountAmount > 0 ? (
                  <div className="flex items-center justify-between text-emerald-700 font-medium">
                    <span>
                      {t.discountAmountLabel} ({order.couponCode})
                    </span>
                    <span className="font-mono-num">
                      -{formatCurrencyJOD(order.discountAmount, lang)}
                    </span>
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#6B655D]">
                    {order.fulfillmentMethod === 'delivery' ? t.homeDelivery : t.storePickup} ·{' '}
                    {t.cashOnDelivery}
                  </span>
                  <span className="font-mono-num text-sm font-bold text-[#141413]">
                    {t.totalAmount}: {formatCurrencyJOD(order.totalAmount, lang)}
                  </span>
                </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
