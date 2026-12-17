import type {
  CartItem,
  Coupon,
  DiscountType,
  FulfillmentMethod,
  Language,
  OrderStatus,
  Product,
  ProductOptionGroup,
  ProductPromotion,
  ProductSortOption,
} from './types.ts';

export function parseUtcTimestamp(raw: string): Date {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return new Date(NaN);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(trimmed)) {
    return new Date(`${trimmed.replace(' ', 'T')}Z`);
  }
  return new Date(trimmed);
}

export function formatUtcDate(
  raw: string,
  lang: Language,
  options: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' }
): string {
  const date = parseUtcTimestamp(raw);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(lang === 'ar' ? 'ar-JO' : 'en-GB', options);
}

export function formatUtcDateTime(
  raw: string,
  lang: Language,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }
): string {
  const date = parseUtcTimestamp(raw);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(lang === 'ar' ? 'ar-JO' : 'en-GB', options);
}

export function validateEmail(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function validatePassword(password: string): { valid: boolean; reason?: 'minLength' | 'required' } {
  if (!password || password.length === 0) {
    return { valid: false, reason: 'required' };
  }
  if (password.length < 6) {
    return { valid: false, reason: 'minLength' };
  }
  return { valid: true };
}

export function formatCurrencyJOD(amount: number, lang: Language): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const formatted = safe.toFixed(2);
  return lang === 'ar' ? `${formatted} د.أ` : `${formatted} JOD`;
}

export function isSafeImageUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/src/assets/')) {
    return !trimmed.includes('..') && !trimmed.startsWith('//');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function computeEffectiveProductPrice(
  basePrice: number,
  promotion: ProductPromotion,
  now: Date = new Date()
): {
  originalPrice: number;
  finalPrice: number;
  hasActiveDiscount: boolean;
  discountPercentage: number;
} {
  const safeBase = Number.isFinite(basePrice) ? Math.max(0, Number(basePrice.toFixed(2))) : 0;
  if (!promotion.enabled || !promotion.discountType || promotion.discountValue === null) {
    return {
      originalPrice: safeBase,
      finalPrice: safeBase,
      hasActiveDiscount: false,
      discountPercentage: 0,
    };
  }

  const nowMs = now.getTime();
  if (promotion.startDate) {
    const startMs = Date.parse(promotion.startDate);
    if (!Number.isNaN(startMs) && nowMs < startMs) {
      return {
        originalPrice: safeBase,
        finalPrice: safeBase,
        hasActiveDiscount: false,
        discountPercentage: 0,
      };
    }
  }
  if (promotion.endDate) {
    const endRaw = promotion.endDate.trim();
    const endIso = /^\d{4}-\d{2}-\d{2}$/.test(endRaw) ? `${endRaw}T23:59:59.999Z` : endRaw;
    const endMs = Date.parse(endIso);
    if (!Number.isNaN(endMs) && nowMs > endMs) {
      return {
        originalPrice: safeBase,
        finalPrice: safeBase,
        hasActiveDiscount: false,
        discountPercentage: 0,
      };
    }
  }

  const val = Number(promotion.discountValue);
  if (!Number.isFinite(val) || val <= 0 || safeBase <= 0) {
    return {
      originalPrice: safeBase,
      finalPrice: safeBase,
      hasActiveDiscount: false,
      discountPercentage: 0,
    };
  }

  if (promotion.discountType === 'percentage') {
    if (val >= 100) {
      return {
        originalPrice: safeBase,
        finalPrice: safeBase,
        hasActiveDiscount: false,
        discountPercentage: 0,
      };
    }
    const finalPrice = Number((safeBase * (1 - val / 100)).toFixed(2));
    return {
      originalPrice: safeBase,
      finalPrice,
      hasActiveDiscount: finalPrice < safeBase,
      discountPercentage: Math.round(val),
    };
  }

  // discountType === 'fixed' represents discounted final price set by seller
  if (val >= safeBase) {
    return {
      originalPrice: safeBase,
      finalPrice: safeBase,
      hasActiveDiscount: false,
      discountPercentage: 0,
    };
  }

  const finalPrice = Number(val.toFixed(2));
  const pct = Math.round(((safeBase - finalPrice) / safeBase) * 100);
  return {
    originalPrice: safeBase,
    finalPrice,
    hasActiveDiscount: true,
    discountPercentage: Math.max(1, pct),
  };
}

export const CATALOG_PAGE_SIZE = 30; // 3 columns wide x 10 rows tall

