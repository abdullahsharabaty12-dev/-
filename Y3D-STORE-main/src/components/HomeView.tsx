import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Heart,
  History,
  PackageOpen,
  Scale,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import {
  CATALOG_PAGE_SIZE,
  formatCurrencyJOD,
  getPaginationSequence,
  paginateProducts,
} from '../lib/commerce.ts';
import type {
  Category,
  Product,
  ProductSortOption,
  RecentlyViewedItem,
  SearchHistoryEntry,
} from '../lib/types.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';
import { ProductCard } from './ProductCard.tsx';

interface HomeViewProps {
  products: Product[];
  categories: Category[];
  recentlyViewed: RecentlyViewedItem[];
  searchHistory: SearchHistoryEntry[];
  loading: boolean;
  search: string;
  minPrice: string;
  maxPrice: string;
  addedDate: string;
  sortBy: ProductSortOption;
  selectedCategoryId: number | null;
  onSearchChange: (val: string) => void;
  onCommitSearchTerm: (term: string) => void;
  onDeleteSearchTerm: (id: number) => void;
  onClearSearchHistory: () => void;
  onApplyPriceFilter: (min: string, max: string) => void;
  onClearPriceFilter: () => void;
  onAddedDateChange: (date: string) => void;
  onSortChange: (sort: ProductSortOption) => void;
  onSelectCategory: (catId: number | null) => void;
  onOpenProduct: (productId: number) => void;
  onOpenSuggest: () => void;
  onOpenFavorites: () => void;
  onOpenRecentlyViewed: () => void;
  onOpenComparison: () => void;
}

