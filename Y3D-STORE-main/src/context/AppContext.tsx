import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ApiError, api } from '../lib/api.ts';
import { translations } from '../lib/i18n.ts';
import type { CartItem, Language, StoreSettings, User } from '../lib/types.ts';

const LANG_STORAGE_KEY = 'qafilah_store_lang';

interface AppContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  toggleLang: () => void;
  t: typeof translations.en;
  user: User | null;
  authLoading: boolean;
  setUser: (user: User | null) => void;
  logout: () => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
  store: StoreSettings | null;
  refreshStore: () => Promise<void>;
  cart: CartItem[];
  refreshCart: () => Promise<void>;
  setCart: React.Dispatch<React.SetStateAction<CartItem[]>>;
  favoriteIds: Set<number>;
  comparisonIds: Set<number>;
  waitingAlertIds: Set<number>;
  unreadNotifications: number;
  refreshSignals: () => Promise<void>;
  toggleFavorite: (productId: number) => Promise<void>;
  toggleComparison: (productId: number) => Promise<void>;
  requestAvailabilityAlert: (productId: number) => Promise<void>;
  toast: string | null;
  showToast: (message: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      return saved === 'ar' ? 'ar' : 'en';
    } catch {
      return 'en';
    }
  });

  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [store, setStore] = useState<StoreSettings | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<Set<number>>(new Set());
  const [comparisonIds, setComparisonIds] = useState<Set<number>>(new Set());
  const [waitingAlertIds, setWaitingAlertIds] = useState<Set<number>>(new Set());
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    setToast(null);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'en' ? 'ar' : 'en');
  }, [lang, setLang]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 2200);
  }, []);

  const refreshStore = useCallback(async () => {
    try {
      const res = await api.getStore();
      setStore(res.store);
    } catch {
      // Handled gracefully by fallback UI
    }
  }, []);

  const refreshCart = useCallback(async () => {
    try {
      const res = await api.getCart();
      setCart(res.items);
    } catch {
      setCart([]);
    }
  }, []);

  const refreshSignals = useCallback(async () => {
    if (!user) {
      setFavoriteIds(new Set());
      setComparisonIds(new Set());
      setWaitingAlertIds(new Set());
      setUnreadNotifications(0);
      return;
    }

    try {
      const notifRes = await api.getNotifications();
      setUnreadNotifications(notifRes.unreadCount);
    } catch {
      setUnreadNotifications(0);
    }

    if (user.role === 'customer') {
      try {
        const [favRes, compRes, alertRes] = await Promise.all([
          api.getFavorites(),
          api.getComparison(),
          api.getMyAvailabilityAlerts(),
        ]);
        setFavoriteIds(new Set(favRes.items.map((f) => f.product.id)));
        setComparisonIds(new Set(compRes.products.map((p) => p.id)));
        setWaitingAlertIds(new Set(alertRes.productIds));
      } catch {
        // Keep current sets on transient failure
      }
    }
  }, [user]);

  useEffect(() => {
    let active = true;
    (async () => {
      await refreshStore();
      try {
        const res = await api.me();
        if (active) {
          setUser(res.user);
        }
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setAuthLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshStore]);

  useEffect(() => {
    if (user && user.role === 'customer') {
      refreshCart();
      refreshSignals();
    } else if (user && user.role === 'administrator') {
      setCart([]);
      refreshSignals();
    } else {
      setCart([]);
      setFavoriteIds(new Set());
      setComparisonIds(new Set());
      setWaitingAlertIds(new Set());
      setUnreadNotifications(0);
    }
  }, [user, refreshCart, refreshSignals]);

  const t = translations[lang] as unknown as typeof translations.en;

  const toggleFavorite = useCallback(
    async (productId: number) => {
      const isFav = favoriteIds.has(productId);
      try {
        if (isFav) {
          await api.removeFavorite(productId);
          setFavoriteIds((prev) => {
            const next = new Set(prev);
            next.delete(productId);
            return next;
          });
          showToast(t.removedFromFavorites);
        } else {
          await api.addFavorite(productId);
          setFavoriteIds((prev) => {
            const next = new Set(prev);
            next.add(productId);
            return next;
          });
          showToast(t.addedToFavorites);
        }
      } catch {
        showToast(t.errGeneric);
      }
    },
    [favoriteIds, showToast, t]
  );

  const toggleComparison = useCallback(
    async (productId: number) => {
      const isComp = comparisonIds.has(productId);
      try {
        if (isComp) {
          await api.removeFromComparison(productId);
          setComparisonIds((prev) => {
            const next = new Set(prev);
            next.delete(productId);
            return next;
          });
          showToast(t.removedFromComparison);
        } else {
          await api.addToComparison(productId);
          setComparisonIds((prev) => {
            const next = new Set(prev);
            next.add(productId);
            return next;
          });
          showToast(t.addedToComparison);
        }
      } catch (err) {
        if (err instanceof ApiError && err.errorCode === 'COMPARISON_LIMIT_REACHED') {
          showToast(t.comparisonLimitReached);
        } else {
          showToast(t.errGeneric);
        }
      }
    },
    [comparisonIds, showToast, t]
  );

  const requestAvailabilityAlert = useCallback(
    async (productId: number) => {
      try {
        await api.requestAvailabilityAlert(productId);
        setWaitingAlertIds((prev) => {
          const next = new Set(prev);
          next.add(productId);
          return next;
        });
        showToast(t.availabilityAlertCreated);
      } catch {
        showToast(t.errGeneric);
      }
    },
    [showToast, t]
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
      setCart([]);
      setFavoriteIds(new Set());
      setComparisonIds(new Set());
      setWaitingAlertIds(new Set());
      setUnreadNotifications(0);
      setToast(null);
    }
  }, []);

  const deleteAccount = useCallback(
    async (password: string) => {
      await api.deleteAccount(password);
      setUser(null);
      setCart([]);
      setFavoriteIds(new Set());
      setComparisonIds(new Set());
      setWaitingAlertIds(new Set());
      setUnreadNotifications(0);
      showToast(t.accountDeletedToast);
    },
    [showToast, t]
  );

  return (
    <AppContext.Provider
      value={{
        lang,
        setLang,
        toggleLang,
        t,
        user,
        authLoading,
        setUser,
        logout,
        deleteAccount,
        store,
        refreshStore,
        cart,
        refreshCart,
        setCart,
        favoriteIds,
        comparisonIds,
        waitingAlertIds,
        unreadNotifications,
        refreshSignals,
        toggleFavorite,
        toggleComparison,
        requestAvailabilityAlert,
        toast,
        showToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
