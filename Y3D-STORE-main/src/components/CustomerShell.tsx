import { useCallback, useEffect, useState } from 'react';
import { Bell, Globe, Grid2X2, Home, ShoppingBag, User as UserIcon } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { api } from '../lib/api.ts';
import { computeCartTotals } from '../lib/commerce.ts';
import type {
  Category,
  Order,
  Product,
  ProductSortOption,
  RecentlyViewedItem,
  SearchHistoryEntry,
} from '../lib/types.ts';
import { CartView } from './CartView.tsx';
import { CategoriesView } from './CategoriesView.tsx';
import { CheckoutView, OrderConfirmationView } from './CheckoutView.tsx';
import { ComparisonView } from './ComparisonView.tsx';
import { FavoritesView } from './FavoritesView.tsx';
import { HomeView } from './HomeView.tsx';
import { ImageWithFallback } from './ImageWithFallback.tsx';
import { NotificationsView } from './NotificationsView.tsx';
import { OrderTrackingView } from './OrderTrackingView.tsx';
import { PrivacyPolicyView } from './PrivacyPolicyView.tsx';
import { ProductDetailView } from './ProductDetailView.tsx';
import { ProfileView } from './ProfileView.tsx';
import { RecentlyViewedView } from './RecentlyViewedView.tsx';
import { SuggestProductView } from './SuggestProductView.tsx';

type MainTab = 'home' | 'categories' | 'cart' | 'profile';
type SubView =
  | null
  | 'favorites'
  | 'recentlyViewed'
  | 'comparison'
  | 'notifications'
  | 'suggest'
  | 'privacy'
  | 'checkout';

