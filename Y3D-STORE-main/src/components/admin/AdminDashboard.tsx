import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  ClipboardList,
  FolderTree,
  Globe,
  LogOut,
  Package,
  Sparkles,
  Store,
  Tag,
  Users,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { findNewlyArrivedOrders } from '../../lib/commerce.ts';
import type {
  Category,
  Coupon,
  CustomerSummary,
  Order,
  Product,
  ProductSuggestion,
} from '../../lib/types.ts';
import { ImageWithFallback } from '../ImageWithFallback.tsx';
import { AdminCategoriesTab } from './AdminCategoriesTab.tsx';
import { AdminCouponsTab } from './AdminCouponsTab.tsx';
import { AdminCustomersTab } from './AdminCustomersTab.tsx';
import { AdminNotificationsTab } from './AdminNotificationsTab.tsx';
import { AdminOrdersTab } from './AdminOrdersTab.tsx';
import { AdminProductsTab } from './AdminProductsTab.tsx';
import { AdminStoreTab } from './AdminStoreTab.tsx';
import { AdminSuggestionsTab } from './AdminSuggestionsTab.tsx';

type AdminTab =
  | 'products'
  | 'categories'
  | 'orders'
  | 'coupons'
  | 'customers'
  | 'notifications'
  | 'suggestions'
  | 'store';