export function getCalendarDateKey(
  rawTimestamp: string,
  tzOffsetMinutes?: number | null
): string | null {
  const parsed = parseUtcTimestamp(rawTimestamp);
  if (Number.isNaN(parsed.getTime())) return null;
  const offsetMs =
    tzOffsetMinutes !== undefined &&
    tzOffsetMinutes !== null &&
    Number.isFinite(tzOffsetMinutes)
      ? tzOffsetMinutes * 60_000
      : 0;
  const shifted = new Date(parsed.getTime() - offsetMs);
  return shifted.toISOString().slice(0, 10);
}

export interface ProductFilterCriteria {
  search?: string;
  minPrice?: number | null;
  maxPrice?: number | null;
  categoryId?: number | null;
  addedDate?: string | null;
  tzOffsetMinutes?: number | null;
}

export function filterProducts(products: Product[], criteria: ProductFilterCriteria): Product[] {
  const query = (criteria.search ?? '').trim().toLowerCase();
  const min = criteria.minPrice !== undefined && criteria.minPrice !== null && !Number.isNaN(criteria.minPrice)
    ? criteria.minPrice
    : null;
  const max = criteria.maxPrice !== undefined && criteria.maxPrice !== null && !Number.isNaN(criteria.maxPrice)
    ? criteria.maxPrice
    : null;
  const categoryId = criteria.categoryId ?? null;
  const addedDateRaw = (criteria.addedDate ?? '').trim();
  const addedDate = /^\d{4}-\d{2}-\d{2}$/.test(addedDateRaw) ? addedDateRaw : '';

  return products.filter((product) => {
    const activePrice = product.effectivePrice ?? product.price;
    if (query) {
      const matchesName = product.name.toLowerCase().includes(query);
      const matchesDescription = (product.description ?? '').toLowerCase().includes(query);
      if (!matchesName && !matchesDescription) {
        return false;
      }
    }
    if (categoryId !== null && product.categoryId !== categoryId) {
      return false;
    }
    if (min !== null && activePrice < min) {
      return false;
    }
    if (max !== null && activePrice > max) {
      return false;
    }
    if (addedDate) {
      const productDateKey = getCalendarDateKey(product.createdAt, criteria.tzOffsetMinutes);
      if (productDateKey !== addedDate) {
        return false;
      }
    }
    return true;
  });
}

export function sortProducts(products: Product[], sortBy: ProductSortOption): Product[] {
  const copy = [...products];
  if (sortBy === 'price_asc') {
    copy.sort((a, b) => (a.effectivePrice ?? a.price) - (b.effectivePrice ?? b.price) || b.id - a.id);
  } else if (sortBy === 'price_desc') {
    copy.sort((a, b) => (b.effectivePrice ?? b.price) - (a.effectivePrice ?? a.price) || b.id - a.id);
  } else if (sortBy === 'oldest') {
    copy.sort((a, b) => {
      const ta = parseUtcTimestamp(a.createdAt).getTime();
      const tb = parseUtcTimestamp(b.createdAt).getTime();
      if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) {
        return ta - tb;
      }
      return a.id - b.id;
    });
  } else {
    copy.sort((a, b) => {
      const ta = parseUtcTimestamp(a.createdAt).getTime();
      const tb = parseUtcTimestamp(b.createdAt).getTime();
      if (!Number.isNaN(ta) && !Number.isNaN(tb) && tb !== ta) {
        return tb - ta;
      }
      return b.id - a.id;
    });
  }
  return copy;
}

export function paginateProducts<T>(
  items: T[],
  page: number,
  pageSize: number = CATALOG_PAGE_SIZE
): {
  items: T[];
  currentPage: number;
  totalPages: number;
  totalItems: number;
} {
  const safeSize = Number.isFinite(pageSize) && pageSize >= 1 ? Math.floor(pageSize) : CATALOG_PAGE_SIZE;
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const rawPage = Number.isFinite(page) ? Math.floor(page) : 1;
  const currentPage = Math.min(totalPages, Math.max(1, rawPage));
  const start = (currentPage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    currentPage,
    totalPages,
    totalItems,
  };
}

