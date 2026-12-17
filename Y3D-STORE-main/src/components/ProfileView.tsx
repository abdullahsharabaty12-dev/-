import { useEffect, useState } from 'react';
import {
  Bell,
  Globe,
  Heart,
  History,
  Lock,
  LogOut,
  MapPin,
  Package,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sparkles,
  Trash2,
  Truck,
  User as UserIcon,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { ApiError, api } from '../lib/api.ts';
import {
  canCustomerCancelOrder,
  formatCurrencyJOD,
  formatUtcDate,
  isOrderTerminalStatus,
} from '../lib/commerce.ts';
import { getStatusLabel } from '../lib/i18n.ts';
import type { Order, OrderStatus } from '../lib/types.ts';

interface ProfileViewProps {
  onOpenSuggest: () => void;
  onOpenFavorites: () => void;
  onOpenRecentlyViewed: () => void;
  onOpenComparison: () => void;
  onOpenNotifications: () => void;
  onOpenPrivacy: () => void;
  onTrackOrder: (order: Order) => void;
  onReorderedToCart: () => void;
  onOrderCancelled?: (order: Order) => void;
}

function getStatusBadgeClasses(status: OrderStatus): string {
  switch (status) {
    case 'New':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Confirmed':
      return 'bg-sky-50 text-sky-800 border-sky-200';
    case 'Preparing':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200';
    case 'Ready':
      return 'bg-teal-50 text-teal-800 border-teal-200';
    case 'Completed':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'Cancelled':
      return 'bg-rose-50 text-rose-800 border-rose-200';
  }
}

export function ProfileView({
  onOpenSuggest,
  onOpenFavorites,
  onOpenRecentlyViewed,
  onOpenComparison,
  onOpenNotifications,
  onOpenPrivacy,
  onTrackOrder,
  onReorderedToCart,
  onOrderCancelled,
}: ProfileViewProps) {
  const {
    lang,
    setLang,
    t,
    user,
    logout,
    deleteAccount,
    setCart,
    favoriteIds,
    comparisonIds,
    unreadNotifications,
    showToast,
  } = useApp();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [reorderingId, setReorderingId] = useState<number | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<number | null>(null);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    let active = true;
    const fetchOrders = async (isInitial = false) => {
      try {
        const res = await api.getMyOrders();
        if (active) setOrders(res.orders);
      } catch {
        if (active && isInitial) setOrders([]);
      } finally {
        if (active && isInitial) setLoadingOrders(false);
      }
    };
    fetchOrders(true);

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        fetchOrders(false);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchOrders(false);
      }
    }, 6000);

    return () => {
      active = false;
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.clearInterval(timer);
    };
  }, []);

  const handleReorder = async (orderId: number) => {
    setReorderingId(orderId);
    try {
      const res = await api.reorderOrder(orderId);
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
      setReorderingId(null);
    }
  };

  const handleCancelOrder = async (orderId: number) => {
    setCancellingId(orderId);
    try {
      const res = await api.cancelOrder(orderId);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      setConfirmCancelId(null);
      showToast(t.orderCancelledSuccess);
      onOrderCancelled?.(res.order);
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
        setConfirmCancelId(null);
        try {
          const refreshed = await api.getMyOrders();
          setOrders(refreshed.orders);
        } catch {
          // ignore
        }
      } else {
        showToast(t.errGeneric);
      }
    } finally {
      setCancellingId(null);
    }
  };

  const handleDeleteAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);
    if (!deletePassword) {
      setDeleteError(t.errPasswordRequired);
      return;
    }
    setDeletingAccount(true);
    try {
      await deleteAccount(deletePassword);
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === 'INVALID_CREDENTIALS') {
        setDeleteError(t.errInvalidCredentials);
      } else if (err instanceof ApiError && err.errorCode === 'PASSWORD_REQUIRED') {
        setDeleteError(t.errPasswordRequired);
      } else {
        setDeleteError(t.errGeneric);
      }
    } finally {
      setDeletingAccount(false);
    }
  };

  const memberDate = user?.createdAt ? formatUtcDate(user.createdAt, lang) : '';

  return (
    <div className="space-y-5 pb-6">
      <h2 className="text-lg font-bold text-[#141413]">{t.profileTitle}</h2>

      {/* Customer Profile Card */}
      <section className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#141413] text-white flex items-center justify-center shrink-0">
            <UserIcon size={22} />
          </div>
          <div className="min-w-0 flex-1 text-start">
            <h3 className="text-base font-bold text-[#141413] truncate">{user?.displayName}</h3>
            <p className="text-xs text-[#6B655D] truncate">
              <span dir="ltr" className="inline-block">
                {user?.email}
              </span>
            </p>
          </div>
        </div>

        <div className="pt-2 border-t border-[#F3F0EA] flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#6B655D]">
          {user?.location ? (
            <span className="inline-flex items-center gap-1">
              <MapPin size={13} className="text-[#8C6239]" />
              <span>{user.location}</span>
            </span>
          ) : null}
          {memberDate ? (
            <span>
              {t.memberSince}: {memberDate}
            </span>
          ) : null}
        </div>
      </section>

      {/* Customer Hub Navigation Links */}
      <section className="bg-white border border-[#E8E4DC] rounded-2xl divide-y divide-[#F3F0EA]">
        <button
          type="button"
          onClick={onOpenFavorites}
          className="w-full p-3.5 min-h-[52px] flex items-center justify-between text-sm font-medium text-[#141413] hover:bg-[#FAF9F6] transition-colors rounded-t-2xl"
        >
          <span className="inline-flex items-center gap-2.5">
            <Heart size={17} className="text-rose-600" />
            <span>{t.favoritesTitle}</span>
          </span>
          <span className="font-mono-num text-xs font-semibold text-[#8C6239]">
            {favoriteIds.size}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenRecentlyViewed}
          className="w-full p-3.5 min-h-[52px] flex items-center justify-between text-sm font-medium text-[#141413] hover:bg-[#FAF9F6] transition-colors"
        >
          <span className="inline-flex items-center gap-2.5">
            <History size={17} className="text-[#6B655D]" />
            <span>{t.recentlyViewedTitle}</span>
          </span>
          <span className="text-xs font-semibold text-[#8C6239]">{t.seeAll}</span>
        </button>

        <button
          type="button"
          onClick={onOpenComparison}
          className="w-full p-3.5 min-h-[52px] flex items-center justify-between text-sm font-medium text-[#141413] hover:bg-[#FAF9F6] transition-colors"
        >
          <span className="inline-flex items-center gap-2.5">
            <Scale size={17} className="text-[#8C6239]" />
            <span>{t.compareTitle}</span>
          </span>
          <span className="font-mono-num text-xs font-semibold text-[#8C6239]">
            {comparisonIds.size}/4
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenNotifications}
          className="w-full p-3.5 min-h-[52px] flex items-center justify-between text-sm font-medium text-[#141413] hover:bg-[#FAF9F6] transition-colors"
        >
          <span className="inline-flex items-center gap-2.5">
            <Bell size={17} className="text-[#8C6239]" />
            <span>{t.notificationsTitle}</span>
          </span>
          {unreadNotifications > 0 ? (
            <span className="px-2 py-0.5 rounded-full bg-[#8C6239] text-white font-mono-num text-[11px] font-bold">
              {unreadNotifications}
            </span>
          ) : (
            <span className="font-mono-num text-xs text-[#8C857B]">0</span>
          )}
        </button>

        <div className="p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm font-medium text-[#141413]">
            <Globe size={17} className="text-[#6B655D]" />
            <span>{t.languageLabel}</span>
          </div>
          <div className="inline-flex items-center p-1 rounded-xl bg-[#F3F0EA]">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                lang === 'en' ? 'bg-white text-[#141413] shadow-xs' : 'text-[#6B655D]'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLang('ar')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                lang === 'ar' ? 'bg-white text-[#141413] shadow-xs' : 'text-[#6B655D]'
              }`}
            >
              العربية
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenSuggest}
          className="w-full p-3.5 min-h-[52px] flex items-center justify-between text-sm font-medium text-[#141413] hover:bg-[#FAF9F6] transition-colors"
        >
          <span className="inline-flex items-center gap-2.5">
            <Sparkles size={17} className="text-[#8C6239]" />
            <span>{t.suggestProductTitle}</span>
          </span>
          <span className="text-xs font-semibold text-[#8C6239]">{t.add}</span>
        </button>

        <button
          type="button"
          onClick={onOpenPrivacy}
          className="w-full p-3.5 min-h-[52px] flex items-center justify-between text-sm font-medium text-[#141413] hover:bg-[#FAF9F6] transition-colors rounded-b-2xl"
        >
          <span className="inline-flex items-center gap-2.5">
            <ShieldCheck size={17} className="text-[#8C6239]" />
            <span>{t.privacyPolicyTitle}</span>
          </span>
        </button>
      </section>

      {/* My Orders */}
      <section className="space-y-3">
        <h3 className="text-base font-bold text-[#141413]">{t.myOrdersTitle}</h3>

        {loadingOrders ? (
          <div className="bg-white border border-[#E8E4DC] rounded-2xl p-4 text-xs text-[#6B655D]">
            {t.loading}
          </div>
        ) : orders.length === 0 ? (
          <div className="bg-white border border-[#E8E4DC] rounded-2xl p-5 text-center space-y-2">
            <Package size={20} className="mx-auto text-[#8C857B]" />
            <p className="text-xs text-[#6B655D]">{t.noOrdersYet}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((order) => {
              const canCancel = canCustomerCancelOrder(order.status);
              const isLocked = isOrderTerminalStatus(order.status);
              const isConfirmingCancel = confirmCancelId === order.id;

              return (
                <div
                  key={order.id}
                  className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono-num text-sm font-bold text-[#141413]">
                        {order.orderNumber}
                      </p>
                      <p className="text-[11px] text-[#787168]">
                        {formatUtcDate(order.createdAt, lang)}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${getStatusBadgeClasses(
                          order.status
                        )}`}
                      >
                        {getStatusLabel(order.status, lang)}
                      </span>
                      {!isLocked && order.inventoryDeducted ? (
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-medium">
                          {t.stockReservedBadge}
                        </span>
                      ) : isLocked ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#787168]">
                          <Lock size={10} />
                          <span>{t.orderStatusLockedBadge}</span>
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="border-t border-[#F3F0EA] pt-2.5 space-y-1.5">
                    {order.items.map((item) => {
                      const opts = Object.entries(item.selectedOptions);
                      return (
                        <div key={item.id} className="flex justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <span className="font-medium text-[#141413]">
                              {item.productName} × {item.quantity}
                            </span>
                            {opts.length > 0 ? (
                              <span className="block text-[11px] text-[#787168]">
                                {opts.map(([k, v]) => `${k}: ${v}`).join(' · ')}
                              </span>
                            ) : null}
                          </div>
                          <span className="font-mono-num text-[#141413] shrink-0">
                            {formatCurrencyJOD(item.lineTotal, lang)}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="border-t border-[#F3F0EA] pt-2.5 flex items-center justify-between text-xs">
                    <span className="text-[#6B655D]">
                      {order.fulfillmentMethod === 'delivery' ? t.homeDelivery : t.storePickup} ·{' '}
                      {t.cashOnDelivery}
                    </span>
                    <span className="font-mono-num text-sm font-bold text-[#141413]">
                      {formatCurrencyJOD(order.totalAmount, lang)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onTrackOrder(order)}
                      className="flex-1 min-h-[42px] rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-semibold text-[#141413] inline-flex items-center justify-center gap-1.5 hover:bg-[#F3F0EA]"
                    >
                      <Truck size={14} className="text-[#8C6239]" />
                      <span>{t.trackOrder}</span>
                    </button>

                    {canCancel && !isConfirmingCancel ? (
                      <button
                        type="button"
                        aria-label={`${t.cancelOrderButton} ${order.orderNumber}`}
                        onClick={() => setConfirmCancelId(order.id)}
                        className="flex-1 min-h-[42px] rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 inline-flex items-center justify-center gap-1.5 hover:bg-rose-100"
                      >
                        <XCircle size={14} />
                        <span>{t.cancelOrderButton}</span>
                      </button>
                    ) : null}

                    {order.status === 'Completed' ? (
                      <button
                        type="button"
                        disabled={reorderingId === order.id}
                        onClick={() => handleReorder(order.id)}
                        className="flex-1 min-h-[42px] rounded-xl bg-[#141413] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#2A2927] disabled:opacity-50"
                      >
                        <RefreshCw size={14} />
                        <span>{reorderingId === order.id ? t.loading : t.reorderButton}</span>
                      </button>
                    ) : null}
                  </div>

                  {order.status === 'Ready' ? (
                    <p className="text-[11px] text-teal-800 bg-teal-50/70 border border-teal-200 rounded-xl px-3 py-2 flex items-center gap-1.5">
                      <Lock size={12} className="shrink-0" />
                      <span>{t.orderReadyCancelLockedHint}</span>
                    </p>
                  ) : null}

                  {isConfirmingCancel && canCancel ? (
                    <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-3 space-y-2.5">
                      <div className="space-y-0.5">
                        <p className="text-xs font-bold text-rose-900">
                          {t.cancelOrderConfirmTitle}
                        </p>
                        <p className="text-[11px] text-rose-800 leading-relaxed">
                          {t.cancelOrderConfirmBody}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={cancellingId === order.id}
                          onClick={() => setConfirmCancelId(null)}
                          className="flex-1 min-h-[38px] rounded-lg border border-[#E8E4DC] bg-white text-xs font-semibold text-[#141413] hover:bg-[#FAF9F6]"
                        >
                          {t.keepOrderButton}
                        </button>
                        <button
                          type="button"
                          disabled={cancellingId === order.id}
                          onClick={() => handleCancelOrder(order.id)}
                          className="flex-1 min-h-[38px] rounded-lg bg-rose-700 text-white text-xs font-semibold hover:bg-rose-800 disabled:opacity-60"
                        >
                          {cancellingId === order.id ? t.loading : t.cancelOrderConfirmAction}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <button
        type="button"
        onClick={logout}
        className="w-full min-h-[48px] rounded-xl border border-rose-200 bg-white text-rose-700 text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-rose-50 transition-colors"
      >
        <LogOut size={17} />
        <span>{t.logout}</span>
      </button>

      {/* Customer Account Deletion (Play Store Compliance) */}
      <section className="bg-white border border-rose-200/80 rounded-2xl p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="text-sm font-bold text-rose-800">{t.deleteAccountTitle}</h3>
            <p className="text-xs text-[#6B655D]">{t.deleteAccountSubtitle}</p>
          </div>
          {!showDeleteConfirm ? (
            <button
              type="button"
              onClick={() => {
                setDeleteError(null);
                setDeletePassword('');
                setShowDeleteConfirm(true);
              }}
              className="min-h-[40px] px-3.5 rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 hover:bg-rose-100 shrink-0 inline-flex items-center gap-1.5"
            >
              <Trash2 size={14} />
              <span>{t.deleteAccountButton}</span>
            </button>
          ) : null}
        </div>

        {showDeleteConfirm ? (
          <form onSubmit={handleDeleteAccountSubmit} className="space-y-3 pt-2 border-t border-rose-100" noValidate>
            <p className="text-xs text-rose-800 leading-relaxed">{t.deleteAccountConfirmPrompt}</p>

            {deleteError ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
              >
                {deleteError}
              </div>
            ) : null}

            <div>
              <label
                htmlFor="delete-account-password"
                className="block text-xs font-medium text-[#4A453F] mb-1"
              >
                {t.deleteAccountPasswordLabel}
              </label>
              <input
                id="delete-account-password"
                type="password"
                autoComplete="current-password"
                dir="ltr"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder={t.passwordPlaceholder}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] placeholder:text-[#9A938A] focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeletePassword('');
                  setDeleteError(null);
                }}
                className="flex-1 min-h-[44px] rounded-xl border border-[#E8E4DC] bg-white text-xs font-semibold text-[#141413] hover:bg-[#F3F0EA]"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={deletingAccount}
                className="flex-1 min-h-[44px] rounded-xl bg-rose-700 text-white text-xs font-semibold hover:bg-rose-800 disabled:opacity-60"
              >
                {deletingAccount ? t.loading : t.deleteAccountConfirmButton}
              </button>
            </div>
          </form>
        ) : null}
      </section>
    </div>
  );
}