export function AdminDashboard() {
  const {
    lang,
    toggleLang,
    t,
    user,
    store,
    logout,
    unreadNotifications,
    refreshSignals,
    showToast,
  } = useApp();
  const [activeTab, setActiveTab] = useState<AdminTab>('products');
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [suggestions, setSuggestions] = useState<ProductSuggestion[]>([]);
  const [loading, setLoading] = useState(true);

  const initialLoadedRef = useRef(false);
  const knownOrderIdsRef = useRef<Set<number>>(new Set());
  const lastFingerprintRef = useRef<string>('');
  const syncInFlightRef = useRef(false);

  const loadAll = useCallback(async () => {
    try {
      const [prodRes, catRes, ordRes, coupRes, custRes, sugRes] = await Promise.allSettled([
        api.getProducts(),
        api.getCategories(),
        api.adminGetOrders(),
        api.adminGetCoupons(),
        api.adminGetCustomers(),
        api.adminGetSuggestions(),
      ]);
      if (prodRes.status === 'fulfilled') setProducts(prodRes.value.products);
      if (catRes.status === 'fulfilled') setCategories(catRes.value.categories);
      if (ordRes.status === 'fulfilled') {
        const fetchedOrders = ordRes.value.orders;
        setOrders(fetchedOrders);
        knownOrderIdsRef.current = new Set(fetchedOrders.map((o) => o.id));
        initialLoadedRef.current = true;
      }
      if (coupRes.status === 'fulfilled') setCoupons(coupRes.value.coupons);
      if (custRes.status === 'fulfilled') setCustomers(custRes.value.customers);
      if (sugRes.status === 'fulfilled') setSuggestions(sugRes.value.suggestions);
      await refreshSignals();
    } catch {
      // Handled gracefully
    } finally {
      setLoading(false);
    }
  }, [refreshSignals]);

  const syncOrdersLive = useCallback(async () => {
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    try {
      const [ordRes, prodRes, custRes] = await Promise.allSettled([
        api.adminGetOrders(),
        api.getProducts(),
        api.adminGetCustomers(),
      ]);
      if (prodRes.status === 'fulfilled') setProducts(prodRes.value.products);
      if (custRes.status === 'fulfilled') setCustomers(custRes.value.customers);
      if (ordRes.status === 'fulfilled') {
        const freshOrders = ordRes.value.orders;
        if (initialLoadedRef.current) {
          const newOrders = findNewlyArrivedOrders(knownOrderIdsRef.current, freshOrders);
          if (newOrders.length > 0) {
            showToast(`${t.adminNewOrderToast} ${newOrders[0].orderNumber}`);
          }
        }
        knownOrderIdsRef.current = new Set(freshOrders.map((o) => o.id));
        initialLoadedRef.current = true;
        setOrders(freshOrders);
      }
      await refreshSignals();
    } catch {
      // Keep current dashboard state on transient error
    } finally {
      syncInFlightRef.current = false;
    }
  }, [refreshSignals, showToast, t.adminNewOrderToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    let disposed = false;
    let reconnectTimer: number | null = null;
    let currentController: AbortController | null = null;
    let retryDelay = 1000;

    const connectStream = async () => {
      if (disposed) return;
      currentController?.abort();
      const controller = new AbortController();
      currentController = controller;

      try {
        await api.adminSubscribeOrderStream((event) => {
          if (disposed) return;
          if (event.type === 'ready') {
            retryDelay = 1000;
            if (event.fingerprint) {
              if (lastFingerprintRef.current && lastFingerprintRef.current !== event.fingerprint) {
                syncOrdersLive();
              }
              lastFingerprintRef.current = event.fingerprint;
            }
            return;
          }

          if (event.fingerprint) {
            lastFingerprintRef.current = event.fingerprint;
          }
          syncOrdersLive();
        }, controller.signal);

        if (!disposed && !controller.signal.aborted) {
          reconnectTimer = window.setTimeout(connectStream, 800);
        }
      } catch {
        if (!disposed && !controller.signal.aborted) {
          const delay = retryDelay;
          retryDelay = Math.min(5000, Math.round(retryDelay * 1.5));
          reconnectTimer = window.setTimeout(connectStream, delay);
        }
      }
    };

    const checkFingerprint = async () => {
      if (disposed || document.visibilityState !== 'visible') return;
      try {
        const summary = await api.adminGetOrdersSync();
        if (disposed) return;
        if (lastFingerprintRef.current && summary.fingerprint !== lastFingerprintRef.current) {
          lastFingerprintRef.current = summary.fingerprint;
          await syncOrdersLive();
        } else {
          lastFingerprintRef.current = summary.fingerprint;
        }
      } catch {
        // Ignore transient sync error
      }
    };

    connectStream();
    const syncTimer = window.setInterval(checkFingerprint, 3000);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        checkFingerprint();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      disposed = true;
      currentController?.abort();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      window.clearInterval(syncTimer);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [syncOrdersLive]);

  const storeName =
    lang === 'ar' ? store?.nameAr || t.appNameFallback : store?.nameEn || t.appNameFallback;

  const tabs: { id: AdminTab; label: string; icon: typeof Package; count?: number }[] = [
    { id: 'products', label: t.adminTabProducts, icon: Package, count: products.length },
    { id: 'categories', label: t.adminTabCategories, icon: FolderTree, count: categories.length },
    { id: 'orders', label: t.adminTabOrders, icon: ClipboardList, count: orders.length },
    { id: 'coupons', label: t.adminTabCoupons, icon: Tag, count: coupons.length },
    { id: 'customers', label: t.adminTabCustomers, icon: Users, count: customers.length },
    {
      id: 'notifications',
      label: t.adminTabNotifications,
      icon: Bell,
      count: unreadNotifications > 0 ? unreadNotifications : undefined,
    },
    { id: 'suggestions', label: t.adminTabSuggestions, icon: Sparkles, count: suggestions.length },
    { id: 'store', label: t.adminTabStore, icon: Store },
  ];

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#141413] flex flex-col">
      {/* Top Admin Header */}
      <header className="sticky top-0 z-30 bg-[#FAF9F6]/95 backdrop-blur-md border-b border-[#E8E4DC]">
        <div className="max-w-5xl mx-auto px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl overflow-hidden border border-[#E8E4DC] bg-white shrink-0">
              <ImageWithFallback
                src={store?.logoUrl}
                alt={storeName}
                className="w-full h-full object-cover"
                iconSize={16}
              />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#141413] truncate">{t.adminDashboardTitle}</p>
              <p className="text-xs text-[#6B655D] truncate">
                <span className="font-semibold text-[#8C6239]">{user?.displayName}</span> ·{' '}
                <span>{t.adminRoleBadge}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleLang}
              aria-label={t.languageLabel}
              className="min-h-[40px] px-3 rounded-xl border border-[#E8E4DC] bg-white text-xs font-medium text-[#141413] inline-flex items-center gap-1.5 hover:bg-[#F3F0EA] whitespace-nowrap"
            >
              <Globe size={14} />
              <span>{lang === 'en' ? t.switchToAr : t.switchToEn}</span>
            </button>

            <button
              type="button"
              onClick={logout}
              aria-label={t.logout}
              className="min-h-[40px] px-3 rounded-xl border border-rose-200 bg-white text-xs font-semibold text-rose-700 inline-flex items-center gap-1.5 hover:bg-rose-50 whitespace-nowrap"
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">{t.logout}</span>
            </button>
          </div>
        </div>

        {/* Scrollable Admin Section Tabs */}
        <nav
          aria-label={t.adminDashboardTitle}
          className="max-w-5xl mx-auto px-4 pb-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#141413] text-white border-[#141413]'
                    : 'bg-white text-[#4A453F] border-[#E8E4DC] hover:bg-[#F3F0EA]'
                }`}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
                {tab.count !== undefined ? (
                  <span
                    className={`font-mono-num text-[11px] ${
                      active ? 'text-[#E5D5C0]' : 'text-[#8C857B]'
                    }`}
                  >
                    {tab.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 py-5 pb-12">
        {loading ? (
          <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center text-xs text-[#6B655D]">
            {t.loading}
          </div>
        ) : activeTab === 'products' ? (
          <AdminProductsTab products={products} categories={categories} onRefresh={loadAll} />
        ) : activeTab === 'categories' ? (
          <AdminCategoriesTab categories={categories} onRefresh={loadAll} />
        ) : activeTab === 'orders' ? (
          <AdminOrdersTab orders={orders} onRefresh={loadAll} />
        ) : activeTab === 'coupons' ? (
          <AdminCouponsTab coupons={coupons} onRefresh={loadAll} />
        ) : activeTab === 'customers' ? (
          <AdminCustomersTab customers={customers} />
        ) : activeTab === 'notifications' ? (
          <AdminNotificationsTab onRefreshSignals={refreshSignals} />
        ) : activeTab === 'suggestions' ? (
          <AdminSuggestionsTab suggestions={suggestions} />
        ) : (
          <AdminStoreTab onRefresh={loadAll} />
        )}
      </main>
    </div>
  );
}