export function getPaginationSequence(
  currentPage: number,
  totalPages: number
): (number | 'ellipsis')[] {
  if (totalPages <= 1) return [1];
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }

  const pages: (number | 'ellipsis')[] = [1];
  const windowStart = Math.max(2, currentPage - 1);
  const windowEnd = Math.min(totalPages - 1, currentPage + 1);

  if (windowStart > 2) {
    pages.push('ellipsis');
  }
  for (let p = windowStart; p <= windowEnd; p++) {
    pages.push(p);
  }
  if (windowEnd < totalPages - 1) {
    pages.push('ellipsis');
  }
  pages.push(totalPages);
  return pages;
}

export function normalizeOptionsRecord(options: Record<string, string>): Record<string, string> {
  const sortedKeys = Object.keys(options).sort((a, b) => a.localeCompare(b));
  const result: Record<string, string> = {};
  for (const key of sortedKeys) {
    const val = (options[key] ?? '').trim();
    if (val) {
      result[key.trim()] = val;
    }
  }
  return result;
}

export function serializeOptionsKey(options: Record<string, string>): string {
  return JSON.stringify(normalizeOptionsRecord(options));
}

export function buildVariantStockKey(options: Record<string, string>): string {
  const normalized = normalizeOptionsRecord(options);
  return Object.entries(normalized)
    .map(([k, v]) => `${k}:${v}`)
    .join(' | ');
}

export function getAvailableStockForProduct(
  product: Pick<Product, 'isAvailable' | 'stockQuantity' | 'variantStock'>,
  selectedOptions: Record<string, string>
): number {
  if (!product.isAvailable) return 0;
  const variantKey = buildVariantStockKey(selectedOptions);
  if (variantKey && product.variantStock && Object.prototype.hasOwnProperty.call(product.variantStock, variantKey)) {
    return Math.max(0, Math.floor(product.variantStock[variantKey]));
  }
  return Math.max(0, Math.floor(product.stockQuantity));
}

export function areOptionsEqual(a: Record<string, string>, b: Record<string, string>): boolean {
  return serializeOptionsKey(a) === serializeOptionsKey(b);
}

export function validateProductOptionsSelection(
  optionGroups: ProductOptionGroup[],
  selectedOptions: Record<string, string>
): { valid: boolean; missingGroup?: string } {
  for (const group of optionGroups) {
    if (group.values.length === 0) continue;
    const chosen = (selectedOptions[group.name] ?? '').trim();
    if (!chosen || !group.values.includes(chosen)) {
      return { valid: false, missingGroup: group.name };
    }
  }
  return { valid: true };
}

export function getCartProductQuantities(
  items: Pick<CartItem, 'productId' | 'quantity'>[]
): Map<number, number> {
  const totals = new Map<number, number>();
  for (const item of items) {
    const qty = Math.max(0, Math.floor(item.quantity));
    totals.set(item.productId, (totals.get(item.productId) ?? 0) + qty);
  }
  return totals;
}

export function hasCartStockConflict(
  items: Pick<CartItem, 'productId' | 'isAvailable' | 'availableStock' | 'productStockQuantity' | 'quantity'>[]
): boolean {
  const productTotals = getCartProductQuantities(items);
  for (const item of items) {
    const qty = Math.max(0, Math.floor(item.quantity));
    if (!item.isAvailable || qty <= 0 || item.availableStock < qty) {
      return true;
    }
    if (
      item.productStockQuantity !== undefined &&
      (productTotals.get(item.productId) ?? 0) > Math.max(0, Math.floor(item.productStockQuantity))
    ) {
      return true;
    }
  }
  return false;
}

export function computeCartTotals(items: CartItem[]): {
  totalQuantity: number;
  totalAmount: number;
  hasUnavailableItems: boolean;
} {
  let totalQuantity = 0;
  let totalAmount = 0;
  const hasUnavailableItems = hasCartStockConflict(items);

  for (const item of items) {
    const qty = Math.max(0, Math.floor(item.quantity));
    totalQuantity += qty;
    totalAmount += Number((item.price * qty).toFixed(2));
  }

  return {
    totalQuantity,
    totalAmount: Number(totalAmount.toFixed(2)),
    hasUnavailableItems,
  };
}

export interface CouponEvaluation {
  valid: boolean;
  reason?:
    | 'INACTIVE'
    | 'NOT_STARTED'
    | 'EXPIRED'
    | 'USAGE_LIMIT'
    | 'MIN_ORDER'
    | 'INVALID_DISCOUNT';
  discountAmount: number;
  finalTotal: number;
}

