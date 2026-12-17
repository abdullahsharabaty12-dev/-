export type Language = 'en' | 'ar';

export type UserRole = 'customer' | 'administrator';

export type OrderStatus =
  | 'New'
  | 'Confirmed'
  | 'Preparing'
  | 'Ready'
  | 'Completed'
  | 'Cancelled';

export type FulfillmentMethod = 'delivery' | 'pickup';

export type ProductSortOption = 'newest' | 'oldest' | 'price_asc' | 'price_desc';

export type DiscountType = 'percentage' | 'fixed';

export interface User {
  id: number;
  email: string;
  role: UserRole;
  displayName: string;
  location: string;
  createdAt: string;
}

export interface StoreSettings {
  nameEn: string;
  nameAr: string;
  descriptionEn: string;
  descriptionAr: string;
  phone: string;
  pickupAddressEn: string;
  pickupAddressAr: string;
  logoUrl: string;
  currency: string;
}

export interface Category {
  id: number;
  name: string;
  imageUrl: string;
  createdAt: string;
}

export interface ProductOptionGroup {
  name: string;
  values: string[];
}

export interface ProductSpecification {
  nameEn: string;
  nameAr: string;
  valueEn: string;
  valueAr: string;
}

export interface ProductPromotion {
  discountType: DiscountType | null;
  discountValue: number | null;
  startDate: string | null;
  endDate: string | null;
  enabled: boolean;
}

export interface Product {
  id: number;
  name: string;
  description: string;
  price: number;
  effectivePrice: number;
  hasActiveDiscount: boolean;
  discountPercentage: number;
  categoryId: number | null;
  categoryName?: string | null;
  isAvailable: boolean;
  stockQuantity: number;
  variantStock: Record<string, number>;
  lowStockThreshold: number;
  condition: 'New';
  images: string[];
  options: ProductOptionGroup[];
  specifications: ProductSpecification[];
  promotion: ProductPromotion;
  averageRating: number;
  reviewCount: number;
  waitingAlertsCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface RecentlyViewedItem {
  product: Product;
  viewedAt: string;
}

export interface FavoriteItem {
  product: Product;
  addedAt: string;
}

export interface SearchHistoryEntry {
  id: number;
  term: string;
  searchedAt: string;
}

export interface CartItem {
  id: number;
  productId: number;
  productName: string;
  productImage: string;
  price: number;
  originalPrice: number;
  hasActiveDiscount: boolean;
  discountPercentage: number;
  isAvailable: boolean;
  availableStock: number;
  productStockQuantity?: number;
  selectedOptions: Record<string, string>;
  quantity: number;
}

export interface OrderItem {
  id: number;
  productId: number | null;
  productName: string;
  productImage: string;
  selectedOptions: Record<string, string>;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderStatusHistoryEntry {
  id: number;
  status: OrderStatus;
  changedAt: string;
}

export interface Order {
  id: number;
  orderNumber: string;
  userId: number;
  customerName: string;
  customerPhone: string;
  customerLocation: string;
  fulfillmentMethod: FulfillmentMethod;
  deliveryAddress: string;
  orderNotes: string;
  paymentMethod: 'COD';
  subtotalAmount: number;
  discountAmount: number;
  couponCode: string;
  totalAmount: number;
  status: OrderStatus;
  inventoryDeducted: boolean;
  createdAt: string;
  items: OrderItem[];
  statusHistory: OrderStatusHistoryEntry[];
}

export interface ProductSuggestion {
  id: number;
  userId: number;
  customerName: string;
  productName: string;
  description: string;
  referenceImageUrl: string;
  additionalInfo: string;
  createdAt: string;
}

export interface AppNotification {
  id: number;
  userId: number;
  titleEn: string;
  titleAr: string;
  messageEn: string;
  messageAr: string;
  type: string;
  referenceId: number | null;
  isRead: boolean;
  createdAt: string;
}

export interface ProductReview {
  id: number;
  productId: number;
  userId: number;
  customerName: string;
  rating: number;
  comment: string;
  isHidden: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Coupon {
  id: number;
  code: string;
  discountType: DiscountType;
  discountValue: number;
  startDate: string | null;
  endDate: string | null;
  maxUses: number | null;
  usedCount: number;
  minOrderAmount: number;
  isActive: boolean;
  createdAt: string;
}

export interface CustomerSummary {
  id: number;
  email: string;
  displayName: string;
  location: string;
  createdAt: string;
  orderCount: number;
  totalSpent: number;
}
