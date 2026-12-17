import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client, type InValue, type Transaction } from '@libsql/client';
import bcrypt from 'bcryptjs';

export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

const tursoUrl = (process.env.TURSO_DATABASE_URL ?? '').trim();
const tursoAuthToken = (process.env.TURSO_AUTH_TOKEN ?? '').trim();
export const isRemoteDatabase = Boolean(tursoUrl);

function createDbClient(): Client {
  if (tursoUrl) {
    return createClient({
      url: tursoUrl,
      authToken: tursoAuthToken || undefined,
    });
  }
  const dbPath = path.join(DATA_DIR, 'store.db');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  return createClient({
    url: `file:${dbPath}`,
  });
}

export const dbClient: Client = createDbClient();

export type DbExecutor = Pick<Client, 'execute'> | Transaction;

export async function dbGet(
  sql: string,
  args: InValue[] = [],
  executor: DbExecutor = dbClient
): Promise<Record<string, unknown> | null> {
  const result = await executor.execute({ sql, args });
  if (result.rows.length === 0) return null;
  return result.rows[0] as unknown as Record<string, unknown>;
}

export async function dbAll(
  sql: string,
  args: InValue[] = [],
  executor: DbExecutor = dbClient
): Promise<Record<string, unknown>[]> {
  const result = await executor.execute({ sql, args });
  return result.rows as unknown as Record<string, unknown>[];
}

export async function dbRun(
  sql: string,
  args: InValue[] = [],
  executor: DbExecutor = dbClient
): Promise<{ changes: number; lastInsertRowid: number }> {
  const result = await executor.execute({ sql, args });
  return {
    changes: Number(result.rowsAffected ?? 0),
    lastInsertRowid:
      result.lastInsertRowid !== undefined && result.lastInsertRowid !== null
        ? Number(result.lastInsertRowid)
        : 0,
  };
}