export function validateAndComputeCoupon(
  coupon: Pick<
    Coupon,
    'discountType' | 'discountValue' | 'startDate' | 'endDate' | 'maxUses' | 'usedCount' | 'minOrderAmount' | 'isActive'
  >,
  subtotalAmount: number,
  now: Date = new Date()
): CouponEvaluation {
  const subtotal = Number(Math.max(0, subtotalAmount).toFixed(2));
  if (!coupon.isActive) {
    return { valid: false, reason: 'INACTIVE', discountAmount: 0, finalTotal: subtotal };
  }

  const nowMs = now.getTime();
  if (coupon.startDate) {
    const startMs = Date.parse(coupon.startDate);
    if (!Number.isNaN(startMs) && nowMs < startMs) {
      return { valid: false, reason: 'NOT_STARTED', discountAmount: 0, finalTotal: subtotal };
    }
  }
  if (coupon.endDate) {
    const endRaw = coupon.endDate.trim();
    const endIso = /^\d{4}-\d{2}-\d{2}$/.test(endRaw) ? `${endRaw}T23:59:59.999Z` : endRaw;
    const endMs = Date.parse(endIso);
    if (!Number.isNaN(endMs) && nowMs > endMs) {
      return { valid: false, reason: 'EXPIRED', discountAmount: 0, finalTotal: subtotal };
    }
  }

  if (coupon.maxUses !== null && coupon.maxUses > 0 && coupon.usedCount >= coupon.maxUses) {
    return { valid: false, reason: 'USAGE_LIMIT', discountAmount: 0, finalTotal: subtotal };
  }

  if (subtotal < coupon.minOrderAmount) {
    return { valid: false, reason: 'MIN_ORDER', discountAmount: 0, finalTotal: subtotal };
  }

  if (!Number.isFinite(coupon.discountValue) || coupon.discountValue <= 0) {
    return { valid: false, reason: 'INVALID_DISCOUNT', discountAmount: 0, finalTotal: subtotal };
  }

  let discountAmount = 0;
  if (coupon.discountType === ('percentage' as DiscountType)) {
    if (coupon.discountValue > 100) {
      return { valid: false, reason: 'INVALID_DISCOUNT', discountAmount: 0, finalTotal: subtotal };
    }
    discountAmount = Number(((subtotal * coupon.discountValue) / 100).toFixed(2));
  } else {
    discountAmount = Number(Math.min(subtotal, coupon.discountValue).toFixed(2));
  }

  discountAmount = Math.max(0, Math.min(subtotal, discountAmount));
  const finalTotal = Number(Math.max(0, subtotal - discountAmount).toFixed(2));

  return { valid: true, discountAmount, finalTotal };
}

export interface CheckoutValidationInput {
  customerName: string;
  customerPhone: string;
  fulfillmentMethod: FulfillmentMethod;
  deliveryAddress: string;
}

export function validateCheckoutInput(
  input: CheckoutValidationInput
): { valid: boolean; field?: 'customerName' | 'customerPhone' | 'deliveryAddress' } {
  if (!input.customerName.trim()) {
    return { valid: false, field: 'customerName' };
  }
  const phoneDigits = input.customerPhone.replace(/[\s\-+()]/g, '');
  if (!phoneDigits || phoneDigits.length < 7) {
    return { valid: false, field: 'customerPhone' };
  }
  if (input.fulfillmentMethod === 'delivery' && !input.deliveryAddress.trim()) {
    return { valid: false, field: 'deliveryAddress' };
  }
  return { valid: true };
}

export function isOrderTerminalStatus(status: OrderStatus): boolean {
  return status === 'Completed' || status === 'Cancelled';
}

export function getCustomerCancelLockReason(status: OrderStatus): 'terminal' | 'ready' | null {
  if (isOrderTerminalStatus(status)) {
    return 'terminal';
  }
  if (status === 'Ready') {
    return 'ready';
  }
  return null;
}

export function canCustomerCancelOrder(status: OrderStatus): boolean {
  return getCustomerCancelLockReason(status) === null;
}

export function canAdminChangeOrderStatus(
  currentStatus: OrderStatus,
  nextStatus?: OrderStatus
): boolean {
  if (isOrderTerminalStatus(currentStatus)) {
    return false;
  }
  if (nextStatus !== undefined && nextStatus === currentStatus) {
    return false;
  }
  return true;
}

export function findNewlyArrivedOrders<T extends { id: number }>(
  knownOrderIds: ReadonlySet<number>,
  incomingOrders: readonly T[]
): T[] {
  return incomingOrders.filter((order) => !knownOrderIds.has(order.id));
}


