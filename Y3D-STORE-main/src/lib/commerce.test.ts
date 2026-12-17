import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areOptionsEqual,
  canAdminChangeOrderStatus,
  canCustomerCancelOrder,
  CATALOG_PAGE_SIZE,
  computeCartTotals,
  computeEffectiveProductPrice,
  filterProducts,
  findNewlyArrivedOrders,
  formatCurrencyJOD,
  formatUtcDate,
  getAvailableStockForProduct,
  getCartProductQuantities,
  getCustomerCancelLockReason,
  getPaginationSequence,
  hasCartStockConflict,
  isOrderTerminalStatus,
  isSafeImageUrl,
  paginateProducts,
  parseUtcTimestamp,
  sortProducts,
  validateAndComputeCoupon,
  validateCheckoutInput,
  validateEmail,
  validatePassword,
  validateProductOptionsSelection,
} from './commerce.ts';
import type { CartItem, Coupon, OrderStatus, Product } from './types.ts';

function makeProduct(overrides: Partial<Product>): Product {
  return {
    id: 1,
    name: 'Test Item',
    description: 'Description',
    price: 50,
    effectivePrice: 50,
    hasActiveDiscount: false,
    discountPercentage: 0,
    categoryId: 10,
    isAvailable: true,
    stockQuantity: 10,
    variantStock: {},
    lowStockThreshold: 3,
    condition: 'New',
    images: [],
    options: [],
    specifications: [],
    promotion: {
      discountType: null,
      discountValue: null,
      startDate: null,
      endDate: null,
      enabled: false,
    },
    averageRating: 0,
    reviewCount: 0,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    ...overrides,
  };
}

test('validateEmail accepts valid emails and rejects invalid ones', () => {
  assert.equal(validateEmail('customer@example.com'), true);
  assert.equal(validateEmail('  seller@shop.jo  '), true);
  assert.equal(validateEmail('invalid-email'), false);
  assert.equal(validateEmail('user@domain'), false);
  assert.equal(validateEmail(''), false);
});

test('validatePassword enforces required and minimum 6 characters', () => {
  assert.deepEqual(validatePassword(''), { valid: false, reason: 'required' });
  assert.deepEqual(validatePassword('12345'), { valid: false, reason: 'minLength' });
  assert.deepEqual(validatePassword('352012'), { valid: true });
});

test('formatCurrencyJOD formats English and Arabic JOD amounts', () => {
  assert.equal(formatCurrencyJOD(15.5, 'en'), '15.50 JOD');
  assert.equal(formatCurrencyJOD(15.5, 'ar'), '15.50 د.أ');
  assert.equal(formatCurrencyJOD(-4, 'en'), '0.00 JOD');
});

const sampleProducts: Product[] = [
  makeProduct({
    id: 1,
    name: 'Leather Crossbody Bag',
    description: 'Handcrafted full-grain saddle leather with brass clasp.',
    price: 45,
    effectivePrice: 45,
    categoryId: 10,
    createdAt: '2026-11-20 10:00:00',
  }),
  makeProduct({
    id: 2,
    name: 'Ceramic Espresso Set',
    description: 'Kiln-fired matte stoneware cups for morning espresso.',
    price: 18.5,
    effectivePrice: 18.5,
    categoryId: 20,
    isAvailable: false,
    stockQuantity: 0,
    createdAt: '2026-11-22 23:00:00',
  }),
  makeProduct({
    id: 3,
    name: 'Linen Travel Pouch',
    description: 'Breathable organic flax organizer with brass zipper.',
    price: 12,
    effectivePrice: 12,
    categoryId: 10,
    createdAt: '2026-11-24 09:00:00',
  }),
];

