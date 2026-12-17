import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { formatUtcDateTime } from '../../lib/commerce.ts';
import type { AppNotification } from '../../lib/types.ts';

interface AdminNotificationsTabProps {
  onRefreshSignals?: () => Promise<void>;
}

export function AdminNotificationsTab({ onRefreshSignals }: AdminNotificationsTabProps) {
  const { lang, t, showToast } = useApp();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);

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

  const handleMarkRead = async (id: number) => {
    try {
      await api.markNotificationRead(id);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      await onRefreshSignals?.();
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      await onRefreshSignals?.();
    } catch {
      showToast(t.errGeneric);
    }
  };

  const handleClear = async () => {
    try {
      await api.clearNotifications();
      setNotifications([]);
      await onRefreshSignals?.();
    } catch {
      showToast(t.errGeneric);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold text-[#141413]">{t.adminTabNotifications}</h2>
        {notifications.length > 0 ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="min-h-[40px] px-3 rounded-xl border border-[#E8E4DC] bg-white text-xs font-semibold text-[#141413] inline-flex items-center gap-1.5 hover:bg-[#F3F0EA]"
            >
              <CheckCheck size={14} />
              <span>{t.markAllRead}</span>
            </button>
            <button
              type="button"
              onClick={handleClear}
              className="min-h-[40px] px-3 rounded-xl border border-rose-200 bg-white text-xs font-semibold text-rose-700 inline-flex items-center gap-1.5 hover:bg-rose-50"
            >
              <Trash2 size={14} />
              <span>{t.clearNotifications}</span>
            </button>
          </div>
        ) : null}
      </div>

      {loading ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center text-xs text-[#6B655D]">
          {t.loading}
        </div>
      ) : notifications.length === 0 ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-2">
          <Bell size={24} className="mx-auto text-[#8C857B]" />
          <p className="text-xs sm:text-sm text-[#6B655D]">{t.notificationsEmpty}</p>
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
                onClick={() => handleMarkRead(notif.id)}
                className={`w-full text-start rounded-2xl border p-4 transition-colors ${
                  notif.isRead
                    ? 'bg-white border-[#E8E4DC]'
                    : 'bg-[#FFFDF9] border-[#8C6239]/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {!notif.isRead ? (
                      <span className="w-2 h-2 rounded-full bg-[#8C6239] shrink-0" />
                    ) : null}
                    <h3 className="text-sm font-bold text-[#141413]">{title}</h3>
                  </div>
                  <span className="text-[11px] text-[#787168] shrink-0">
                    {formatUtcDateTime(notif.createdAt, lang, { dateStyle: 'short', timeStyle: 'short' })}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#4A453F]">{message}</p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
