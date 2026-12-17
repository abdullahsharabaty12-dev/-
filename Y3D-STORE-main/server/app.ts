import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { InValue } from '@libsql/client';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  attachUser,
  clearSessionCookie,
  mapUserRow,
  requireAdmin,
  requireAuth,
  requireCustomer,
  setSessionCookie,
  signSessionToken,
  type AuthenticatedRequest,
} from './auth.ts';
import {
  type DbExecutor,
  UPLOADS_DIR,
  checkpointLocalDatabase,
  dbAll,
  dbClient,
  dbGet,
  dbRun,
  dbTransaction,
  ensureDbReady,
  exportDatabaseSqlDump,
  isRemoteDatabase,
  resetDatabaseKeepAdmin,
} from './db.ts';
import {
  buildVariantStockKey,
  computeEffectiveProductPrice,
  filterProducts,
  getAvailableStockForProduct,
  getCustomerCancelLockReason,
  hasCartStockConflict,
  isOrderTerminalStatus,
  isSafeImageUrl,
  normalizeOptionsRecord,
  serializeOptionsKey,
  sortProducts,
  validateAndComputeCoupon,
  validateCheckoutInput,
  validateEmail,
  validatePassword,
  validateProductOptionsSelection,
} from '../src/lib/commerce.ts';
import type {
  AppNotification,
  CartItem,
  Category,
  Coupon,
  CustomerSummary,
  DiscountType,
  Order,
  OrderItem,
  OrderStatus,
  OrderStatusHistoryEntry,
  Product,
  ProductOptionGroup,
  ProductReview,
  ProductSortOption,
  ProductSpecification,
  ProductSuggestion,
  StoreSettings,
} from '../src/lib/types.ts';

class RouteReplyError extends Error {
  constructor(
    public status: number,
    public body: Record<string, unknown>
  ) {
    super(String(body.error ?? body.errorCode ?? 'RouteError'));
  }
}

interface AdminOrderEvent {
  type: 'order_created' | 'order_updated' | 'orders_changed';
  orderId?: number;
  orderNumber?: string;
  customerName?: string;
  totalAmount?: number;
  fingerprint?: string;
  timestamp: number;
}

const adminOrderListeners = new Set<(event: AdminOrderEvent) => void>();

function emitAdminOrderEvent(event: AdminOrderEvent): void {
  for (const listener of adminOrderListeners) {
    try {
      listener(event);
    } catch {
      // Ignore individual subscriber errors
    }
  }
}

async function getOrdersSyncFingerprint(): Promise<{
  fingerprint: string;
  maxOrderId: number;
  orderCount: number;
  maxHistoryId: number;
}> {
  const row = await dbGet(
    `SELECT
       COALESCE(MAX(id), 0) AS max_order_id,
       COUNT(*) AS order_count,
       COALESCE((SELECT MAX(id) FROM order_status_history), 0) AS max_history_id
     FROM orders`
  );
  const maxOrderId = Number(row?.max_order_id ?? 0);
  const orderCount = Number(row?.order_count ?? 0);
  const maxHistoryId = Number(row?.max_history_id ?? 0);
  return {
    fingerprint: `${maxOrderId}:${orderCount}:${maxHistoryId}`,
    maxOrderId,
    orderCount,
    maxHistoryId,
  };
}

function asyncHandler(
  fn: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void> | void
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req as AuthenticatedRequest, res, next)).catch(next);
  };
}

function parsePositiveInt(raw: unknown): number | null {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
  'image/heic': '.heic',
  'image/heif': '.heif',
};

async function saveBase64Image(dataUrl: string): Promise<string> {
  const trimmed = dataUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/src/assets/')) {
    if (!isSafeImageUrl(trimmed)) {
      throw new Error('INVALID_IMAGE_URL');
    }
    return trimmed;
  }
  const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/.exec(trimmed);
  if (!match) {
    throw new Error('INVALID_IMAGE_FORMAT');
  }
  const mime = match[1].toLowerCase();
  const ext = ALLOWED_IMAGE_MIME[mime];
  if (!ext) {
    throw new Error('UNSUPPORTED_IMAGE_TYPE');
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 15 * 1024 * 1024) {
    throw new Error('IMAGE_TOO_LARGE');
  }
  const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  const cleanBase64 = buffer.toString('base64');

  await dbRun(
    'INSERT INTO uploaded_images (filename, mime_type, data_base64) VALUES (?, ?, ?)',
    [filename, mime, cleanBase64]
  );

  if (!isRemoteDatabase && !process.env.VERCEL) {
    try {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      fs.writeFileSync(path.join(UPLOADS_DIR, filename), buffer);
    } catch {
      // ignore if read-only disk
    }
  }

  return `/uploads/${filename}`;
}

