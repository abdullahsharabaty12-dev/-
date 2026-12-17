import type {
  AppNotification,
  CartItem,
  Category,
  Coupon,
  CustomerSummary,
  DiscountType,
  FavoriteItem,
  FulfillmentMethod,
  Order,
  OrderStatus,
  Product,
  ProductOptionGroup,
  ProductPromotion,
  ProductReview,
  ProductSortOption,
  ProductSpecification,
  ProductSuggestion,
  RecentlyViewedItem,
  SearchHistoryEntry,
  StoreSettings,
  User,
} from './types.ts';

export class ApiError extends Error {
  status: number;
  errorCode?: string;
  missingGroup?: string;
  availableStock?: number;
  minOrderAmount?: number;

  constructor(
    message: string,
    status: number,
    errorCode?: string,
    missingGroup?: string,
    availableStock?: number,
    minOrderAmount?: number
  ) {
    super(message);
    this.status = status;
    this.errorCode = errorCode;
    this.missingGroup = missingGroup;
    this.availableStock = availableStock;
    this.minOrderAmount = minOrderAmount;
  }
}

export const API_BASE_URL = String(import.meta.env.VITE_API_BASE_URL ?? '')
  .trim()
  .replace(/\/+$/, '');

export function resolveAssetUrl(rawUrl?: string | null): string {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return '';
  if (API_BASE_URL && trimmed.startsWith('/uploads/')) {
    return `${API_BASE_URL}${trimmed}`;
  }
  return trimmed;
}

const SESSION_TOKEN_KEY = 'qafilah_session_token';
let memorySessionToken: string | null = null;

function getSessionToken(): string | null {
  if (memorySessionToken) return memorySessionToken;
  try {
    const stored = localStorage.getItem(SESSION_TOKEN_KEY);
    if (stored) {
      memorySessionToken = stored;
      return stored;
    }
  } catch {
    // Ignore storage access errors in restricted iframes
  }
  return null;
}

function setSessionToken(token: string | null): void {
  memorySessionToken = token;
  try {
    if (token) {
      localStorage.setItem(SESSION_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(SESSION_TOKEN_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted iframes
  }
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const token = getSessionToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string> | undefined) ?? {}),
  };
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  const targetUrl = API_BASE_URL && url.startsWith('/') ? `${API_BASE_URL}${url}` : url;

  const res = await fetch(targetUrl, {
    credentials: 'include',
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      data?.error || data?.errorCode || 'Request failed',
      res.status,
      data?.errorCode,
      data?.missingGroup,
      data?.availableStock,
      data?.minOrderAmount
    );
  }
  return data as T;
}

export interface AdminProductPayload {
  name: string;
  description: string;
  price: number;
  categoryId: number | null;
  isAvailable: boolean;
  stockQuantity: number;
  lowStockThreshold: number;
  variantStock: Record<string, number>;
  images: string[];
  options: ProductOptionGroup[];
  specifications: ProductSpecification[];
  promotion: ProductPromotion;
}

export interface AdminCouponPayload {
  code: string;
  discountType: DiscountType;
  discountValue: number;
  startDate: string | null;
  endDate: string | null;
  maxUses: number | null;
  minOrderAmount: number;
  isActive: boolean;
}