export function CustomerShell() {
  const { lang, toggleLang, t, store, cart, refreshCart, unreadNotifications, refreshSignals } =
    useApp();
  const [activeTab, setActiveTab] = useState<MainTab>('home');
  const [subView, setSubView] = useState<SubView>(null);

  const [products, setProducts] = useState<Product[]>([]);
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [recentlyViewed, setRecentlyViewed] = useState<RecentlyViewedItem[]>([]);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryEntry[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  const [search, setSearch] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [addedDate, setAddedDate] = useState('');
  const [sortBy, setSortBy] = useState<ProductSortOption>('newest');
  const [homeCategoryId, setHomeCategoryId] = useState<number | null>(null);
  const [browsingCategory, setBrowsingCategory] = useState<Category | null>(null);

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  const [trackingOrder, setTrackingOrder] = useState<Order | null>(null);

  const storeName =
    lang === 'ar' ? store?.nameAr || t.appNameFallback : store?.nameEn || t.appNameFallback;

  const loadCategories = useCallback(async () => {
    try {
      const res = await api.getCategories();
      setCategories(res.categories);
    } catch {
      setCategories([]);
    }
  }, []);

  const loadRecentlyViewed = useCallback(async () => {
    try {
      const res = await api.getRecentlyViewed();
      setRecentlyViewed(res.items);
    } catch {
      setRecentlyViewed([]);
    }
  }, []);

  const loadSearchHistory = useCallback(async () => {
    try {
      const res = await api.getSearchHistory();
      setSearchHistory(res.entries);
    } catch {
      setSearchHistory([]);
    }
  }, []);

  const loadAllProducts = useCallback(async () => {
    try {
      const res = await api.getProducts();
      setAllProducts(res.products);
    } catch {
      // keep existing list on transient error
    }
  }, []);

  const loadProducts = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const res = await api.getProducts({
        search: search.trim() || undefined,
        minPrice: minPrice || undefined,
        maxPrice: maxPrice || undefined,
        categoryId: homeCategoryId,
        date: addedDate || undefined,
        tzOffset: addedDate ? new Date().getTimezoneOffset() : undefined,
        sort: sortBy,
      });
      setProducts(res.products);
    } catch {
      setProducts([]);
    } finally {
      setLoadingCatalog(false);
    }
  }, [search, minPrice, maxPrice, homeCategoryId, addedDate, sortBy]);

  useEffect(() => {
    loadCategories();
    loadAllProducts();
    loadRecentlyViewed();
    loadSearchHistory();
  }, [loadCategories, loadAllProducts, loadRecentlyViewed, loadSearchHistory]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      loadProducts();
    }, 150);
    return () => window.clearTimeout(handle);
  }, [loadProducts]);

  // Save search term automatically after typing stops for >= 2 chars (or via form submit)
  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed.length < 2) return;
    const handle = window.setTimeout(() => {
      api
        .saveSearchHistory(trimmed)
        .then((res) => setSearchHistory(res.entries))
        .catch(() => {});
    }, 900);
    return () => window.clearTimeout(handle);
  }, [search]);

  const handleCommitSearchTerm = async (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    try {
      const res = await api.saveSearchHistory(clean);
      setSearchHistory(res.entries);
    } catch {
      // ignore
    }
  };

  const handleDeleteSearchTerm = async (id: number) => {
    try {
      await api.deleteSearchHistoryItem(id);
      setSearchHistory((prev) => prev.filter((e) => e.id !== id));
    } catch {
      // ignore
    }
  };

  const handleClearSearchHistory = async () => {
    try {
      await api.clearSearchHistory();
      setSearchHistory([]);
    } catch {
      // ignore
    }
  };

  const handleOpenProduct = async (productId: number) => {
    const found =
      products.find((p) => p.id === productId) ||
      allProducts.find((p) => p.id === productId);
    if (found) {
      setSelectedProduct(found);
    }
    try {
      const res = await api.getProduct(productId);
      setSelectedProduct(res.product);
      loadRecentlyViewed();
    } catch {
      // keep fallback if already found
    }
  };

  const handleOpenOrderById = async (orderId: number) => {
    try {
      const res = await api.getMyOrders();
      const matched = res.orders.find((o) => o.id === orderId);
      if (matched) {
        setSelectedProduct(null);
        setSubView(null);
        setConfirmedOrder(null);
        setActiveTab('profile');
        setTrackingOrder(matched);
      }
    } catch {
      // ignore
    }
  };

  const resetSubViews = () => {
    setSelectedProduct(null);
    setConfirmedOrder(null);
    setTrackingOrder(null);
    setSubView(null);
  };

  const handleSwitchTab = (tab: MainTab) => {
    resetSubViews();
    if (tab !== 'categories') {
      setBrowsingCategory(null);
    } else {
      loadCategories();
      loadAllProducts();
    }
    setActiveTab(tab);
    refreshSignals();
  };

  const cartTotals = computeCartTotals(cart);

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#141413] flex flex-col">
      {/* Compact Sticky Mobile Top App Bar (52px) */}
      <header className="sticky top-0 z-30 h-[52px] bg-[#FAF9F6]/90 backdrop-blur-md border-b border-[#E8E4DC]">
        <div className="max-w-5xl mx-auto h-full px-4 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => handleSwitchTab('home')}
            className="flex items-center gap-2.5 min-w-0 text-start"
          >
            <div className="w-8 h-8 rounded-lg overflow-hidden border border-[#E8E4DC] bg-white shrink-0">
              <ImageWithFallback
                src={store?.logoUrl}
                alt={storeName}
                className="w-full h-full object-cover"
                iconSize={16}
              />
            </div>
            <span className="text-sm font-bold tracking-tight text-[#141413] truncate">
              {storeName}
            </span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSelectedProduct(null);
                setTrackingOrder(null);
                setConfirmedOrder(null);
                setSubView('notifications');
              }}
              aria-label={t.notificationsTitle}
              className="relative min-w-[38px] min-h-[38px] rounded-lg border border-[#E8E4DC] bg-white flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA] transition-colors"
            >
              <Bell size={16} />
              {unreadNotifications > 0 ? (
                <span className="absolute -top-1.5 -end-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#8C6239] text-white font-mono-num text-[10px] font-bold flex items-center justify-center">
                  {unreadNotifications}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={toggleLang}
              aria-label={t.languageLabel}
              className="min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-lg border border-[#E8E4DC] bg-white text-xs font-medium text-[#141413] hover:bg-[#F3F0EA] transition-colors whitespace-nowrap shrink-0"
            >
              <Globe size={14} />
              <span>{lang === 'en' ? t.switchToAr : t.switchToEn}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 pt-4 pb-24">
        {confirmedOrder ? (
          <OrderConfirmationView
            order={confirmedOrder}
            onContinueShopping={() => handleSwitchTab('home')}
            onViewOrders={() => handleSwitchTab('profile')}
          />
        ) : subView === 'checkout' ? (
          <CheckoutView
            onBack={() => setSubView(null)}
            onOrderConfirmed={(order) => {
              setSubView(null);
              setConfirmedOrder(order);
              loadProducts();
              loadAllProducts();
              refreshSignals();
            }}
          />
        ) : selectedProduct ? (
          <ProductDetailView
            product={selectedProduct}
            onBack={() => setSelectedProduct(null)}
          />
        ) : trackingOrder ? (
          <OrderTrackingView
            order={trackingOrder}
            onBack={() => setTrackingOrder(null)}
            onReorderedToCart={() => handleSwitchTab('cart')}
            onOrderUpdated={(updatedOrder) => {
              setTrackingOrder(updatedOrder);
              loadProducts();
              loadAllProducts();
              refreshCart();
              refreshSignals();
            }}
          />
        ) : subView === 'favorites' ? (
          <FavoritesView
            onBack={() => setSubView(null)}
            onOpenProduct={handleOpenProduct}
          />
        ) : subView === 'recentlyViewed' ? (
          <RecentlyViewedView
            onBack={() => setSubView(null)}
            onOpenProduct={handleOpenProduct}
            onCleared={() => setRecentlyViewed([])}
          />
        ) : subView === 'comparison' ? (
          <ComparisonView
            onBack={() => setSubView(null)}
            onOpenProduct={handleOpenProduct}
          />
        ) : subView === 'notifications' ? (
          <NotificationsView
            onBack={() => setSubView(null)}
            onOpenProduct={handleOpenProduct}
            onOpenOrder={handleOpenOrderById}
          />
        ) : subView === 'suggest' ? (
          <SuggestProductView onBack={() => setSubView(null)} />
        ) : subView === 'privacy' ? (
          <PrivacyPolicyView onBack={() => setSubView(null)} />
        ) : activeTab === 'home' ? (
          <HomeView
            products={products}
            categories={categories}
            recentlyViewed={recentlyViewed}
            searchHistory={searchHistory}
            loading={loadingCatalog}
            search={search}
            minPrice={minPrice}
            maxPrice={maxPrice}
            addedDate={addedDate}
            sortBy={sortBy}
            selectedCategoryId={homeCategoryId}
            onSearchChange={setSearch}
            onCommitSearchTerm={handleCommitSearchTerm}
            onDeleteSearchTerm={handleDeleteSearchTerm}
            onClearSearchHistory={handleClearSearchHistory}
            onApplyPriceFilter={(min, max) => {
              setMinPrice(min);
              setMaxPrice(max);
            }}
            onClearPriceFilter={() => {
              setMinPrice('');
              setMaxPrice('');
            }}
            onAddedDateChange={setAddedDate}
            onSortChange={setSortBy}
            onSelectCategory={setHomeCategoryId}
            onOpenProduct={handleOpenProduct}
            onOpenSuggest={() => setSubView('suggest')}
            onOpenFavorites={() => setSubView('favorites')}
            onOpenRecentlyViewed={() => setSubView('recentlyViewed')}
            onOpenComparison={() => setSubView('comparison')}
          />
        ) : activeTab === 'categories' ? (
          <CategoriesView
            categories={categories}
            products={allProducts}
            activeCategory={browsingCategory}
            onSelectCategory={setBrowsingCategory}
            onOpenProduct={handleOpenProduct}
          />
        ) : activeTab === 'cart' ? (
          <CartView
            onBrowseStore={() => handleSwitchTab('home')}
            onProceedToCheckout={() => setSubView('checkout')}
          />
        ) : (
          <ProfileView
            onOpenSuggest={() => setSubView('suggest')}
            onOpenFavorites={() => setSubView('favorites')}
            onOpenRecentlyViewed={() => setSubView('recentlyViewed')}
            onOpenComparison={() => setSubView('comparison')}
            onOpenNotifications={() => setSubView('notifications')}
            onOpenPrivacy={() => setSubView('privacy')}
            onTrackOrder={(order) => setTrackingOrder(order)}
            onReorderedToCart={() => handleSwitchTab('cart')}
            onOrderCancelled={() => {
              loadProducts();
              loadAllProducts();
              refreshCart();
              refreshSignals();
            }}
          />
        )}
      </main>

      {/* Fixed Bottom Tab Bar (64px) */}
      <nav
        aria-label="Main navigation"
        className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E8E4DC] pb-safe"
      >
        <div className="max-w-5xl mx-auto grid grid-cols-4 h-16">
          <button
            type="button"
            onClick={() => handleSwitchTab('home')}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              activeTab === 'home' && !selectedProduct && !subView && !trackingOrder
                ? 'text-[#141413] font-semibold'
                : 'text-[#8C857B] hover:text-[#141413]'
            }`}
          >
            <Home size={20} strokeWidth={activeTab === 'home' ? 2.25 : 1.75} />
            <span className="whitespace-nowrap">{t.navHome}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSwitchTab('categories')}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              activeTab === 'categories' && !selectedProduct && !subView && !trackingOrder
                ? 'text-[#141413] font-semibold'
                : 'text-[#8C857B] hover:text-[#141413]'
            }`}
          >
            <Grid2X2 size={20} strokeWidth={activeTab === 'categories' ? 2.25 : 1.75} />
            <span className="whitespace-nowrap">{t.navCategories}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSwitchTab('cart')}
            className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              activeTab === 'cart' || subView === 'checkout'
                ? 'text-[#141413] font-semibold'
                : 'text-[#8C857B] hover:text-[#141413]'
            }`}
          >
            <div className="relative">
              <ShoppingBag size={20} strokeWidth={activeTab === 'cart' ? 2.25 : 1.75} />
              {cartTotals.totalQuantity > 0 ? (
                <span className="absolute -top-1.5 -end-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#8C6239] text-white font-mono-num text-[10px] font-bold flex items-center justify-center">
                  {cartTotals.totalQuantity}
                </span>
              ) : null}
            </div>
            <span className="whitespace-nowrap">{t.navCart}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSwitchTab('profile')}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              activeTab === 'profile' || Boolean(trackingOrder) || subView === 'suggest' || subView === 'privacy'
                ? 'text-[#141413] font-semibold'
                : 'text-[#8C857B] hover:text-[#141413]'
            }`}
          >
            <UserIcon size={20} strokeWidth={activeTab === 'profile' ? 2.25 : 1.75} />
            <span className="whitespace-nowrap">{t.navProfile}</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