export async function dbTransaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  const tx = await dbClient.transaction('write');
  try {
    const result = await fn(tx);
    await tx.commit();
    return result;
  } catch (err) {
    try {
      await tx.rollback();
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}

async function hasColumn(tableName: string, columnName: string): Promise<boolean> {
  const cols = await dbAll(`PRAGMA table_info(${tableName})`);
  return cols.some((col) => String(col.name) === columnName);
}

async function addColumnIfMissing(
  tableName: string,
  columnName: string,
  definition: string
): Promise<void> {
  if (!(await hasColumn(tableName, columnName))) {
    await dbClient.execute(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
  }
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS app_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS uploaded_images (
    filename TEXT PRIMARY KEY,
    mime_type TEXT NOT NULL,
    data_base64 TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('customer', 'administrator')) DEFAULT 'customer',
    display_name TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS store_settings (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    name_en TEXT NOT NULL,
    name_ar TEXT NOT NULL,
    description_en TEXT NOT NULL,
    description_ar TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    pickup_address_en TEXT NOT NULL DEFAULT '',
    pickup_address_ar TEXT NOT NULL DEFAULT '',
    logo_url TEXT NOT NULL DEFAULT '',
    currency TEXT NOT NULL DEFAULT 'JOD',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    image_url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    price REAL NOT NULL CHECK(price >= 0),
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    is_available INTEGER NOT NULL DEFAULT 1,
    condition TEXT NOT NULL DEFAULT 'New' CHECK(condition = 'New'),
    images_json TEXT NOT NULL DEFAULT '[]',
    options_json TEXT NOT NULL DEFAULT '[]',
    specifications_json TEXT NOT NULL DEFAULT '[]',
    stock_quantity INTEGER NOT NULL DEFAULT 10,
    variant_stock_json TEXT NOT NULL DEFAULT '{}',
    low_stock_threshold INTEGER NOT NULL DEFAULT 3,
    discount_type TEXT DEFAULT NULL,
    discount_value REAL DEFAULT NULL,
    discount_start TEXT DEFAULT NULL,
    discount_end TEXT DEFAULT NULL,
    discount_enabled INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS cart_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    selected_options_json TEXT NOT NULL DEFAULT '{}',
    options_key TEXT NOT NULL DEFAULT '{}',
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, product_id, options_key)
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_number TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    customer_location TEXT NOT NULL DEFAULT '',
    fulfillment_method TEXT NOT NULL CHECK(fulfillment_method IN ('delivery', 'pickup')),
    delivery_address TEXT NOT NULL DEFAULT '',
    order_notes TEXT NOT NULL DEFAULT '',
    payment_method TEXT NOT NULL DEFAULT 'COD' CHECK(payment_method = 'COD'),
    subtotal_amount REAL NOT NULL DEFAULT 0 CHECK(subtotal_amount >= 0),
    discount_amount REAL NOT NULL DEFAULT 0 CHECK(discount_amount >= 0),
    coupon_code TEXT NOT NULL DEFAULT '',
    total_amount REAL NOT NULL CHECK(total_amount >= 0),
    status TEXT NOT NULL DEFAULT 'New' CHECK(status IN ('New', 'Confirmed', 'Preparing', 'Ready', 'Completed', 'Cancelled')),
    inventory_deducted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
    product_name TEXT NOT NULL,
    product_image TEXT NOT NULL DEFAULT '',
    selected_options_json TEXT NOT NULL DEFAULT '{}',
    unit_price REAL NOT NULL,
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    line_total REAL NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    customer_name TEXT NOT NULL,
    product_name TEXT NOT NULL,
    description TEXT NOT NULL,
    reference_image_url TEXT NOT NULL DEFAULT '',
    additional_info TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS recently_viewed (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    viewed_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, product_id)
  )`,
  `CREATE TABLE IF NOT EXISTS favorites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, product_id)
  )`,
  `CREATE TABLE IF NOT EXISTS search_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    term TEXT NOT NULL COLLATE NOCASE,
    searched_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, term)
  )`,
  `CREATE TABLE IF NOT EXISTS comparison_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, product_id)
  )`,
  `CREATE TABLE IF NOT EXISTS order_status_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK(status IN ('New', 'Confirmed', 'Preparing', 'Ready', 'Completed', 'Cancelled')),
    changed_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title_en TEXT NOT NULL,
    title_ar TEXT NOT NULL,
    message_en TEXT NOT NULL,
    message_ar TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'info',
    reference_id INTEGER DEFAULT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS availability_alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting', 'notified')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    notified_at TEXT DEFAULT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    customer_name TEXT NOT NULL,
    rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
    comment TEXT NOT NULL DEFAULT '',
    is_hidden INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(product_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS coupons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE COLLATE NOCASE,
    discount_type TEXT NOT NULL CHECK(discount_type IN ('percentage', 'fixed')),
    discount_value REAL NOT NULL CHECK(discount_value > 0),
    start_date TEXT DEFAULT NULL,
    end_date TEXT DEFAULT NULL,
    max_uses INTEGER DEFAULT NULL,
    used_count INTEGER NOT NULL DEFAULT 0,
    min_order_amount REAL NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
];