test('filterProducts filters accurately by name, description, price range, category, and specific date', () => {
  assert.equal(filterProducts(sampleProducts, { search: 'bag' }).length, 1);
  assert.deepEqual(
    filterProducts(sampleProducts, { search: 'stoneware' }).map((p) => p.id),
    [2]
  );
  assert.deepEqual(
    filterProducts(sampleProducts, { search: '  BRASS ' }).map((p) => p.id),
    [1, 3]
  );
  assert.equal(filterProducts(sampleProducts, { minPrice: 15, maxPrice: 50 }).length, 2);
  assert.equal(filterProducts(sampleProducts, { minPrice: 20 }).map((p) => p.id)[0], 1);
  assert.equal(filterProducts(sampleProducts, { maxPrice: 12 }).map((p) => p.id)[0], 3);
  assert.equal(filterProducts(sampleProducts, { categoryId: 10 }).length, 2);
  assert.deepEqual(
    filterProducts(sampleProducts, { addedDate: '2026-11-22' }).map((p) => p.id),
    [2]
  );
  // UTC 2026-11-22 23:00:00 becomes 2026-11-23 in UTC+3 (tzOffsetMinutes = -180)
  assert.deepEqual(
    filterProducts(sampleProducts, { addedDate: '2026-11-23', tzOffsetMinutes: -180 }).map((p) => p.id),
    [2]
  );
});

test('sortProducts sorts by newest, oldest, price_asc, and price_desc', () => {
  assert.deepEqual(sortProducts(sampleProducts, 'newest').map((p) => p.id), [3, 2, 1]);
  assert.deepEqual(sortProducts(sampleProducts, 'oldest').map((p) => p.id), [1, 2, 3]);
  assert.deepEqual(sortProducts(sampleProducts, 'price_asc').map((p) => p.id), [3, 2, 1]);
  assert.deepEqual(sortProducts(sampleProducts, 'price_desc').map((p) => p.id), [1, 2, 3]);
});

test('paginateProducts splits items into 30-per-page (3x10 grid) chunks and builds sequence', () => {
  assert.equal(CATALOG_PAGE_SIZE, 30);
  const items = Array.from({ length: 65 }, (_, idx) => idx + 1);

  const p1 = paginateProducts(items, 1);
  assert.equal(p1.currentPage, 1);
  assert.equal(p1.totalPages, 3);
  assert.equal(p1.items.length, 30);
  assert.equal(p1.items[0], 1);
  assert.equal(p1.items[29], 30);

  const p2 = paginateProducts(items, 2);
  assert.equal(p2.currentPage, 2);
  assert.equal(p2.items.length, 30);
  assert.equal(p2.items[0], 31);

  const p3 = paginateProducts(items, 99);
  assert.equal(p3.currentPage, 3);
  assert.deepEqual(p3.items, [61, 62, 63, 64, 65]);

  assert.deepEqual(getPaginationSequence(1, 3), [1, 2, 3]);
  assert.deepEqual(getPaginationSequence(5, 10), [1, 'ellipsis', 4, 5, 6, 'ellipsis', 10]);
});

test('computeEffectiveProductPrice computes active percentage and fixed promotions and respects expiry', () => {
  const now = new Date('2026-11-24T12:00:00Z');
  assert.deepEqual(
    computeEffectiveProductPrice(
      100,
      { discountType: 'percentage', discountValue: 20, startDate: '2026-11-01', endDate: '2026-11-30', enabled: true },
      now
    ),
    { originalPrice: 100, finalPrice: 80, hasActiveDiscount: true, discountPercentage: 20 }
  );

  assert.deepEqual(
    computeEffectiveProductPrice(
      100,
      { discountType: 'fixed', discountValue: 65, startDate: '2026-11-01', endDate: '2026-11-30', enabled: true },
      now
    ),
    { originalPrice: 100, finalPrice: 65, hasActiveDiscount: true, discountPercentage: 35 }
  );

  // Expired promotion must not apply
  assert.deepEqual(
    computeEffectiveProductPrice(
      100,
      { discountType: 'percentage', discountValue: 25, startDate: '2026-10-01', endDate: '2026-10-31', enabled: true },
      now
    ),
    { originalPrice: 100, finalPrice: 100, hasActiveDiscount: false, discountPercentage: 0 }
  );
});

test('validateAndComputeCoupon validates expiry, usage limit, minimum order, and calculates totals', () => {
  const now = new Date('2026-11-24T12:00:00Z');
  const baseCoupon: Coupon = {
    id: 1,
    code: 'SAVE10',
    discountType: 'percentage',
    discountValue: 10,
    startDate: '2026-11-01',
    endDate: '2026-12-01',
    maxUses: 5,
    usedCount: 1,
    minOrderAmount: 30,
    isActive: true,
    createdAt: '2026-11-01',
  };

  assert.deepEqual(validateAndComputeCoupon(baseCoupon, 50, now), {
    valid: true,
    discountAmount: 5,
    finalTotal: 45,
  });

  assert.equal(validateAndComputeCoupon(baseCoupon, 20, now).reason, 'MIN_ORDER');
  assert.equal(validateAndComputeCoupon({ ...baseCoupon, usedCount: 5 }, 50, now).reason, 'USAGE_LIMIT');
  assert.equal(validateAndComputeCoupon({ ...baseCoupon, isActive: false }, 50, now).reason, 'INACTIVE');
  assert.equal(validateAndComputeCoupon({ ...baseCoupon, endDate: '2026-11-10' }, 50, now).reason, 'EXPIRED');
});