export function HomeView({
  products,
  categories,
  recentlyViewed,
  searchHistory,
  loading,
  search,
  minPrice,
  maxPrice,
  addedDate,
  sortBy,
  selectedCategoryId,
  onSearchChange,
  onCommitSearchTerm,
  onDeleteSearchTerm,
  onClearSearchHistory,
  onApplyPriceFilter,
  onClearPriceFilter,
  onAddedDateChange,
  onSortChange,
  onSelectCategory,
  onOpenProduct,
  onOpenSuggest,
  onOpenFavorites,
  onOpenRecentlyViewed,
  onOpenComparison,
}: HomeViewProps) {
  const { lang, t, store, favoriteIds, comparisonIds } = useApp();
  const [filterOpen, setFilterOpen] = useState(Boolean(minPrice || maxPrice));
  const [draftMin, setDraftMin] = useState(minPrice);
  const [draftMax, setDraftMax] = useState(maxPrice);
  const [dateFilterOpen, setDateFilterOpen] = useState(Boolean(addedDate));
  const [currentPage, setCurrentPage] = useState(1);
  const [historyOpen, setHistoryOpen] = useState(false);
  const searchWrapperRef = useRef<HTMLDivElement>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const catalogSectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setDraftMin(minPrice);
    setDraftMax(maxPrice);
  }, [minPrice, maxPrice]);

  useEffect(() => {
    if (addedDate) {
      setDateFilterOpen(true);
    }
  }, [addedDate]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, minPrice, maxPrice, addedDate, sortBy, selectedCategoryId]);

  useEffect(() => {
    if (!historyOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (searchWrapperRef.current && !searchWrapperRef.current.contains(e.target as Node)) {
        setHistoryOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHistoryOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [historyOpen]);

  const storeName = lang === 'ar' ? store?.nameAr || t.appNameFallback : store?.nameEn || t.appNameFallback;
  const storeDesc = lang === 'ar' ? store?.descriptionAr || '' : store?.descriptionEn || '';

  const hasActiveFilter = Boolean(
    search.trim() || minPrice || maxPrice || addedDate || selectedCategoryId !== null
  );

  const pagination = paginateProducts(products, currentPage, CATALOG_PAGE_SIZE);
  const pageSequence = getPaginationSequence(pagination.currentPage, pagination.totalPages);

  const PrevPageIcon = lang === 'ar' ? ChevronRight : ChevronLeft;
  const NextPageIcon = lang === 'ar' ? ChevronLeft : ChevronRight;

  const handlePageChange = (nextPage: number) => {
    const bounded = Math.min(pagination.totalPages, Math.max(1, nextPage));
    setCurrentPage(bounded);
    catalogSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    onApplyPriceFilter(draftMin.trim(), draftMax.trim());
  };

  const handleClear = () => {
    setDraftMin('');
    setDraftMax('');
    onClearPriceFilter();
  };

  const handleClearAllFilters = () => {
    onSearchChange('');
    handleClear();
    onAddedDateChange('');
    setDateFilterOpen(false);
    onSelectCategory(null);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (search.trim()) {
      onCommitSearchTerm(search.trim());
    }
    setHistoryOpen(false);
  };

  const handleSelectHistoryTerm = (term: string) => {
    onSearchChange(term);
    onCommitSearchTerm(term);
    setHistoryOpen(false);
  };

  const handleSortOrDateModeChange = (value: string) => {
    if (value === 'date') {
      setDateFilterOpen(true);
      window.setTimeout(() => {
        dateInputRef.current?.focus();
      }, 20);
      return;
    }
    if (!addedDate) {
      setDateFilterOpen(false);
    }
    onSortChange(value as ProductSortOption);
  };

  const selectValue = dateFilterOpen && !addedDate ? 'date' : sortBy;

  return (
    <div className="space-y-6 pb-4">
      {/* Storefront Hero Banner */}
      <section className="relative rounded-2xl overflow-hidden border border-[#E8E4DC] bg-[#141413]">
        <div className="aspect-[16/9] sm:aspect-[21/9] w-full overflow-hidden">
          <ImageWithFallback
            src="/src/assets/images/store_hero_banner_1795028099402.jpg"
            alt={storeName}
            className="w-full h-full object-cover opacity-80"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
        </div>
        <div className="absolute inset-x-0 bottom-0 p-4 sm:p-6 text-white">
          <p className="text-[11px] font-medium text-[#E5D5C0] tracking-wide">
            {t.heroKicker}
          </p>
          <h2 className="mt-0.5 text-xl sm:text-2xl font-bold tracking-tight text-balance">
            {storeName}
          </h2>
          {storeDesc ? (
            <p className="mt-1 text-xs sm:text-sm text-white/85 line-clamp-2 max-w-xl">
              {storeDesc}
            </p>
          ) : null}
        </div>
      </section>

      {/* Quick Customer Shortcuts (Favorites, Compare, Recently Viewed) */}
      <section className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        <button
          type="button"
          onClick={onOpenFavorites}
          className="min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-white hover:bg-[#F3F0EA] flex items-center justify-center gap-1.5 text-xs font-semibold text-[#141413] transition-colors whitespace-nowrap shrink-0"
        >
          <Heart size={15} className="text-rose-600 shrink-0" />
          <span>{t.favoritesTitle}</span>
          {favoriteIds.size > 0 ? (
            <span className="font-mono-num text-[11px] text-[#8C6239]">({favoriteIds.size})</span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={onOpenComparison}
          className="min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-white hover:bg-[#F3F0EA] flex items-center justify-center gap-1.5 text-xs font-semibold text-[#141413] transition-colors whitespace-nowrap shrink-0"
        >
          <Scale size={15} className="text-[#8C6239] shrink-0" />
          <span>{t.compareButton}</span>
          {comparisonIds.size > 0 ? (
            <span className="font-mono-num text-[11px] text-[#8C6239]">({comparisonIds.size}/4)</span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={onOpenRecentlyViewed}
          className="min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-white hover:bg-[#F3F0EA] flex items-center justify-center gap-1.5 text-xs font-semibold text-[#141413] transition-colors whitespace-nowrap shrink-0"
        >
          <History size={15} className="text-[#4A453F] shrink-0" />
          <span>{t.recentlyViewedTitle}</span>
        </button>
      </section>

      {/* Recently Viewed Horizontal Section (Feature 1) */}
      {recentlyViewed.length > 0 ? (
        <section aria-label={t.recentlyViewedTitle}>
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-base font-bold text-[#141413]">{t.recentlyViewedTitle}</h2>
            <button
              type="button"
              onClick={onOpenRecentlyViewed}
              className="min-h-[36px] px-2 text-xs font-semibold text-[#8C6239] hover:underline"
            >
              {t.seeAll}
            </button>
          </div>
          <div className="flex items-stretch gap-3 overflow-x-auto no-scrollbar pb-1">
            {recentlyViewed.slice(0, 10).map(({ product }) => (
              <button
                key={product.id}
                type="button"
                onClick={() => onOpenProduct(product.id)}
                className="w-36 shrink-0 bg-white border border-[#E8E4DC] rounded-2xl overflow-hidden text-start hover:border-[#C9C1B4] transition-colors flex flex-col"
              >
                <div className="aspect-[4/3] w-full bg-[#F3F0EA] overflow-hidden">
                  <ImageWithFallback
                    src={product.images[0]}
                    alt={product.name}
                    className="w-full h-full object-cover"
                    iconSize={18}
                  />
                </div>
                <div className="p-2.5 flex-1 flex flex-col justify-between gap-1">
                  <h3 className="text-xs font-semibold text-[#141413] line-clamp-2 leading-snug">
                    {product.name}
                  </h3>
                  <div>
                    <p className="font-mono-num text-xs font-bold text-[#141413]">
                      {formatCurrencyJOD(product.effectivePrice, lang)}
                    </p>
                    <p
                      className={`text-[10px] font-medium ${
                        product.isAvailable ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {product.isAvailable ? t.available : t.unavailable}
                    </p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* Categories Strip */}
      {categories.length > 0 ? (
        <section aria-label={t.categoriesTitle}>
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-base font-bold text-[#141413]">{t.categoriesTitle}</h2>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => onSelectCategory(null)}
              className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                selectedCategoryId === null
                  ? 'bg-[#141413] text-white border-[#141413]'
                  : 'bg-white text-[#4A453F] border-[#E8E4DC] hover:bg-[#F3F0EA]'
              }`}
            >
              {t.viewAll}
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => onSelectCategory(cat.id)}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold border inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                  selectedCategoryId === cat.id
                    ? 'bg-[#141413] text-white border-[#141413]'
                    : 'bg-white text-[#4A453F] border-[#E8E4DC] hover:bg-[#F3F0EA]'
                }`}
              >
                {cat.imageUrl ? (
                  <img
                    src={cat.imageUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-5 h-5 rounded-md object-cover shrink-0"
                  />
                ) : null}
                <span>{cat.name}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* Products 3-Column x 10-Row Grid with Sequential Pagination */}
      <section ref={catalogSectionRef} aria-label={t.allProductsTitle} className="scroll-mt-16">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-[#141413]">{t.allProductsTitle}</h2>
          {products.length > 0 ? (
            <span className="text-xs text-[#787168] tabular-nums">
              {products.length} {products.length === 1 ? t.productSingular : t.productsCount}
              {pagination.totalPages > 1
                ? ` · ${t.pageLabel} ${pagination.currentPage} ${t.ofLabel} ${pagination.totalPages}`
                : ''}
            </span>
          ) : null}
        </div>

        {/* Search, History, Price Filter, Date Filter & Sorting Toolbar at Top of Products Grid */}
        <div className="space-y-3 mb-4">
          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 relative">
            <div ref={searchWrapperRef} className="relative flex-1">
              <Search
                size={17}
                className="absolute start-3.5 top-1/2 -translate-y-1/2 text-[#8C857B] pointer-events-none"
              />
              <input
                id="catalog-search-input"
                type="search"
                value={search}
                onFocus={() => setHistoryOpen(true)}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={t.searchPlaceholder}
                aria-label={t.searchPlaceholder}
                className={`w-full min-h-[44px] ps-10 rounded-xl border border-[#E8E4DC] bg-white text-sm text-[#141413] placeholder:text-[#8C857B] focus:outline-none focus:border-[#141413] ${
                  search ? 'pe-16' : 'pe-11'
                }`}
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label={t.clearFilter}
                  className="absolute end-9 top-1/2 -translate-y-1/2 min-w-[34px] min-h-[34px] flex items-center justify-center text-[#6B655D] hover:text-[#141413]"
                >
                  <X size={15} />
                </button>
              ) : null}
              <button
                type="submit"
                aria-label={t.searchButton}
                className="absolute end-1 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA]"
              >
                <Search size={15} />
              </button>

              {/* Search History Dropdown */}
              {historyOpen && searchHistory.length > 0 ? (
                <div className="absolute start-0 end-0 top-[calc(100%+6px)] z-20 bg-white border border-[#E8E4DC] rounded-2xl shadow-lg p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <span className="text-[11px] font-semibold text-[#787168]">
                      {t.searchHistoryTitle}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={onClearSearchHistory}
                        className="text-[11px] font-semibold text-rose-700 hover:underline"
                      >
                        {t.clearSearchHistory}
                      </button>
                      <button
                        type="button"
                        onClick={() => setHistoryOpen(false)}
                        aria-label={t.close}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[#6B655D] hover:bg-[#F3F0EA]"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-[#F3F0EA] max-h-52 overflow-y-auto">
                    {searchHistory.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-2 py-1"
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectHistoryTerm(entry.term)}
                          className="flex-1 min-h-[38px] px-1.5 text-start text-xs font-medium text-[#141413] inline-flex items-center gap-2 hover:bg-[#FAF9F6] rounded-lg"
                        >
                          <Clock size={13} className="text-[#8C857B] shrink-0" />
                          <span className="truncate">{entry.term}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSearchTerm(entry.id)}
                          aria-label={`${t.removeSearchTerm} ${entry.term}`}
                          className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-[#8C857B] hover:text-rose-700 hover:bg-rose-50 shrink-0"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => setFilterOpen((prev) => !prev)}
              aria-expanded={filterOpen}
              aria-label={t.filterByPrice}
              className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                minPrice || maxPrice
                  ? 'bg-[#141413] text-white border-[#141413]'
                  : 'bg-white text-[#141413] border-[#E8E4DC] hover:bg-[#F3F0EA]'
              }`}
            >
              <SlidersHorizontal size={15} />
              <span className="hidden sm:inline">{t.filterByPrice}</span>
            </button>
          </form>

          {/* Sort & Date Filter Selector Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <label
              htmlFor="catalog-sort"
              className="text-xs font-medium text-[#6B655D] inline-flex items-center gap-1.5 shrink-0"
            >
              <ArrowUpDown size={14} className="text-[#8C6239]" />
              <span>{t.sortByLabel}</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setDateFilterOpen((prev) => {
                    const next = !prev;
                    if (next) {
                      window.setTimeout(() => dateInputRef.current?.focus(), 20);
                    }
                    return next;
                  });
                }}
                aria-pressed={dateFilterOpen || Boolean(addedDate)}
                className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  addedDate
                    ? 'bg-[#141413] text-white border-[#141413]'
                    : dateFilterOpen
                      ? 'bg-[#F3F0EA] text-[#141413] border-[#C9C1B4]'
                      : 'bg-white text-[#141413] border-[#E8E4DC] hover:bg-[#F3F0EA]'
                }`}
              >
                <Calendar size={14} />
                <span>{t.sortByDateOption}</span>
              </button>

              <div className="relative inline-flex items-center">
                <select
                  id="catalog-sort"
                  value={selectValue}
                  onChange={(e) => handleSortOrDateModeChange(e.target.value)}
                  className="appearance-none min-h-[40px] ps-3 pe-8 rounded-xl border border-[#E8E4DC] bg-white text-xs font-semibold text-[#141413] focus:outline-none focus:border-[#141413]"
                >
                  <option value="newest">{t.sortNewest}</option>
                  <option value="oldest">{t.sortOldest}</option>
                  <option value="price_desc">{t.sortPriceDesc}</option>
                  <option value="price_asc">{t.sortPriceAsc}</option>
                  <option value="date">{t.sortByDateOption}</option>
                </select>
                <ChevronDown
                  size={14}
                  aria-hidden="true"
                  className="pointer-events-none absolute end-2.5 text-[#6B655D]"
                />
              </div>
            </div>
          </div>

          {/* Specific Date Filter Bar */}
          {dateFilterOpen || addedDate ? (
            <div className="bg-white border border-[#E8E4DC] rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2.5">
              <label
                htmlFor="catalog-date-filter"
                className="text-xs font-semibold text-[#4A453F] inline-flex items-center gap-1.5 shrink-0"
              >
                <Calendar size={14} className="text-[#8C6239]" />
                <span>{t.filterByDateLabel}</span>
              </label>
              <div className="flex items-center gap-2 flex-1 min-w-[200px] justify-end">
                <input
                  ref={dateInputRef}
                  id="catalog-date-filter"
                  type="date"
                  dir="ltr"
                  value={addedDate}
                  onChange={(e) => onAddedDateChange(e.target.value)}
                  aria-label={t.filterByDateLabel}
                  className="flex-1 max-w-[220px] min-h-[40px] px-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-mono-num text-[#141413] focus:outline-none focus:border-[#141413]"
                />
                {addedDate ? (
                  <button
                    type="button"
                    onClick={() => {
                      onAddedDateChange('');
                      setDateFilterOpen(false);
                    }}
                    aria-label={t.clearDateFilter}
                    className="min-h-[40px] px-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-medium text-[#4A453F] hover:bg-[#F3F0EA] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <X size={13} />
                    <span>{t.clearFilter}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDateFilterOpen(false)}
                    aria-label={t.close}
                    className="min-w-[40px] min-h-[40px] rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-[#4A453F] hover:bg-[#F3F0EA] flex items-center justify-center shrink-0"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>
          ) : null}

          {/* Price Filter Panel */}
          {filterOpen ? (
            <form
              onSubmit={handleApply}
              className="bg-white border border-[#E8E4DC] rounded-2xl p-3.5 space-y-3"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="filter-min-price" className="block text-[11px] font-medium text-[#6B655D] mb-1">
                    {t.minPrice}
                  </label>
                  <input
                    id="filter-min-price"
                    type="number"
                    min="0"
                    step="0.01"
                    dir="ltr"
                    value={draftMin}
                    onChange={(e) => setDraftMin(e.target.value)}
                    placeholder="0.00"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm font-mono-num text-[#141413] focus:outline-none focus:border-[#141413]"
                  />
                </div>
                <div>
                  <label htmlFor="filter-max-price" className="block text-[11px] font-medium text-[#6B655D] mb-1">
                    {t.maxPrice}
                  </label>
                  <input
                    id="filter-max-price"
                    type="number"
                    min="0"
                    step="0.01"
                    dir="ltr"
                    value={draftMax}
                    onChange={(e) => setDraftMax(e.target.value)}
                    placeholder="100.00"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm font-mono-num text-[#141413] focus:outline-none focus:border-[#141413]"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="flex-1 min-h-[44px] rounded-xl bg-[#141413] text-white text-xs font-semibold hover:bg-[#2A2927] transition-colors"
                >
                  {t.applyFilter}
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  className="min-h-[44px] px-4 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-medium text-[#4A453F] hover:bg-[#F3F0EA] transition-colors"
                >
                  {t.clearFilter}
                </button>
              </div>
            </form>
          ) : null}
        </div>

        {loading ? (
          <div className="grid grid-cols-3 gap-2 sm:gap-3.5">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="bg-white border border-[#E8E4DC] rounded-xl sm:rounded-2xl overflow-hidden animate-pulse"
              >
                <div className="aspect-[4/3] bg-[#F3F0EA]" />
                <div className="p-2 sm:p-3.5 space-y-2">
                  <div className="h-2.5 w-1/2 bg-[#F3F0EA] rounded" />
                  <div className="h-3.5 w-4/5 bg-[#F3F0EA] rounded" />
                  <div className="h-3.5 w-1/3 bg-[#F3F0EA] rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : products.length === 0 ? (
          <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-3">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F3F0EA] text-[#6B655D] flex items-center justify-center">
              <PackageOpen size={22} />
            </div>
            <h3 className="text-base font-semibold text-[#141413]">
              {hasActiveFilter ? t.emptySearchTitle : t.emptyCatalogTitle}
            </h3>
            <p className="text-xs sm:text-sm text-[#6B655D] max-w-sm mx-auto leading-relaxed">
              {hasActiveFilter ? t.emptySearchBody : t.emptyCatalogBody}
            </p>
            <div className="pt-1 flex items-center justify-center gap-2.5">
              {hasActiveFilter ? (
                <button
                  type="button"
                  onClick={handleClearAllFilters}
                  className="min-h-[44px] px-4 rounded-xl bg-[#141413] text-white text-xs font-semibold hover:bg-[#2A2927] transition-colors"
                >
                  {t.clearFilter}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenSuggest}
                  className="min-h-[44px] px-4 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-semibold text-[#141413] inline-flex items-center gap-2 hover:bg-[#F3F0EA] transition-colors"
                >
                  <Sparkles size={15} />
                  <span>{t.suggestFromEmpty}</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div
              data-testid="products-grid"
              className="grid grid-cols-3 gap-2 sm:gap-3.5"
            >
              {pagination.items.map((product) => (
                <ProductCard key={product.id} product={product} onSelect={onOpenProduct} />
              ))}
            </div>

            {pagination.totalPages > 1 ? (
              <nav
                aria-label="Pagination"
                className="flex flex-wrap items-center justify-center gap-1.5 pt-2"
              >
                <button
                  type="button"
                  disabled={pagination.currentPage <= 1}
                  onClick={() => handlePageChange(pagination.currentPage - 1)}
                  aria-label={t.previousPage}
                  className="min-h-[40px] px-2.5 rounded-xl border border-[#E8E4DC] bg-white text-xs font-semibold text-[#141413] inline-flex items-center gap-1 hover:bg-[#F3F0EA] disabled:opacity-40 disabled:pointer-events-none transition-colors"
                >
                  <PrevPageIcon size={15} />
                  <span className="hidden sm:inline">{t.previousPage}</span>
                </button>

                {pageSequence.map((entry, idx) =>
                  entry === 'ellipsis' ? (
                    <span
                      key={`ellipsis-${idx}`}
                      className="px-1.5 text-xs text-[#8C857B] select-none"
                    >
                      …
                    </span>
                  ) : (
                    <button
                      key={entry}
                      type="button"
                      onClick={() => handlePageChange(entry)}
                      aria-current={entry === pagination.currentPage ? 'page' : undefined}
                      aria-label={`${t.pageLabel} ${entry}`}
                      className={`min-w-[40px] min-h-[40px] px-2.5 rounded-xl border font-mono-num text-xs font-semibold transition-colors ${
                        entry === pagination.currentPage
                          ? 'bg-[#141413] text-white border-[#141413]'
                          : 'bg-white text-[#141413] border-[#E8E4DC] hover:bg-[#F3F0EA]'
                      }`}
                    >
                      {entry}
                    </button>
                  )
                )}

                <button
                  type="button"
                  disabled={pagination.currentPage >= pagination.totalPages}
                  onClick={() => handlePageChange(pagination.currentPage + 1)}
                  aria-label={t.nextPage}
                  className="min-h-[40px] px-2.5 rounded-xl border border-[#E8E4DC] bg-white text-xs font-semibold text-[#141413] inline-flex items-center gap-1 hover:bg-[#F3F0EA] disabled:opacity-40 disabled:pointer-events-none transition-colors"
                >
                  <span className="hidden sm:inline">{t.nextPage}</span>
                  <NextPageIcon size={15} />
                </button>
              </nav>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
