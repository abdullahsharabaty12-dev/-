import { useState } from 'react';
import { ArrowLeft, ArrowRight, Mail, MapPin, Package, Users } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { formatCurrencyJOD, formatUtcDate } from '../../lib/commerce.ts';
import { getStatusLabel } from '../../lib/i18n.ts';
import type { CustomerSummary, Order, User } from '../../lib/types.ts';

interface AdminCustomersTabProps {
  customers: CustomerSummary[];
}

export function AdminCustomersTab({ customers }: AdminCustomersTabProps) {
  const { lang, t, showToast } = useApp();
  const [selectedDetail, setSelectedDetail] = useState<{
    customer: User;
    orders: Order[];
  } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;

  const handleOpenCustomer = async (customerId: number) => {
    setLoadingDetail(true);
    try {
      const res = await api.adminGetCustomerDetail(customerId);
      setSelectedDetail(res);
    } catch {
      showToast(t.errGeneric);
    } finally {
      setLoadingDetail(false);
    }
  };

  if (selectedDetail) {
    const { customer, orders } = selectedDetail;
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSelectedDetail(null)}
            aria-label={t.back}
            className="min-w-[44px] min-h-[44px] rounded-xl border border-[#E8E4DC] bg-white flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA]"
          >
            <BackIcon size={18} />
          </button>
          <h2 className="text-base font-bold text-[#141413]">{t.customerDetailTitle}</h2>
        </div>

        <section className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-2 text-xs">
          <h3 className="text-base font-bold text-[#141413]">{customer.displayName}</h3>
          <p className="text-[#4A453F] inline-flex items-center gap-1.5" dir="ltr">
            <Mail size={13} className="text-[#8C6239]" />
            <span>{customer.email}</span>
          </p>
          {customer.location ? (
            <p className="text-[#6B655D] flex items-center gap-1.5">
              <MapPin size={13} className="text-[#8C6239]" />
              <span>{customer.location}</span>
            </p>
          ) : null}
          <p className="text-[#787168]">
            {t.memberSince}: {formatUtcDate(customer.createdAt, lang)}
          </p>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-bold text-[#141413]">{t.customerOrderHistory}</h3>
          {orders.length === 0 ? (
            <div className="bg-white border border-[#E8E4DC] rounded-2xl p-5 text-center text-xs text-[#6B655D]">
              {t.noOrdersYet}
            </div>
          ) : (
            <div className="space-y-3">
              {orders.map((order) => (
                <div
                  key={order.id}
                  className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono-num font-bold text-[#141413]">
                      {order.orderNumber}
                    </span>
                    <span className="font-semibold text-[#8C6239]">
                      {getStatusLabel(order.status, lang)}
                    </span>
                  </div>
                  <div className="text-[#6B655D]">
                    {order.items.map((item) => `${item.productName} × ${item.quantity}`).join(', ')}
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-[#F3F0EA]">
                    <span className="text-[#787168]">
                      {formatUtcDate(order.createdAt, lang)}
                    </span>
                    <span className="font-mono-num font-bold text-[#141413]">
                      {formatCurrencyJOD(order.totalAmount, lang)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h2 className="text-base font-bold text-[#141413]">{t.adminTabCustomers}</h2>

      {loadingDetail ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-4 text-center text-xs text-[#6B655D]">
          {t.loading}
        </div>
      ) : null}

      {customers.length === 0 ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-2">
          <Users size={24} className="mx-auto text-[#8C857B]" />
          <p className="text-xs sm:text-sm text-[#6B655D]">{t.noAdminCustomers}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {customers.map((customer) => (
            <button
              key={customer.id}
              type="button"
              onClick={() => handleOpenCustomer(customer.id)}
              className="w-full text-start bg-white border border-[#E8E4DC] rounded-2xl p-4 hover:border-[#C9C1B4] transition-colors flex flex-wrap items-center justify-between gap-3"
            >
              <div className="min-w-0 space-y-1">
                <h3 className="text-sm font-bold text-[#141413] truncate">{customer.displayName}</h3>
                <p className="text-xs text-[#6B655D] truncate" dir="ltr">
                  {customer.email}
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#787168]">
                  {customer.location ? <span>{customer.location}</span> : null}
                  <span>
                    {formatUtcDate(customer.createdAt, lang)}
                  </span>
                </div>
              </div>

              <div className="text-end shrink-0 space-y-0.5">
                <p className="text-xs font-semibold text-[#141413] inline-flex items-center gap-1">
                  <Package size={13} className="text-[#8C6239]" />
                  <span className="font-mono-num">
                    {customer.orderCount} {t.customerOrdersCount}
                  </span>
                </p>
                <p className="font-mono-num text-xs font-bold text-[#8C6239]">
                  {t.customerTotalSpent}: {formatCurrencyJOD(customer.totalSpent, lang)}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