test('getAvailableStockForProduct checks variation stock when defined and falls back to product stock', () => {
  const prod = makeProduct({
    stockQuantity: 10,
    variantStock: { 'Color:Silver | Size:42mm': 2 },
  });
  assert.equal(getAvailableStockForProduct(prod, { Size: '42mm', Color: 'Silver' }), 2);
  assert.equal(getAvailableStockForProduct(prod, { Color: 'Black' }), 10);
});

test('areOptionsEqual compares option maps regardless of key order', () => {
  assert.equal(areOptionsEqual({ Color: 'Black', Size: 'M' }, { Size: 'M', Color: 'Black' }), true);
  assert.equal(areOptionsEqual({ Color: 'Black', Size: 'M' }, { Color: 'Black', Size: 'L' }), false);
});

test('validateProductOptionsSelection requires every configured option group', () => {
  const groups = [
    { name: 'Color', values: ['Black', 'Sand'] },
    { name: 'Size', values: ['M', 'L'] },
  ];
  assert.deepEqual(validateProductOptionsSelection(groups, { Color: 'Black' }), {
    valid: false,
    missingGroup: 'Size',
  });
  assert.deepEqual(validateProductOptionsSelection(groups, { Color: 'Black', Size: 'M' }), {
    valid: true,
  });
  assert.deepEqual(validateProductOptionsSelection([], {}), { valid: true });
});

test('computeCartTotals computes quantity, total, and flags unavailable items', () => {
  const items: CartItem[] = [
    {
      id: 1,
      productId: 1,
      productName: 'Bag',
      productImage: '',
      price: 45,
      originalPrice: 45,
      hasActiveDiscount: false,
      discountPercentage: 0,
      isAvailable: true,
      availableStock: 5,
      selectedOptions: {},
      quantity: 2,
    },
    {
      id: 2,
      productId: 2,
      productName: 'Set',
      productImage: '',
      price: 18.5,
      originalPrice: 18.5,
      hasActiveDiscount: false,
      discountPercentage: 0,
      isAvailable: false,
      availableStock: 0,
      selectedOptions: {},
      quantity: 1,
    },
  ];
  assert.deepEqual(computeCartTotals(items), {
    totalQuantity: 3,
    totalAmount: 108.5,
    hasUnavailableItems: true,
  });
});

test('validateCheckoutInput requires delivery address only for home delivery', () => {
  assert.deepEqual(
    validateCheckoutInput({
      customerName: 'Lina',
      customerPhone: '0791234567',
      fulfillmentMethod: 'delivery',
      deliveryAddress: '',
    }),
    { valid: false, field: 'deliveryAddress' }
  );

  assert.deepEqual(
    validateCheckoutInput({
      customerName: 'Lina',
      customerPhone: '0791234567',
      fulfillmentMethod: 'pickup',
      deliveryAddress: '',
    }),
    { valid: true }
  );
});

test('parseUtcTimestamp treats SQLite UTC datetime strings as UTC instead of local time', () => {
  const parsed = parseUtcTimestamp('2026-11-24 14:30:00');
  assert.equal(parsed.toISOString(), '2026-11-24T14:30:00.000Z');

  const isoParsed = parseUtcTimestamp('2026-11-24T14:30:00Z');
  assert.equal(isoParsed.toISOString(), '2026-11-24T14:30:00.000Z');

  assert.equal(Number.isNaN(parseUtcTimestamp('invalid-date').getTime()), true);
  assert.equal(formatUtcDate('invalid-date', 'en'), '');
});