export const api = {
  getStore: () => request<{ store: StoreSettings }>('/api/store'),

  checkEmail: (email: string, password: string) =>
    request<{ available: boolean }>('/api/auth/check-email', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: async (payload: {
    email: string;
    password: string;
    displayName: string;
    location: string;
  }) => {
    const res = await request<{ user: User; token?: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.token) setSessionToken(res.token);
    return res;
  },

  login: async (email: string, password: string) => {
    const res = await request<{ user: User; token?: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (res.token) setSessionToken(res.token);
    return res;
  },

  logout: async () => {
    try {
      return await request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    } finally {
      setSessionToken(null);
    }
  },

  me: async () => {
    const res = await request<{ user: User | null; token?: string }>('/api/auth/me');
    if (res.user && res.token) {
      setSessionToken(res.token);
    } else if (!res.user) {
      setSessionToken(null);
    }
    return res;
  },

  updatePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>('/api/auth/password', {
      method: 'PUT',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  deleteAccount: async (password: string) => {
    const res = await request<{ ok: boolean }>('/api/auth/account', {
      method: 'DELETE',
      body: JSON.stringify({ password }),
    });
    setSessionToken(null);
    return res;
  },

  getCategories: () => request<{ categories: Category[] }>('/api/categories'),

  getProducts: (params?: {
    search?: string;
    minPrice?: string;
    maxPrice?: string;
    categoryId?: number | null;
    date?: string;
    tzOffset?: number;
    sort?: ProductSortOption;
  }) => {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.minPrice) query.set('minPrice', params.minPrice);
    if (params?.maxPrice) query.set('maxPrice', params.maxPrice);
    if (params?.categoryId !== undefined && params?.categoryId !== null) {
      query.set('categoryId', String(params.categoryId));
    }
    if (params?.date) {
      query.set('date', params.date);
      if (params.tzOffset !== undefined && Number.isFinite(params.tzOffset)) {
        query.set('tzOffset', String(params.tzOffset));
      }
    }
    if (params?.sort) query.set('sort', params.sort);
    const qs = query.toString();
    return request<{ products: Product[] }>(`/api/products${qs ? `?${qs}` : ''}`);
  },

  getProduct: (id: number) => request<{ product: Product }>(`/api/products/${id}`),

  // Feature 1: Recently Viewed
  getRecentlyViewed: () => request<{ items: RecentlyViewedItem[] }>('/api/recently-viewed'),
  clearRecentlyViewed: () => request<{ ok: boolean }>('/api/recently-viewed', { method: 'DELETE' }),

  // Feature 2: Favorites
  getFavorites: () => request<{ items: FavoriteItem[] }>('/api/favorites'),
  addFavorite: (productId: number) =>
    request<{ ok: boolean }>(`/api/favorites/${productId}`, { method: 'POST' }),
  removeFavorite: (productId: number) =>
    request<{ ok: boolean }>(`/api/favorites/${productId}`, { method: 'DELETE' }),

  // Feature 5: Search History
  getSearchHistory: () => request<{ entries: SearchHistoryEntry[] }>('/api/search-history'),
  saveSearchHistory: (term: string) =>
    request<{ entries: SearchHistoryEntry[] }>('/api/search-history', {
      method: 'POST',
      body: JSON.stringify({ term }),
    }),
  deleteSearchHistoryItem: (id: number) =>
    request<{ ok: boolean }>(`/api/search-history/${id}`, { method: 'DELETE' }),
  clearSearchHistory: () => request<{ ok: boolean }>('/api/search-history', { method: 'DELETE' }),

  // Feature 6: Product Comparison
  getComparison: () => request<{ products: Product[] }>('/api/comparison'),
  addToComparison: (productId: number) =>
    request<{ ok: boolean }>(`/api/comparison/${productId}`, { method: 'POST' }),
  removeFromComparison: (productId: number) =>
    request<{ ok: boolean }>(`/api/comparison/${productId}`, { method: 'DELETE' }),
  clearComparison: () => request<{ ok: boolean }>('/api/comparison', { method: 'DELETE' }),

  // Feature 10: Notifications
  getNotifications: () =>
    request<{ notifications: AppNotification[]; unreadCount: number }>('/api/notifications'),
  markNotificationRead: (id: number) =>
    request<{ ok: boolean }>(`/api/notifications/${id}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: () =>
    request<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST' }),
  clearNotifications: () => request<{ ok: boolean }>('/api/notifications', { method: 'DELETE' }),

  // Feature 11: Availability Alerts
  getMyAvailabilityAlerts: () =>
    request<{ productIds: number[] }>('/api/availability-alerts/mine'),
  requestAvailabilityAlert: (productId: number) =>
    request<{ ok: boolean }>(`/api/products/${productId}/availability-alert`, {
      method: 'POST',
    }),

  // Feature 13: Product Reviews
  getProductReviews: (productId: number) =>
    request<{
      reviews: ProductReview[];
      canReview: boolean;
      myReview: ProductReview | null;
    }>(`/api/products/${productId}/reviews`),
  submitProductReview: (productId: number, rating: number, comment: string) =>
    request<{ ok: boolean }>(`/api/products/${productId}/reviews`, {
      method: 'POST',
      body: JSON.stringify({ rating, comment }),
    }),

  // Cart & Checkout & Coupons
  getCart: () => request<{ items: CartItem[] }>('/api/cart'),

  addToCart: (productId: number, quantity: number, selectedOptions: Record<string, string>) =>
    request<{ items: CartItem[] }>('/api/cart', {
      method: 'POST',
      body: JSON.stringify({ productId, quantity, selectedOptions }),
    }),

  updateCartItem: (itemId: number, quantity: number) =>
    request<{ items: CartItem[] }>(`/api/cart/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),

  removeCartItem: (itemId: number) =>
    request<{ items: CartItem[] }>(`/api/cart/${itemId}`, {
      method: 'DELETE',
    }),

  validateCoupon: async (code: string) => {
    const res = await request<{
      valid: boolean;
      errorCode?: string;
      minOrderAmount?: number;
      coupon?: Coupon;
      subtotalAmount?: number;
      discountAmount?: number;
      finalTotal?: number;
    }>('/api/coupons/validate', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
    if (!res.valid || !res.coupon) {
      throw new ApiError(
        res.errorCode || 'COUPON_INVALID',
        400,
        res.errorCode,
        undefined,
        undefined,
        res.minOrderAmount
      );
    }
    return {
      valid: true,
      coupon: res.coupon,
      subtotalAmount: res.subtotalAmount ?? 0,
      discountAmount: res.discountAmount ?? 0,
      finalTotal: res.finalTotal ?? 0,
    };
  },

  placeOrder: (payload: {
    customerName: string;
    customerPhone: string;
    fulfillmentMethod: FulfillmentMethod;
    deliveryAddress: string;
    orderNotes: string;
    couponCode?: string;
  }) =>
    request<{ order: Order }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMyOrders: () => request<{ orders: Order[] }>('/api/orders/mine'),

  cancelOrder: (orderId: number) =>
    request<{ order: Order }>(`/api/orders/${orderId}/cancel`, {
      method: 'POST',
    }),

  reorderOrder: (orderId: number) =>
    request<{
      items: CartItem[];
      addedCount: number;
      warnings: { productName: string; reason: 'UNAVAILABLE' | 'OPTION_MISSING' | 'STOCK_ADJUSTED' }[];
    }>(`/api/orders/${orderId}/reorder`, {
      method: 'POST',
    }),

  submitSuggestion: (payload: {
    productName: string;
    description: string;
    referenceImage: string;
    additionalInfo: string;
  }) =>
    request<{ suggestion: ProductSuggestion }>('/api/suggestions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Admin APIs
  adminUploadImage: (imageDataUrl: string) =>
    request<{ url: string }>('/api/admin/upload', {
      method: 'POST',
      body: JSON.stringify({ image: imageDataUrl }),
    }),

  adminUpdateStore: (payload: StoreSettings) =>
    request<{ store: StoreSettings }>('/api/admin/store', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminCreateCategory: (payload: { name: string; imageUrl: string }) =>
    request<{ category: Category }>('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminUpdateCategory: (id: number, payload: { name: string; imageUrl: string }) =>
    request<{ category: Category }>(`/api/admin/categories/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminDeleteCategory: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/categories/${id}`, {
      method: 'DELETE',
    }),

  adminCreateProduct: (payload: AdminProductPayload) =>
    request<{ product: Product }>('/api/admin/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminUpdateProduct: (id: number, payload: AdminProductPayload) =>
    request<{ product: Product }>(`/api/admin/products/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminDeleteProduct: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/products/${id}`, {
      method: 'DELETE',
    }),

  adminToggleReviewVisibility: (reviewId: number, isHidden: boolean) =>
    request<{ ok: boolean }>(`/api/admin/reviews/${reviewId}/visibility`, {
      method: 'PATCH',
      body: JSON.stringify({ isHidden }),
    }),

  adminGetOrders: () => request<{ orders: Order[] }>('/api/admin/orders'),

  adminGetOrdersSync: () =>
    request<{
      fingerprint: string;
      maxOrderId: number;
      orderCount: number;
      maxHistoryId: number;
    }>('/api/admin/orders/sync'),

  adminSubscribeOrderStream: (
    onEvent: (event: {
      type: 'order_created' | 'order_updated' | 'orders_changed' | 'ready';
      orderId?: number;
      orderNumber?: string;
      customerName?: string;
      totalAmount?: number;
      fingerprint?: string;
    }) => void,
    signal: AbortSignal
  ): Promise<void> => {
    const token = getSessionToken();
    const headers: Record<string, string> = {
      Accept: 'text/event-stream',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const targetUrl = API_BASE_URL
      ? `${API_BASE_URL}/api/admin/orders/stream`
      : '/api/admin/orders/stream';

    return (async () => {
      const res = await fetch(targetUrl, {
        credentials: 'include',
        headers,
        signal,
      });
      if (!res.ok || !res.body) {
        throw new Error(`Stream error: ${res.status}`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';

        for (const block of blocks) {
          const lines = block.split('\n');
          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (dataLines.length === 0) continue;
          try {
            const parsed = JSON.parse(dataLines.join('\n'));
            if (eventName === 'ready') {
              onEvent({ type: 'ready', fingerprint: parsed.fingerprint });
            } else if (eventName === 'order_event' && parsed?.type) {
              onEvent(parsed);
            }
          } catch {
            // Ignore malformed SSE payload
          }
        }
      }
    })();
  },

  adminUpdateOrderStatus: (id: number, status: OrderStatus) =>
    request<{ order: Order }>(`/api/admin/orders/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  adminGetCoupons: () => request<{ coupons: Coupon[] }>('/api/admin/coupons'),

  adminCreateCoupon: (payload: AdminCouponPayload) =>
    request<{ coupon: Coupon }>('/api/admin/coupons', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminUpdateCoupon: (id: number, payload: AdminCouponPayload) =>
    request<{ coupon: Coupon }>(`/api/admin/coupons/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminDeleteCoupon: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/coupons/${id}`, {
      method: 'DELETE',
    }),

  adminGetCustomers: () => request<{ customers: CustomerSummary[] }>('/api/admin/customers'),

  adminGetCustomerDetail: (id: number) =>
    request<{ customer: User; orders: Order[] }>(`/api/admin/customers/${id}`),

  adminGetSuggestions: () => request<{ suggestions: ProductSuggestion[] }>('/api/admin/suggestions'),

  adminDownloadDatabase: async (format?: 'db' | 'sql'): Promise<{ blob: Blob; filename: string }> => {
    const token = getSessionToken();
    const headers: Record<string, string> = {};
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const path = `/api/admin/database/download${format === 'sql' ? '?format=sql' : ''}`;
    const targetUrl = API_BASE_URL ? `${API_BASE_URL}${path}` : path;
    const res = await fetch(targetUrl, {
      credentials: 'include',
      headers,
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new ApiError(errData?.error || 'Download failed', res.status, errData?.errorCode);
    }
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = /filename="([^"]+)"/.exec(disposition);
    const filename = match?.[1] || (format === 'sql' ? 'qafilah-store-backup.sql' : 'store.db');
    const blob = await res.blob();
    return { blob, filename };
  },

  adminResetDatabase: (password: string) =>
    request<{ ok: boolean }>('/api/admin/database/reset', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
};

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = String(reader.result ?? '');
      // Keep payloads compact for serverless upload limits while preserving crisp image quality
      if (file.size <= 700 * 1024 || file.type === 'image/gif') {
        resolve(rawDataUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 1280;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const scale = Math.min(maxDim / width, maxDim / height);
            width = Math.round(width * scale);
            height = Math.round(height * scale);
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/webp', 0.84);
          resolve(compressed.startsWith('data:image/') ? compressed : rawDataUrl);
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.onerror = () => resolve(rawDataUrl);
      img.src = rawDataUrl;
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}