async function sanitizeImageInput(raw: string): Promise<string> {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:')) {
    return saveBase64Image(trimmed);
  }
  if (!isSafeImageUrl(trimmed)) {
    throw new Error('INVALID_IMAGE_URL');
  }
  return trimmed;
}

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function createNotification(params: {
  userId: number;
  titleEn: string;
  titleAr: string;
  messageEn: string;
  messageAr: string;
  type: string;
  referenceId?: number | null;
}): Promise<void> {
  await dbRun(
    `INSERT INTO notifications (user_id, title_en, title_ar, message_en, message_ar, type, reference_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      params.userId,
      params.titleEn,
      params.titleAr,
      params.messageEn,
      params.messageAr,
      params.type,
      params.referenceId ?? null,
    ]
  );
}

async function getAdminUserIds(): Promise<number[]> {
  const rows = await dbAll("SELECT id FROM users WHERE role = 'administrator'");
  return rows.map((r) => Number(r.id));
}

async function notifyAdmins(
  params: Omit<Parameters<typeof createNotification>[0], 'userId'>
): Promise<void> {
  const adminIds = await getAdminUserIds();
  for (const adminId of adminIds) {
    await createNotification({ ...params, userId: adminId });
  }
}

async function processProductAvailabilityAlerts(
  productId: number,
  productName: string
): Promise<void> {
  const waitingRows = await dbAll(
    "SELECT id, user_id FROM availability_alerts WHERE product_id = ? AND status = 'waiting'",
    [productId]
  );

  if (waitingRows.length === 0) return;

  for (const row of waitingRows) {
    await createNotification({
      userId: Number(row.user_id),
      titleEn: 'Product Back in Stock',
      titleAr: 'المنتج متوفر الآن',
      messageEn: `"${productName}" is now available for purchase.`,
      messageAr: `المنتج "${productName}" أصبح متوفراً للشراء الآن.`,
      type: 'availability',
      referenceId: productId,
    });
    await dbRun(
      "UPDATE availability_alerts SET status = 'notified', notified_at = datetime('now') WHERE id = ?",
      [Number(row.id)]
    );
  }
}

function mapStoreRow(row: Record<string, unknown>): StoreSettings {
  return {
    nameEn: String(row.name_en),
    nameAr: String(row.name_ar),
    descriptionEn: String(row.description_en),
    descriptionAr: String(row.description_ar),
    phone: String(row.phone ?? ''),
    pickupAddressEn: String(row.pickup_address_en ?? ''),
    pickupAddressAr: String(row.pickup_address_ar ?? ''),
    logoUrl: String(row.logo_url ?? ''),
    currency: String(row.currency ?? 'JOD'),
  };
}

function mapCategoryRow(row: Record<string, unknown>): Category {
  return {
    id: Number(row.id),
    name: String(row.name),
    imageUrl: String(row.image_url ?? ''),
    createdAt: String(row.created_at),
  };
}

async function getReviewStatsMap(): Promise<Map<number, { avg: number; count: number }>> {
  const rows = await dbAll(
    `SELECT product_id, AVG(rating) AS avg_rating, COUNT(*) AS cnt
     FROM reviews
     WHERE is_hidden = 0
     GROUP BY product_id`
  );

  const map = new Map<number, { avg: number; count: number }>();
  for (const row of rows) {
    map.set(Number(row.product_id), {
      avg: Number(Number(row.avg_rating ?? 0).toFixed(1)),
      count: Number(row.cnt ?? 0),
    });
  }
  return map;
}

async function getWaitingAlertCountMap(): Promise<Map<number, number>> {
  const rows = await dbAll(
    `SELECT product_id, COUNT(*) AS cnt
     FROM availability_alerts
     WHERE status = 'waiting'
     GROUP BY product_id`
  );

  const map = new Map<number, number>();
  for (const row of rows) {
    map.set(Number(row.product_id), Number(row.cnt ?? 0));
  }
  return map;
}

function mapProductRow(
  row: Record<string, unknown>,
  reviewStats?: Map<number, { avg: number; count: number }>,
  waitingCounts?: Map<number, number>
): Product {
  const id = Number(row.id);
  const price = Number(row.price);
  const promotion = {
    discountType: (row.discount_type as DiscountType | null) ?? null,
    discountValue:
      row.discount_value !== null && row.discount_value !== undefined
        ? Number(row.discount_value)
        : null,
    startDate: row.discount_start ? String(row.discount_start) : null,
    endDate: row.discount_end ? String(row.discount_end) : null,
    enabled: Number(row.discount_enabled ?? 0) === 1,
  };

  const pricing = computeEffectiveProductPrice(price, promotion);
  const stats = reviewStats?.get(id);
  const stockQuantity = Number(row.stock_quantity ?? 10);
  const isAvailable = Number(row.is_available) === 1 && stockQuantity > 0;

  return {
    id,
    name: String(row.name),
    description: String(row.description ?? ''),
    price,
    effectivePrice: pricing.finalPrice,
    hasActiveDiscount: pricing.hasActiveDiscount,
    discountPercentage: pricing.discountPercentage,
    categoryId:
      row.category_id !== null && row.category_id !== undefined ? Number(row.category_id) : null,
    categoryName: row.category_name ? String(row.category_name) : null,
    isAvailable,
    stockQuantity,
    variantStock: parseJsonSafe<Record<string, number>>(row.variant_stock_json, {}),
    lowStockThreshold: Number(row.low_stock_threshold ?? 3),
    condition: 'New',
    images: parseJsonSafe<string[]>(row.images_json, []),
    options: parseJsonSafe<ProductOptionGroup[]>(row.options_json, []),
    specifications: parseJsonSafe<ProductSpecification[]>(row.specifications_json, []),
    promotion,
    averageRating: stats?.avg ?? 0,
    reviewCount: stats?.count ?? 0,
    waitingAlertsCount: waitingCounts ? (waitingCounts.get(id) ?? 0) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

async function loadAllProducts(includeWaitingCounts = false): Promise<Product[]> {
  const [reviewStats, waitingCounts, rows] = await Promise.all([
    getReviewStatsMap(),
    includeWaitingCounts ? getWaitingAlertCountMap() : Promise.resolve(undefined),
    dbAll(
      `SELECT p.*, c.name AS category_name
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       ORDER BY p.id DESC`
    ),
  ]);

  return rows.map((row) => mapProductRow(row, reviewStats, waitingCounts));
}

async function getOrdersWithItems(whereClause = '', params: InValue[] = []): Promise<Order[]> {
  const rows = await dbAll(
    `SELECT * FROM orders ${whereClause} ORDER BY datetime(created_at) DESC, id DESC`,
    params
  );

  if (rows.length === 0) return [];

  const orderIds = rows.map((r) => Number(r.id));
  const placeholders = orderIds.map(() => '?').join(', ');

  const [allItemRows, allHistoryRows] = await Promise.all([
    dbAll(`SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id ASC`, orderIds),
    dbAll(
      `SELECT * FROM order_status_history WHERE order_id IN (${placeholders}) ORDER BY datetime(changed_at) ASC, id ASC`,
      orderIds
    ),
  ]);

  const itemsByOrder = new Map<number, OrderItem[]>();
  for (const ir of allItemRows) {
    const oid = Number(ir.order_id);
    const list = itemsByOrder.get(oid) ?? [];
    list.push({
      id: Number(ir.id),
      productId: ir.product_id !== null && ir.product_id !== undefined ? Number(ir.product_id) : null,
      productName: String(ir.product_name),
      productImage: String(ir.product_image ?? ''),
      selectedOptions: parseJsonSafe<Record<string, string>>(ir.selected_options_json, {}),
      unitPrice: Number(ir.unit_price),
      quantity: Number(ir.quantity),
      lineTotal: Number(ir.line_total),
    });
    itemsByOrder.set(oid, list);
  }

  const historyByOrder = new Map<number, OrderStatusHistoryEntry[]>();
  for (const hr of allHistoryRows) {
    const oid = Number(hr.order_id);
    const list = historyByOrder.get(oid) ?? [];
    list.push({
      id: Number(hr.id),
      status: hr.status as OrderStatus,
      changedAt: String(hr.changed_at),
    });
    historyByOrder.set(oid, list);
  }

  return rows.map((row) => {
    const orderId = Number(row.id);
    const totalAmount = Number(row.total_amount);
    const subtotalAmount =
      row.subtotal_amount !== null && row.subtotal_amount !== undefined && Number(row.subtotal_amount) > 0
        ? Number(row.subtotal_amount)
        : totalAmount;

    return {
      id: orderId,
      orderNumber: String(row.order_number),
      userId: Number(row.user_id),
      customerName: String(row.customer_name),
      customerPhone: String(row.customer_phone),
      customerLocation: String(row.customer_location ?? ''),
      fulfillmentMethod: row.fulfillment_method as 'delivery' | 'pickup',
      deliveryAddress: String(row.delivery_address ?? ''),
      orderNotes: String(row.order_notes ?? ''),
      paymentMethod: 'COD',
      subtotalAmount,
      discountAmount: Number(row.discount_amount ?? 0),
      couponCode: String(row.coupon_code ?? ''),
      totalAmount,
      status: row.status as OrderStatus,
      inventoryDeducted: Number(row.inventory_deducted ?? 0) === 1,
      createdAt: String(row.created_at),
      items: itemsByOrder.get(orderId) ?? [],
      statusHistory: historyByOrder.get(orderId) ?? [],
    };
  });
}

async function getCartForUser(
  userId: number,
  executor: DbExecutor = dbClient
): Promise<CartItem[]> {
  const rows = await dbAll(
    `SELECT c.id, c.product_id, c.selected_options_json, c.quantity,
            p.name AS product_name, p.price, p.is_available, p.images_json,
            p.stock_quantity, p.variant_stock_json,
            p.discount_type, p.discount_value, p.discount_start, p.discount_end, p.discount_enabled
     FROM cart_items c
     JOIN products p ON p.id = c.product_id
     WHERE c.user_id = ?
     ORDER BY c.id ASC`,
    [userId],
    executor
  );

  return rows.map((row) => {
    const images = parseJsonSafe<string[]>(row.images_json, []);
    const selectedOptions = parseJsonSafe<Record<string, string>>(row.selected_options_json, {});
    const variantStock = parseJsonSafe<Record<string, number>>(row.variant_stock_json, {});
    const stockQuantity = Number(row.stock_quantity ?? 10);
    const isAvailable = Number(row.is_available) === 1 && stockQuantity > 0;
    const availableStock = getAvailableStockForProduct(
      { isAvailable, stockQuantity, variantStock },
      selectedOptions
    );

    const pricing = computeEffectiveProductPrice(Number(row.price), {
      discountType: (row.discount_type as DiscountType | null) ?? null,
      discountValue:
        row.discount_value !== null && row.discount_value !== undefined
          ? Number(row.discount_value)
          : null,
      startDate: row.discount_start ? String(row.discount_start) : null,
      endDate: row.discount_end ? String(row.discount_end) : null,
      enabled: Number(row.discount_enabled ?? 0) === 1,
    });

    return {
      id: Number(row.id),
      productId: Number(row.product_id),
      productName: String(row.product_name),
      productImage: images[0] ?? '',
      price: pricing.finalPrice,
      originalPrice: pricing.originalPrice,
      hasActiveDiscount: pricing.hasActiveDiscount,
      discountPercentage: pricing.discountPercentage,
      isAvailable: isAvailable && availableStock > 0,
      availableStock,
      productStockQuantity: Math.max(0, Math.floor(stockQuantity)),
      selectedOptions,
      quantity: Number(row.quantity),
    };
  });
}

function mapCouponRow(row: Record<string, unknown>): Coupon {
  return {
    id: Number(row.id),
    code: String(row.code),
    discountType: row.discount_type as DiscountType,
    discountValue: Number(row.discount_value),
    startDate: row.start_date ? String(row.start_date) : null,
    endDate: row.end_date ? String(row.end_date) : null,
    maxUses: row.max_uses !== null && row.max_uses !== undefined ? Number(row.max_uses) : null,
    usedCount: Number(row.used_count ?? 0),
    minOrderAmount: Number(row.min_order_amount ?? 0),
    isActive: Number(row.is_active ?? 1) === 1,
    createdAt: String(row.created_at),
  };
}

function mapNotificationRow(row: Record<string, unknown>): AppNotification {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    titleEn: String(row.title_en),
    titleAr: String(row.title_ar),
    messageEn: String(row.message_en),
    messageAr: String(row.message_ar),
    type: String(row.type),
    referenceId:
      row.reference_id !== null && row.reference_id !== undefined ? Number(row.reference_id) : null,
    isRead: Number(row.is_read ?? 0) === 1,
    createdAt: String(row.created_at),
  };
}

function getOrderStatusNotificationText(
  status: OrderStatus,
  orderNumber: string
): { titleEn: string; titleAr: string; messageEn: string; messageAr: string } | null {
  switch (status) {
    case 'Confirmed':
      return {
        titleEn: 'Order Confirmed',
        titleAr: 'تم تأكيد طلبك',
        messageEn: `Your order ${orderNumber} has been confirmed by the store.`,
        messageAr: `تم تأكيد طلبك رقم ${orderNumber} من قبل المتجر.`,
      };
    case 'Preparing':
      return {
        titleEn: 'Order Preparing',
        titleAr: 'جاري تجهيز طلبك',
        messageEn: `Your order ${orderNumber} is currently being prepared.`,
        messageAr: `طلبك رقم ${orderNumber} قيد التجهيز الآن.`,
      };
    case 'Ready':
      return {
        titleEn: 'Order Ready',
        titleAr: 'طلبك جاهز',
        messageEn: `Your order ${orderNumber} is ready for delivery or pickup.`,
        messageAr: `طلبك رقم ${orderNumber} جاهز للتوصيل أو الاستلام.`,
      };
    case 'Completed':
      return {
        titleEn: 'Order Completed',
        titleAr: 'اكتمل طلبك',
        messageEn: `Your order ${orderNumber} has been completed. You can now leave product reviews.`,
        messageAr: `اكتمل طلبك رقم ${orderNumber}. يمكنك الآن تقييم المنتجات.`,
      };
    case 'Cancelled':
      return {
        titleEn: 'Order Cancelled',
        titleAr: 'تم إلغاء الطلب',
        messageEn: `Your order ${orderNumber} has been cancelled.`,
        messageAr: `تم إلغاء طلبك رقم ${orderNumber}.`,
      };
    default:
      return null;
  }
}

async function sanitizeProductPayload(body: Record<string, unknown>) {
  const name = String(body?.name ?? '').trim();
  const description = String(body?.description ?? '').trim();
  const price = Number(body?.price);
  const rawCategoryId = body?.categoryId;
  let categoryId: number | null = null;
  if (rawCategoryId !== null && rawCategoryId !== undefined && rawCategoryId !== '') {
    categoryId = parsePositiveInt(rawCategoryId);
    if (!categoryId) {
      return { error: 'Invalid category ID' };
    }
    const categoryRow = await dbGet('SELECT id FROM categories WHERE id = ?', [categoryId]);
    if (!categoryRow) {
      return { error: 'Selected category was not found' };
    }
  }

  const rawStock = Number(body?.stockQuantity ?? 10);
  const rawThreshold = Number(body?.lowStockThreshold ?? 3);
  const stockQuantity = Number.isFinite(rawStock) ? Math.max(0, Math.floor(rawStock)) : 10;
  const lowStockThreshold = Number.isFinite(rawThreshold) ? Math.max(0, Math.floor(rawThreshold)) : 3;
  const isAvailable = body?.isAvailable !== false && stockQuantity > 0 ? 1 : 0;
  const rawImages = Array.isArray(body?.images) ? (body.images as string[]) : [];
  const rawOptions = Array.isArray(body?.options)
    ? (body.options as ProductOptionGroup[])
    : [];
  const rawSpecs = Array.isArray(body?.specifications)
    ? (body.specifications as ProductSpecification[])
    : [];
  const rawVariantStock =
    body?.variantStock && typeof body.variantStock === 'object'
      ? (body.variantStock as Record<string, unknown>)
      : {};

  const promotionRaw = (body?.promotion ?? {}) as Record<string, unknown>;
  const discountEnabled = promotionRaw?.enabled ? 1 : 0;
  const discountType =
    promotionRaw?.discountType === 'percentage' || promotionRaw?.discountType === 'fixed'
      ? (promotionRaw.discountType as DiscountType)
      : null;
  const discountValue =
    promotionRaw?.discountValue !== null &&
    promotionRaw?.discountValue !== undefined &&
    promotionRaw?.discountValue !== ''
      ? Number(promotionRaw.discountValue)
      : null;
  const discountStart = promotionRaw?.startDate ? String(promotionRaw.startDate).trim() : null;
  const discountEnd = promotionRaw?.endDate ? String(promotionRaw.endDate).trim() : null;

  if (!name || !Number.isFinite(price) || price < 0) {
    return { error: 'Valid product name and non-negative price are required' };
  }

  if (discountEnabled === 1) {
    if (!discountType || discountValue === null || !Number.isFinite(discountValue) || discountValue <= 0) {
      return { error: 'Valid discount type and value are required when promotion is enabled' };
    }
    if (discountType === 'percentage' && discountValue >= 100) {
      return { error: 'Percentage discount must be between 1 and 99' };
    }
    if (discountType === 'fixed' && discountValue >= price) {
      return { error: 'Discounted price must be less than the original price' };
    }
    if (discountStart && discountEnd && discountStart > discountEnd) {
      return { error: 'Promotion end date must not be before start date' };
    }
  }

  const savedImages: string[] = [];
  for (const img of rawImages) {
    if (typeof img !== 'string' || !img.trim()) continue;
    try {
      savedImages.push(await sanitizeImageInput(img));
    } catch (err) {
      return { error: (err as Error).message || 'Invalid product image' };
    }
  }

  const cleanOptions: ProductOptionGroup[] = rawOptions
    .map((opt) => ({
      name: String(opt?.name ?? '').trim(),
      values: Array.isArray(opt?.values)
        ? opt.values.map((v) => String(v).trim()).filter(Boolean)
        : [],
    }))
    .filter((opt) => opt.name && opt.values.length > 0);

  const cleanSpecs: ProductSpecification[] = rawSpecs
    .map((spec) => ({
      nameEn: String(spec?.nameEn ?? '').trim(),
      nameAr: String(spec?.nameAr ?? '').trim(),
      valueEn: String(spec?.valueEn ?? '').trim(),
      valueAr: String(spec?.valueAr ?? '').trim(),
    }))
    .filter((spec) => (spec.nameEn || spec.nameAr) && (spec.valueEn || spec.valueAr));

  const cleanVariantStock: Record<string, number> = {};
  for (const [k, v] of Object.entries(rawVariantStock)) {
    const num = Math.floor(Number(v));
    if (k.trim() && Number.isFinite(num) && num >= 0) {
      cleanVariantStock[k.trim()] = num;
    }
  }

  return {
    data: {
      name,
      description,
      price: Number(price.toFixed(2)),
      categoryId,
      isAvailable,
      stockQuantity,
      lowStockThreshold,
      variantStockJson: JSON.stringify(cleanVariantStock),
      imagesJson: JSON.stringify(savedImages),
      optionsJson: JSON.stringify(cleanOptions),
      specificationsJson: JSON.stringify(cleanSpecs),
      discountType,
      discountValue,
      discountStart,
      discountEnd,
      discountEnabled,
    },
  };
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '25mb' }));
  app.use(cookieParser());

  const allowedOrigins = new Set<string>([
    'capacitor://localhost',
    'https://localhost',
    'http://localhost',
    ...String(process.env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ]);

  app.use((req, res, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  // Initialize DB schema safely on first request (never drops or resets existing tables)
  app.use(
    asyncHandler(async (_req, _res, next) => {
      await ensureDbReady();
      next();
    })
  );

  // Serve persisted uploaded images from DB (works across ephemeral serverless platforms)
  app.get(
    '/uploads/:filename',
    asyncHandler(async (req, res, next) => {
      const filename = String(req.params.filename ?? '').trim();
      if (!filename || !/^[a-zA-Z0-9._-]+$/.test(filename)) {
        res.status(400).json({ error: 'Invalid filename' });
        return;
      }
      const row = await dbGet(
        'SELECT mime_type, data_base64 FROM uploaded_images WHERE filename = ?',
        [filename]
      );
      if (row) {
        const buffer = Buffer.from(String(row.data_base64), 'base64');
        res.setHeader('Content-Type', String(row.mime_type));
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.send(buffer);
        return;
      }
      next();
    })
  );

  if (!process.env.VERCEL) {
    app.use('/uploads', express.static(UPLOADS_DIR));
  }

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.use(asyncHandler(attachUser));

  // Public Privacy Policy URL for Google Play Store listing
  app.get(
    '/privacy',
    asyncHandler(async (_req, res) => {
      const row = await dbGet('SELECT * FROM store_settings WHERE id = 1');
      const store = row ? mapStoreRow(row) : null;
      const nameEn = escapeHtml(store?.nameEn || 'Qafilah Store');
      const nameAr = escapeHtml(store?.nameAr || 'متجر قافلة');
      const phone = escapeHtml(store?.phone || '');
      const addrEn = escapeHtml(store?.pickupAddressEn || '');
      const addrAr = escapeHtml(store?.pickupAddressAr || '');

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>سياسة الخصوصية / Privacy Policy — ${nameAr}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #FAF9F6; color: #141413; margin: 0; padding: 24px 16px; line-height: 1.7; }
    main { max-width: 760px; margin: 0 auto; background: #fff; border: 1px solid #E8E4DC; border-radius: 16px; padding: 28px; }
    h1 { font-size: 1.4rem; margin-top: 0; }
    h2 { font-size: 1.05rem; margin-top: 22px; color: #8C6239; }
    hr { border: 0; border-top: 1px solid #E8E4DC; margin: 28px 0; }
    .ltr { direction: ltr; text-align: left; }
  </style>
</head>
<body>
  <main>
    <section>
      <h1>سياسة الخصوصية — ${nameAr}</h1>
      <p>يلتزم تطبيق <strong>${nameAr}</strong> بحماية خصوصية بيانات المستخدمين. توضح هذه الصفحة كيفية جمع البيانات واستخدامها وحمايتها.</p>
      <h2>١. البيانات التي نجمعها</h2>
      <p>عند إنشاء حساب أو إرسال طلب، نجمع فقط: البريد الإلكتروني، الاسم الظاهر، الموقع الاختياري، ورقم الهاتف وعنوان التوصيل اللازمين لتنفيذ الطلبات.</p>
      <h2>٢. كيفية استخدام البيانات</h2>
      <p>تُستخدم هذه البيانات لإدارة حسابك، حفظ السلة والمفضلة، تنفيذ الطلبات (الدفع عند الاستلام فقط)، وإرسال إشعارات حالة الطلب داخل التطبيق. لا نبيع بياناتك أو نشاركها مع جهات إعلانية.</p>
      <h2>٣. حذف الحساب والبيانات</h2>
      <p>يمكنك حذف حسابك وجميع بياناتك المرتبطة مباشرة من داخل التطبيق عبر: حسابي ← حذف الحساب، مع تأكيد كلمة المرور.</p>
      <h2>٤. التواصل</h2>
      <p>${phone ? `هاتف المتجر: <span dir="ltr">${phone}</span><br />` : ''}${addrAr ? `العنوان: ${addrAr}` : ''}</p>
    </section>
    <hr />
    <section class="ltr">
      <h1>Privacy Policy — ${nameEn}</h1>
      <p><strong>${nameEn}</strong> respects your privacy and protects your personal information.</p>
      <h2>1. Data We Collect</h2>
      <p>We collect only the information needed to operate your shopping account and fulfill orders: email address, display name, optional location, and checkout contact phone/delivery address.</p>
      <h2>2. How We Use Data</h2>
      <p>Your data is used exclusively to authenticate your session, save cart/wishlist items, process Cash-on-Delivery orders, and send in-app order updates. We never sell personal data to third parties.</p>
      <h2>3. Account & Data Deletion</h2>
      <p>Customers can permanently delete their account and personal data directly inside the app via Profile &rarr; Delete Account with password confirmation.</p>
      <h2>4. Contact</h2>
      <p>${phone ? `Store Phone: ${phone}<br />` : ''}${addrEn ? `Address: ${addrEn}` : ''}</p>
    </section>
  </main>
</body>
</html>`);
    })
  );

  // Health
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Public Store Settings
  app.get(
    '/api/store',
    asyncHandler(async (_req, res) => {
      const row = await dbGet('SELECT * FROM store_settings WHERE id = 1');
      if (!row) {
        res.status(404).json({ error: 'Store settings not found' });
        return;
      }
      res.json({ store: mapStoreRow(row) });
    })
  );

  // Auth: Step 1 email + password validation & duplicate check
  app.post(
    '/api/auth/check-email',
    asyncHandler(async (req, res) => {
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');

      if (!validateEmail(email)) {
        res.status(400).json({ errorCode: 'INVALID_EMAIL' });
        return;
      }
      const pwdCheck = validatePassword(password);
      if (!pwdCheck.valid) {
        res.status(400).json({
          errorCode: pwdCheck.reason === 'required' ? 'PASSWORD_REQUIRED' : 'PASSWORD_MIN_LENGTH',
        });
        return;
      }

      const existing = await dbGet('SELECT id FROM users WHERE email = ?', [email]);
      if (existing) {
        res.status(409).json({ errorCode: 'EMAIL_EXISTS' });
        return;
      }

      res.json({ available: true });
    })
  );

  // Auth: Step 2 Complete Customer Registration
  app.post(
    '/api/auth/register',
    asyncHandler(async (req, res) => {
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');
      const displayName = String(req.body?.displayName ?? '').trim();
      const location = String(req.body?.location ?? '').trim();

      if (!validateEmail(email)) {
        res.status(400).json({ errorCode: 'INVALID_EMAIL' });
        return;
      }
      const pwdCheck = validatePassword(password);
      if (!pwdCheck.valid) {
        res.status(400).json({
          errorCode: pwdCheck.reason === 'required' ? 'PASSWORD_REQUIRED' : 'PASSWORD_MIN_LENGTH',
        });
        return;
      }
      if (!displayName) {
        res.status(400).json({ errorCode: 'DISPLAY_NAME_REQUIRED' });
        return;
      }

      const existing = await dbGet('SELECT id FROM users WHERE email = ?', [email]);
      if (existing) {
        res.status(409).json({ errorCode: 'EMAIL_EXISTS' });
        return;
      }

      const passwordHash = bcrypt.hashSync(password, 10);
      const info = await dbRun(
        `INSERT INTO users (email, password_hash, role, display_name, location)
         VALUES (?, ?, 'customer', ?, ?)`,
        [email, passwordHash, displayName, location]
      );

      const createdRow = await dbGet(
        'SELECT id, email, role, display_name, location, created_at FROM users WHERE id = ?',
        [info.lastInsertRowid]
      );

      if (!createdRow) {
        res.status(500).json({ errorCode: 'SERVER_ERROR' });
        return;
      }

      const user = mapUserRow(createdRow);
      const token = await signSessionToken(user.id, user.role);
      setSessionCookie(res, token, req);
      res.status(201).json({ user, token });
    })
  );

  // Auth: Login (Customer & Administrator)
  app.post(
    '/api/auth/login',
    asyncHandler(async (req, res) => {
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');

      if (!validateEmail(email) || !password) {
        res.status(401).json({ errorCode: 'INVALID_CREDENTIALS' });
        return;
      }

      const row = await dbGet('SELECT * FROM users WHERE email = ?', [email]);
      if (!row) {
        res.status(401).json({ errorCode: 'INVALID_CREDENTIALS' });
        return;
      }

      const valid = bcrypt.compareSync(password, String(row.password_hash));
      if (!valid) {
        res.status(401).json({ errorCode: 'INVALID_CREDENTIALS' });
        return;
      }

      const user = mapUserRow(row);
      const token = await signSessionToken(user.id, user.role);
      setSessionCookie(res, token, req);
      res.json({ user, token });
    })
  );

  // Auth: Logout
  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  // Auth: Current session
  app.get(
    '/api/auth/me',
    asyncHandler(async (req, res) => {
      if (!req.user) {
        res.json({ user: null });
        return;
      }
      const token = await signSessionToken(req.user.id, req.user.role);
      res.json({ user: req.user, token });
    })
  );

  // Auth: Change own password
  app.put(
    '/api/auth/password',
    requireAuth,
    asyncHandler(async (req, res) => {
      const currentPassword = String(req.body?.currentPassword ?? '');
      const newPassword = String(req.body?.newPassword ?? '');

      const pwdCheck = validatePassword(newPassword);
      if (!pwdCheck.valid) {
        res.status(400).json({
          errorCode: pwdCheck.reason === 'required' ? 'PASSWORD_REQUIRED' : 'PASSWORD_MIN_LENGTH',
        });
        return;
      }

      const row = await dbGet('SELECT id, password_hash FROM users WHERE id = ?', [req.user!.id]);
      if (!row || !bcrypt.compareSync(currentPassword, String(row.password_hash))) {
        res.status(401).json({ errorCode: 'INVALID_CREDENTIALS' });
        return;
      }

      const nextHash = bcrypt.hashSync(newPassword, 10);
      await dbRun('UPDATE users SET password_hash = ? WHERE id = ?', [nextHash, req.user!.id]);
      res.json({ ok: true });
    })
  );

  // Auth: Customer permanent self-service account deletion (Google Play policy compliance)
  app.delete(
    '/api/auth/account',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const password = String(req.body?.password ?? '');
      if (!password) {
        res.status(400).json({ errorCode: 'PASSWORD_REQUIRED' });
        return;
      }

      const row = await dbGet('SELECT id, password_hash, role FROM users WHERE id = ?', [
        req.user!.id,
      ]);
      if (!row || row.role !== 'customer') {
        res.status(403).json({ errorCode: 'FORBIDDEN' });
        return;
      }

      if (!bcrypt.compareSync(password, String(row.password_hash))) {
        res.status(401).json({ errorCode: 'INVALID_CREDENTIALS' });
        return;
      }

      await dbTransaction(async (tx) => {
        await dbRun("DELETE FROM users WHERE id = ? AND role = 'customer'", [req.user!.id], tx);
      });

      clearSessionCookie(res, req);
      res.json({ ok: true });
    })
  );

  // Categories (authenticated users)
  app.get(
    '/api/categories',
    requireAuth,
    asyncHandler(async (_req, res) => {
      const rows = await dbAll('SELECT * FROM categories ORDER BY id DESC');
      res.json({ categories: rows.map(mapCategoryRow) });
    })
  );

  // Products (authenticated users) with search + price filtering + category + date + sorting
  app.get(
    '/api/products',
    requireAuth,
    asyncHandler(async (req, res) => {
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const minPriceRaw = typeof req.query.minPrice === 'string' ? req.query.minPrice.trim() : '';
      const maxPriceRaw = typeof req.query.maxPrice === 'string' ? req.query.maxPrice.trim() : '';
      const categoryIdRaw = typeof req.query.categoryId === 'string' ? req.query.categoryId.trim() : '';
      const dateRaw = typeof req.query.date === 'string' ? req.query.date.trim() : '';
      const tzOffsetRaw = typeof req.query.tzOffset === 'string' ? req.query.tzOffset.trim() : '';
      const sortRaw = typeof req.query.sort === 'string' ? req.query.sort.trim() : 'newest';
      const sortBy: ProductSortOption =
        sortRaw === 'oldest' || sortRaw === 'price_asc' || sortRaw === 'price_desc'
          ? sortRaw
          : 'newest';

      const minParsed = minPriceRaw !== '' ? Number(minPriceRaw) : null;
      const maxParsed = maxPriceRaw !== '' ? Number(maxPriceRaw) : null;
      const catParsed = categoryIdRaw !== '' ? parsePositiveInt(categoryIdRaw) : null;
      const addedDate = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : null;
      const tzParsed = tzOffsetRaw !== '' ? Number(tzOffsetRaw) : null;
      const tzOffsetMinutes =
        tzParsed !== null && Number.isFinite(tzParsed) && Math.abs(tzParsed) <= 840
          ? Math.trunc(tzParsed)
          : null;

      const allProducts = await loadAllProducts(req.user?.role === 'administrator');
      const filtered = filterProducts(allProducts, {
        search,
        minPrice: minParsed !== null && Number.isFinite(minParsed) ? minParsed : null,
        maxPrice: maxParsed !== null && Number.isFinite(maxParsed) ? maxParsed : null,
        categoryId: catParsed,
        addedDate,
        tzOffsetMinutes,
      });

      res.json({ products: sortProducts(filtered, sortBy) });
    })
  );

  // Product detail + automatic Recently Viewed tracking for customers
  app.get(
    '/api/products/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid product ID' });
        return;
      }
      const row = await dbGet(
        `SELECT p.*, c.name AS category_name
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         WHERE p.id = ?`,
        [id]
      );

      if (!row) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }

      if (req.user && req.user.role === 'customer') {
        await dbRun(
          `INSERT INTO recently_viewed (user_id, product_id, viewed_at)
           VALUES (?, ?, datetime('now'))
           ON CONFLICT(user_id, product_id) DO UPDATE SET viewed_at = datetime('now')`,
          [req.user.id, id]
        );
      }

      const [reviewStats, waitingCounts] = await Promise.all([
        getReviewStatsMap(),
        req.user?.role === 'administrator' ? getWaitingAlertCountMap() : Promise.resolve(undefined),
      ]);
      res.json({ product: mapProductRow(row, reviewStats, waitingCounts) });
    })
  );

  // Feature 1: Recently Viewed Products
  app.get(
    '/api/recently-viewed',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const [reviewStats, rows] = await Promise.all([
        getReviewStatsMap(),
        dbAll(
          `SELECT p.*, c.name AS category_name, rv.viewed_at
           FROM recently_viewed rv
           JOIN products p ON p.id = rv.product_id
           LEFT JOIN categories c ON c.id = p.category_id
           WHERE rv.user_id = ?
           ORDER BY datetime(rv.viewed_at) DESC, rv.id DESC`,
          [req.user!.id]
        ),
      ]);

      const items = rows.map((row) => ({
        product: mapProductRow(row, reviewStats),
        viewedAt: String(row.viewed_at),
      }));
      res.json({ items });
    })
  );

  app.delete(
    '/api/recently-viewed',
    requireCustomer,
    asyncHandler(async (req, res) => {
      await dbRun('DELETE FROM recently_viewed WHERE user_id = ?', [req.user!.id]);
      res.json({ ok: true });
    })
  );

  // Feature 2: Favorites / Wishlist
  app.get(
    '/api/favorites',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const [reviewStats, rows] = await Promise.all([
        getReviewStatsMap(),
        dbAll(
          `SELECT p.*, c.name AS category_name, f.created_at AS added_at
           FROM favorites f
           JOIN products p ON p.id = f.product_id
           LEFT JOIN categories c ON c.id = p.category_id
           WHERE f.user_id = ?
           ORDER BY datetime(f.created_at) DESC, f.id DESC`,
          [req.user!.id]
        ),
      ]);

      const items = rows.map((row) => ({
        product: mapProductRow(row, reviewStats),
        addedAt: String(row.added_at),
      }));
      res.json({ items });
    })
  );

  app.post(
    '/api/favorites/:productId',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const productId = parsePositiveInt(req.params.productId);
      if (!productId) {
        res.status(400).json({ error: 'Invalid product ID' });
        return;
      }
      const exists = await dbGet('SELECT id FROM products WHERE id = ?', [productId]);
      if (!exists) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }
      await dbRun('INSERT OR IGNORE INTO favorites (user_id, product_id) VALUES (?, ?)', [
        req.user!.id,
        productId,
      ]);
      res.status(201).json({ ok: true });
    })
  );

  app.delete(
    '/api/favorites/:productId',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const productId = parsePositiveInt(req.params.productId);
      if (!productId) {
        res.status(400).json({ error: 'Invalid product ID' });
        return;
      }
      await dbRun('DELETE FROM favorites WHERE user_id = ? AND product_id = ?', [
        req.user!.id,
        productId,
      ]);
      res.json({ ok: true });
    })
  );

  // Feature 5: Search History
  app.get(
    '/api/search-history',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const rows = await dbAll(
        `SELECT id, term, searched_at
         FROM search_history
         WHERE user_id = ?
         ORDER BY datetime(searched_at) DESC, id DESC
         LIMIT 20`,
        [req.user!.id]
      );

      res.json({
        entries: rows.map((r) => ({
          id: Number(r.id),
          term: String(r.term),
          searchedAt: String(r.searched_at),
        })),
      });
    })
  );

  app.post(
    '/api/search-history',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const term = String(req.body?.term ?? '').trim();
      if (!term || term.length > 100) {
        res.status(400).json({ error: 'Valid search term required' });
        return;
      }
      await dbRun(
        `INSERT INTO search_history (user_id, term, searched_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(user_id, term) DO UPDATE SET term = excluded.term, searched_at = datetime('now')`,
        [req.user!.id, term]
      );

      const rows = await dbAll(
        `SELECT id, term, searched_at
         FROM search_history
         WHERE user_id = ?
         ORDER BY datetime(searched_at) DESC, id DESC
         LIMIT 20`,
        [req.user!.id]
      );

      res.status(201).json({
        entries: rows.map((r) => ({
          id: Number(r.id),
          term: String(r.term),
          searchedAt: String(r.searched_at),
        })),
      });
    })
  );

  app.delete(
    '/api/search-history/:id',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid search history ID' });
        return;
      }
      await dbRun('DELETE FROM search_history WHERE id = ? AND user_id = ?', [id, req.user!.id]);
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/search-history',
    requireCustomer,
    asyncHandler(async (req, res) => {
      await dbRun('DELETE FROM search_history WHERE user_id = ?', [req.user!.id]);
      res.json({ ok: true });
    })
  );

  // Feature 6: Product Comparison (max 4 products per customer)
  app.get(
    '/api/comparison',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const [reviewStats, rows] = await Promise.all([
        getReviewStatsMap(),
        dbAll(
          `SELECT p.*, c.name AS category_name
           FROM comparison_items ci
           JOIN products p ON p.id = ci.product_id
           LEFT JOIN categories c ON c.id = p.category_id
           WHERE ci.user_id = ?
           ORDER BY ci.id ASC`,
          [req.user!.id]
        ),
      ]);

      res.json({ products: rows.map((row) => mapProductRow(row, reviewStats)) });
    })
  );

  app.post(
    '/api/comparison/:productId',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const productId = parsePositiveInt(req.params.productId);
      if (!productId) {
        res.status(400).json({ error: 'Invalid product ID' });
        return;
      }
      const exists = await dbGet('SELECT id FROM products WHERE id = ?', [productId]);
      if (!exists) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }

      const already = await dbGet(
        'SELECT id FROM comparison_items WHERE user_id = ? AND product_id = ?',
        [req.user!.id, productId]
      );

      if (!already) {
        const countRow = await dbGet(
          'SELECT COUNT(*) AS cnt FROM comparison_items WHERE user_id = ?',
          [req.user!.id]
        );
        if (Number(countRow?.cnt ?? 0) >= 4) {
          res.status(400).json({ errorCode: 'COMPARISON_LIMIT_REACHED' });
          return;
        }
        await dbRun('INSERT INTO comparison_items (user_id, product_id) VALUES (?, ?)', [
          req.user!.id,
          productId,
        ]);
      }

      res.status(201).json({ ok: true });
    })
  );

  app.delete(
    '/api/comparison/:productId',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const productId = parsePositiveInt(req.params.productId);
      if (!productId) {
        res.status(400).json({ error: 'Invalid product ID' });
        return;
      }
      await dbRun('DELETE FROM comparison_items WHERE user_id = ? AND product_id = ?', [
        req.user!.id,
        productId,
      ]);
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/comparison',
    requireCustomer,
    asyncHandler(async (req, res) => {
      await dbRun('DELETE FROM comparison_items WHERE user_id = ?', [req.user!.id]);
      res.json({ ok: true });
    })
  );

  // Feature 10: Notifications
  app.get(
    '/api/notifications',
    requireAuth,
    asyncHandler(async (req, res) => {
      const rows = await dbAll(
        `SELECT * FROM notifications
         WHERE user_id = ?
         ORDER BY datetime(created_at) DESC, id DESC
         LIMIT 100`,
        [req.user!.id]
      );

      const notifications = rows.map(mapNotificationRow);
      const unreadCount = notifications.filter((n) => !n.isRead).length;
      res.json({ notifications, unreadCount });
    })
  );

  app.patch(
    '/api/notifications/:id/read',
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid notification ID' });
        return;
      }
      await dbRun('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [
        id,
        req.user!.id,
      ]);
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/notifications/read-all',
    requireAuth,
    asyncHandler(async (req, res) => {
      await dbRun('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [req.user!.id]);
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/notifications',
    requireAuth,
    asyncHandler(async (req, res) => {
      await dbRun('DELETE FROM notifications WHERE user_id = ?', [req.user!.id]);
      res.json({ ok: true });
    })
  );

  // Feature 11: Availability Alerts
  app.get(
    '/api/availability-alerts/mine',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const rows = await dbAll(
        "SELECT product_id FROM availability_alerts WHERE user_id = ? AND status = 'waiting'",
        [req.user!.id]
      );
      res.json({ productIds: rows.map((r) => Number(r.product_id)) });
    })
  );

  app.post(
    '/api/products/:id/availability-alert',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const productId = parsePositiveInt(req.params.id);
      if (!productId) {
        res.status(400).json({ error: 'Invalid product ID' });
        return;
      }
      const productRow = await dbGet(
        'SELECT id, is_available, stock_quantity FROM products WHERE id = ?',
        [productId]
      );
      if (!productRow) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }

      const isAvailable =
        Number(productRow.is_available) === 1 && Number(productRow.stock_quantity ?? 10) > 0;
      if (isAvailable) {
        res.status(400).json({ errorCode: 'ALREADY_AVAILABLE' });
        return;
      }

      const existing = await dbGet(
        "SELECT id FROM availability_alerts WHERE user_id = ? AND product_id = ? AND status = 'waiting'",
        [req.user!.id, productId]
      );

      if (!existing) {
        await dbRun(
          "INSERT INTO availability_alerts (user_id, product_id, status) VALUES (?, ?, 'waiting')",
          [req.user!.id, productId]
        );
      }

      res.status(201).json({ ok: true });
    })
  );

  // Feature 13: Product Ratings & Reviews
  app.get(
    '/api/products/:id/reviews',
    requireAuth,
    asyncHandler(async (req, res) => {
      const productId = parsePositiveInt(req.params.id);
      if (!productId) {
        res.status(400).json({ error: 'Invalid product ID' });
        return;
      }
      const isAdmin = req.user!.role === 'administrator';

      const [rows, completedPurchase, myReviewRow] = await Promise.all([
        dbAll(
          `SELECT * FROM reviews
           WHERE product_id = ? ${isAdmin ? '' : 'AND is_hidden = 0'}
           ORDER BY datetime(updated_at) DESC, id DESC`,
          [productId]
        ),
        dbGet(
          `SELECT o.id FROM orders o
           JOIN order_items oi ON oi.order_id = o.id
           WHERE o.user_id = ? AND o.status = 'Completed' AND oi.product_id = ?
           LIMIT 1`,
          [req.user!.id, productId]
        ),
        dbGet('SELECT * FROM reviews WHERE product_id = ? AND user_id = ?', [
          productId,
          req.user!.id,
        ]),
      ]);

      const reviews: ProductReview[] = rows.map((r) => ({
        id: Number(r.id),
        productId: Number(r.product_id),
        userId: Number(r.user_id),
        customerName: String(r.customer_name),
        rating: Number(r.rating),
        comment: String(r.comment ?? ''),
        isHidden: Number(r.is_hidden ?? 0) === 1,
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      }));

      const myReview: ProductReview | null = myReviewRow
        ? {
            id: Number(myReviewRow.id),
            productId: Number(myReviewRow.product_id),
            userId: Number(myReviewRow.user_id),
            customerName: String(myReviewRow.customer_name),
            rating: Number(myReviewRow.rating),
            comment: String(myReviewRow.comment ?? ''),
            isHidden: Number(myReviewRow.is_hidden ?? 0) === 1,
            createdAt: String(myReviewRow.created_at),
            updatedAt: String(myReviewRow.updated_at),
          }
        : null;

      res.json({
        reviews,
        canReview: req.user!.role === 'customer' && Boolean(completedPurchase),
        myReview,
      });
    })
  );

  app.post(
    '/api/products/:id/reviews',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const productId = parsePositiveInt(req.params.id);
      if (!productId) {
        res.status(400).json({ error: 'Invalid product ID' });
        return;
      }
      const rating = Math.floor(Number(req.body?.rating));
      const comment = String(req.body?.comment ?? '').trim();

      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        res.status(400).json({ errorCode: 'INVALID_RATING' });
        return;
      }

      const productRow = await dbGet('SELECT id, name FROM products WHERE id = ?', [productId]);
      if (!productRow) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }

      const completedPurchase = await dbGet(
        `SELECT o.id FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         WHERE o.user_id = ? AND o.status = 'Completed' AND oi.product_id = ?
         LIMIT 1`,
        [req.user!.id, productId]
      );

      if (!completedPurchase) {
        res.status(403).json({ errorCode: 'REVIEW_NOT_ELIGIBLE' });
        return;
      }

      const existing = await dbGet('SELECT id FROM reviews WHERE product_id = ? AND user_id = ?', [
        productId,
        req.user!.id,
      ]);

      await dbRun(
        `INSERT INTO reviews (product_id, user_id, customer_name, rating, comment)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(product_id, user_id) DO UPDATE SET
           customer_name = excluded.customer_name,
           rating = excluded.rating,
           comment = excluded.comment,
           updated_at = datetime('now')`,
        [productId, req.user!.id, req.user!.displayName, rating, comment]
      );

      if (!existing) {
        await notifyAdmins({
          titleEn: 'New Product Review',
          titleAr: 'تقييم جديد لمنتج',
          messageEn: `${req.user!.displayName} rated "${String(productRow.name)}" (${rating}/5).`,
          messageAr: `قام ${req.user!.displayName} بتقييم "${String(productRow.name)}" (${rating}/5).`,
          type: 'review',
          referenceId: productId,
        });
      }

      res.status(201).json({ ok: true });
    })
  );

  // Cart Routes
  app.get(
    '/api/cart',
    requireCustomer,
    asyncHandler(async (req, res) => {
      res.json({ items: await getCartForUser(req.user!.id) });
    })
  );

  app.post(
    '/api/cart',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const productId = parsePositiveInt(req.body?.productId);
      const rawQty = Number(req.body?.quantity ?? 1);
      if (!productId || !Number.isFinite(rawQty)) {
        res.status(400).json({ error: 'Invalid product ID or quantity' });
        return;
      }
      const quantity = Math.max(1, Math.floor(rawQty));
      const rawOptions =
        req.body?.selectedOptions && typeof req.body.selectedOptions === 'object'
          ? (req.body.selectedOptions as Record<string, string>)
          : {};

      const productRow = await dbGet('SELECT * FROM products WHERE id = ?', [productId]);
      if (!productRow) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }

      const product = mapProductRow(productRow);
      if (!product.isAvailable) {
        res.status(400).json({ errorCode: 'PRODUCT_UNAVAILABLE' });
        return;
      }

      const normalized = normalizeOptionsRecord(rawOptions);
      const optCheck = validateProductOptionsSelection(product.options, normalized);
      if (!optCheck.valid) {
        res.status(400).json({ errorCode: 'MISSING_OPTION', missingGroup: optCheck.missingGroup });
        return;
      }

      const availableStock = getAvailableStockForProduct(product, normalized);
      const optionsKey = serializeOptionsKey(normalized);
      const existing = await dbGet(
        'SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ? AND options_key = ?',
        [req.user!.id, productId, optionsKey]
      );

      const totalCartForProductRow = await dbGet(
        'SELECT COALESCE(SUM(quantity), 0) AS total_qty FROM cart_items WHERE user_id = ? AND product_id = ?',
        [req.user!.id, productId]
      );
      const currentTotalForProduct = Number(totalCartForProductRow?.total_qty ?? 0);

      const nextQty = existing ? Number(existing.quantity) + quantity : quantity;
      if (
        availableStock <= 0 ||
        nextQty > availableStock ||
        currentTotalForProduct + quantity > product.stockQuantity
      ) {
        const effectiveAvailable = Math.min(
          availableStock,
          Math.max(
            0,
            product.stockQuantity - (currentTotalForProduct - (existing ? Number(existing.quantity) : 0))
          )
        );
        res.status(400).json({ errorCode: 'EXCEEDS_STOCK', availableStock: effectiveAvailable });
        return;
      }

      if (existing) {
        await dbRun('UPDATE cart_items SET quantity = ? WHERE id = ?', [
          nextQty,
          Number(existing.id),
        ]);
      } else {
        await dbRun(
          `INSERT INTO cart_items (user_id, product_id, selected_options_json, options_key, quantity)
           VALUES (?, ?, ?, ?, ?)`,
          [req.user!.id, productId, JSON.stringify(normalized), optionsKey, quantity]
        );
      }

      res.status(201).json({ items: await getCartForUser(req.user!.id) });
    })
  );

  app.patch(
    '/api/cart/:itemId',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const itemId = parsePositiveInt(req.params.itemId);
      const rawQty = Number(req.body?.quantity ?? 1);
      if (!itemId || !Number.isFinite(rawQty)) {
        res.status(400).json({ error: 'Invalid cart item ID or quantity' });
        return;
      }
      const quantity = Math.floor(rawQty);

      const existing = await dbGet(
        'SELECT id, product_id, selected_options_json FROM cart_items WHERE id = ? AND user_id = ?',
        [itemId, req.user!.id]
      );

      if (!existing) {
        res.status(404).json({ error: 'Cart item not found' });
        return;
      }

      if (quantity <= 0) {
        await dbRun('DELETE FROM cart_items WHERE id = ? AND user_id = ?', [
          itemId,
          req.user!.id,
        ]);
      } else {
        const productRow = await dbGet('SELECT * FROM products WHERE id = ?', [
          Number(existing.product_id),
        ]);
        if (!productRow) {
          res.status(404).json({ error: 'Product not found' });
          return;
        }
        const product = mapProductRow(productRow);
        const selectedOptions = parseJsonSafe<Record<string, string>>(
          existing.selected_options_json,
          {}
        );
        const availableStock = getAvailableStockForProduct(product, selectedOptions);

        const otherQtyRow = await dbGet(
          'SELECT COALESCE(SUM(quantity), 0) AS other_qty FROM cart_items WHERE user_id = ? AND product_id = ? AND id != ?',
          [req.user!.id, product.id, itemId]
        );
        const otherQty = Number(otherQtyRow?.other_qty ?? 0);
        const remainingProductStock = Math.max(0, product.stockQuantity - otherQty);
        const maxAllowed = Math.min(availableStock, remainingProductStock);

        if (!product.isAvailable || quantity > maxAllowed) {
          res.status(400).json({ errorCode: 'EXCEEDS_STOCK', availableStock: maxAllowed });
          return;
        }

        await dbRun('UPDATE cart_items SET quantity = ? WHERE id = ? AND user_id = ?', [
          quantity,
          itemId,
          req.user!.id,
        ]);
      }

      res.json({ items: await getCartForUser(req.user!.id) });
    })
  );

  app.delete(
    '/api/cart/:itemId',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const itemId = parsePositiveInt(req.params.itemId);
      if (!itemId) {
        res.status(400).json({ error: 'Invalid cart item ID' });
        return;
      }
      await dbRun('DELETE FROM cart_items WHERE id = ? AND user_id = ?', [itemId, req.user!.id]);
      res.json({ items: await getCartForUser(req.user!.id) });
    })
  );

  // Feature 15: Customer Coupon Validation
  app.post(
    '/api/coupons/validate',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const code = String(req.body?.code ?? '').trim().toUpperCase();
      if (!code) {
        res.json({ valid: false, errorCode: 'COUPON_INVALID' });
        return;
      }

      const couponRow = await dbGet('SELECT * FROM coupons WHERE code = ?', [code]);
      if (!couponRow) {
        res.json({ valid: false, errorCode: 'COUPON_NOT_FOUND' });
        return;
      }

      const cartItems = await getCartForUser(req.user!.id);
      const subtotalAmount = Number(
        cartItems
          .reduce((sum, item) => sum + Number((item.price * item.quantity).toFixed(2)), 0)
          .toFixed(2)
      );

      const coupon = mapCouponRow(couponRow);
      const evaluation = validateAndComputeCoupon(coupon, subtotalAmount);

      if (!evaluation.valid) {
        res.json({
          valid: false,
          errorCode: `COUPON_${evaluation.reason}`,
          minOrderAmount: coupon.minOrderAmount,
        });
        return;
      }

      res.json({
        valid: true,
        coupon,
        subtotalAmount,
        discountAmount: evaluation.discountAmount,
        finalTotal: evaluation.finalTotal,
      });
    })
  );

  // Checkout & Customer Orders
  app.post(
    '/api/orders',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const customerName = String(req.body?.customerName ?? '').trim();
      const customerPhone = String(req.body?.customerPhone ?? '').trim();
      const fulfillmentMethod = req.body?.fulfillmentMethod === 'pickup' ? 'pickup' : 'delivery';
      const deliveryAddress =
        fulfillmentMethod === 'delivery' ? String(req.body?.deliveryAddress ?? '').trim() : '';
      const orderNotes = String(req.body?.orderNotes ?? '').trim();
      const couponCodeRaw = String(req.body?.couponCode ?? '').trim().toUpperCase();

      const validation = validateCheckoutInput({
        customerName,
        customerPhone,
        fulfillmentMethod,
        deliveryAddress,
      });

      if (!validation.valid) {
        res.status(400).json({ errorCode: `CHECKOUT_${validation.field?.toUpperCase()}` });
        return;
      }

      try {
        const created = await dbTransaction(async (tx) => {
          const cartItems = await getCartForUser(req.user!.id, tx);
          if (cartItems.length === 0) {
            throw new RouteReplyError(400, { errorCode: 'EMPTY_CART' });
          }

          if (hasCartStockConflict(cartItems)) {
            throw new RouteReplyError(400, { errorCode: 'CART_HAS_UNAVAILABLE' });
          }

          const subtotalAmount = Number(
            cartItems
              .reduce((sum, item) => sum + Number((item.price * item.quantity).toFixed(2)), 0)
              .toFixed(2)
          );

          let discountAmount = 0;
          let totalAmount = subtotalAmount;
          let appliedCouponCode = '';
          let appliedCouponId: number | null = null;

          if (couponCodeRaw) {
            const couponRow = await dbGet(
              'SELECT * FROM coupons WHERE code = ?',
              [couponCodeRaw],
              tx
            );
            if (!couponRow) {
              throw new RouteReplyError(400, { errorCode: 'COUPON_NOT_FOUND' });
            }
            const coupon = mapCouponRow(couponRow);
            const evalRes = validateAndComputeCoupon(coupon, subtotalAmount);
            if (!evalRes.valid) {
              throw new RouteReplyError(400, {
                errorCode: `COUPON_${evalRes.reason}`,
                minOrderAmount: coupon.minOrderAmount,
              });
            }
            discountAmount = evalRes.discountAmount;
            totalAmount = evalRes.finalTotal;
            appliedCouponCode = coupon.code;
            appliedCouponId = coupon.id;
          }

          // Reserve/hold ordered quantities immediately so other buyers cannot over-order
          const lowStockMap = new Map<number, { productId: number; name: string; stock: number }>();
          for (const item of cartItems) {
            const pRow = await dbGet('SELECT * FROM products WHERE id = ?', [item.productId], tx);
            if (!pRow) {
              throw new RouteReplyError(400, {
                errorCode: 'CART_HAS_UNAVAILABLE',
                error: `Product ${item.productName} is no longer available`,
              });
            }

            const currentStock = Number(pRow.stock_quantity ?? 0);
            const isAvailableFlag = Number(pRow.is_available) === 1;
            const variantStock = parseJsonSafe<Record<string, number>>(
              pRow.variant_stock_json,
              {}
            );
            const variantKey = buildVariantStockKey(item.selectedOptions);

            if (!isAvailableFlag || currentStock < item.quantity) {
              throw new RouteReplyError(400, {
                errorCode: 'INSUFFICIENT_STOCK',
                error: `Insufficient inventory for ${item.productName}`,
              });
            }

            if (variantKey && Object.prototype.hasOwnProperty.call(variantStock, variantKey)) {
              if (variantStock[variantKey] < item.quantity) {
                throw new RouteReplyError(400, {
                  errorCode: 'INSUFFICIENT_STOCK',
                  error: `Insufficient inventory for ${item.productName}`,
                });
              }
              variantStock[variantKey] = Math.max(0, variantStock[variantKey] - item.quantity);
            }

            const nextStock = Math.max(0, currentStock - item.quantity);
            const nextAvailable = nextStock > 0 && isAvailableFlag ? 1 : 0;

            await dbRun(
              `UPDATE products
               SET stock_quantity = ?, variant_stock_json = ?, is_available = ?, updated_at = datetime('now')
               WHERE id = ?`,
              [nextStock, JSON.stringify(variantStock), nextAvailable, item.productId],
              tx
            );

            const threshold = Number(pRow.low_stock_threshold ?? 3);
            if (nextStock <= threshold) {
              lowStockMap.set(item.productId, {
                productId: item.productId,
                name: String(pRow.name),
                stock: nextStock,
              });
            }
          }

          const countRow = await dbGet('SELECT COALESCE(MAX(id), 0) AS max_id FROM orders', [], tx);
          const nextNum = 1001 + Number(countRow?.max_id ?? 0);
          const orderNumber = `ORD-${nextNum}`;

          const orderInsert = await dbRun(
            `INSERT INTO orders (
              order_number, user_id, customer_name, customer_phone, customer_location,
              fulfillment_method, delivery_address, order_notes, payment_method,
              subtotal_amount, discount_amount, coupon_code, total_amount, status, inventory_deducted
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'COD', ?, ?, ?, ?, 'New', 1)`,
            [
              orderNumber,
              req.user!.id,
              customerName,
              customerPhone,
              req.user!.location || '',
              fulfillmentMethod,
              deliveryAddress,
              orderNotes,
              subtotalAmount,
              discountAmount,
              appliedCouponCode,
              totalAmount,
            ],
            tx
          );

          const orderId = orderInsert.lastInsertRowid;

          for (const item of cartItems) {
            const lineTotal = Number((item.price * item.quantity).toFixed(2));
            await dbRun(
              `INSERT INTO order_items (
                order_id, product_id, product_name, product_image, selected_options_json, unit_price, quantity, line_total
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                orderId,
                item.productId,
                item.productName,
                item.productImage,
                JSON.stringify(item.selectedOptions),
                item.price,
                item.quantity,
                lineTotal,
              ],
              tx
            );
          }

          await dbRun(
            "INSERT INTO order_status_history (order_id, status) VALUES (?, 'New')",
            [orderId],
            tx
          );

          if (appliedCouponId !== null) {
            await dbRun(
              'UPDATE coupons SET used_count = used_count + 1 WHERE id = ?',
              [appliedCouponId],
              tx
            );
          }

          await dbRun('DELETE FROM cart_items WHERE user_id = ?', [req.user!.id], tx);

          return {
            orderId,
            orderNumber,
            totalAmount,
            lowStockAlerts: Array.from(lowStockMap.values()),
          };
        });

        await notifyAdmins({
          titleEn: 'New Order Received',
          titleAr: 'تم استلام طلب جديد',
          messageEn: `Order ${created.orderNumber} placed by ${customerName} (${created.totalAmount.toFixed(2)} JOD).`,
          messageAr: `طلب جديد برقم ${created.orderNumber} من ${customerName} بقيمة ${created.totalAmount.toFixed(2)} د.أ.`,
          type: 'order',
          referenceId: created.orderId,
        });

        for (const alert of created.lowStockAlerts) {
          await notifyAdmins({
            titleEn: alert.stock === 0 ? 'Product Out of Stock' : 'Low Stock Warning',
            titleAr: alert.stock === 0 ? 'نفاد مخزون منتج' : 'تنبيه انخفاض المخزون',
            messageEn:
              alert.stock === 0
                ? `"${alert.name}" is now out of stock and marked unavailable.`
                : `"${alert.name}" has only ${alert.stock} units remaining.`,
            messageAr:
              alert.stock === 0
                ? `نفد مخزون المنتج "${alert.name}" وتم إيقاف شرائه تلقائياً.`
                : `الكمية المتبقية من "${alert.name}" هي ${alert.stock} فقط.`,
            type: 'inventory',
            referenceId: alert.productId,
          });
        }

        const [order] = await getOrdersWithItems('WHERE id = ?', [created.orderId]);
        emitAdminOrderEvent({
          type: 'order_created',
          orderId: created.orderId,
          orderNumber: created.orderNumber,
          customerName,
          totalAmount: created.totalAmount,
          timestamp: Date.now(),
        });
        res.status(201).json({ order });
      } catch (err) {
        if (err instanceof RouteReplyError) {
          res.status(err.status).json(err.body);
          return;
        }
        console.error('Order creation failed:', err);
        res.status(500).json({ errorCode: 'ORDER_FAILED' });
      }
    })
  );

  app.get(
    '/api/orders/mine',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const orders = await getOrdersWithItems('WHERE user_id = ?', [req.user!.id]);
      res.json({ orders });
    })
  );

  // Customer self-service order cancellation (allowed only before Completed / Cancelled)
  app.post(
    '/api/orders/:id/cancel',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const orderId = parsePositiveInt(req.params.id);
      if (!orderId) {
        res.status(400).json({ error: 'Invalid order ID' });
        return;
      }

      const [existingOrder] = await getOrdersWithItems('WHERE id = ? AND user_id = ?', [
        orderId,
        req.user!.id,
      ]);

      if (!existingOrder) {
        res.status(404).json({ error: 'Order not found' });
        return;
      }

      const preLockReason = getCustomerCancelLockReason(existingOrder.status);
      if (preLockReason === 'terminal') {
        res.status(400).json({
          errorCode: 'ORDER_STATUS_LOCKED',
          error: 'Order status is locked after completion or cancellation',
        });
        return;
      }
      if (preLockReason === 'ready') {
        res.status(400).json({
          errorCode: 'ORDER_READY_CANCEL_LOCKED',
          error: 'Orders ready for delivery or pickup can no longer be cancelled',
        });
        return;
      }

      try {
        const backInStockAlerts = await dbTransaction(async (tx) => {
          const freshOrder = await dbGet(
            'SELECT id, status, inventory_deducted FROM orders WHERE id = ? AND user_id = ?',
            [orderId, req.user!.id],
            tx
          );
          if (!freshOrder) {
            throw new RouteReplyError(404, { error: 'Order not found' });
          }

          const freshStatus = String(freshOrder.status) as OrderStatus;
          const freshLockReason = getCustomerCancelLockReason(freshStatus);
          if (freshLockReason === 'terminal') {
            throw new RouteReplyError(400, {
              errorCode: 'ORDER_STATUS_LOCKED',
              error: 'Order status is locked after completion or cancellation',
            });
          }
          if (freshLockReason === 'ready') {
            throw new RouteReplyError(400, {
              errorCode: 'ORDER_READY_CANCEL_LOCKED',
              error: 'Orders ready for delivery or pickup can no longer be cancelled',
            });
          }

          const restockedMap = new Map<number, { productId: number; name: string }>();
          const hasHeldStock = Number(freshOrder.inventory_deducted ?? 0) === 1;

          if (hasHeldStock) {
            for (const item of existingOrder.items) {
              if (!item.productId) continue;
              const pRow = await dbGet('SELECT * FROM products WHERE id = ?', [item.productId], tx);
              if (!pRow) continue;

              const currentStock = Number(pRow.stock_quantity ?? 0);
              const wasAvailable = Number(pRow.is_available) === 1 && currentStock > 0;
              const variantStock = parseJsonSafe<Record<string, number>>(
                pRow.variant_stock_json,
                {}
              );
              const variantKey = buildVariantStockKey(item.selectedOptions);

              if (variantKey && Object.prototype.hasOwnProperty.call(variantStock, variantKey)) {
                variantStock[variantKey] = variantStock[variantKey] + item.quantity;
              }

              const nextStock = currentStock + item.quantity;
              const nextAvailable =
                nextStock > 0 && (Number(pRow.is_available) === 1 || currentStock === 0) ? 1 : 0;

              await dbRun(
                `UPDATE products
                 SET stock_quantity = ?, variant_stock_json = ?, is_available = ?, updated_at = datetime('now')
                 WHERE id = ?`,
                [nextStock, JSON.stringify(variantStock), nextAvailable, item.productId],
                tx
              );

              if (!wasAvailable && nextAvailable === 1) {
                restockedMap.set(item.productId, {
                  productId: item.productId,
                  name: String(pRow.name),
                });
              }
            }
          }

          await dbRun(
            "UPDATE orders SET status = 'Cancelled', inventory_deducted = 0 WHERE id = ? AND user_id = ?",
            [orderId, req.user!.id],
            tx
          );

          await dbRun(
            "INSERT INTO order_status_history (order_id, status) VALUES (?, 'Cancelled')",
            [orderId],
            tx
          );

          return Array.from(restockedMap.values());
        });

        await notifyAdmins({
          titleEn: 'Order Cancelled by Customer',
          titleAr: 'قام العميل بإلغاء الطلب',
          messageEn: `${req.user!.displayName} cancelled order ${existingOrder.orderNumber}. Reserved stock was restored.`,
          messageAr: `قام ${req.user!.displayName} بإلغاء الطلب رقم ${existingOrder.orderNumber} وتمت إعادة الكمية للمخزون.`,
          type: 'order',
          referenceId: orderId,
        });

        for (const restocked of backInStockAlerts) {
          await processProductAvailabilityAlerts(restocked.productId, restocked.name);
        }

        const [updatedOrder] = await getOrdersWithItems('WHERE id = ? AND user_id = ?', [
          orderId,
          req.user!.id,
        ]);
        emitAdminOrderEvent({
          type: 'order_updated',
          orderId,
          orderNumber: existingOrder.orderNumber,
          customerName: existingOrder.customerName,
          totalAmount: existingOrder.totalAmount,
          timestamp: Date.now(),
        });
        res.json({ order: updatedOrder });
      } catch (err) {
        if (err instanceof RouteReplyError) {
          res.status(err.status).json(err.body);
          return;
        }
        console.error('Order cancellation failed:', err);
        res.status(500).json({ errorCode: 'ORDER_CANCEL_FAILED' });
      }
    })
  );

  // Feature 12: Reorder Previous Purchases
  app.post(
    '/api/orders/:id/reorder',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const orderId = parsePositiveInt(req.params.id);
      if (!orderId) {
        res.status(400).json({ error: 'Invalid order ID' });
        return;
      }
      const [order] = await getOrdersWithItems('WHERE id = ? AND user_id = ?', [
        orderId,
        req.user!.id,
      ]);

      if (!order) {
        res.status(404).json({ error: 'Order not found' });
        return;
      }

      const warnings: {
        productName: string;
        reason: 'UNAVAILABLE' | 'OPTION_MISSING' | 'STOCK_ADJUSTED';
      }[] = [];
      let addedCount = 0;

      for (const item of order.items) {
        if (!item.productId) {
          warnings.push({ productName: item.productName, reason: 'UNAVAILABLE' });
          continue;
        }

        const productRow = await dbGet('SELECT * FROM products WHERE id = ?', [item.productId]);
        if (!productRow) {
          warnings.push({ productName: item.productName, reason: 'UNAVAILABLE' });
          continue;
        }

        const product = mapProductRow(productRow);
        if (!product.isAvailable || product.stockQuantity <= 0) {
          warnings.push({ productName: product.name, reason: 'UNAVAILABLE' });
          continue;
        }

        const normalized = normalizeOptionsRecord(item.selectedOptions);
        const optCheck = validateProductOptionsSelection(product.options, normalized);
        if (!optCheck.valid) {
          warnings.push({ productName: product.name, reason: 'OPTION_MISSING' });
          continue;
        }

        const availableStock = getAvailableStockForProduct(product, normalized);
        if (availableStock <= 0) {
          warnings.push({ productName: product.name, reason: 'UNAVAILABLE' });
          continue;
        }

        const optionsKey = serializeOptionsKey(normalized);
        const existingCart = await dbGet(
          'SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ? AND options_key = ?',
          [req.user!.id, product.id, optionsKey]
        );

        const otherQtyRow = await dbGet(
          'SELECT COALESCE(SUM(quantity), 0) AS other_qty FROM cart_items WHERE user_id = ? AND product_id = ? AND options_key != ?',
          [req.user!.id, product.id, optionsKey]
        );
        const otherQty = Number(otherQtyRow?.other_qty ?? 0);
        const maxAllowed = Math.min(availableStock, Math.max(0, product.stockQuantity - otherQty));

        const currentQty = existingCart ? Number(existingCart.quantity) : 0;
        const desiredTotal = currentQty + item.quantity;
        const finalQty = Math.min(maxAllowed, desiredTotal);

        if (finalQty <= currentQty) {
          warnings.push({ productName: product.name, reason: 'STOCK_ADJUSTED' });
          continue;
        }

        if (finalQty < desiredTotal) {
          warnings.push({ productName: product.name, reason: 'STOCK_ADJUSTED' });
        }

        if (existingCart) {
          await dbRun('UPDATE cart_items SET quantity = ? WHERE id = ?', [
            finalQty,
            Number(existingCart.id),
          ]);
        } else {
          await dbRun(
            `INSERT INTO cart_items (user_id, product_id, selected_options_json, options_key, quantity)
             VALUES (?, ?, ?, ?, ?)`,
            [req.user!.id, product.id, JSON.stringify(normalized), optionsKey, finalQty]
          );
        }

        addedCount++;
      }

      res.json({
        items: await getCartForUser(req.user!.id),
        addedCount,
        warnings,
      });
    })
  );

  // Customer Product Suggestions
  app.post(
    '/api/suggestions',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const productName = String(req.body?.productName ?? '').trim();
      const description = String(req.body?.description ?? '').trim();
      const additionalInfo = String(req.body?.additionalInfo ?? '').trim();
      const rawImage = String(req.body?.referenceImage ?? '').trim();

      if (!productName || !description) {
        res.status(400).json({ errorCode: 'SUGGESTION_FIELDS_REQUIRED' });
        return;
      }

      let referenceImageUrl = '';
      if (rawImage) {
        try {
          referenceImageUrl = await saveBase64Image(rawImage);
        } catch {
          res.status(400).json({ errorCode: 'INVALID_IMAGE' });
          return;
        }
      }

      const info = await dbRun(
        `INSERT INTO suggestions (user_id, customer_name, product_name, description, reference_image_url, additional_info)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          req.user!.id,
          req.user!.displayName,
          productName,
          description,
          referenceImageUrl,
          additionalInfo,
        ]
      );

      const row = await dbGet('SELECT * FROM suggestions WHERE id = ?', [info.lastInsertRowid]);
      if (!row) {
        res.status(500).json({ errorCode: 'SERVER_ERROR' });
        return;
      }

      await notifyAdmins({
        titleEn: 'New Product Suggestion',
        titleAr: 'اقتراح منتج جديد',
        messageEn: `${req.user!.displayName} suggested "${productName}".`,
        messageAr: `اقترح ${req.user!.displayName} إضافة "${productName}".`,
        type: 'suggestion',
        referenceId: Number(row.id),
      });

      const suggestion: ProductSuggestion = {
        id: Number(row.id),
        userId: Number(row.user_id),
        customerName: String(row.customer_name),
        productName: String(row.product_name),
        description: String(row.description),
        referenceImageUrl: String(row.reference_image_url ?? ''),
        additionalInfo: String(row.additional_info ?? ''),
        createdAt: String(row.created_at),
      };

      res.status(201).json({ suggestion });
    })
  );

  // ========================
  // ADMINISTRATOR ROUTES
  // ========================
  app.post(
    '/api/admin/upload',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const dataUrl = String(req.body?.image ?? '');
      if (!dataUrl) {
        res.status(400).json({ error: 'Image payload required' });
        return;
      }
      try {
        const url = await saveBase64Image(dataUrl);
        res.status(201).json({ url });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    })
  );

  app.put(
    '/api/admin/store',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const nameEn = String(req.body?.nameEn ?? '').trim();
      const nameAr = String(req.body?.nameAr ?? '').trim();
      const descriptionEn = String(req.body?.descriptionEn ?? '').trim();
      const descriptionAr = String(req.body?.descriptionAr ?? '').trim();
      const phone = String(req.body?.phone ?? '').trim();
      const pickupAddressEn = String(req.body?.pickupAddressEn ?? '').trim();
      const pickupAddressAr = String(req.body?.pickupAddressAr ?? '').trim();
      const rawLogo = String(req.body?.logoUrl ?? '').trim();

      if (!nameEn || !nameAr) {
        res.status(400).json({ error: 'Store name in both languages is required' });
        return;
      }

      let logoUrl = '';
      if (rawLogo) {
        try {
          logoUrl = await sanitizeImageInput(rawLogo);
        } catch {
          res.status(400).json({ error: 'Invalid logo image' });
          return;
        }
      }

      await dbRun(
        `UPDATE store_settings SET
          name_en = ?, name_ar = ?, description_en = ?, description_ar = ?,
          phone = ?, pickup_address_en = ?, pickup_address_ar = ?, logo_url = ?,
          updated_at = datetime('now')
         WHERE id = 1`,
        [
          nameEn,
          nameAr,
          descriptionEn,
          descriptionAr,
          phone,
          pickupAddressEn,
          pickupAddressAr,
          logoUrl,
        ]
      );

      const updated = await dbGet('SELECT * FROM store_settings WHERE id = 1');
      res.json({ store: mapStoreRow(updated!) });
    })
  );

  app.post(
    '/api/admin/categories',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const name = String(req.body?.name ?? '').trim();
      const rawImage = String(req.body?.imageUrl ?? '').trim();
      if (!name) {
        res.status(400).json({ error: 'Category name is required' });
        return;
      }

      let imageUrl = '';
      if (rawImage) {
        try {
          imageUrl = await sanitizeImageInput(rawImage);
        } catch {
          res.status(400).json({ error: 'Invalid category image' });
          return;
        }
      }

      const info = await dbRun('INSERT INTO categories (name, image_url) VALUES (?, ?)', [
        name,
        imageUrl,
      ]);
      const row = await dbGet('SELECT * FROM categories WHERE id = ?', [info.lastInsertRowid]);
      res.status(201).json({ category: mapCategoryRow(row!) });
    })
  );

  app.put(
    '/api/admin/categories/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid category ID' });
        return;
      }
      const name = String(req.body?.name ?? '').trim();
      const rawImage = String(req.body?.imageUrl ?? '').trim();
      if (!name) {
        res.status(400).json({ error: 'Category name is required' });
        return;
      }

      let imageUrl = '';
      if (rawImage) {
        try {
          imageUrl = await sanitizeImageInput(rawImage);
        } catch {
          res.status(400).json({ error: 'Invalid category image' });
          return;
        }
      }

      const result = await dbRun('UPDATE categories SET name = ?, image_url = ? WHERE id = ?', [
        name,
        imageUrl,
        id,
      ]);
      if (result.changes === 0) {
        res.status(404).json({ error: 'Category not found' });
        return;
      }

      const row = await dbGet('SELECT * FROM categories WHERE id = ?', [id]);
      res.json({ category: mapCategoryRow(row!) });
    })
  );

  app.delete(
    '/api/admin/categories/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid category ID' });
        return;
      }
      await dbRun('DELETE FROM categories WHERE id = ?', [id]);
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/products',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const parsed = await sanitizeProductPayload(req.body ?? {});
      if (parsed.error || !parsed.data) {
        res.status(400).json({ error: parsed.error || 'Invalid product payload' });
        return;
      }

      const d = parsed.data;
      const info = await dbRun(
        `INSERT INTO products (
          name, description, price, category_id, is_available, condition,
          images_json, options_json, specifications_json,
          stock_quantity, variant_stock_json, low_stock_threshold,
          discount_type, discount_value, discount_start, discount_end, discount_enabled
        ) VALUES (?, ?, ?, ?, ?, 'New', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          d.name,
          d.description,
          d.price,
          d.categoryId,
          d.isAvailable,
          d.imagesJson,
          d.optionsJson,
          d.specificationsJson,
          d.stockQuantity,
          d.variantStockJson,
          d.lowStockThreshold,
          d.discountType,
          d.discountValue,
          d.discountStart,
          d.discountEnd,
          d.discountEnabled,
        ]
      );

      const newProductId = info.lastInsertRowid;
      if (d.discountEnabled === 1) {
        const customerRows = await dbAll("SELECT id FROM users WHERE role = 'customer'");
        for (const r of customerRows) {
          await createNotification({
            userId: Number(r.id),
            titleEn: 'New Store Promotion',
            titleAr: 'عرض جديد في المتجر',
            messageEn: `"${d.name}" is now on promotion.`,
            messageAr: `عرض خاص جديد على منتج "${d.name}".`,
            type: 'promotion',
            referenceId: newProductId,
          });
        }
      }

      const row = await dbGet(
        `SELECT p.*, c.name AS category_name
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         WHERE p.id = ?`,
        [newProductId]
      );
      const [reviewStats, waitingCounts] = await Promise.all([
        getReviewStatsMap(),
        getWaitingAlertCountMap(),
      ]);

      res.status(201).json({
        product: mapProductRow(row!, reviewStats, waitingCounts),
      });
    })
  );

  app.put(
    '/api/admin/products/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid product ID' });
        return;
      }
      const existingRow = await dbGet('SELECT * FROM products WHERE id = ?', [id]);
      if (!existingRow) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }

      const parsed = await sanitizeProductPayload(req.body ?? {});
      if (parsed.error || !parsed.data) {
        res.status(400).json({ error: parsed.error || 'Invalid product payload' });
        return;
      }

      const wasAvailable =
        Number(existingRow.is_available) === 1 && Number(existingRow.stock_quantity ?? 10) > 0;
      const wasDiscountEnabled = Number(existingRow.discount_enabled ?? 0) === 1;
      const d = parsed.data;

      await dbRun(
        `UPDATE products SET
          name = ?, description = ?, price = ?, category_id = ?, is_available = ?,
          condition = 'New', images_json = ?, options_json = ?, specifications_json = ?,
          stock_quantity = ?, variant_stock_json = ?, low_stock_threshold = ?,
          discount_type = ?, discount_value = ?, discount_start = ?, discount_end = ?, discount_enabled = ?,
          updated_at = datetime('now')
         WHERE id = ?`,
        [
          d.name,
          d.description,
          d.price,
          d.categoryId,
          d.isAvailable,
          d.imagesJson,
          d.optionsJson,
          d.specificationsJson,
          d.stockQuantity,
          d.variantStockJson,
          d.lowStockThreshold,
          d.discountType,
          d.discountValue,
          d.discountStart,
          d.discountEnd,
          d.discountEnabled,
          id,
        ]
      );

      const isNowAvailable = d.isAvailable === 1 && d.stockQuantity > 0;
      if (!wasAvailable && isNowAvailable) {
        await processProductAvailabilityAlerts(id, d.name);
      }

      if (!wasDiscountEnabled && d.discountEnabled === 1) {
        const customerRows = await dbAll("SELECT id FROM users WHERE role = 'customer'");
        for (const r of customerRows) {
          await createNotification({
            userId: Number(r.id),
            titleEn: 'New Store Promotion',
            titleAr: 'عرض جديد في المتجر',
            messageEn: `"${d.name}" now has an active discount.`,
            messageAr: `خصم جديد متاح الآن على منتج "${d.name}".`,
            type: 'promotion',
            referenceId: id,
          });
        }
      }

      const row = await dbGet(
        `SELECT p.*, c.name AS category_name
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         WHERE p.id = ?`,
        [id]
      );
      const [reviewStats, waitingCounts] = await Promise.all([
        getReviewStatsMap(),
        getWaitingAlertCountMap(),
      ]);

      res.json({
        product: mapProductRow(row!, reviewStats, waitingCounts),
      });
    })
  );

  app.delete(
    '/api/admin/products/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid product ID' });
        return;
      }
      await dbRun('DELETE FROM products WHERE id = ?', [id]);
      res.json({ ok: true });
    })
  );

  app.get(
    '/api/admin/orders',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const orders = await getOrdersWithItems();
      res.json({ orders });
    })
  );

  app.get(
    '/api/admin/orders/sync',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const summary = await getOrdersSyncFingerprint();
      res.setHeader('Cache-Control', 'no-store');
      res.json(summary);
    })
  );

  app.get(
    '/api/admin/orders/stream',
    requireAdmin,
    asyncHandler(async (req, res) => {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      let closed = false;
      let lastFingerprint = '';

      try {
        const initial = await getOrdersSyncFingerprint();
        lastFingerprint = initial.fingerprint;
        res.write(`event: ready\ndata: ${JSON.stringify(initial)}\n\n`);
      } catch {
        res.write(`event: ready\ndata: ${JSON.stringify({ fingerprint: '' })}\n\n`);
      }

      const sendEvent = (eventName: string, payload: unknown) => {
        if (closed || res.writableEnded) return;
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      };

      const onOrderEvent = (event: AdminOrderEvent) => {
        sendEvent('order_event', event);
      };
      adminOrderListeners.add(onOrderEvent);

      // Periodic lightweight DB fingerprint check handles multi-instance / Turso serverless deployments
      const dbCheckTimer = setInterval(async () => {
        if (closed) return;
        try {
          const current = await getOrdersSyncFingerprint();
          if (lastFingerprint && current.fingerprint !== lastFingerprint) {
            lastFingerprint = current.fingerprint;
            sendEvent('order_event', {
              type: 'orders_changed',
              fingerprint: current.fingerprint,
              timestamp: Date.now(),
            });
          } else {
            lastFingerprint = current.fingerprint;
          }
        } catch {
          // Ignore transient DB errors inside stream
        }
      }, 2000);

      const keepAliveTimer = setInterval(() => {
        if (closed || res.writableEnded) return;
        res.write(': ping\n\n');
      }, 15000);

      // In serverless environments (Vercel), close gracefully before function timeout so client reconnects cleanly
      const maxStreamTimer = process.env.VERCEL
        ? setTimeout(() => {
            cleanup();
            if (!res.writableEnded) res.end();
          }, 45000)
        : null;

      const cleanup = () => {
        if (closed) return;
        closed = true;
        adminOrderListeners.delete(onOrderEvent);
        clearInterval(dbCheckTimer);
        clearInterval(keepAliveTimer);
        if (maxStreamTimer) clearTimeout(maxStreamTimer);
      };

      req.on('close', cleanup);
      res.on('close', cleanup);
    })
  );

  app.patch(
    '/api/admin/orders/:id/status',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid order ID' });
        return;
      }
      const nextStatus = String(req.body?.status ?? '');
      const allowed: OrderStatus[] = [
        'New',
        'Confirmed',
        'Preparing',
        'Ready',
        'Completed',
        'Cancelled',
      ];
      if (!allowed.includes(nextStatus as OrderStatus)) {
        res.status(400).json({ error: 'Invalid order status' });
        return;
      }

      const [existingOrder] = await getOrdersWithItems('WHERE id = ?', [id]);
      if (!existingOrder) {
        res.status(404).json({ error: 'Order not found' });
        return;
      }

      if (isOrderTerminalStatus(existingOrder.status)) {
        res.status(400).json({
          errorCode: 'ORDER_STATUS_LOCKED',
          error: 'Order status is locked after completion or cancellation',
        });
        return;
      }

      if (existingOrder.status === nextStatus) {
        res.json({ order: existingOrder });
        return;
      }

      const lowStockMap = new Map<number, { productId: number; name: string; stock: number }>();
      const backInStockMap = new Map<number, { productId: number; name: string }>();

      try {
        await dbTransaction(async (tx) => {
          const freshOrder = await dbGet(
            'SELECT id, status, inventory_deducted FROM orders WHERE id = ?',
            [id],
            tx
          );
          if (!freshOrder) {
            throw new RouteReplyError(404, { error: 'Order not found' });
          }

          const freshStatus = String(freshOrder.status) as OrderStatus;
          if (isOrderTerminalStatus(freshStatus)) {
            throw new RouteReplyError(400, {
              errorCode: 'ORDER_STATUS_LOCKED',
              error: 'Order status is locked after completion or cancellation',
            });
          }

          let inventoryDeductedFlag = Number(freshOrder.inventory_deducted ?? 0) === 1 ? 1 : 0;
          const needsDeduction =
            ['Confirmed', 'Preparing', 'Ready', 'Completed'].includes(nextStatus) &&
            inventoryDeductedFlag === 0;
          const needsRestoration = nextStatus === 'Cancelled' && inventoryDeductedFlag === 1;

          if (needsDeduction) {
            for (const item of existingOrder.items) {
              if (!item.productId) continue;
              const pRow = await dbGet('SELECT * FROM products WHERE id = ?', [item.productId], tx);
              if (!pRow) continue;

              const currentStock = Number(pRow.stock_quantity ?? 0);
              const variantStock = parseJsonSafe<Record<string, number>>(
                pRow.variant_stock_json,
                {}
              );
              const variantKey = buildVariantStockKey(item.selectedOptions);

              if (variantKey && Object.prototype.hasOwnProperty.call(variantStock, variantKey)) {
                if (variantStock[variantKey] < item.quantity || currentStock < item.quantity) {
                  throw new RouteReplyError(400, {
                    errorCode: 'INSUFFICIENT_STOCK',
                    error: `Insufficient inventory for ${item.productName}`,
                  });
                }
                variantStock[variantKey] = Math.max(0, variantStock[variantKey] - item.quantity);
              } else if (currentStock < item.quantity) {
                throw new RouteReplyError(400, {
                  errorCode: 'INSUFFICIENT_STOCK',
                  error: `Insufficient inventory for ${item.productName}`,
                });
              }

              const nextStock = Math.max(0, currentStock - item.quantity);
              const nextAvailable = nextStock > 0 && Number(pRow.is_available) === 1 ? 1 : 0;

              await dbRun(
                `UPDATE products
                 SET stock_quantity = ?, variant_stock_json = ?, is_available = ?, updated_at = datetime('now')
                 WHERE id = ?`,
                [nextStock, JSON.stringify(variantStock), nextAvailable, item.productId],
                tx
              );

              const threshold = Number(pRow.low_stock_threshold ?? 3);
              if (nextStock <= threshold) {
                lowStockMap.set(item.productId, {
                  productId: item.productId,
                  name: String(pRow.name),
                  stock: nextStock,
                });
              }
            }
            inventoryDeductedFlag = 1;
          } else if (needsRestoration) {
            for (const item of existingOrder.items) {
              if (!item.productId) continue;
              const pRow = await dbGet('SELECT * FROM products WHERE id = ?', [item.productId], tx);
              if (!pRow) continue;

              const currentStock = Number(pRow.stock_quantity ?? 0);
              const wasAvailable = Number(pRow.is_available) === 1 && currentStock > 0;
              const variantStock = parseJsonSafe<Record<string, number>>(
                pRow.variant_stock_json,
                {}
              );
              const variantKey = buildVariantStockKey(item.selectedOptions);

              if (variantKey && Object.prototype.hasOwnProperty.call(variantStock, variantKey)) {
                variantStock[variantKey] = variantStock[variantKey] + item.quantity;
              }

              const nextStock = currentStock + item.quantity;
              const nextAvailable =
                nextStock > 0 && (Number(pRow.is_available) === 1 || currentStock === 0) ? 1 : 0;

              await dbRun(
                `UPDATE products
                 SET stock_quantity = ?, variant_stock_json = ?, is_available = ?, updated_at = datetime('now')
                 WHERE id = ?`,
                [nextStock, JSON.stringify(variantStock), nextAvailable, item.productId],
                tx
              );

              if (!wasAvailable && nextAvailable === 1) {
                backInStockMap.set(item.productId, {
                  productId: item.productId,
                  name: String(pRow.name),
                });
              }
            }
            inventoryDeductedFlag = 0;
          }

          await dbRun(
            'UPDATE orders SET status = ?, inventory_deducted = ? WHERE id = ?',
            [nextStatus, inventoryDeductedFlag, id],
            tx
          );

          await dbRun(
            'INSERT INTO order_status_history (order_id, status) VALUES (?, ?)',
            [id, nextStatus],
            tx
          );
        });
      } catch (err) {
        if (err instanceof RouteReplyError) {
          res.status(err.status).json(err.body);
          return;
        }
        console.error('Status update failed:', err);
        res.status(500).json({ error: 'Failed to update order status' });
        return;
      }

      // Emit notifications post-commit
      const customerNotif = getOrderStatusNotificationText(
        nextStatus as OrderStatus,
        existingOrder.orderNumber
      );
      if (customerNotif) {
        await createNotification({
          userId: existingOrder.userId,
          ...customerNotif,
          type: 'order',
          referenceId: existingOrder.id,
        });
      }

      for (const alert of lowStockMap.values()) {
        await notifyAdmins({
          titleEn: alert.stock === 0 ? 'Product Out of Stock' : 'Low Stock Warning',
          titleAr: alert.stock === 0 ? 'نفاد مخزون منتج' : 'تنبيه انخفاض المخزون',
          messageEn:
            alert.stock === 0
              ? `"${alert.name}" is now out of stock and marked unavailable.`
              : `"${alert.name}" has only ${alert.stock} units remaining.`,
          messageAr:
            alert.stock === 0
              ? `نفد مخزون المنتج "${alert.name}" وتم إيقاف شرائه تلقائياً.`
              : `الكمية المتبقية من "${alert.name}" هي ${alert.stock} فقط.`,
          type: 'inventory',
          referenceId: alert.productId,
        });
      }

      for (const restocked of backInStockMap.values()) {
        await processProductAvailabilityAlerts(restocked.productId, restocked.name);
      }

      const [updatedOrder] = await getOrdersWithItems('WHERE id = ?', [id]);
      emitAdminOrderEvent({
        type: 'order_updated',
        orderId: id,
        orderNumber: existingOrder.orderNumber,
        customerName: existingOrder.customerName,
        totalAmount: existingOrder.totalAmount,
        timestamp: Date.now(),
      });
      res.json({ order: updatedOrder });
    })
  );

  // Feature 13: Admin Review Moderation
  app.patch(
    '/api/admin/reviews/:id/visibility',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid review ID' });
        return;
      }
      const isHidden = req.body?.isHidden ? 1 : 0;
      const result = await dbRun('UPDATE reviews SET is_hidden = ? WHERE id = ?', [isHidden, id]);
      if (result.changes === 0) {
        res.status(404).json({ error: 'Review not found' });
        return;
      }
      res.json({ ok: true });
    })
  );

  // Feature 15: Admin Coupons Management
  app.get(
    '/api/admin/coupons',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const rows = await dbAll('SELECT * FROM coupons ORDER BY id DESC');
      res.json({ coupons: rows.map(mapCouponRow) });
    })
  );

  app.post(
    '/api/admin/coupons',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const code = String(req.body?.code ?? '').trim().toUpperCase();
      const discountType =
        req.body?.discountType === 'fixed' ? ('fixed' as DiscountType) : ('percentage' as DiscountType);
      const discountValue = Number(req.body?.discountValue);
      const startDate = req.body?.startDate ? String(req.body.startDate).trim() : null;
      const endDate = req.body?.endDate ? String(req.body.endDate).trim() : null;
      const rawMaxUses = req.body?.maxUses;
      let maxUses: number | null = null;
      if (rawMaxUses !== null && rawMaxUses !== undefined && rawMaxUses !== '') {
        const parsedMax = Number(rawMaxUses);
        if (!Number.isFinite(parsedMax) || parsedMax < 1) {
          res.status(400).json({ error: 'Max uses must be a positive integer' });
          return;
        }
        maxUses = Math.floor(parsedMax);
      }
      const rawMinOrder = Number(req.body?.minOrderAmount ?? 0);
      const minOrderAmount = Number.isFinite(rawMinOrder) ? Math.max(0, rawMinOrder) : 0;
      const isActive = req.body?.isActive !== false ? 1 : 0;

      if (!code || !Number.isFinite(discountValue) || discountValue <= 0) {
        res.status(400).json({ error: 'Valid coupon code and positive discount value are required' });
        return;
      }
      if (discountType === 'percentage' && discountValue > 100) {
        res.status(400).json({ error: 'Percentage coupon cannot exceed 100%' });
        return;
      }
      if (startDate && endDate && startDate > endDate) {
        res.status(400).json({ error: 'End date must not be before start date' });
        return;
      }

      const existing = await dbGet('SELECT id FROM coupons WHERE code = ?', [code]);
      if (existing) {
        res.status(409).json({ errorCode: 'COUPON_EXISTS', error: 'Coupon code already exists' });
        return;
      }

      const info = await dbRun(
        `INSERT INTO coupons (code, discount_type, discount_value, start_date, end_date, max_uses, min_order_amount, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          code,
          discountType,
          Number(discountValue.toFixed(2)),
          startDate,
          endDate,
          maxUses,
          Number(minOrderAmount.toFixed(2)),
          isActive,
        ]
      );

      const row = await dbGet('SELECT * FROM coupons WHERE id = ?', [info.lastInsertRowid]);
      res.status(201).json({ coupon: mapCouponRow(row!) });
    })
  );

  app.put(
    '/api/admin/coupons/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid coupon ID' });
        return;
      }
      const code = String(req.body?.code ?? '').trim().toUpperCase();
      const discountType =
        req.body?.discountType === 'fixed' ? ('fixed' as DiscountType) : ('percentage' as DiscountType);
      const discountValue = Number(req.body?.discountValue);
      const startDate = req.body?.startDate ? String(req.body.startDate).trim() : null;
      const endDate = req.body?.endDate ? String(req.body.endDate).trim() : null;
      const rawMaxUses = req.body?.maxUses;
      let maxUses: number | null = null;
      if (rawMaxUses !== null && rawMaxUses !== undefined && rawMaxUses !== '') {
        const parsedMax = Number(rawMaxUses);
        if (!Number.isFinite(parsedMax) || parsedMax < 1) {
          res.status(400).json({ error: 'Max uses must be a positive integer' });
          return;
        }
        maxUses = Math.floor(parsedMax);
      }
      const rawMinOrder = Number(req.body?.minOrderAmount ?? 0);
      const minOrderAmount = Number.isFinite(rawMinOrder) ? Math.max(0, rawMinOrder) : 0;
      const isActive = req.body?.isActive !== false ? 1 : 0;

      if (!code || !Number.isFinite(discountValue) || discountValue <= 0) {
        res.status(400).json({ error: 'Valid coupon code and positive discount value are required' });
        return;
      }
      if (discountType === 'percentage' && discountValue > 100) {
        res.status(400).json({ error: 'Percentage coupon cannot exceed 100%' });
        return;
      }
      if (startDate && endDate && startDate > endDate) {
        res.status(400).json({ error: 'End date must not be before start date' });
        return;
      }

      const duplicate = await dbGet('SELECT id FROM coupons WHERE code = ? AND id != ?', [
        code,
        id,
      ]);
      if (duplicate) {
        res.status(409).json({ errorCode: 'COUPON_EXISTS', error: 'Coupon code already exists' });
        return;
      }

      const result = await dbRun(
        `UPDATE coupons SET
          code = ?, discount_type = ?, discount_value = ?, start_date = ?, end_date = ?,
          max_uses = ?, min_order_amount = ?, is_active = ?
         WHERE id = ?`,
        [
          code,
          discountType,
          Number(discountValue.toFixed(2)),
          startDate,
          endDate,
          maxUses,
          Number(minOrderAmount.toFixed(2)),
          isActive,
          id,
        ]
      );

      if (result.changes === 0) {
        res.status(404).json({ error: 'Coupon not found' });
        return;
      }
      const row = await dbGet('SELECT * FROM coupons WHERE id = ?', [id]);
      res.json({ coupon: mapCouponRow(row!) });
    })
  );

  app.delete(
    '/api/admin/coupons/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid coupon ID' });
        return;
      }
      await dbRun('DELETE FROM coupons WHERE id = ?', [id]);
      res.json({ ok: true });
    })
  );

  // Feature 16: Customer Management
  app.get(
    '/api/admin/customers',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const rows = await dbAll(
        `SELECT u.id, u.email, u.display_name, u.location, u.created_at,
                COUNT(o.id) AS order_count,
                COALESCE(SUM(CASE WHEN o.status = 'Completed' THEN o.total_amount ELSE 0 END), 0) AS total_spent
         FROM users u
         LEFT JOIN orders o ON o.user_id = u.id
         WHERE u.role = 'customer'
         GROUP BY u.id
         ORDER BY datetime(u.created_at) DESC, u.id DESC`
      );

      const customers: CustomerSummary[] = rows.map((r) => ({
        id: Number(r.id),
        email: String(r.email),
        displayName: String(r.display_name),
        location: String(r.location ?? ''),
        createdAt: String(r.created_at),
        orderCount: Number(r.order_count ?? 0),
        totalSpent: Number(Number(r.total_spent ?? 0).toFixed(2)),
      }));

      res.json({ customers });
    })
  );

  app.get(
    '/api/admin/customers/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid customer ID' });
        return;
      }
      const userRow = await dbGet(
        "SELECT id, email, role, display_name, location, created_at FROM users WHERE id = ? AND role = 'customer'",
        [id]
      );

      if (!userRow) {
        res.status(404).json({ error: 'Customer not found' });
        return;
      }

      const orders = await getOrdersWithItems('WHERE user_id = ?', [id]);
      res.json({
        customer: mapUserRow(userRow),
        orders,
      });
    })
  );

  app.get(
    '/api/admin/suggestions',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const rows = await dbAll(
        'SELECT * FROM suggestions ORDER BY datetime(created_at) DESC, id DESC'
      );
      const suggestions: ProductSuggestion[] = rows.map((row) => ({
        id: Number(row.id),
        userId: Number(row.user_id),
        customerName: String(row.customer_name),
        productName: String(row.product_name),
        description: String(row.description),
        referenceImageUrl: String(row.reference_image_url ?? ''),
        additionalInfo: String(row.additional_info ?? ''),
        createdAt: String(row.created_at),
      }));
      res.json({ suggestions });
    })
  );

  app.get(
    '/api/admin/database/download',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const requestedSql = req.query.format === 'sql';
      if (!isRemoteDatabase && !requestedSql) {
        const dbPath = await checkpointLocalDatabase();
        if (fs.existsSync(dbPath)) {
          const buffer = fs.readFileSync(dbPath);
          res.setHeader('Content-Type', 'application/octet-stream');
          res.setHeader('Content-Disposition', 'attachment; filename="store.db"');
          res.send(buffer);
          return;
        }
      }

      const sqlDump = await exportDatabaseSqlDump();
      res.setHeader('Content-Type', 'application/sql; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="qafilah-store-backup.sql"');
      res.send(sqlDump);
    })
  );

  app.post(
    '/api/admin/database/reset',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const password = String(req.body?.password ?? '');
      if (!password) {
        res.status(400).json({ errorCode: 'PASSWORD_REQUIRED' });
        return;
      }

      const row = await dbGet('SELECT id, password_hash, role FROM users WHERE id = ?', [
        req.user!.id,
      ]);
      if (!row || row.role !== 'administrator') {
        res.status(403).json({ errorCode: 'FORBIDDEN' });
        return;
      }
      if (!bcrypt.compareSync(password, String(row.password_hash))) {
        res.status(401).json({ errorCode: 'INVALID_CREDENTIALS' });
        return;
      }

      await resetDatabaseKeepAdmin();
      res.json({ ok: true });
    })
  );

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled server error:', err);
    if (!res.headersSent) {
      res.status(500).json({ errorCode: 'SERVER_ERROR', error: 'Internal server error' });
    }
  });

  return app;
}