async function runSafeMigrations(): Promise<void> {
  // Additive product columns for existing databases
  await addColumnIfMissing('products', 'specifications_json', "TEXT NOT NULL DEFAULT '[]'");
  await addColumnIfMissing('products', 'stock_quantity', 'INTEGER NOT NULL DEFAULT 10');
  await addColumnIfMissing('products', 'variant_stock_json', "TEXT NOT NULL DEFAULT '{}'");
  await addColumnIfMissing('products', 'low_stock_threshold', 'INTEGER NOT NULL DEFAULT 3');
  await addColumnIfMissing('products', 'discount_type', 'TEXT DEFAULT NULL');
  await addColumnIfMissing('products', 'discount_value', 'REAL DEFAULT NULL');
  await addColumnIfMissing('products', 'discount_start', 'TEXT DEFAULT NULL');
  await addColumnIfMissing('products', 'discount_end', 'TEXT DEFAULT NULL');
  await addColumnIfMissing('products', 'discount_enabled', 'INTEGER NOT NULL DEFAULT 0');

  // Safely upgrade orders table CHECK constraint if created with old 4-status constraint
  const ordersMeta = await dbGet(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'orders'"
  );
  const ordersSql = String(ordersMeta?.sql ?? '');
  if (ordersSql && !ordersSql.includes("'Preparing'")) {
    const hasSubtotal = await hasColumn('orders', 'subtotal_amount');
    const hasDiscount = await hasColumn('orders', 'discount_amount');
    const hasCoupon = await hasColumn('orders', 'coupon_code');
    const hasInv = await hasColumn('orders', 'inventory_deducted');

    await dbClient.execute('PRAGMA foreign_keys = OFF');
    try {
      await dbTransaction(async (tx) => {
        await tx.execute(`CREATE TABLE orders_upgraded (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          order_number TEXT NOT NULL UNIQUE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          customer_name TEXT NOT NULL,
          customer_phone TEXT NOT NULL,
          customer_location TEXT NOT NULL DEFAULT '',
          fulfillment_method TEXT NOT NULL CHECK(fulfillment_method IN ('delivery', 'pickup')),
          delivery_address TEXT NOT NULL DEFAULT '',
          order_notes TEXT NOT NULL DEFAULT '',
          payment_method TEXT NOT NULL DEFAULT 'COD' CHECK(payment_method = 'COD'),
          subtotal_amount REAL NOT NULL DEFAULT 0 CHECK(subtotal_amount >= 0),
          discount_amount REAL NOT NULL DEFAULT 0 CHECK(discount_amount >= 0),
          coupon_code TEXT NOT NULL DEFAULT '',
          total_amount REAL NOT NULL CHECK(total_amount >= 0),
          status TEXT NOT NULL DEFAULT 'New' CHECK(status IN ('New', 'Confirmed', 'Preparing', 'Ready', 'Completed', 'Cancelled')),
          inventory_deducted INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`);

        await tx.execute(`INSERT INTO orders_upgraded (
          id, order_number, user_id, customer_name, customer_phone, customer_location,
          fulfillment_method, delivery_address, order_notes, payment_method,
          subtotal_amount, discount_amount, coupon_code, total_amount, status, inventory_deducted, created_at
        )
        SELECT
          id, order_number, user_id, customer_name, customer_phone, customer_location,
          fulfillment_method, delivery_address, order_notes, payment_method,
          ${hasSubtotal ? 'subtotal_amount' : 'total_amount'},
          ${hasDiscount ? 'discount_amount' : '0'},
          ${hasCoupon ? 'coupon_code' : "''"},
          total_amount,
          status,
          ${hasInv ? 'inventory_deducted' : '0'},
          created_at
        FROM orders`);

        await tx.execute('DROP TABLE orders');
        await tx.execute('ALTER TABLE orders_upgraded RENAME TO orders');
      });
    } finally {
      await dbClient.execute('PRAGMA foreign_keys = ON');
    }
  } else {
    await addColumnIfMissing('orders', 'subtotal_amount', 'REAL NOT NULL DEFAULT 0');
    await addColumnIfMissing('orders', 'discount_amount', 'REAL NOT NULL DEFAULT 0');
    await addColumnIfMissing('orders', 'coupon_code', "TEXT NOT NULL DEFAULT ''");
    await addColumnIfMissing('orders', 'inventory_deducted', 'INTEGER NOT NULL DEFAULT 0');
  }

  // Backfill initial status history for pre-upgrade orders that lack history rows
  await dbRun(`
    INSERT INTO order_status_history (order_id, status, changed_at)
    SELECT o.id, o.status, o.created_at
    FROM orders o
    WHERE NOT EXISTS (
      SELECT 1 FROM order_status_history h WHERE h.order_id = o.id
    )
  `);
}

export async function initializeStoreAndAdmin(): Promise<void> {
  const existingStore = await dbGet('SELECT id FROM store_settings WHERE id = 1');
  if (!existingStore) {
    await dbRun(
      `INSERT INTO store_settings (
        id, name_en, name_ar, description_en, description_ar,
        phone, pickup_address_en, pickup_address_ar, logo_url, currency
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, 'JOD')`,
      [
        'Qafilah Store',
        'متجر قافلة',
        'Modern everyday essentials, delivered directly to your door.',
        'مستلزمات عصرية مختارة بعناية، تصلك مباشرة إلى باب منزلك.',
        '+962 79 000 0000',
        'Amman, Jordan — Main Storefront',
        'عمّان، الأردن — الفرع الرئيسي',
        '/src/assets/images/store_brand_logo_1795028097494.jpg',
      ]
    );
  }

  const adminEmail = (process.env.ADMIN_EMAIL || 'yamandado1@gmail.com').trim().toLowerCase();
  const initialPassword = process.env.ADMIN_INITIAL_PASSWORD || '352012';

  const existingAdmin = await dbGet(
    "SELECT id, email, role FROM users WHERE role = 'administrator' LIMIT 1"
  );

  if (!existingAdmin) {
    const emailTaken = await dbGet('SELECT id FROM users WHERE email = ?', [adminEmail]);
    if (!emailTaken) {
      const passwordHash = bcrypt.hashSync(initialPassword, 10);
      await dbRun(
        `INSERT INTO users (email, password_hash, role, display_name, location)
         VALUES (?, ?, 'administrator', 'seller', '')`,
        [adminEmail, passwordHash]
      );
    }
  }
}

