import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Bell, CheckCheck, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { api } from '../lib/api.ts';
import { formatUtcDate } from '../lib/commerce.ts';
import type { AppNotification } from '../lib/types.ts';

interface NotificationsViewProps {
  onBack: () => void;
  onOpenProduct?: (productId: number) => void;
  onOpenOrder?: (orderId: number) => void;
}

export function NotificationsView({
  onBack,
  onOpenProduct,
  onOpenOrder,
}: NotificationsViewProps) {
  const { lang, t, refreshSignals, showToast } = useApp();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);

  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getNotifications();
      setNotifications(res.notifications);
    } catch {
      setNotifications([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const handleMarkRead = async (notif: AppNotification) => {
    if (!notif.isRead) {
      try {
        await api.markNotificationRead(notif.id);
        setNotifications((prev) =>
          prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n))
        );
        await refreshSignals();
      } catch {
        // ignore
      }
    }

    if (notif.referenceId) {
      if ((notif.type === 'availability' || notif.type === 'promotion') && onOpenProduct) {
        onOpenProduct(notif.referenceId);
      } else if (notif.type === 'order' && onOpenOrder) {
        onOpenOrder(notif.referenceId);
      }
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      await refreshSignals();
    } catch {
      showToast(t.errGeneric);
    }
  };

  const handleClearAll = async () => {
    try {
      await api.clearNotifications();
      setNotifications([]);
      await refreshSignals();
    } catch {
      showToast(t.errGeneric);
    }
  };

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
          <h2 className="text-lg font-bold text-[#141413]">{t.notificationsTitle}</h2>
        </div>

        {notifications.length > 0 ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="min-h-[40px] px-3 rounded-xl border border-[#E8E4DC] bg-white text-xs font-semibold text-[#141413] inline-flex items-center gap-1.5 hover:bg-[#F3F0EA]"
            >
              <CheckCheck size={14} />
              <span className="hidden sm:inline">{t.markAllRead}</span>
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              className="min-h-[40px] px-3 rounded-xl border border-rose-200 bg-white text-xs font-semibold text-rose-700 inline-flex items-center gap-1.5 hover:bg-rose-50"
            >
              <Trash2 size={14} />
              <span className="hidden sm:inline">{t.clearNotifications}</span>
            </button>
          </div>
        ) : null}
      </div>

      {loading ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center text-xs text-[#6B655D]">
          {t.loading}
        </div>
      ) : notifications.length === 0 ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-2.5">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F3F0EA] text-[#6B655D] flex items-center justify-center">
            <Bell size={22} />
          </div>
          <p className="text-sm font-semibold text-[#141413]">{t.notificationsEmpty}</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {notifications.map((notif) => {
            const title = lang === 'ar' ? notif.titleAr : notif.titleEn;
            const message = lang === 'ar' ? notif.messageAr : notif.messageEn;
            return (
              <button
                key={notif.id}
                type="button"
                onClick={() => handleMarkRead(notif)}
                className={`w-full text-start rounded-2xl border p-4 transition-colors ${
                  notif.isRead
                    ? 'bg-white border-[#E8E4DC] hover:bg-[#FAF9F6]'
                    : 'bg-[#FFFDF9] border-[#8C6239]/50 hover:bg-[#FAF9F6]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {!notif.isRead ? (
                      <span
                        aria-label={t.unreadLabel}
                        className="w-2 h-2 rounded-full bg-[#8C6239] shrink-0"
                      />
                    ) : null}
                    <h3 className="text-sm font-bold text-[#141413] truncate">{title}</h3>
                  </div>
                  <span className="text-[11px] text-[#787168] shrink-0">
                    {formatUtcDate(notif.createdAt, lang, { month: 'short', day: 'numeric' })}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#4A453F] leading-relaxed">{message}</p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
