import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, FolderOpen, Search, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import {
  CATALOG_PAGE_SIZE,
  filterProducts,
  getPaginationSequence,
  paginateProducts,
} from '../lib/commerce.ts';
import type { Category, Product } from '../lib/types.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';
import { ProductCard } from './ProductCard.tsx';

interface CategoriesViewProps {
  categories: Category[];
  products: Product[];
  activeCategory: Category | null;
  onSelectCategory: (cat: Category | null) => void;
  onOpenProduct: (productId: number) => void;
}

export function CategoriesView({
  categories,
  products,
  activeCategory,
  onSelectCategory,
  onOpenProduct,
}: CategoriesViewProps) {
  const { lang, t } = useApp();
  const [currentPage, setCurrentPage] = useState(1);
  const [categorySearch, setCategorySearch] = useState('');
  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;
  const PrevPageIcon = lang === 'ar' ? ChevronRight : ChevronLeft;
  const NextPageIcon = lang === 'ar' ? ChevronLeft : ChevronRight;

  useEffect(() => {
    setCurrentPage(1);
    setCategorySearch('');
  }, [activeCategory?.id]);

  useEffect(() => {
    setCurrentPage(1);
  }, [categorySearch]);

  if (activeCategory) {
    const filtered = filterProducts(products, {
      categoryId: activeCategory.id,
      search: categorySearch,
    });
    const pagination = paginateProducts(filtered, currentPage, CATALOG_PAGE_SIZE);
    const pageSequence = getPaginationSequence(pagination.currentPage, pagination.totalPages);
    const hasSearch = Boolean(categorySearch.trim());

    return (
      <div className="space-y-4 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onSelectCategory(null)}
            aria-label={t.back}
            className="min-w-[44px] min-h-[44px] rounded-xl border border-[#E8E4DC] bg-white flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA]"
          >
            <BackIcon size={18} />
          </button>
          <div>
            <h2 className="text-lg font-bold text-[#141413]">{activeCategory.name}</h2>
            <p className="text-xs text-[#787168] tabular-nums">
              {filtered.length} {filtered.length === 1 ? t.productSingular : t.productsCount}
              {pagination.totalPages > 1
                ? ` · ${t.pageLabel} ${pagination.currentPage} ${t.ofLabel} ${pagination.totalPages}`
                : ''}
            </p>
          </div>
        </div>

        {/* Search Input at Top of Category Products Grid */}
        <div className="relative">
          <Search
            size={17}
            className="absolute start-3.5 top-1/2 -translate-y-1/2 text-[#8C857B] pointer-events-none"
          />
          <input
            id="category-search-input"
            type="search"
            value={categorySearch}
            onChange={(e) => setCategorySearch(e.target.value)}
            placeholder={t.searchPlaceholder}
            aria-label={t.searchPlaceholder}
            className="w-full min-h-[44px] ps-10 pe-10 rounded-xl border border-[#E8E4DC] bg-white text-sm text-[#141413] placeholder:text-[#8C857B] focus:outline-none focus:border-[#141413]"
          />
          {categorySearch ? (
            <button
              type="button"
              onClick={() => setCategorySearch('')}
              aria-label={t.clearFilter}
              className="absolute end-1 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#6B655D] hover:text-[#141413]"
            >
              <X size={15} />
            </button>
          ) : null}
        </div>

        {filtered.length === 0 ? (
          <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-2.5">
            <h3 className="text-sm font-semibold text-[#141413]">
              {hasSearch ? t.emptySearchTitle : t.emptyCatalogTitle}
            </h3>
            <p className="text-xs text-[#6B655D]">
              {hasSearch ? t.emptySearchBody : t.emptyCatalogBody}
            </p>
            {hasSearch ? (
              <button
                type="button"
                onClick={() => setCategorySearch('')}
                className="min-h-[40px] px-4 rounded-xl bg-[#141413] text-white text-xs font-semibold hover:bg-[#2A2927] transition-colors"
              >
                {t.clearFilter}
              </button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 sm:gap-3.5">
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
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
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
                      onClick={() => setCurrentPage(entry)}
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
                  onClick={() => setCurrentPage((p) => Math.min(pagination.totalPages, p + 1))}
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
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-4">
      <h2 className="text-lg font-bold text-[#141413]">{t.categoriesTitle}</h2>

      {categories.length === 0 ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F3F0EA] text-[#6B655D] flex items-center justify-center">
            <FolderOpen size={22} />
          </div>
          <h3 className="text-base font-semibold text-[#141413]">{t.emptyCategoriesTitle}</h3>
          <p className="text-xs sm:text-sm text-[#6B655D] max-w-sm mx-auto leading-relaxed">
            {t.emptyCategoriesBody}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
          {categories.map((cat) => {
            const count = products.filter((p) => p.categoryId === cat.id).length;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onSelectCategory(cat)}
                className="bg-white border border-[#E8E4DC] rounded-2xl overflow-hidden text-start hover:border-[#C9C1B4] transition-all active:scale-[0.99]"
              >
                <div className="aspect-[4/3] bg-[#F3F0EA] overflow-hidden">
                  <ImageWithFallback
                    src={cat.imageUrl}
                    alt={cat.name}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-3.5">
                  <h3 className="text-sm font-semibold text-[#141413] truncate">{cat.name}</h3>
                  <p className="mt-0.5 text-xs text-[#787168] tabular-nums">
                    {count} {t.productsCount}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