test('isSafeImageUrl allows local uploads/assets and http(s) URLs while rejecting unsafe schemes and traversal', () => {
  assert.equal(isSafeImageUrl('/uploads/product-1.png'), true);
  assert.equal(isSafeImageUrl('/src/assets/images/banner.jpg'), true);
  assert.equal(isSafeImageUrl('https://cdn.example.com/img.png'), true);
  assert.equal(isSafeImageUrl('http://localhost:3000/uploads/a.jpg'), true);

  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeImageUrl('file:///etc/passwd'), false);
  assert.equal(isSafeImageUrl('/uploads/../secret.txt'), false);
  assert.equal(isSafeImageUrl('//evil.example.com/x.png'), false);
  assert.equal(isSafeImageUrl(''), false);
});

test('getCartProductQuantities and hasCartStockConflict detect multi-variant aggregate stock overflow', () => {
  const baseCart: CartItem[] = [
    {
      id: 1,
      productId: 42,
      productName: 'Shirt',
      productImage: '',
      price: 20,
      originalPrice: 20,
      hasActiveDiscount: false,
      discountPercentage: 0,
      isAvailable: true,
      availableStock: 2,
      productStockQuantity: 3,
      selectedOptions: { Size: 'M' },
      quantity: 2,
    },
    {
      id: 2,
      productId: 42,
      productName: 'Shirt',
      productImage: '',
      price: 20,
      originalPrice: 20,
      hasActiveDiscount: false,
      discountPercentage: 0,
      isAvailable: true,
      availableStock: 2,
      productStockQuantity: 3,
      selectedOptions: { Size: 'L' },
      quantity: 1,
    },
  ];

  assert.equal(getCartProductQuantities(baseCart).get(42), 3);
  assert.equal(hasCartStockConflict(baseCart), false);
  assert.equal(computeCartTotals(baseCart).hasUnavailableItems, false);

  const overflowingCart: CartItem[] = [
    baseCart[0],
    { ...baseCart[1], quantity: 2 },
  ];
  assert.equal(getCartProductQuantities(overflowingCart).get(42), 4);
  assert.equal(hasCartStockConflict(overflowingCart), true);
  assert.equal(computeCartTotals(overflowingCart).hasUnavailableItems, true);
});

test('order terminal status locks Completed and Cancelled orders while Ready blocks customer cancel', () => {
  const cancellableStatuses: OrderStatus[] = ['New', 'Confirmed', 'Preparing'];
  const terminalStatuses: OrderStatus[] = ['Completed', 'Cancelled'];

  for (const status of cancellableStatuses) {
    assert.equal(isOrderTerminalStatus(status), false);
    assert.equal(getCustomerCancelLockReason(status), null);
    assert.equal(canCustomerCancelOrder(status), true);
    assert.equal(canAdminChangeOrderStatus(status), true);
    assert.equal(canAdminChangeOrderStatus(status, 'Completed'), true);
    assert.equal(canAdminChangeOrderStatus(status, 'Cancelled'), true);
    assert.equal(canAdminChangeOrderStatus(status, status), false);
  }

  // Ready disables customer cancellation, while admin can still finalize to Completed/Cancelled
  assert.equal(isOrderTerminalStatus('Ready'), false);
  assert.equal(getCustomerCancelLockReason('Ready'), 'ready');
  assert.equal(canCustomerCancelOrder('Ready'), false);
  assert.equal(canAdminChangeOrderStatus('Ready'), true);
  assert.equal(canAdminChangeOrderStatus('Ready', 'Completed'), true);
  assert.equal(canAdminChangeOrderStatus('Ready', 'Cancelled'), true);

  for (const status of terminalStatuses) {
    assert.equal(isOrderTerminalStatus(status), true);
    assert.equal(getCustomerCancelLockReason(status), 'terminal');
    assert.equal(canCustomerCancelOrder(status), false);
    assert.equal(canAdminChangeOrderStatus(status), false);
    for (const next of [...cancellableStatuses, 'Ready' as OrderStatus, ...terminalStatuses]) {
      assert.equal(canAdminChangeOrderStatus(status, next), false);
    }
  }
});

test('findNewlyArrivedOrders returns only unseen order IDs idempotently', () => {
  const known = new Set([1, 2]);
  const incoming = [{ id: 3 }, { id: 2 }, { id: 1 }, { id: 4 }];
  assert.deepEqual(
    findNewlyArrivedOrders(known, incoming).map((o) => o.id),
    [3, 4]
  );
  assert.deepEqual(findNewlyArrivedOrders(new Set([1, 2, 3, 4]), incoming), []);
});