let initPromise: Promise<void> | null = null;

export function ensureDbReady(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      await dbClient.execute('PRAGMA foreign_keys = ON');
      if (!isRemoteDatabase) {
        try {
          await dbClient.execute('PRAGMA journal_mode = WAL');
        } catch {
          // ignore if journal mode cannot be changed
        }
      }
      for (const stmt of SCHEMA_STATEMENTS) {
        await dbClient.execute(stmt);
      }
      await runSafeMigrations();
      await initializeStoreAndAdmin();
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

const DATA_TABLES_TO_CLEAR = [
  'availability_alerts',
  'notifications',
  'order_status_history',
  'order_items',
  'orders',
  'cart_items',
  'favorites',
  'recently_viewed',
  'search_history',
  'comparison_items',
  'reviews',
  'suggestions',
  'coupons',
  'products',
  'categories',
  'uploaded_images',
] as const;

export async function checkpointLocalDatabase(): Promise<string> {
  const dbPath = path.join(DATA_DIR, 'store.db');
  if (!isRemoteDatabase) {
    try {
      await dbClient.execute('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch {
      // ignore if checkpoint unsupported
    }
  }
  return dbPath;
}

export async function resetDatabaseKeepAdmin(): Promise<void> {
  await ensureDbReady();

  await dbTransaction(async (tx) => {
    for (const table of DATA_TABLES_TO_CLEAR) {
      await tx.execute(`DELETE FROM ${table}`);
    }
    await tx.execute("DELETE FROM users WHERE role != 'administrator'");
    try {
      await tx.execute("DELETE FROM sqlite_sequence WHERE name != 'users'");
      await tx.execute(
        "UPDATE sqlite_sequence SET seq = COALESCE((SELECT MAX(id) FROM users), 1) WHERE name = 'users'"
      );
    } catch {
      // ignore if sqlite_sequence does not exist
    }
  });

  if (!isRemoteDatabase) {
    try {
      if (fs.existsSync(UPLOADS_DIR)) {
        for (const entry of fs.readdirSync(UPLOADS_DIR)) {
          fs.rmSync(path.join(UPLOADS_DIR, entry), { recursive: true, force: true });
        }
      }
    } catch {
      // ignore read-only disk
    }
    await checkpointLocalDatabase();
    try {
      await dbClient.execute('VACUUM');
      await checkpointLocalDatabase();
    } catch {
      // ignore if vacuum cannot run
    }
  }
}

function formatSqlValue(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'NULL';
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (value instanceof Uint8Array) {
    return `X'${Buffer.from(value).toString('hex')}'`;
  }
  const str = String(value).replace(/'/g, "''");
  return `'${str}'`;
}

export async function exportDatabaseSqlDump(): Promise<string> {
  await ensureDbReady();
  const tables = await dbAll(
    "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'app_config' ORDER BY rowid ASC"
  );

  const lines: string[] = [
    '-- Qafilah Store Database Backup',
    `-- Generated at ${new Date().toISOString()}`,
    'PRAGMA foreign_keys = OFF;',
    'BEGIN TRANSACTION;',
    '',
  ];

  for (const tbl of tables) {
    const tableName = String(tbl.name);
    const createSql = String(tbl.sql ?? '').trim();
    if (!createSql || !/^[a-zA-Z0-9_]+$/.test(tableName)) continue;

    lines.push(`${createSql.replace(/^CREATE TABLE\s+/i, 'CREATE TABLE IF NOT EXISTS ')};`);
    lines.push(`DELETE FROM "${tableName}";`);

    const rows = await dbAll(`SELECT * FROM "${tableName}"`);
    for (const row of rows) {
      const cols = Object.keys(row);
      if (cols.length === 0) continue;
      const colList = cols.map((c) => `"${c.replace(/"/g, '""')}"`).join(', ');
      const valList = cols.map((c) => formatSqlValue(row[c])).join(', ');
      lines.push(`INSERT INTO "${tableName}" (${colList}) VALUES (${valList});`);
    }
    lines.push('');
  }

  lines.push('COMMIT;');
  lines.push('PRAGMA foreign_keys = ON;');
  return lines.join('\n');
}

