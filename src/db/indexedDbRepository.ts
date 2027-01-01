/**
 * Durable IndexedDB Repository for POS Business-Critical Data
 * 
 * Stores inventory, sales ledger, store profile, receipt sequence, and image metadata
 * in IndexedDB with an ACID-compliant, versioned schema and migration system.
 * 
 * Features:
 * - Versioned schema (v1 -> v2) with forward-compatible migrations
 * - Multi-store persistence: products, sales, profile, receipt_sequence, image_metadata, meta
 * - Atomic sales completion: inventory updates and ledger appending in a single transaction
 * - Clear storage-health diagnostic checks and quota monitoring
 * - Safe, idempotent migration from localStorage that NEVER automatically wipes valid data
 * - Corruption recovery and repair path for damaged stores or partial payloads
 */

import {
  DraftSaleTransaction,
  Product,
  SaleTransaction,
  Shelf,
  StockMovement,
  StockMovementReason,
  UserProfile,
} from '../types';
import { parseReceiptNumber } from '../utils/receiptNumber';
import { consumeSimulatedFault } from './__testFaultInjection';
import {
  PRODUCTS_STORAGE_KEY,
  SALES_STORAGE_KEY,
  SALES_STORAGE_MIRROR_KEY,
  PROFILE_STORAGE_KEY,
  PROFILE_BACKUP_KEY,
  OWNER_NAME_BACKUP_KEY,
  STORE_NAME_BACKUP_KEY,
  CLEAN_SLATE_KEY,
  RECEIPT_SEQUENCE_KEY,
} from '../utils/storageKeys';

export const REPOSITORY_DB_NAME = 'stockapp_pos_db';
export const REPOSITORY_DB_VERSION = 4;

// Object Store Names
export const STORE_PRODUCTS = 'products';
export const STORE_SALES = 'sales';
export const STORE_PROFILE = 'profile';
export const STORE_RECEIPT_SEQUENCE = 'receipt_sequence';
export const STORE_IMAGE_METADATA = 'image_metadata';
export const STORE_STOCK_MOVEMENTS = 'stock_movements';
export const STORE_SHELVES = 'shelves';
export const STORE_META = 'meta';

// Migration & Health Keys
export const MIGRATION_FLAG_KEY = 'localStorage_migrated';
export const LOCALSTORAGE_MIGRATED_FLAG = 'stockapp_idb_migrated_v2';
export const SCHEMA_VERSION_KEY = 'schema_version';

export interface ImageMetadataRecord {
  id: string; // productId or 'profile_avatar'
  sizeBytes?: number;
  mimeType?: string;
  updatedAt: number;
  width?: number;
  height?: number;
}

export interface ReceiptSequenceRecord {
  key: string; // 'last_sequence'
  value: number;
  updatedAt: number;
}

export interface ProfileRecord {
  key: string; // 'current_profile'
  profile: UserProfile;
  updatedAt: number;
}

export interface SaleExecutionResult {
  success: boolean;
  transaction?: SaleTransaction;
  updatedProducts?: Product[];
  error?: string;
  isQuotaError?: boolean;
}

export interface VoidSaleResult {
  success: boolean;
  updatedSales?: SaleTransaction[];
  updatedProducts?: Product[];
  voidedSale?: SaleTransaction;
  error?: string;
  isQuotaError?: boolean;
}

export interface CompleteSaleOptions {
  db?: IDBDatabase;
}

export interface ProductMutationResult {
  success: boolean;
  error?: string;
  isQuotaError?: boolean;
}

export interface ProductWriteOptions {
  reason?: StockMovementReason;
  note?: string;
  refId?: string;
  skipMovement?: boolean;
}

export interface StorageHealthReport {
  status: 'healthy' | 'warning' | 'degraded' | 'critical';
  checkedAt: number;
  database: {
    name: string;
    version: number;
    isOpen: boolean;
    latencyMs: number;
  };
  quota: {
    supported: boolean;
    usageBytes: number;
    quotaBytes: number;
    percentUsed: number;
    formattedUsage: string;
    formattedQuota: string;
    isNearLimit: boolean;
    isExceeded: boolean;
  };
  stores: {
    productsCount: number;
    salesCount: number;
    profileConfigured: boolean;
    receiptSequence: number;
    imageCount: number;
  };
  issues: string[];
  recommendations: string[];
}

export interface CorruptionRecoveryResult {
  success: boolean;
  salvagedProducts: number;
  salvagedSales: number;
  repairedReceiptSequence: number;
  discardedCorruptCount: number;
  repairedStores: string[];
  details: string[];
}

let cachedDBInstance: IDBDatabase | null = null;
let dbOpenPromise: Promise<IDBDatabase> | null = null;
let movementIdSeq = 0;

function createStockMovementId(): string {
  movementIdSeq = (movementIdSeq + 1) % 1000000;
  return `mov_${Date.now()}_${movementIdSeq}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Returns the IndexedDB factory (from window or globalThis).
 */
export function getIDBFactory(): IDBFactory | undefined {
  if (typeof window !== 'undefined' && window.indexedDB) {
    return window.indexedDB;
  }
  if (typeof globalThis !== 'undefined' && (globalThis as any).indexedDB) {
    return (globalThis as any).indexedDB;
  }
  return undefined;
}

/**
 * Returns whether IndexedDB is supported in the current runtime environment.
 */
export function isIndexedDBAvailable(): boolean {
  return Boolean(getIDBFactory());
}

/**
 * Helper to test whether an error is a QuotaExceeded error.
 */
export function isQuotaExceededError(err: unknown): boolean {
  if (!err) return false;
  const msg = String((err as any)?.message || err).toLowerCase();
  const name = String((err as any)?.name || '').toLowerCase();
  return (
    name.includes('quota') ||
    name.includes('quotaexceedederror') ||
    msg.includes('quota') ||
    msg.includes('storage full') ||
    msg.includes('exceeded')
  );
}

/**
 * Format bytes to readable string (KB, MB, GB).
 */
export function formatBytes(bytes: number): string {
  if (bytes <= 0 || isNaN(bytes)) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  const val = bytes / Math.pow(1024, i);
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

/**
 * Initializes and opens the IndexedDB database instance with a versioned schema.
 * Supports upgrade paths from v0 -> v1 -> v2 seamlessly.
 */
export async function openRepositoryDB(customDbName?: string): Promise<IDBDatabase> {
  const dbName = customDbName || REPOSITORY_DB_NAME;

  if (!customDbName && cachedDBInstance) {
    return cachedDBInstance;
  }

  if (!customDbName && dbOpenPromise) {
    return dbOpenPromise;
  }

  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    const idb = getIDBFactory();
    if (!idb) {
      return reject(new Error('IndexedDB is not available in this environment.'));
    }

    try {
      const request = idb.open(dbName, REPOSITORY_DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        const oldVersion = event.oldVersion;

        // Version 1: Core Stores (Products, Sales, Meta)
        if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
          const productStore = db.createObjectStore(STORE_PRODUCTS, { keyPath: 'id' });
          productStore.createIndex('sku', 'sku', { unique: false });
          productStore.createIndex('category', 'category', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_SALES)) {
          const salesStore = db.createObjectStore(STORE_SALES, { keyPath: 'id' });
          salesStore.createIndex('timestamp', 'timestamp', { unique: false });
          salesStore.createIndex('transactionNumber', 'transactionNumber', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }

        // Version 2: Profile, Receipt Sequence, Image Metadata
        if (!db.objectStoreNames.contains(STORE_PROFILE)) {
          db.createObjectStore(STORE_PROFILE, { keyPath: 'key' });
        }

        if (!db.objectStoreNames.contains(STORE_RECEIPT_SEQUENCE)) {
          db.createObjectStore(STORE_RECEIPT_SEQUENCE, { keyPath: 'key' });
        }

        if (!db.objectStoreNames.contains(STORE_IMAGE_METADATA)) {
          const imgStore = db.createObjectStore(STORE_IMAGE_METADATA, { keyPath: 'id' });
          imgStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }

        // Version 3: Append-only Stock Movement Ledger
        if (!db.objectStoreNames.contains(STORE_STOCK_MOVEMENTS)) {
          const movementStore = db.createObjectStore(STORE_STOCK_MOVEMENTS, { keyPath: 'id' });
          movementStore.createIndex('productId', 'productId', { unique: false });
          movementStore.createIndex('createdAt', 'createdAt', { unique: false });
        }

        // Version 4: Custom User-Created Shelves / Folders
        if (!db.objectStoreNames.contains(STORE_SHELVES)) {
          const shelvesStore = db.createObjectStore(STORE_SHELVES, { keyPath: 'id' });
          shelvesStore.createIndex('name', 'name', { unique: false });
        }

        // Record schema upgrade in meta store & seed shelves from existing products
        const tx = (event.target as IDBOpenDBRequest).transaction;
        if (tx) {
          if (oldVersion < 4 && db.objectStoreNames.contains(STORE_PRODUCTS) && db.objectStoreNames.contains(STORE_SHELVES)) {
            try {
              const prodStore = tx.objectStore(STORE_PRODUCTS);
              const shelvesStore = tx.objectStore(STORE_SHELVES);
              const existingShelvesReq = shelvesStore.getAll();
              existingShelvesReq.onsuccess = () => {
                const seenNames = new Set<string>(
                  ((existingShelvesReq.result || []) as Shelf[])
                    .filter((s) => s && typeof s.name === 'string')
                    .map((s) => s.name.trim().toLowerCase())
                );
                const allProdsReq = prodStore.getAll();
                allProdsReq.onsuccess = () => {
                  const prods = (allProdsReq.result || []) as Product[];
                  const now = Date.now();
                  let offset = 0;
                  for (const p of prods) {
                    const name = (p?.category || '').trim();
                    if (!name) continue;
                    const key = name.toLowerCase();
                    if (seenNames.has(key)) continue;
                    seenNames.add(key);
                    shelvesStore.put({
                      id: `shelf_${now}_${offset++}_${Math.random().toString(36).slice(2, 7)}`,
                      name,
                      createdAt: now + offset,
                    } as Shelf);
                  }
                };
              };
            } catch (e) {
              console.warn('Non-fatal: could not seed shelves during v4 upgrade:', e);
            }
          }

          try {
            const metaStore = tx.objectStore(STORE_META);
            metaStore.put({
              key: SCHEMA_VERSION_KEY,
              version: REPOSITORY_DB_VERSION,
              migratedFromVersion: oldVersion,
              upgradedAt: Date.now(),
            });
          } catch (e) {
            console.warn('Non-fatal: could not log schema_version upgrade in meta store:', e);
          }
        }
      };

      request.onsuccess = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        db.onversionchange = () => {
          db.close();
          if (cachedDBInstance === db) {
            cachedDBInstance = null;
          }
        };

        if (!customDbName) {
          cachedDBInstance = db;
        }
        resolve(db);
      };

      request.onerror = (event) => {
        const err = (event.target as IDBOpenDBRequest).error;
        reject(err || new Error('Failed to open IndexedDB repository.'));
      };

      request.onblocked = () => {
        console.warn('Database open blocked by existing connection.');
      };
    } catch (err) {
      reject(err);
    }
  });

  if (!customDbName) {
    dbOpenPromise = promise;
  }

  return promise;
}

/**
 * Closes the cached database instance (useful for clean teardown in tests).
 */
export function closeRepositoryDB(): void {
  if (cachedDBInstance) {
    cachedDBInstance.close();
    cachedDBInstance = null;
  }
  dbOpenPromise = null;
}

/* =========================================================================
   PRODUCTS REPOSITORY
   ========================================================================= */

/**
 * Retrieves all products from IndexedDB.
 */
export async function getAllProducts(overrideDb?: IDBDatabase): Promise<Product[]> {
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
        return resolve([]);
      }
      const tx = db.transaction([STORE_PRODUCTS], 'readonly');
      const store = tx.objectStore(STORE_PRODUCTS);
      const req = store.getAll();

      req.onsuccess = () => {
        resolve(req.result || []);
      };

      req.onerror = () => {
        console.error('Failed to retrieve products from IndexedDB:', req.error);
        resolve([]);
      };
    } catch (err) {
      console.error('Error initiating products query:', err);
      resolve([]);
    }
  });
}

/**
 * Saves all products in a single read-write transaction in IndexedDB.
 */
export async function saveAllProducts(
  products: Product[],
  overrideDb?: IDBDatabase
): Promise<boolean> {
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
        return resolve(false);
      }
      const tx = db.transaction([STORE_PRODUCTS], 'readwrite');
      const store = tx.objectStore(STORE_PRODUCTS);

      store.clear();
      for (const prod of products) {
        const { imageUrl: _ignoredImageUrl, ...rest } = prod;
        store.put(rest as Product);
      }

      tx.oncomplete = () => resolve(true);
      tx.onabort = () => resolve(false);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/**
 * Inserts or updates a single product record in IndexedDB and appends a
 * corresponding stock movement ('initial', 'restock', or 'adjustment') in the same transaction.
 */
export async function putProduct(
  product: Product,
  overrideDb?: IDBDatabase,
  options?: ProductWriteOptions
): Promise<ProductMutationResult> {
  if (!product || !product.id || !String(product.id).trim()) {
    return {
      success: false,
      error: 'Invalid product record: missing product ID.',
    };
  }

  const normalizedStock = Number(product.stock);
  if (!Number.isFinite(normalizedStock) || normalizedStock < 0) {
    return {
      success: false,
      error: 'Invalid stock quantity: stock cannot be negative.',
    };
  }

  let db: IDBDatabase;
  try {
    db = overrideDb || (await openRepositoryDB());
  } catch (err: any) {
    const isQuota = isQuotaExceededError(err);
    return {
      success: false,
      isQuotaError: isQuota,
      error: isQuota
        ? 'Storage quota exceeded: product was not saved.'
        : err?.message || 'Failed to open IndexedDB repository.',
    };
  }

  return new Promise<ProductMutationResult>((resolve) => {
    let settled = false;
    const safeResolve = (res: ProductMutationResult) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    try {
      if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
        return safeResolve({
          success: false,
          error: 'Products object store is missing in IndexedDB.',
        });
      }

      if (consumeSimulatedFault('product_write_quota_error')) {
        return safeResolve({
          success: false,
          isQuotaError: true,
          error: 'Storage quota exceeded: product was not saved.',
        });
      }

      if (consumeSimulatedFault('product_write_error')) {
        return safeResolve({
          success: false,
          error: 'Simulated storage write error: product was not saved.',
        });
      }

      const hasMovementStore = db.objectStoreNames.contains(STORE_STOCK_MOVEMENTS);
      const hasShelvesStore = db.objectStoreNames.contains(STORE_SHELVES);
      const stores = [STORE_PRODUCTS];
      if (hasMovementStore) stores.push(STORE_STOCK_MOVEMENTS);
      if (hasShelvesStore) stores.push(STORE_SHELVES);

      const txOptions: IDBTransactionOptions = { durability: 'strict' };
      let tx: IDBTransaction;
      try {
        tx = db.transaction(stores, 'readwrite', txOptions);
      } catch {
        tx = db.transaction(stores, 'readwrite');
      }

      tx.oncomplete = () => safeResolve({ success: true });

      tx.onabort = (event) => {
        const txError = tx.error || (event.target as IDBTransaction)?.error;
        const isQuota = isQuotaExceededError(txError);
        safeResolve({
          success: false,
          isQuotaError: isQuota,
          error: isQuota
            ? 'Storage quota exceeded: product was not saved.'
            : txError?.message || 'Transaction aborted: product was not saved.',
        });
      };

      tx.onerror = (event) => {
        const reqError = (event.target as IDBRequest)?.error || tx.error;
        const isQuota = isQuotaExceededError(reqError);
        safeResolve({
          success: false,
          isQuotaError: isQuota,
          error: isQuota
            ? 'Storage quota exceeded: product was not saved.'
            : reqError?.message || 'Storage write failure: product was not saved.',
        });
      };

      const store = tx.objectStore(STORE_PRODUCTS);
      const movementStore = hasMovementStore ? tx.objectStore(STORE_STOCK_MOVEMENTS) : null;
      const shelvesStore = hasShelvesStore ? tx.objectStore(STORE_SHELVES) : null;
      const { imageUrl: _ignoredImageUrl, ...restProduct } = product;
      const cleanProduct: Product = {
        ...restProduct,
        category: (restProduct.category || 'General').trim() || 'General',
        stock: normalizedStock,
      };

      const existingReq = store.get(cleanProduct.id);
      existingReq.onsuccess = () => {
        const existing = existingReq.result as Product | undefined;
        store.put(cleanProduct);

        if (shelvesStore) {
          const shelvesReq = shelvesStore.getAll();
          shelvesReq.onsuccess = () => {
            const existingShelves = (shelvesReq.result || []) as Shelf[];
            const targetKey = cleanProduct.category.trim().toLowerCase();
            if (!existingShelves.some((s) => s.name.trim().toLowerCase() === targetKey)) {
              shelvesStore.put({
                id: `shelf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                name: cleanProduct.category,
                createdAt: Date.now(),
              } as Shelf);
            }
          };
        }

        if (movementStore && !options?.skipMovement) {
          if (!existing) {
            const movement: StockMovement = {
              id: createStockMovementId(),
              productId: cleanProduct.id,
              productName: cleanProduct.name,
              delta: normalizedStock,
              stockAfter: normalizedStock,
              reason: options?.reason || 'initial',
              ...(options?.refId ? { refId: options.refId } : {}),
              note: options?.note || 'Initial stock',
              createdAt: Date.now(),
            };
            movementStore.put(movement);
          } else {
            const oldStock = Number(existing.stock) || 0;
            if (normalizedStock !== oldStock) {
              const delta = normalizedStock - oldStock;
              const reason: StockMovementReason =
                options?.reason || (delta > 0 ? 'restock' : 'adjustment');
              const movement: StockMovement = {
                id: createStockMovementId(),
                productId: cleanProduct.id,
                productName: cleanProduct.name,
                delta,
                stockAfter: normalizedStock,
                reason,
                ...(options?.refId ? { refId: options.refId } : {}),
                ...(options?.note ? { note: options.note } : {}),
                createdAt: Date.now(),
              };
              movementStore.put(movement);
            }
          }
        }
      };
    } catch (err: any) {
      const isQuota = isQuotaExceededError(err);
      safeResolve({
        success: false,
        isQuotaError: isQuota,
        error: isQuota
          ? 'Storage quota exceeded: product was not saved.'
          : err?.message || 'Database write error: product was not saved.',
      });
    }
  });
}

/**
 * Inserts or updates multiple product records in ONE IndexedDB read-write transaction
 * and logs initial/restock/adjustment movements in the same transaction.
 */
export async function putProducts(
  products: Product[],
  overrideDb?: IDBDatabase,
  options?: ProductWriteOptions
): Promise<ProductMutationResult> {
  if (!Array.isArray(products)) {
    return {
      success: false,
      error: 'Invalid products payload: expected an array.',
    };
  }

  for (const prod of products) {
    if (!prod || !prod.id || !String(prod.id).trim()) {
      return {
        success: false,
        error: 'Invalid product record in batch: missing product ID.',
      };
    }
    const stockNum = Number(prod.stock);
    if (!Number.isFinite(stockNum) || stockNum < 0) {
      return {
        success: false,
        error: `Invalid stock quantity for "${prod.name || prod.id}": stock cannot be negative.`,
      };
    }
  }

  let db: IDBDatabase;
  try {
    db = overrideDb || (await openRepositoryDB());
  } catch (err: any) {
    const isQuota = isQuotaExceededError(err);
    return {
      success: false,
      isQuotaError: isQuota,
      error: isQuota
        ? 'Storage quota exceeded: products were not saved.'
        : err?.message || 'Failed to open IndexedDB repository.',
    };
  }

  return new Promise<ProductMutationResult>((resolve) => {
    let settled = false;
    const safeResolve = (res: ProductMutationResult) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    try {
      if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
        return safeResolve({
          success: false,
          error: 'Products object store is missing in IndexedDB.',
        });
      }

      if (consumeSimulatedFault('product_write_quota_error')) {
        return safeResolve({
          success: false,
          isQuotaError: true,
          error: 'Storage quota exceeded: products were not saved.',
        });
      }

      if (consumeSimulatedFault('product_write_error')) {
        return safeResolve({
          success: false,
          error: 'Simulated storage write error: products were not saved.',
        });
      }

      if (products.length === 0) {
        return safeResolve({ success: true });
      }

      const hasMovementStore = db.objectStoreNames.contains(STORE_STOCK_MOVEMENTS);
      const hasShelvesStore = db.objectStoreNames.contains(STORE_SHELVES);
      const stores = [STORE_PRODUCTS];
      if (hasMovementStore) stores.push(STORE_STOCK_MOVEMENTS);
      if (hasShelvesStore) stores.push(STORE_SHELVES);

      const txOptions: IDBTransactionOptions = { durability: 'strict' };
      let tx: IDBTransaction;
      try {
        tx = db.transaction(stores, 'readwrite', txOptions);
      } catch {
        tx = db.transaction(stores, 'readwrite');
      }

      tx.oncomplete = () => safeResolve({ success: true });

      tx.onabort = (event) => {
        const txError = tx.error || (event.target as IDBTransaction)?.error;
        const isQuota = isQuotaExceededError(txError);
        safeResolve({
          success: false,
          isQuotaError: isQuota,
          error: isQuota
            ? 'Storage quota exceeded: batch product save aborted.'
            : txError?.message || 'Transaction aborted: batch product save failed.',
        });
      };

      tx.onerror = (event) => {
        const reqError = (event.target as IDBRequest)?.error || tx.error;
        const isQuota = isQuotaExceededError(reqError);
        safeResolve({
          success: false,
          isQuotaError: isQuota,
          error: isQuota
            ? 'Storage quota exceeded: batch product save failed.'
            : reqError?.message || 'Storage write failure: batch product save failed.',
        });
      };

      const store = tx.objectStore(STORE_PRODUCTS);
      const movementStore = hasMovementStore ? tx.objectStore(STORE_STOCK_MOVEMENTS) : null;
      const shelvesStore = hasShelvesStore ? tx.objectStore(STORE_SHELVES) : null;
      const baseTs = Date.now();
      const knownShelfKeys = new Set<string>();

      const processAt = (idx: number) => {
        if (idx >= products.length) return;
        const prod = products[idx];
        const normalizedStock = Number(prod.stock);
        const { imageUrl: _ignoredImageUrl, ...restProduct } = prod;
        const cleanCategory = (restProduct.category || 'General').trim() || 'General';
        const cleanProduct: Product = {
          ...restProduct,
          category: cleanCategory,
          stock: normalizedStock,
        };

        if (shelvesStore) {
          const catKey = cleanCategory.toLowerCase();
          if (!knownShelfKeys.has(catKey)) {
            knownShelfKeys.add(catKey);
            shelvesStore.put({
              id: `shelf_${baseTs}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
              name: cleanCategory,
              createdAt: baseTs + idx,
            } as Shelf);
          }
        }

        const existingReq = store.get(cleanProduct.id);
        existingReq.onsuccess = () => {
          const existing = existingReq.result as Product | undefined;
          store.put(cleanProduct);

          if (movementStore && !options?.skipMovement) {
            if (!existing) {
              const movement: StockMovement = {
                id: createStockMovementId(),
                productId: cleanProduct.id,
                productName: cleanProduct.name,
                delta: normalizedStock,
                stockAfter: normalizedStock,
                reason: options?.reason || 'initial',
                ...(options?.refId ? { refId: options.refId } : {}),
                note: options?.note || 'Initial stock',
                createdAt: baseTs + idx,
              };
              movementStore.put(movement);
            } else {
              const oldStock = Number(existing.stock) || 0;
              if (normalizedStock !== oldStock) {
                const delta = normalizedStock - oldStock;
                const reason: StockMovementReason =
                  options?.reason || (delta > 0 ? 'restock' : 'adjustment');
                const movement: StockMovement = {
                  id: createStockMovementId(),
                  productId: cleanProduct.id,
                  productName: cleanProduct.name,
                  delta,
                  stockAfter: normalizedStock,
                  reason,
                  ...(options?.refId ? { refId: options.refId } : {}),
                  ...(options?.note ? { note: options.note } : {}),
                  createdAt: baseTs + idx,
                };
                movementStore.put(movement);
              }
            }
          }

          processAt(idx + 1);
        };
      };

      if (shelvesStore) {
        const shelvesReq = shelvesStore.getAll();
        shelvesReq.onsuccess = () => {
          for (const s of (shelvesReq.result || []) as Shelf[]) {
            if (s?.name) knownShelfKeys.add(s.name.trim().toLowerCase());
          }
          processAt(0);
        };
      } else {
        processAt(0);
      }
    } catch (err: any) {
      const isQuota = isQuotaExceededError(err);
      safeResolve({
        success: false,
        isQuotaError: isQuota,
        error: isQuota
          ? 'Storage quota exceeded: batch product save failed.'
          : err?.message || 'Database write error: batch product save failed.',
      });
    }
  });
}

/**
 * Deletes a single product record (and its image metadata) from IndexedDB
 * and appends a final 'product_deleted' stock movement in the same transaction.
 */
export async function deleteProduct(
  productId: string,
  overrideDb?: IDBDatabase,
  options?: ProductWriteOptions
): Promise<ProductMutationResult> {
  if (!productId || !String(productId).trim()) {
    return {
      success: false,
      error: 'Invalid product ID for deletion.',
    };
  }

  let db: IDBDatabase;
  try {
    db = overrideDb || (await openRepositoryDB());
  } catch (err: any) {
    const isQuota = isQuotaExceededError(err);
    return {
      success: false,
      isQuotaError: isQuota,
      error: isQuota
        ? 'Storage quota exceeded while deleting product.'
        : err?.message || 'Failed to open IndexedDB repository.',
    };
  }

  return new Promise<ProductMutationResult>((resolve) => {
    let settled = false;
    const safeResolve = (res: ProductMutationResult) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    try {
      if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
        return safeResolve({
          success: false,
          error: 'Products object store is missing in IndexedDB.',
        });
      }

      if (consumeSimulatedFault('product_write_quota_error')) {
        return safeResolve({
          success: false,
          isQuotaError: true,
          error: 'Storage quota exceeded: failed to delete product.',
        });
      }

      if (consumeSimulatedFault('product_write_error')) {
        return safeResolve({
          success: false,
          error: 'Simulated storage error: failed to delete product.',
        });
      }

      const stores = [STORE_PRODUCTS];
      const hasImgMeta = db.objectStoreNames.contains(STORE_IMAGE_METADATA);
      const hasMovementStore = db.objectStoreNames.contains(STORE_STOCK_MOVEMENTS);
      if (hasImgMeta) stores.push(STORE_IMAGE_METADATA);
      if (hasMovementStore) stores.push(STORE_STOCK_MOVEMENTS);

      const txOptions: IDBTransactionOptions = { durability: 'strict' };
      let tx: IDBTransaction;
      try {
        tx = db.transaction(stores, 'readwrite', txOptions);
      } catch {
        tx = db.transaction(stores, 'readwrite');
      }

      tx.oncomplete = () => safeResolve({ success: true });

      tx.onabort = (event) => {
        const txError = tx.error || (event.target as IDBTransaction)?.error;
        const isQuota = isQuotaExceededError(txError);
        safeResolve({
          success: false,
          isQuotaError: isQuota,
          error: isQuota
            ? 'Storage quota exceeded: failed to delete product.'
            : txError?.message || 'Transaction aborted: failed to delete product.',
        });
      };

      tx.onerror = (event) => {
        const reqError = (event.target as IDBRequest)?.error || tx.error;
        const isQuota = isQuotaExceededError(reqError);
        safeResolve({
          success: false,
          isQuotaError: isQuota,
          error: isQuota
            ? 'Storage quota exceeded: failed to delete product.'
            : reqError?.message || 'Storage write failure: failed to delete product.',
        });
      };

      const productsStore = tx.objectStore(STORE_PRODUCTS);
      const movementStore = hasMovementStore ? tx.objectStore(STORE_STOCK_MOVEMENTS) : null;

      const existingReq = productsStore.get(productId);
      existingReq.onsuccess = () => {
        const existing = existingReq.result as Product | undefined;

        if (existing && movementStore && !options?.skipMovement) {
          const prevStock = Number(existing.stock);
          const safePrev = Number.isFinite(prevStock) ? prevStock : 0;
          const movement: StockMovement = {
            id: createStockMovementId(),
            productId: existing.id,
            productName: existing.name,
            delta: safePrev === 0 ? 0 : -safePrev,
            stockAfter: 0,
            reason: 'product_deleted',
            ...(options?.refId ? { refId: options.refId } : {}),
            note: options?.note || 'Product deleted',
            createdAt: Date.now(),
          };
          movementStore.put(movement);
        }

        productsStore.delete(productId);
        if (hasImgMeta) {
          tx.objectStore(STORE_IMAGE_METADATA).delete(productId);
        }
      };
    } catch (err: any) {
      const isQuota = isQuotaExceededError(err);
      safeResolve({
        success: false,
        isQuotaError: isQuota,
        error: isQuota
          ? 'Storage quota exceeded: failed to delete product.'
          : err?.message || 'Database error: failed to delete product.',
      });
    }
  });
}

/* =========================================================================
   STOCK MOVEMENTS LEDGER (APPEND-ONLY)
   ========================================================================= */

/**
 * Retrieves all stock movement records ordered newest first.
 */
export async function getAllStockMovements(
  overrideDb?: IDBDatabase
): Promise<StockMovement[]> {
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_STOCK_MOVEMENTS)) {
        return resolve([]);
      }
      const tx = db.transaction([STORE_STOCK_MOVEMENTS], 'readonly');
      const store = tx.objectStore(STORE_STOCK_MOVEMENTS);
      const req = store.getAll();

      req.onsuccess = () => {
        const records = ((req.result || []) as StockMovement[]).slice();
        records.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        resolve(records);
      };

      req.onerror = () => {
        console.error('Failed to retrieve stock movements from IndexedDB:', req.error);
        resolve([]);
      };
    } catch (err) {
      console.error('Error initiating stock movements query:', err);
      resolve([]);
    }
  });
}

/**
 * Retrieves stock movement records for a single product ordered newest first.
 */
export async function getStockMovementsByProduct(
  productId: string,
  overrideDb?: IDBDatabase
): Promise<StockMovement[]> {
  if (!productId) return [];
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_STOCK_MOVEMENTS)) {
        return resolve([]);
      }
      const tx = db.transaction([STORE_STOCK_MOVEMENTS], 'readonly');
      const store = tx.objectStore(STORE_STOCK_MOVEMENTS);

      const handleResult = (items: StockMovement[]) => {
        const sorted = items.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        resolve(sorted);
      };

      if (store.indexNames.contains('productId')) {
        const index = store.index('productId');
        const req = index.getAll(IDBKeyRange.only(productId));
        req.onsuccess = () => handleResult((req.result || []) as StockMovement[]);
        req.onerror = () => {
          console.error('Failed to query stock movements by productId:', req.error);
          resolve([]);
        };
      } else {
        const req = store.getAll();
        req.onsuccess = () => {
          const filtered = ((req.result || []) as StockMovement[]).filter(
            (m) => m.productId === productId
          );
          handleResult(filtered);
        };
        req.onerror = () => resolve([]);
      }
    } catch (err) {
      console.error('Error querying stock movements by product:', err);
      resolve([]);
    }
  });
}

/* =========================================================================
   SALES REPOSITORY
   ========================================================================= */

/**
 * Retrieves all sales from IndexedDB ordered newest first.
 */
export async function getAllSales(overrideDb?: IDBDatabase): Promise<SaleTransaction[]> {
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_SALES)) {
        return resolve([]);
      }
      const tx = db.transaction([STORE_SALES], 'readonly');
      const store = tx.objectStore(STORE_SALES);
      const req = store.getAll();

      req.onsuccess = () => {
        const records: SaleTransaction[] = req.result || [];
        records.sort((a, b) => {
          const timeA = a.createdAt || new Date(a.timestamp).getTime() || 0;
          const timeB = b.createdAt || new Date(b.timestamp).getTime() || 0;
          return timeB - timeA;
        });
        resolve(records);
      };

      req.onerror = () => {
        console.error('Failed to retrieve sales from IndexedDB:', req.error);
        resolve([]);
      };
    } catch (err) {
      console.error('Error initiating sales query:', err);
      resolve([]);
    }
  });
}

/**
 * Saves all sales in a single read-write transaction in IndexedDB.
 */
export async function saveAllSales(
  sales: SaleTransaction[],
  overrideDb?: IDBDatabase
): Promise<boolean> {
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_SALES)) {
        return resolve(false);
      }
      const tx = db.transaction([STORE_SALES], 'readwrite');
      const store = tx.objectStore(STORE_SALES);

      store.clear();
      for (const sale of sales) {
        store.put(sale);
      }

      tx.oncomplete = () => resolve(true);
      tx.onabort = () => resolve(false);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/* =========================================================================
   STORE PROFILE REPOSITORY
   ========================================================================= */

export async function getProfileFromIDB(overrideDb?: IDBDatabase): Promise<UserProfile | null> {
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_PROFILE)) {
        return resolve(null);
      }
      const tx = db.transaction([STORE_PROFILE], 'readonly');
      const store = tx.objectStore(STORE_PROFILE);
      const req = store.get('current_profile');

      req.onsuccess = () => {
        resolve(req.result?.profile || null);
      };

      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveProfileToIDB(
  profile: UserProfile,
  overrideDb?: IDBDatabase
): Promise<boolean> {
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_PROFILE)) {
        return resolve(false);
      }
      const tx = db.transaction([STORE_PROFILE], 'readwrite');
      const store = tx.objectStore(STORE_PROFILE);
      const { avatarUrl, ...cleanProfile } = profile;

      store.put({
        key: 'current_profile',
        profile: cleanProfile,
        updatedAt: Date.now(),
      });

      tx.oncomplete = () => resolve(true);
      tx.onabort = () => resolve(false);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/* =========================================================================
   RECEIPT SEQUENCE REPOSITORY
   ========================================================================= */

export async function getReceiptSequenceFromIDB(overrideDb?: IDBDatabase): Promise<number> {
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_RECEIPT_SEQUENCE)) {
        return resolve(0);
      }
      const tx = db.transaction([STORE_RECEIPT_SEQUENCE], 'readonly');
      const store = tx.objectStore(STORE_RECEIPT_SEQUENCE);
      const req = store.get('last_sequence');

      req.onsuccess = () => {
        const val = req.result?.value;
        resolve(typeof val === 'number' && !isNaN(val) ? val : 0);
      };

      req.onerror = () => resolve(0);
    } catch {
      resolve(0);
    }
  });
}

export async function saveReceiptSequenceToIDB(
  seq: number,
  overrideDb?: IDBDatabase
): Promise<boolean> {
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_RECEIPT_SEQUENCE)) {
        return resolve(false);
      }
      const tx = db.transaction([STORE_RECEIPT_SEQUENCE], 'readwrite');
      const store = tx.objectStore(STORE_RECEIPT_SEQUENCE);

      store.put({
        key: 'last_sequence',
        value: seq,
        updatedAt: Date.now(),
      });

      tx.oncomplete = () => resolve(true);
      tx.onabort = () => resolve(false);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/**
 * Atomically increments and returns the next monotonic receipt sequence in IndexedDB.
 */
export async function incrementReceiptSequenceInIDB(overrideDb?: IDBDatabase): Promise<number> {
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve, reject) => {
    try {
      if (!db.objectStoreNames.contains(STORE_RECEIPT_SEQUENCE)) {
        return resolve(1);
      }
      const tx = db.transaction([STORE_RECEIPT_SEQUENCE], 'readwrite');
      const store = tx.objectStore(STORE_RECEIPT_SEQUENCE);
      const getReq = store.get('last_sequence');

      getReq.onsuccess = () => {
        const currentVal =
          getReq.result?.value && typeof getReq.result.value === 'number'
            ? getReq.result.value
            : 0;
        const nextVal = currentVal + 1;
        store.put({
          key: 'last_sequence',
          value: nextVal,
          updatedAt: Date.now(),
        });
        tx.oncomplete = () => resolve(nextVal);
      };

      getReq.onerror = () => reject(getReq.error);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(new Error('Sequence increment aborted'));
    } catch (err) {
      reject(err);
    }
  });
}

/* =========================================================================
   IMAGE METADATA REPOSITORY
   ========================================================================= */

export async function getImageMetadataFromIDB(
  id: string,
  overrideDb?: IDBDatabase
): Promise<ImageMetadataRecord | null> {
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_IMAGE_METADATA)) {
        return resolve(null);
      }
      const tx = db.transaction([STORE_IMAGE_METADATA], 'readonly');
      const store = tx.objectStore(STORE_IMAGE_METADATA);
      const req = store.get(id);

      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveImageMetadataToIDB(
  record: ImageMetadataRecord,
  overrideDb?: IDBDatabase
): Promise<boolean> {
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_IMAGE_METADATA)) {
        return resolve(false);
      }
      const tx = db.transaction([STORE_IMAGE_METADATA], 'readwrite');
      const store = tx.objectStore(STORE_IMAGE_METADATA);

      store.put(record);

      tx.oncomplete = () => resolve(true);
      tx.onabort = () => resolve(false);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function getAllImageMetadataFromIDB(
  overrideDb?: IDBDatabase
): Promise<ImageMetadataRecord[]> {
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_IMAGE_METADATA)) {
        return resolve([]);
      }
      const tx = db.transaction([STORE_IMAGE_METADATA], 'readonly');
      const store = tx.objectStore(STORE_IMAGE_METADATA);
      const req = store.getAll();

      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function deleteImageMetadataFromIDB(
  id: string,
  overrideDb?: IDBDatabase
): Promise<boolean> {
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_IMAGE_METADATA)) {
        return resolve(true);
      }
      const tx = db.transaction([STORE_IMAGE_METADATA], 'readwrite');
      const store = tx.objectStore(STORE_IMAGE_METADATA);
      store.delete(id);

      tx.oncomplete = () => resolve(true);
      tx.onabort = () => resolve(false);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/* =========================================================================
   TRANSACTIONAL SALE COMPLETION (ACID)
   ========================================================================= */

/**
 * Completes a sale transaction atomically:
 * Updates inventory AND appends the sale ledger in a single IndexedDB read-write transaction.
 * 
 * ACID guarantees:
 * - Either BOTH persist or NEITHER persists.
 * - Even after an app crash, forced close, or quota error, uncommitted transactions are rolled back.
 * - Guarded against duplicate submissions via database-level checks.
 * - Supports simulated failures between writes to rigorously prove atomic rollback.
 */
export async function completeSaleTransactionInIDB(
  draftTransaction: DraftSaleTransaction,
  options?: CompleteSaleOptions
): Promise<SaleExecutionResult> {
  if (!draftTransaction || !draftTransaction.id || !String(draftTransaction.id).trim()) {
    return {
      success: false,
      error: 'Invalid sale transaction: missing transaction ID.',
    };
  }

  if (!Array.isArray(draftTransaction.items) || draftTransaction.items.length === 0) {
    return {
      success: false,
      error: 'Cannot complete sale: cart has no items.',
    };
  }

  // Group quantities per productId for strict transactional validation, deduction & movement logging
  const qtyByProduct = new Map<string, { qty: number; itemName: string }>();
  for (const item of draftTransaction.items) {
    const qty = Number(item.quantity);
    if (!item.productId || !Number.isFinite(qty) || qty <= 0) {
      return {
        success: false,
        error: `Invalid quantity for "${item.name || item.productId}".`,
      };
    }
    const existing = qtyByProduct.get(item.productId);
    if (existing) {
      existing.qty += qty;
    } else {
      qtyByProduct.set(item.productId, { qty, itemName: item.name });
    }
  }

  let db: IDBDatabase;
  try {
    db = options?.db || (await openRepositoryDB());
  } catch (err: any) {
    const isQuota = isQuotaExceededError(err);
    return {
      success: false,
      isQuotaError: isQuota,
      error: isQuota
        ? 'Storage quota exceeded: database connection failed.'
        : err?.message || 'Failed to open IndexedDB repository.',
    };
  }

  return new Promise<SaleExecutionResult>((resolve) => {
    let hasResolved = false;

    const safeResolve = (result: SaleExecutionResult) => {
      if (!hasResolved) {
        hasResolved = true;
        resolve(result);
      }
    };

    try {
      // Step 1: Open ONE read-write transaction spanning products, sales, stock_movements, and receipt_sequence
      const hasMovementStore = db.objectStoreNames.contains(STORE_STOCK_MOVEMENTS);
      const hasSeqStore = db.objectStoreNames.contains(STORE_RECEIPT_SEQUENCE);
      const storesToInclude = [STORE_PRODUCTS, STORE_SALES];
      if (hasMovementStore) {
        storesToInclude.push(STORE_STOCK_MOVEMENTS);
      }
      if (hasSeqStore) {
        storesToInclude.push(STORE_RECEIPT_SEQUENCE);
      }

      const txOptions: IDBTransactionOptions = { durability: 'strict' };
      let tx: IDBTransaction;
      try {
        tx = db.transaction(storesToInclude, 'readwrite', txOptions);
      } catch {
        tx = db.transaction(storesToInclude, 'readwrite');
      }

      const productsStore = tx.objectStore(STORE_PRODUCTS);
      const salesStore = tx.objectStore(STORE_SALES);
      const movementStore = hasMovementStore ? tx.objectStore(STORE_STOCK_MOVEMENTS) : null;
      const seqStore = hasSeqStore ? tx.objectStore(STORE_RECEIPT_SEQUENCE) : null;

      let committedTransaction: SaleTransaction | undefined;
      let committedUpdatedProducts: Product[] = [];
      let pendingAbortResult: SaleExecutionResult | null = null;

      const abortTransaction = (result: SaleExecutionResult) => {
        if (!pendingAbortResult) {
          pendingAbortResult = result;
        }
        try {
          tx.abort();
        } catch {
          safeResolve(pendingAbortResult);
        }
      };

      tx.oncomplete = () => {
        safeResolve({
          success: true,
          transaction: committedTransaction,
          updatedProducts: committedUpdatedProducts,
        });
      };

      tx.onabort = (event) => {
        if (pendingAbortResult) {
          safeResolve(pendingAbortResult);
          return;
        }
        const txError = tx.error || (event.target as IDBTransaction)?.error;
        const isQuota = isQuotaExceededError(txError);
        safeResolve({
          success: false,
          isQuotaError: isQuota,
          error: isQuota
            ? 'Storage quota exceeded: cannot complete sale. Neither inventory nor sale was saved. Please export a backup.'
            : txError?.message ||
              'Transaction aborted: neither inventory nor sale was saved.',
        });
      };

      tx.onerror = (event) => {
        if (pendingAbortResult) {
          return;
        }
        const reqError = (event.target as IDBRequest)?.error;
        const isQuota = isQuotaExceededError(reqError);
        abortTransaction({
          success: false,
          isQuotaError: isQuota,
          error: isQuota
            ? 'Storage quota exceeded: cannot complete sale. Neither inventory nor sale was saved.'
            : reqError?.message || 'Storage write failure: transaction rolled back.',
        });
      };

      // Step 2: Duplicate submission check within the active transaction
      const duplicateCheckReq = salesStore.get(draftTransaction.id);

      duplicateCheckReq.onsuccess = () => {
        if (duplicateCheckReq.result) {
          abortTransaction({
            success: false,
            error: `Duplicate sale submission: Transaction "${draftTransaction.id}" has already been processed.`,
          });
          return;
        }

        // Step 3: Test-only quota fault injection
        if (consumeSimulatedFault('sale_quota_error')) {
          abortTransaction({
            success: false,
            isQuotaError: true,
            error: 'Storage quota exceeded: could not save transaction. Neither inventory nor sale was saved.',
          });
          return;
        }

        const soldEntries = Array.from(qtyByProduct.entries());
        const liveProductsMap = new Map<string, Product>();
        let seqFromStore = 0;
        let maxSalesSeq = 0;
        const existingTxNumbers = new Set<string>();

        const commitAfterReads = () => {
          // Step 4: Verify every sold product against live IndexedDB stock without silent clamping
          const pendingWrites: Array<{
            productId: string;
            updatedProduct: Product;
            qty: number;
            newStock: number;
          }> = [];

          for (const [productId, { qty, itemName }] of soldEntries) {
            const liveProd = liveProductsMap.get(productId);
            const liveStock = liveProd ? Number(liveProd.stock) : NaN;
            if (!liveProd || !Number.isFinite(liveStock) || liveStock < 0 || liveStock - qty < 0) {
              abortTransaction({
                success: false,
                error: `Cannot complete sale: "${
                  liveProd?.name || itemName
                }" has insufficient stock (available: ${
                  Number.isFinite(liveStock) ? liveStock : 0
                }, requested: ${qty}).`,
              });
              return;
            }

            const newStock = liveStock - qty;
            const { imageUrl: _ignoredImageUrl, ...cleanLive } = liveProd;
            pendingWrites.push({
              productId,
              updatedProduct: {
                ...(cleanLive as Product),
                stock: newStock,
              },
              qty,
              newStock,
            });
          }

          // Step 5: Allocate monotonic SA-XX receipt number inside this atomic transaction
          const highestExistingSeq = Math.max(seqFromStore, maxSalesSeq);
          let nextSeq = highestExistingSeq + 1;
          let assignedTxNumber = `SA-${String(nextSeq).padStart(2, '0')}`;
          while (existingTxNumbers.has(assignedTxNumber.toUpperCase())) {
            nextSeq += 1;
            assignedTxNumber = `SA-${String(nextSeq).padStart(2, '0')}`;
          }

          const {
            voidedAt: _ignoredVoidedAt,
            voidReason: _ignoredVoidReason,
            ...cleanDraft
          } = draftTransaction;

          committedTransaction = {
            ...cleanDraft,
            transactionNumber: assignedTxNumber,
            status: 'completed',
          };

          // Step 6: Write post-commit product records to productsStore
          committedUpdatedProducts = [];
          for (const entry of pendingWrites) {
            productsStore.put(entry.updatedProduct);
            committedUpdatedProducts.push(entry.updatedProduct);
          }

          // Step 7: Test-only fault injection between inventory and ledger writes
          if (consumeSimulatedFault('sale_failure_between_writes')) {
            abortTransaction({
              success: false,
              error: 'Simulated failure between inventory and ledger writes: transaction rolled back.',
            });
            return;
          }

          // Step 8: Append committed sale to ledger, write 'sale' stock movements, and persist receipt sequence
          salesStore.add(committedTransaction);

          if (movementStore) {
            const baseTs =
              typeof committedTransaction.createdAt === 'number' &&
              Number.isFinite(committedTransaction.createdAt)
                ? committedTransaction.createdAt
                : Date.now();
            pendingWrites.forEach((entry, idx) => {
              const movement: StockMovement = {
                id: createStockMovementId(),
                productId: entry.productId,
                productName: entry.updatedProduct.name,
                delta: -entry.qty,
                stockAfter: entry.newStock,
                reason: 'sale',
                refId: committedTransaction!.id,
                note: assignedTxNumber,
                createdAt: baseTs + idx,
              };
              movementStore.put(movement);
            });
          }

          if (seqStore) {
            seqStore.put({
              key: 'last_sequence',
              value: nextSeq,
              updatedAt: Date.now(),
            });
          }
        };

        // Schedule all transactional reads (live products, existing sales for max SA-N, receipt sequence)
        let pendingReads = soldEntries.length + 1 + (seqStore ? 1 : 0);
        const onReadFinished = () => {
          pendingReads -= 1;
          if (pendingReads === 0) {
            commitAfterReads();
          }
        };

        for (const [productId] of soldEntries) {
          const prodReq = productsStore.get(productId);
          prodReq.onsuccess = () => {
            if (prodReq.result) {
              liveProductsMap.set(productId, prodReq.result as Product);
            }
            onReadFinished();
          };
        }

        const allSalesReq = salesStore.getAll();
        allSalesReq.onsuccess = () => {
          const allSales = (allSalesReq.result || []) as SaleTransaction[];
          for (const s of allSales) {
            if (!s) continue;
            if (s.transactionNumber) {
              existingTxNumbers.add(s.transactionNumber.toUpperCase());
              const parsed = parseReceiptNumber(s.transactionNumber);
              if (parsed !== null && parsed > maxSalesSeq) {
                maxSalesSeq = parsed;
              }
            }
          }
          onReadFinished();
        };

        if (seqStore) {
          const seqReq = seqStore.get('last_sequence');
          seqReq.onsuccess = () => {
            const rawVal = seqReq.result?.value;
            const parsedVal = typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal > 0 ? Math.floor(rawVal) : 0;
            seqFromStore = parsedVal;
            onReadFinished();
          };
        }
      };

      duplicateCheckReq.onerror = () => {
        abortTransaction({
          success: false,
          error: 'Failed to verify transaction uniqueness in database.',
        });
      };
    } catch (err: any) {
      const isQuota = isQuotaExceededError(err);
      safeResolve({
        success: false,
        isQuotaError: isQuota,
        error: isQuota
          ? 'Storage quota exceeded: database transaction could not start.'
          : err?.message || 'Database error: failed to initiate transaction.',
      });
    }
  });
}

/**
 * Safely voids a sale transaction (never hard-deleting it or altering its receipt number)
 * and optionally restores shelf stock read from the live IndexedDB products store,
 * all within a single atomic read-write IndexedDB transaction.
 * Rejects empty reasons and refuses to void an already-voided sale.
 */
export async function voidSaleTransactionInIDB(
  transactionId: string,
  reason: string,
  restoreStock = false,
  overrideDb?: IDBDatabase
): Promise<VoidSaleResult> {
  if (!transactionId || !String(transactionId).trim()) {
    return {
      success: false,
      error: 'Invalid sale transaction ID.',
    };
  }

  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (!trimmedReason) {
    return {
      success: false,
      error: 'A void reason is required.',
    };
  }

  let db: IDBDatabase;
  try {
    db = overrideDb || (await openRepositoryDB());
  } catch (err: any) {
    const isQuota = isQuotaExceededError(err);
    return {
      success: false,
      isQuotaError: isQuota,
      error: isQuota
        ? 'Storage quota exceeded: failed to open database.'
        : err?.message || 'Failed to open IndexedDB repository.',
    };
  }

  return new Promise<VoidSaleResult>((resolve) => {
    let settled = false;
    const safeResolve = (res: VoidSaleResult) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    try {
      if (
        !db.objectStoreNames.contains(STORE_SALES) ||
        !db.objectStoreNames.contains(STORE_PRODUCTS)
      ) {
        return safeResolve({
          success: false,
          error: 'Required IndexedDB object stores are missing.',
        });
      }

      const hasMovementStore = db.objectStoreNames.contains(STORE_STOCK_MOVEMENTS);
      const storesToLock = hasMovementStore
        ? [STORE_PRODUCTS, STORE_SALES, STORE_STOCK_MOVEMENTS]
        : [STORE_PRODUCTS, STORE_SALES];

      const txOptions: IDBTransactionOptions = { durability: 'strict' };
      let tx: IDBTransaction;
      try {
        tx = db.transaction(storesToLock, 'readwrite', txOptions);
      } catch {
        tx = db.transaction(storesToLock, 'readwrite');
      }

      const productsStore = tx.objectStore(STORE_PRODUCTS);
      const salesStore = tx.objectStore(STORE_SALES);
      const movementStore = hasMovementStore ? tx.objectStore(STORE_STOCK_MOVEMENTS) : null;

      let rejectionError: string | null = null;
      let voidedSale: SaleTransaction | undefined;
      let latestSales: SaleTransaction[] | undefined;
      let latestProducts: Product[] | undefined;

      tx.oncomplete = () => {
        if (rejectionError) {
          safeResolve({
            success: false,
            error: rejectionError,
          });
          return;
        }
        safeResolve({
          success: true,
          updatedSales: latestSales,
          updatedProducts: latestProducts,
          voidedSale,
        });
      };

      tx.onabort = (event) => {
        const txError = tx.error || (event.target as IDBTransaction)?.error;
        const isQuota = isQuotaExceededError(txError);
        safeResolve({
          success: false,
          isQuotaError: isQuota,
          error:
            rejectionError ||
            (isQuota
              ? 'Storage quota exceeded: void transaction rolled back.'
              : txError?.message || 'Transaction aborted: failed to void sale.'),
        });
      };

      tx.onerror = (event) => {
        const reqError = (event.target as IDBRequest)?.error || tx.error;
        const isQuota = isQuotaExceededError(reqError);
        safeResolve({
          success: false,
          isQuotaError: isQuota,
          error:
            rejectionError ||
            (isQuota
              ? 'Storage quota exceeded: failed to void sale.'
              : reqError?.message || 'Storage error: failed to void sale.'),
        });
      };

      const readFinalSnapshots = () => {
        const allSalesReq = salesStore.getAll();
        allSalesReq.onsuccess = () => {
          const records = ((allSalesReq.result || []) as SaleTransaction[]).slice();
          records.sort((a, b) => {
            const timeA = a.createdAt || new Date(a.timestamp).getTime() || 0;
            const timeB = b.createdAt || new Date(b.timestamp).getTime() || 0;
            return timeB - timeA;
          });
          latestSales = records;
        };

        const allProdsReq = productsStore.getAll();
        allProdsReq.onsuccess = () => {
          latestProducts = ((allProdsReq.result || []) as Product[]).slice();
        };
      };

      const getSaleReq = salesStore.get(transactionId);
      getSaleReq.onsuccess = () => {
        const existingSale = getSaleReq.result as SaleTransaction | undefined;
        if (!existingSale) {
          rejectionError = 'Sale transaction not found.';
          try {
            tx.abort();
          } catch {
            // ignore
          }
          safeResolve({ success: false, error: rejectionError });
          return;
        }

        if (existingSale.status === 'voided') {
          rejectionError = 'Sale transaction is already voided.';
          try {
            tx.abort();
          } catch {
            // ignore
          }
          safeResolve({ success: false, error: rejectionError });
          return;
        }

        voidedSale = {
          ...existingSale,
          status: 'voided',
          voidedAt: Date.now(),
          voidReason: trimmedReason,
        };
        salesStore.put(voidedSale);

        if (restoreStock && Array.isArray(existingSale.items) && existingSale.items.length > 0) {
          const qtyByProduct = new Map<string, number>();
          for (const item of existingSale.items) {
            if (item && item.productId && Number(item.quantity) > 0) {
              qtyByProduct.set(
                item.productId,
                (qtyByProduct.get(item.productId) || 0) + Number(item.quantity)
              );
            }
          }

          if (qtyByProduct.size === 0) {
            readFinalSnapshots();
            return;
          }

          let remaining = qtyByProduct.size;
          let movementOffset = 0;
          const voidTs = Date.now();
          for (const [productId, qtyToRestore] of qtyByProduct.entries()) {
            const prodReq = productsStore.get(productId);
            prodReq.onsuccess = () => {
              const liveProduct = prodReq.result as Product | undefined;
              if (liveProduct) {
                const { imageUrl: _ignoredImageUrl, ...cleanProd } = liveProduct;
                const currentStock = Number(cleanProd.stock);
                const safeCurrent = Number.isFinite(currentStock) ? currentStock : 0;
                const nextStock = safeCurrent + qtyToRestore;
                productsStore.put({
                  ...(cleanProd as Product),
                  stock: nextStock,
                });

                if (movementStore) {
                  const movement: StockMovement = {
                    id: createStockMovementId(),
                    productId: cleanProd.id,
                    productName: cleanProd.name,
                    delta: qtyToRestore,
                    stockAfter: nextStock,
                    reason: 'void',
                    refId: existingSale.id,
                    note: trimmedReason,
                    createdAt: voidTs + movementOffset++,
                  };
                  movementStore.put(movement);
                }
              }
              remaining -= 1;
              if (remaining === 0) {
                readFinalSnapshots();
              }
            };
          }
        } else {
          readFinalSnapshots();
        }
      };
    } catch (err: any) {
      const isQuota = isQuotaExceededError(err);
      safeResolve({
        success: false,
        isQuotaError: isQuota,
        error: isQuota
          ? 'Storage quota exceeded: failed to void sale.'
          : err?.message || 'Storage error: failed to void sale.',
      });
    }
  });
}

/**
 * Deletes multiple sales from history in a single IndexedDB transaction.
 */
export async function clearSalesTransactionsInIDB(
  saleIdsToDelete: string[],
  currentSales: SaleTransaction[],
  overrideDb?: IDBDatabase
): Promise<{ success: boolean; updatedSales: SaleTransaction[]; error?: string }> {
  if (!saleIdsToDelete || saleIdsToDelete.length === 0) {
    return { success: true, updatedSales: currentSales };
  }

  const idSet = new Set(saleIdsToDelete);
  const nextSales = currentSales.filter((s) => !idSet.has(s.id));

  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_SALES], 'readwrite');
      const salesStore = tx.objectStore(STORE_SALES);

      for (const id of saleIdsToDelete) {
        salesStore.delete(id);
      }

      tx.oncomplete = () => {
        resolve({
          success: true,
          updatedSales: nextSales,
        });
      };

      tx.onabort = () => {
        resolve({
          success: false,
          updatedSales: currentSales,
          error: 'Storage transaction aborted.',
        });
      };

      tx.onerror = () => {
        resolve({
          success: false,
          updatedSales: currentSales,
          error: 'Storage error while clearing sales.',
        });
      };
    } catch (err: any) {
      resolve({
        success: false,
        updatedSales: currentSales,
        error: err?.message || 'Storage error while clearing sales.',
      });
    }
  });
}

/* =========================================================================
   SAFE, IDEMPOTENT MIGRATION SYSTEM (PRESERVES DATA EVEN IF MARKERS MISSING)
   ========================================================================= */

/**
 * Migrates existing business-critical data from localStorage into IndexedDB once,
 * safely and idempotently in a single atomic transaction.
 * 
 * CRITICAL RULE: Does NOT automatically wipe valid data merely because one marker key is missing!
 * If IndexedDB or localStorage contains valid products, sales, profile, or sequences,
 * they are preserved, merged, and protected.
 */
/**
 * Returns whether localStorage-to-IndexedDB migration has already completed
 * (checked via IndexedDB meta store first, then localStorage flag).
 */
export async function hasCompletedMigration(overrideDb?: IDBDatabase): Promise<boolean> {
  const alreadyMigratedInStorage =
    typeof localStorage !== 'undefined' &&
    localStorage.getItem(LOCALSTORAGE_MIGRATED_FLAG) === 'true';

  if (alreadyMigratedInStorage) {
    return true;
  }

  try {
    const db = overrideDb || (await openRepositoryDB());
    return await new Promise<boolean>((resolve) => {
      try {
        if (!db.objectStoreNames.contains(STORE_META)) return resolve(false);
        const tx = db.transaction([STORE_META], 'readonly');
        const store = tx.objectStore(STORE_META);
        const req = store.get(MIGRATION_FLAG_KEY);
        req.onsuccess = () => resolve(Boolean(req.result && req.result.value === true));
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  } catch {
    return false;
  }
}

/**
 * Atomically restores all primary store data (products, sales, profile, sequence, meta)
 * in a single IndexedDB read-write transaction.
 */
export async function restoreAllDataInIDB(
  payload: {
    products: Product[];
    sales: SaleTransaction[];
    stockMovements?: StockMovement[];
    shelves?: Shelf[];
    profile?: UserProfile | null;
    receiptSequence?: number;
  },
  overrideDb?: IDBDatabase
): Promise<ProductMutationResult> {
  let db: IDBDatabase;
  try {
    db = overrideDb || (await openRepositoryDB());
  } catch (err: any) {
    const isQuota = isQuotaExceededError(err);
    return {
      success: false,
      isQuotaError: isQuota,
      error: isQuota
        ? 'Storage quota exceeded: failed to open IndexedDB for restore.'
        : err?.message || 'Failed to open IndexedDB repository.',
    };
  }

  return new Promise<ProductMutationResult>((resolve) => {
    let settled = false;
    const safeResolve = (res: ProductMutationResult) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    try {
      const storesToLock = [
        STORE_PRODUCTS,
        STORE_SALES,
        STORE_STOCK_MOVEMENTS,
        STORE_SHELVES,
        STORE_PROFILE,
        STORE_RECEIPT_SEQUENCE,
        STORE_META,
      ].filter((s) => db.objectStoreNames.contains(s));

      if (!storesToLock.includes(STORE_PRODUCTS) || !storesToLock.includes(STORE_SALES)) {
        return safeResolve({
          success: false,
          error: 'Required IndexedDB stores are missing.',
        });
      }

      if (consumeSimulatedFault('product_write_quota_error')) {
        return safeResolve({
          success: false,
          isQuotaError: true,
          error: 'Storage quota exceeded during backup restore.',
        });
      }

      if (consumeSimulatedFault('restore_write_error')) {
        return safeResolve({
          success: false,
          error: 'Simulated storage write error during backup restore.',
        });
      }

      const txOptions: IDBTransactionOptions = { durability: 'strict' };
      let tx: IDBTransaction;
      try {
        tx = db.transaction(storesToLock, 'readwrite', txOptions);
      } catch {
        tx = db.transaction(storesToLock, 'readwrite');
      }

      tx.oncomplete = () => safeResolve({ success: true });

      tx.onabort = (event) => {
        const txError = tx.error || (event.target as IDBTransaction)?.error;
        const isQuota = isQuotaExceededError(txError);
        safeResolve({
          success: false,
          isQuotaError: isQuota,
          error: isQuota
            ? 'Storage quota exceeded: restore transaction rolled back.'
            : txError?.message || 'Restore transaction aborted.',
        });
      };

      tx.onerror = (event) => {
        const reqError = (event.target as IDBRequest)?.error || tx.error;
        const isQuota = isQuotaExceededError(reqError);
        safeResolve({
          success: false,
          isQuotaError: isQuota,
          error: isQuota
            ? 'Storage quota exceeded: restore failed.'
            : reqError?.message || 'Restore write error.',
        });
      };

      const prodStore = tx.objectStore(STORE_PRODUCTS);
      prodStore.clear();
      for (const p of payload.products) {
        const { imageUrl: _ignoredImageUrl, ...cleanProd } = p;
        prodStore.put(cleanProd as Product);
      }

      const salesStore = tx.objectStore(STORE_SALES);
      salesStore.clear();
      for (const s of payload.sales) {
        salesStore.put(s);
      }

      if (db.objectStoreNames.contains(STORE_STOCK_MOVEMENTS)) {
        const movementStore = tx.objectStore(STORE_STOCK_MOVEMENTS);
        movementStore.clear();
        for (const m of payload.stockMovements || []) {
          movementStore.put(m);
        }
      }

      if (db.objectStoreNames.contains(STORE_SHELVES)) {
        const shelvesStore = tx.objectStore(STORE_SHELVES);
        shelvesStore.clear();
        const seenKeys = new Set<string>();
        const now = Date.now();
        let seq = 0;

        for (const shelf of payload.shelves || []) {
          const trimmed = (shelf?.name || '').trim();
          if (!trimmed) continue;
          const key = trimmed.toLowerCase();
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          shelvesStore.put({
            id: shelf.id && String(shelf.id).trim() ? shelf.id : `shelf_${now}_${seq++}`,
            name: trimmed,
            createdAt:
              typeof shelf.createdAt === 'number' && Number.isFinite(shelf.createdAt)
                ? shelf.createdAt
                : now + seq,
          } as Shelf);
        }

        // Also ensure every restored product's shelf exists (handles legacy backups without shelves)
        for (const p of payload.products) {
          const trimmed = (p?.category || '').trim();
          if (!trimmed) continue;
          const key = trimmed.toLowerCase();
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          shelvesStore.put({
            id: `shelf_${now}_${seq++}_${Math.random().toString(36).slice(2, 7)}`,
            name: trimmed,
            createdAt: now + seq,
          } as Shelf);
        }
      }

      if (db.objectStoreNames.contains(STORE_PROFILE)) {
        const profStore = tx.objectStore(STORE_PROFILE);
        profStore.clear();
        if (payload.profile) {
          const { avatarUrl: _ignoredAvatar, ...cleanProfile } = payload.profile;
          profStore.put({
            key: 'current_profile',
            profile: cleanProfile,
            updatedAt: Date.now(),
          });
        }
      }

      if (db.objectStoreNames.contains(STORE_RECEIPT_SEQUENCE)) {
        const seqStore = tx.objectStore(STORE_RECEIPT_SEQUENCE);
        seqStore.clear();
        if (typeof payload.receiptSequence === 'number' && payload.receiptSequence >= 0) {
          seqStore.put({
            key: 'last_sequence',
            value: payload.receiptSequence,
            updatedAt: Date.now(),
          });
        }
      }

      if (db.objectStoreNames.contains(STORE_META)) {
        tx.objectStore(STORE_META).put({
          key: MIGRATION_FLAG_KEY,
          value: true,
          migratedAt: Date.now(),
          productCount: payload.products.length,
          saleCount: payload.sales.length,
        });
      }
    } catch (err: any) {
      const isQuota = isQuotaExceededError(err);
      safeResolve({
        success: false,
        isQuotaError: isQuota,
        error: isQuota
          ? 'Storage quota exceeded during restore.'
          : err?.message || 'Failed to restore IndexedDB data.',
      });
    }
  });
}

/**
 * Clears all business data stores in IndexedDB (products, sales, profile, receipt_sequence, image_metadata)
 * while keeping the migration flag intact so legacy localStorage data does not resurrect.
 */
export async function clearAllBusinessDataInIDB(
  overrideDb?: IDBDatabase
): Promise<ProductMutationResult> {
  let db: IDBDatabase;
  try {
    db = overrideDb || (await openRepositoryDB());
  } catch (err: any) {
    return {
      success: false,
      isQuotaError: isQuotaExceededError(err),
      error: err?.message || 'Failed to open IndexedDB repository.',
    };
  }

  return new Promise<ProductMutationResult>((resolve) => {
    let settled = false;
    const safeResolve = (res: ProductMutationResult) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    try {
      const storesToLock = [
        STORE_PRODUCTS,
        STORE_SALES,
        STORE_STOCK_MOVEMENTS,
        STORE_SHELVES,
        STORE_PROFILE,
        STORE_RECEIPT_SEQUENCE,
        STORE_IMAGE_METADATA,
        STORE_META,
      ].filter((s) => db.objectStoreNames.contains(s));

      const tx = db.transaction(storesToLock, 'readwrite');
      for (const s of [
        STORE_PRODUCTS,
        STORE_SALES,
        STORE_STOCK_MOVEMENTS,
        STORE_SHELVES,
        STORE_PROFILE,
        STORE_RECEIPT_SEQUENCE,
        STORE_IMAGE_METADATA,
      ]) {
        if (db.objectStoreNames.contains(s)) {
          tx.objectStore(s).clear();
        }
      }
      if (db.objectStoreNames.contains(STORE_META)) {
        tx.objectStore(STORE_META).put({
          key: MIGRATION_FLAG_KEY,
          value: true,
          migratedAt: Date.now(),
          productCount: 0,
          saleCount: 0,
        });
      }

      tx.oncomplete = () => safeResolve({ success: true });
      tx.onabort = () =>
        safeResolve({ success: false, error: tx.error?.message || 'Failed to clear IndexedDB data.' });
      tx.onerror = () =>
        safeResolve({ success: false, error: tx.error?.message || 'Failed to clear IndexedDB data.' });
    } catch (err: any) {
      safeResolve({
        success: false,
        error: err?.message || 'Failed to clear IndexedDB data.',
      });
    }
  });
}

export async function migrateFromLocalStorage(
  overrideDb?: IDBDatabase
): Promise<{
  migrated: boolean;
  productCount: number;
  saleCount: number;
  profileMigrated: boolean;
  receiptSeqMigrated: boolean;
  imageMetadataCount: number;
}> {
  const db = overrideDb || (await openRepositoryDB());

  // Step 1: Check existing IndexedDB contents first
  const existingProducts = await getAllProducts(db);
  const existingSales = await getAllSales(db);
  const existingProfile = await getProfileFromIDB(db);
  const existingSeq = await getReceiptSequenceFromIDB(db);

  // Check migration flag in meta store
  const alreadyMigratedInMeta = await new Promise<boolean>((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_META)) return resolve(false);
      const tx = db.transaction([STORE_META], 'readonly');
      const store = tx.objectStore(STORE_META);
      const req = store.get(MIGRATION_FLAG_KEY);
      req.onsuccess = () => {
        resolve(Boolean(req.result && req.result.value === true));
      };
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });

  const alreadyMigratedInStorage =
    typeof localStorage !== 'undefined' &&
    localStorage.getItem(LOCALSTORAGE_MIGRATED_FLAG) === 'true';

  // Once migrated, NEVER re-read legacy localStorage even if IndexedDB is empty
  // (e.g., user deleted all sales or products).
  if (alreadyMigratedInMeta || alreadyMigratedInStorage) {
    if (!alreadyMigratedInStorage && typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(LOCALSTORAGE_MIGRATED_FLAG, 'true');
      } catch {
        // Non-fatal
      }
    }
    return {
      migrated: false,
      productCount: existingProducts.length,
      saleCount: existingSales.length,
      profileMigrated: Boolean(existingProfile),
      receiptSeqMigrated: existingSeq > 0,
      imageMetadataCount: (await getAllImageMetadataFromIDB(db)).length,
    };
  }

  // Step 2: Read candidate data from localStorage safely
  let productsToMigrate: Product[] = [];
  let salesToMigrate: SaleTransaction[] = [];
  let profileToMigrate: UserProfile | null = null;
  let receiptSeqToMigrate = 0;
  const imageMetadataToMigrate: ImageMetadataRecord[] = [];

  if (typeof localStorage !== 'undefined') {
    try {
      const rawProducts = localStorage.getItem(PRODUCTS_STORAGE_KEY);
      if (rawProducts) {
        const parsed = JSON.parse(rawProducts);
        if (Array.isArray(parsed) && parsed.length > 0) {
          productsToMigrate = parsed;
        }
      }
    } catch (e) {
      console.warn('Failed to parse localStorage products for migration:', e);
    }

    try {
      const rawSales =
        localStorage.getItem(SALES_STORAGE_KEY) ||
        localStorage.getItem(SALES_STORAGE_MIRROR_KEY);
      if (rawSales) {
        const parsed = JSON.parse(rawSales);
        if (Array.isArray(parsed) && parsed.length > 0) {
          salesToMigrate = parsed;
        }
      }
    } catch (e) {
      console.warn('Failed to parse localStorage sales for migration:', e);
    }

    try {
      const rawProfile =
        localStorage.getItem(PROFILE_STORAGE_KEY) ||
        localStorage.getItem(PROFILE_BACKUP_KEY);
      if (rawProfile) {
        const parsed = JSON.parse(rawProfile);
        if (parsed && typeof parsed === 'object') {
          profileToMigrate = parsed;
          const ownerBackup = localStorage.getItem(OWNER_NAME_BACKUP_KEY);
          if (ownerBackup && ownerBackup.trim()) profileToMigrate!.ownerName = ownerBackup;
          const storeBackup = localStorage.getItem(STORE_NAME_BACKUP_KEY);
          if (storeBackup && storeBackup.trim()) profileToMigrate!.storeName = storeBackup;
        }
      }
    } catch (e) {
      console.warn('Failed to parse localStorage profile for migration:', e);
    }

    try {
      const rawSeq = localStorage.getItem(RECEIPT_SEQUENCE_KEY);
      if (rawSeq) {
        const parsed = parseInt(rawSeq, 10);
        if (!isNaN(parsed) && parsed > 0) {
          receiptSeqToMigrate = parsed;
        }
      }
    } catch (e) {
      console.warn('Failed to parse localStorage receipt sequence:', e);
    }
  }

  // Derive sequence baseline from sales if not explicitly set
  if (receiptSeqToMigrate === 0 && salesToMigrate.length > 0) {
    for (const s of salesToMigrate) {
      const match = (s.transactionNumber || s.id || '').match(/SA-(\d+)/i);
      if (match) {
        const n = parseInt(match[1], 10);
        if (!isNaN(n) && n > receiptSeqToMigrate) {
          receiptSeqToMigrate = n;
        }
      }
    }
  }

  // Prepare image metadata for products with images
  for (const prod of productsToMigrate) {
    if (prod.imageUrl || prod.id) {
      imageMetadataToMigrate.push({
        id: prod.id,
        sizeBytes: prod.imageUrl ? prod.imageUrl.length : 0,
        mimeType: 'image/webp',
        updatedAt: Date.now(),
      });
    }
  }

  // If both IndexedDB and localStorage are empty, initialize cleanly without errors
  if (
    productsToMigrate.length === 0 &&
    salesToMigrate.length === 0 &&
    existingProducts.length === 0 &&
    existingSales.length === 0
  ) {
    return {
      migrated: false,
      productCount: 0,
      saleCount: 0,
      profileMigrated: false,
      receiptSeqMigrated: false,
      imageMetadataCount: 0,
    };
  }

  // Merge: If IndexedDB has records, do not wipe them! Merge candidate records
  const finalProductsMap = new Map<string, Product>();
  for (const p of existingProducts) finalProductsMap.set(p.id, p);
  for (const p of productsToMigrate) {
    if (!finalProductsMap.has(p.id)) finalProductsMap.set(p.id, p);
  }
  const mergedProducts = Array.from(finalProductsMap.values());

  const finalSalesMap = new Map<string, SaleTransaction>();
  for (const s of existingSales) finalSalesMap.set(s.id, s);
  for (const s of salesToMigrate) {
    if (!finalSalesMap.has(s.id)) finalSalesMap.set(s.id, s);
  }
  const mergedSales = Array.from(finalSalesMap.values());

  // Step 3: Write atomically to IndexedDB in one readwrite transaction
  return new Promise((resolve, reject) => {
    try {
      const storesToUse = [
        STORE_PRODUCTS,
        STORE_SALES,
        STORE_PROFILE,
        STORE_RECEIPT_SEQUENCE,
        STORE_IMAGE_METADATA,
        STORE_META,
      ].filter((s) => db.objectStoreNames.contains(s));

      const tx = db.transaction(storesToUse, 'readwrite');
      const productsStore = tx.objectStore(STORE_PRODUCTS);
      const salesStore = tx.objectStore(STORE_SALES);

      for (const prod of mergedProducts) {
        const { imageUrl, ...rest } = prod;
        productsStore.put(rest as Product);
      }

      for (const sale of mergedSales) {
        salesStore.put(sale);
      }

      if (db.objectStoreNames.contains(STORE_PROFILE) && (profileToMigrate || existingProfile)) {
        const profStore = tx.objectStore(STORE_PROFILE);
        const { avatarUrl, ...cleanProf } = (profileToMigrate || existingProfile)!;
        profStore.put({
          key: 'current_profile',
          profile: cleanProf,
          updatedAt: Date.now(),
        });
      }

      if (db.objectStoreNames.contains(STORE_RECEIPT_SEQUENCE)) {
        const seqStore = tx.objectStore(STORE_RECEIPT_SEQUENCE);
        const finalSeq = Math.max(receiptSeqToMigrate, existingSeq);
        seqStore.put({
          key: 'last_sequence',
          value: finalSeq,
          updatedAt: Date.now(),
        });
      }

      if (db.objectStoreNames.contains(STORE_IMAGE_METADATA)) {
        const imgMetaStore = tx.objectStore(STORE_IMAGE_METADATA);
        for (const meta of imageMetadataToMigrate) {
          imgMetaStore.put(meta);
        }
      }

      if (db.objectStoreNames.contains(STORE_META)) {
        const metaStore = tx.objectStore(STORE_META);
        metaStore.put({
          key: MIGRATION_FLAG_KEY,
          value: true,
          migratedAt: Date.now(),
          productCount: mergedProducts.length,
          saleCount: mergedSales.length,
        });
      }

      tx.oncomplete = () => {
        if (typeof localStorage !== 'undefined') {
          try {
            localStorage.setItem(LOCALSTORAGE_MIGRATED_FLAG, 'true');
            localStorage.setItem(CLEAN_SLATE_KEY, 'true');
          } catch {
            // Non-fatal
          }
        }
        resolve({
          migrated: true,
          productCount: mergedProducts.length,
          saleCount: mergedSales.length,
          profileMigrated: Boolean(profileToMigrate || existingProfile),
          receiptSeqMigrated: receiptSeqToMigrate > 0 || existingSeq > 0,
          imageMetadataCount: imageMetadataToMigrate.length,
        });
      };

      tx.onabort = () => {
        const err = tx.error || new Error('Migration transaction aborted.');
        reject(err);
      };

      tx.onerror = () => {
        const err = tx.error || new Error('Migration transaction error.');
        reject(err);
      };
    } catch (err) {
      reject(err);
    }
  });
}

/* =========================================================================
   STORAGE HEALTH CHECK & QUOTA MONITORING
   ========================================================================= */

/**
 * Performs a comprehensive storage health check:
 * - Tests IndexedDB connection and measures ping latency
 * - Queries storage quota from navigator.storage.estimate()
 * - Verifies record integrity across all object stores
 * - Flags corrupted records, negative stock, unreadable entities
 * - Generates clear status and actionable recommendations
 */
export async function checkStorageHealth(
  overrideDb?: IDBDatabase
): Promise<StorageHealthReport> {
  const startTime = performance?.now ? performance.now() : Date.now();
  const issues: string[] = [];
  const recommendations: string[] = [];

  let db: IDBDatabase | null = null;
  let latencyMs = 0;

  try {
    db = overrideDb || (await openRepositoryDB());
    const endTime = performance?.now ? performance.now() : Date.now();
    latencyMs = Math.round(endTime - startTime);
  } catch (err: any) {
    return {
      status: 'critical',
      checkedAt: Date.now(),
      database: {
        name: REPOSITORY_DB_NAME,
        version: REPOSITORY_DB_VERSION,
        isOpen: false,
        latencyMs: 0,
      },
      quota: {
        supported: false,
        usageBytes: 0,
        quotaBytes: 0,
        percentUsed: 0,
        formattedUsage: '0 B',
        formattedQuota: 'Unknown',
        isNearLimit: false,
        isExceeded: true,
      },
      stores: {
        productsCount: 0,
        salesCount: 0,
        profileConfigured: false,
        receiptSequence: 0,
        imageCount: 0,
      },
      issues: [`Database connection failure: ${err?.message || 'IndexedDB inaccessible'}`],
      recommendations: [
        'Check browser private browsing / storage restrictions.',
        'Export a JSON backup to protect sales records immediately.',
      ],
    };
  }

  // 1. Quota Assessment
  let supportedQuota = false;
  let usageBytes = 0;
  let quotaBytes = 0;
  let percentUsed = 0;
  let isNearLimit = false;
  let isExceeded = false;

  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
    try {
      const estimate = await navigator.storage.estimate();
      usageBytes = estimate.usage || 0;
      quotaBytes = estimate.quota || 0;
      supportedQuota = true;

      if (quotaBytes > 0) {
        percentUsed = Math.min(100, Math.round((usageBytes / quotaBytes) * 100));
        if (percentUsed >= 95) {
          isExceeded = true;
          issues.push(`Storage quota critically high (${percentUsed}% used: ${formatBytes(usageBytes)} of ${formatBytes(quotaBytes)}).`);
          recommendations.push('Immediate backup recommended. Delete unneeded transaction logs or product images.');
        } else if (percentUsed >= 80) {
          isNearLimit = true;
          issues.push(`Storage quota running low (${percentUsed}% used: ${formatBytes(usageBytes)} of ${formatBytes(quotaBytes)}).`);
          recommendations.push('Consider backing up sales history to external storage.');
        }
      }
    } catch {
      // Non-fatal
    }
  }

  // 2. Query stores & check record integrity
  const products = await getAllProducts(db);
  const sales = await getAllSales(db);
  const profile = await getProfileFromIDB(db);
  const receiptSeq = await getReceiptSequenceFromIDB(db);
  const imageMetadata = await getAllImageMetadataFromIDB(db);

  // Integrity checks
  let corruptedProducts = 0;
  for (const p of products) {
    if (!p || typeof p !== 'object' || !p.id || !p.name) {
      corruptedProducts++;
    } else if (isNaN(p.price) || isNaN(p.stock)) {
      corruptedProducts++;
    }
  }

  if (corruptedProducts > 0) {
    issues.push(`Detected ${corruptedProducts} damaged product record(s) with missing IDs or invalid numeric values.`);
    recommendations.push('Run database recovery to sanitize corrupted inventory items.');
  }

  let corruptedSales = 0;
  for (const s of sales) {
    if (!s || typeof s !== 'object' || !s.id || isNaN(s.total) || !Array.isArray(s.items)) {
      corruptedSales++;
    }
  }

  if (corruptedSales > 0) {
    issues.push(`Detected ${corruptedSales} damaged sale transaction(s) with incomplete ledger entries.`);
    recommendations.push('Run database recovery to salvage readable sales records.');
  }

  // Sequence check
  if (receiptSeq === 0 && sales.length > 0) {
    issues.push('Receipt sequence counter is uninitialized while sales transactions exist.');
    recommendations.push('Sequence will automatically synchronize on next transaction.');
  }

  // Determine Overall Status
  let status: 'healthy' | 'warning' | 'degraded' | 'critical' = 'healthy';
  if (isExceeded || corruptedProducts > 2 || corruptedSales > 2) {
    status = 'critical';
  } else if (isNearLimit || corruptedProducts > 0 || corruptedSales > 0) {
    status = 'degraded';
  } else if (latencyMs > 500 || issues.length > 0) {
    status = 'warning';
  }

  if (issues.length === 0) {
    recommendations.push('All stores are healthy and ACID durability is operating nominally.');
  }

  return {
    status,
    checkedAt: Date.now(),
    database: {
      name: db.name || REPOSITORY_DB_NAME,
      version: db.version || REPOSITORY_DB_VERSION,
      isOpen: true,
      latencyMs,
    },
    quota: {
      supported: supportedQuota,
      usageBytes,
      quotaBytes,
      percentUsed,
      formattedUsage: formatBytes(usageBytes),
      formattedQuota: quotaBytes > 0 ? formatBytes(quotaBytes) : 'Unknown',
      isNearLimit,
      isExceeded,
    },
    stores: {
      productsCount: products.length,
      salesCount: sales.length,
      profileConfigured: Boolean(profile?.storeName),
      receiptSequence: receiptSeq,
      imageCount: imageMetadata.length,
    },
    issues,
    recommendations,
  };
}

/* =========================================================================
   CORRUPTION RECOVERY & SALVAGE PATH
   ========================================================================= */

/**
 * Scans all stores, salvages readable records, repairs receipt sequence counters,
 * and fixes corrupted entries without destroying valid data.
 */
export async function recoverCorruptedDatabase(
  overrideDb?: IDBDatabase
): Promise<CorruptionRecoveryResult> {
  const db = overrideDb || (await openRepositoryDB());
  const repairedStores: string[] = [];
  const details: string[] = [];
  let discardedCorruptCount = 0;

  // 1. Salvage products
  const rawProducts = await getAllProducts(db);
  const cleanProducts: Product[] = [];
  for (let i = 0; i < rawProducts.length; i++) {
    const p = rawProducts[i];
    if (p && typeof p === 'object' && p.id && String(p.id).trim()) {
      cleanProducts.push({
        id: String(p.id).trim(),
        name: String(p.name || 'Unnamed Product').trim(),
        category: String(p.category || 'General').trim(),
        price: isNaN(Number(p.price)) || Number(p.price) < 0 ? 0 : Number(p.price),
        originalPrice:
          typeof p.originalPrice === 'number' && !isNaN(p.originalPrice) && p.originalPrice >= 0
            ? p.originalPrice
            : undefined,
        stock: isNaN(Number(p.stock)) || Number(p.stock) < 0 ? 0 : Number(p.stock),
        lowStockThreshold: isNaN(Number(p.lowStockThreshold)) ? 0 : Number(p.lowStockThreshold),
        sku: p.sku ? String(p.sku).trim() : undefined,
        unit: p.unit ? String(p.unit).trim() : undefined,
      });
    } else {
      discardedCorruptCount++;
    }
  }

  // 2. Salvage sales
  const rawSales = await getAllSales(db);
  const cleanSales: SaleTransaction[] = [];
  let maxSeq = 0;

  for (let i = 0; i < rawSales.length; i++) {
    const s = rawSales[i];
    if (s && typeof s === 'object' && s.id && String(s.id).trim()) {
      const items = Array.isArray(s.items)
        ? s.items.filter((item) => item && typeof item === 'object' && item.productId)
        : [];
      const total = isNaN(Number(s.total)) ? 0 : Number(s.total);

      cleanSales.push({
        id: String(s.id).trim(),
        transactionNumber: s.transactionNumber ? String(s.transactionNumber) : `SA-${String(cleanSales.length + 1).padStart(2, '0')}`,
        timestamp: s.timestamp || new Date().toISOString(),
        createdAt: s.createdAt || Date.now(),
        items,
        total,
        subtotal: isNaN(Number(s.subtotal)) ? total : Number(s.subtotal),
        paymentMethod: s.paymentMethod || 'cash',
        itemCount: isNaN(Number(s.itemCount)) ? items.reduce((acc, it) => acc + (it.quantity || 1), 0) : Number(s.itemCount),
        primaryItemName: s.primaryItemName || (items[0]?.name || 'Sale Item'),
        ...(s.storeName ? { storeName: s.storeName } : {}),
        ...(s.tinNumber ? { tinNumber: s.tinNumber } : {}),
        ...(typeof s.cashTendered === 'number' ? { cashTendered: s.cashTendered } : {}),
        ...(typeof s.changeAmount === 'number' ? { changeAmount: s.changeAmount } : {}),
        status: s.status === 'voided' ? 'voided' : 'completed',
        ...(s.status === 'voided' && typeof s.voidedAt === 'number' ? { voidedAt: s.voidedAt } : {}),
        ...(s.status === 'voided' && typeof s.voidReason === 'string' && s.voidReason.trim()
          ? { voidReason: s.voidReason.trim() }
          : {}),
      });

      const match = (s.transactionNumber || s.id || '').match(/SA-(\d+)/i);
      if (match) {
        const n = parseInt(match[1], 10);
        if (!isNaN(n) && n > maxSeq) maxSeq = n;
      }
    } else {
      discardedCorruptCount++;
    }
  }

  // 3. Atomically rewrite sanitized collections
  return new Promise((resolve) => {
    try {
      const storesToLock = [
        STORE_PRODUCTS,
        STORE_SALES,
        STORE_RECEIPT_SEQUENCE,
        STORE_META,
      ].filter((s) => db.objectStoreNames.contains(s));

      const tx = db.transaction(storesToLock, 'readwrite');
      const prodStore = tx.objectStore(STORE_PRODUCTS);
      const salesStore = tx.objectStore(STORE_SALES);

      prodStore.clear();
      for (const p of cleanProducts) prodStore.put(p);
      repairedStores.push(STORE_PRODUCTS);

      salesStore.clear();
      for (const s of cleanSales) salesStore.put(s);
      repairedStores.push(STORE_SALES);

      if (db.objectStoreNames.contains(STORE_RECEIPT_SEQUENCE)) {
        const seqStore = tx.objectStore(STORE_RECEIPT_SEQUENCE);
        seqStore.put({
          key: 'last_sequence',
          value: Math.max(maxSeq, cleanSales.length),
          updatedAt: Date.now(),
        });
        repairedStores.push(STORE_RECEIPT_SEQUENCE);
      }

      if (db.objectStoreNames.contains(STORE_META)) {
        const metaStore = tx.objectStore(STORE_META);
        metaStore.put({
          key: 'last_recovery',
          recoveredAt: Date.now(),
          salvagedProducts: cleanProducts.length,
          salvagedSales: cleanSales.length,
          discardedCorruptCount,
        });
      }

      tx.oncomplete = () => {
        details.push(
          `Successfully salvaged ${cleanProducts.length} product(s) and ${cleanSales.length} sale(s).`
        );
        if (discardedCorruptCount > 0) {
          details.push(`Discarded ${discardedCorruptCount} unreadable corrupted record(s).`);
        }
        details.push(`Reconciled receipt sequence counter to ${Math.max(maxSeq, cleanSales.length)}.`);

        if (typeof localStorage !== 'undefined') {
          try {
            localStorage.setItem(LOCALSTORAGE_MIGRATED_FLAG, 'true');
            localStorage.setItem(CLEAN_SLATE_KEY, 'true');
          } catch {
            // Non-fatal
          }
        }

        resolve({
          success: true,
          salvagedProducts: cleanProducts.length,
          salvagedSales: cleanSales.length,
          repairedReceiptSequence: Math.max(maxSeq, cleanSales.length),
          discardedCorruptCount,
          repairedStores,
          details,
        });
      };

      tx.onerror = () => {
        resolve({
          success: false,
          salvagedProducts: 0,
          salvagedSales: 0,
          repairedReceiptSequence: 0,
          discardedCorruptCount,
          repairedStores: [],
          details: ['Failed to commit sanitized records during recovery transaction.'],
        });
      };
    } catch (err: any) {
      resolve({
        success: false,
        salvagedProducts: 0,
        salvagedSales: 0,
        repairedReceiptSequence: 0,
        discardedCorruptCount,
        repairedStores: [],
        details: [err?.message || 'Unexpected error during recovery.'],
      });
    }
  });
}

/* =========================================================================
   CUSTOM SHELVES / FOLDERS REPOSITORY (v4)
   ========================================================================= */

export interface ShelfMutationResult {
  success: boolean;
  error?: string;
  isQuotaError?: boolean;
  shelf?: Shelf;
  updatedProducts?: Product[];
  deletedProductIds?: string[];
  shelves?: Shelf[];
}

export function createShelfId(): string {
  return `shelf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Loads all user-created shelves from IndexedDB, sorted oldest-first (creation order)
 * or alphabetically fallback.
 */
export async function getAllShelves(overrideDb?: IDBDatabase): Promise<Shelf[]> {
  const db = overrideDb || (await openRepositoryDB());

  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_SHELVES)) {
        return resolve([]);
      }
      const tx = db.transaction([STORE_SHELVES], 'readonly');
      const store = tx.objectStore(STORE_SHELVES);
      const req = store.getAll();

      req.onsuccess = () => {
        const list = ((req.result || []) as Shelf[]).filter(
          (s) => s && typeof s.id === 'string' && typeof s.name === 'string' && s.name.trim()
        );
        list.sort((a, b) => a.name.localeCompare(b.name));
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

/**
 * Creates a new shelf record in IndexedDB, rejecting blank or duplicate (case-insensitive) names.
 */
export async function putShelf(
  name: string,
  overrideDb?: IDBDatabase
): Promise<ShelfMutationResult> {
  const trimmedName = (name || '').trim();
  if (!trimmedName) {
    return {
      success: false,
      error: 'Please enter a shelf name.',
    };
  }

  let db: IDBDatabase;
  try {
    db = overrideDb || (await openRepositoryDB());
  } catch (err: any) {
    const isQuota = isQuotaExceededError(err);
    return {
      success: false,
      isQuotaError: isQuota,
      error: isQuota
        ? 'Storage quota exceeded: shelf was not saved.'
        : err?.message || 'Failed to open IndexedDB repository.',
    };
  }

  return new Promise<ShelfMutationResult>((resolve) => {
    let settled = false;
    const safeResolve = (res: ShelfMutationResult) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    try {
      if (!db.objectStoreNames.contains(STORE_SHELVES)) {
        return safeResolve({
          success: false,
          error: 'Shelves store is missing in IndexedDB.',
        });
      }

      if (consumeSimulatedFault('product_write_quota_error')) {
        return safeResolve({
          success: false,
          isQuotaError: true,
          error: 'Storage quota exceeded: shelf was not saved.',
        });
      }

      const tx = db.transaction([STORE_SHELVES], 'readwrite');
      const store = tx.objectStore(STORE_SHELVES);

      let createdShelf: Shelf | undefined;
      let pendingAbort: ShelfMutationResult | null = null;

      const abortWith = (res: ShelfMutationResult) => {
        if (!pendingAbort) pendingAbort = res;
        try {
          tx.abort();
        } catch {
          safeResolve(pendingAbort);
        }
      };

      tx.oncomplete = () => {
        safeResolve({
          success: true,
          shelf: createdShelf,
        });
      };

      tx.onabort = (event) => {
        if (pendingAbort) {
          safeResolve(pendingAbort);
          return;
        }
        const txError = tx.error || (event.target as IDBTransaction)?.error;
        const isQuota = isQuotaExceededError(txError);
        safeResolve({
          success: false,
          isQuotaError: isQuota,
          error: isQuota
            ? 'Storage quota exceeded: shelf was not saved.'
            : txError?.message || 'Transaction aborted: shelf was not saved.',
        });
      };

      tx.onerror = (event) => {
        if (pendingAbort) return;
        const reqError = (event.target as IDBRequest)?.error || tx.error;
        const isQuota = isQuotaExceededError(reqError);
        abortWith({
          success: false,
          isQuotaError: isQuota,
          error: isQuota
            ? 'Storage quota exceeded: shelf was not saved.'
            : reqError?.message || 'Failed to save shelf.',
        });
      };

      const req = store.getAll();
      req.onsuccess = () => {
        const existing = (req.result || []) as Shelf[];
        const lower = trimmedName.toLowerCase();
        if (existing.some((s) => s.name.trim().toLowerCase() === lower)) {
          abortWith({
            success: false,
            error: `A shelf named "${trimmedName}" already exists.`,
          });
          return;
        }

        createdShelf = {
          id: createShelfId(),
          name: trimmedName,
          createdAt: Date.now(),
        };
        store.put(createdShelf);
      };
    } catch (err: any) {
      safeResolve({
        success: false,
        isQuotaError: isQuotaExceededError(err),
        error: err?.message || 'Database write error: shelf was not saved.',
      });
    }
  });
}

/**
 * Atomically renames a shelf AND updates every product whose category matches the old shelf name
 * (case-insensitive) inside ONE IndexedDB read-write transaction.
 */
export async function renameShelfInIDB(
  shelfId: string,
  newName: string,
  overrideDb?: IDBDatabase
): Promise<ShelfMutationResult> {
  const trimmedName = (newName || '').trim();
  if (!shelfId || !trimmedName) {
    return {
      success: false,
      error: 'Please enter a valid shelf name.',
    };
  }

  let db: IDBDatabase;
  try {
    db = overrideDb || (await openRepositoryDB());
  } catch (err: any) {
    return {
      success: false,
      isQuotaError: isQuotaExceededError(err),
      error: err?.message || 'Failed to open IndexedDB repository.',
    };
  }

  return new Promise<ShelfMutationResult>((resolve) => {
    let settled = false;
    const safeResolve = (res: ShelfMutationResult) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    try {
      if (
        !db.objectStoreNames.contains(STORE_SHELVES) ||
        !db.objectStoreNames.contains(STORE_PRODUCTS)
      ) {
        return safeResolve({
          success: false,
          error: 'Required IndexedDB stores are missing.',
        });
      }

      const tx = db.transaction([STORE_SHELVES, STORE_PRODUCTS], 'readwrite');
      const shelvesStore = tx.objectStore(STORE_SHELVES);
      const productsStore = tx.objectStore(STORE_PRODUCTS);

      let updatedShelf: Shelf | undefined;
      const updatedProducts: Product[] = [];
      let pendingAbort: ShelfMutationResult | null = null;

      const abortWith = (res: ShelfMutationResult) => {
        if (!pendingAbort) pendingAbort = res;
        try {
          tx.abort();
        } catch {
          safeResolve(pendingAbort);
        }
      };

      tx.oncomplete = () => {
        safeResolve({
          success: true,
          shelf: updatedShelf,
          updatedProducts,
        });
      };

      tx.onabort = (event) => {
        if (pendingAbort) {
          safeResolve(pendingAbort);
          return;
        }
        const txError = tx.error || (event.target as IDBTransaction)?.error;
        safeResolve({
          success: false,
          isQuotaError: isQuotaExceededError(txError),
          error: txError?.message || 'Transaction aborted: shelf was not renamed.',
        });
      };

      tx.onerror = (event) => {
        if (pendingAbort) return;
        const reqError = (event.target as IDBRequest)?.error || tx.error;
        abortWith({
          success: false,
          isQuotaError: isQuotaExceededError(reqError),
          error: reqError?.message || 'Failed to rename shelf.',
        });
      };

      const allShelvesReq = shelvesStore.getAll();
      allShelvesReq.onsuccess = () => {
        const allShelves = (allShelvesReq.result || []) as Shelf[];
        const target = allShelves.find((s) => s.id === shelfId);
        if (!target) {
          abortWith({
            success: false,
            error: 'Shelf not found.',
          });
          return;
        }

        const oldLower = target.name.trim().toLowerCase();
        const newLower = trimmedName.toLowerCase();

        if (
          newLower !== oldLower &&
          allShelves.some((s) => s.id !== shelfId && s.name.trim().toLowerCase() === newLower)
        ) {
          abortWith({
            success: false,
            error: `A shelf named "${trimmedName}" already exists.`,
          });
          return;
        }

        updatedShelf = { ...target, name: trimmedName };
        shelvesStore.put(updatedShelf);

        const allProdsReq = productsStore.getAll();
        allProdsReq.onsuccess = () => {
          const allProds = (allProdsReq.result || []) as Product[];
          for (const p of allProds) {
            if ((p.category || '').trim().toLowerCase() === oldLower) {
              const { imageUrl: _ignoredImageUrl, ...cleanProd } = p;
              const nextProd: Product = { ...(cleanProd as Product), category: trimmedName };
              productsStore.put(nextProd);
              updatedProducts.push(nextProd);
            }
          }
        };
      };
    } catch (err: any) {
      safeResolve({
        success: false,
        isQuotaError: isQuotaExceededError(err),
        error: err?.message || 'Database write error: shelf was not renamed.',
      });
    }
  });
}

/**
 * Deletes a shelf in ONE atomic IndexedDB transaction.
 * Never deletes products: if products belong to this shelf, they are reassigned
 * to `moveProductsTo` (defaulting to "General"), creating that target shelf if needed.
 */
export async function deleteShelfInIDB(
  shelfId: string,
  moveProductsTo = 'General',
  overrideDb?: IDBDatabase
): Promise<ShelfMutationResult> {
  if (!shelfId) {
    return {
      success: false,
      error: 'Invalid shelf ID.',
    };
  }

  const destinationName = (moveProductsTo || 'General').trim() || 'General';

  let db: IDBDatabase;
  try {
    db = overrideDb || (await openRepositoryDB());
  } catch (err: any) {
    return {
      success: false,
      isQuotaError: isQuotaExceededError(err),
      error: err?.message || 'Failed to open IndexedDB repository.',
    };
  }

  return new Promise<ShelfMutationResult>((resolve) => {
    let settled = false;
    const safeResolve = (res: ShelfMutationResult) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    try {
      if (
        !db.objectStoreNames.contains(STORE_SHELVES) ||
        !db.objectStoreNames.contains(STORE_PRODUCTS)
      ) {
        return safeResolve({
          success: false,
          error: 'Required IndexedDB stores are missing.',
        });
      }

      const tx = db.transaction([STORE_SHELVES, STORE_PRODUCTS], 'readwrite');
      const shelvesStore = tx.objectStore(STORE_SHELVES);
      const productsStore = tx.objectStore(STORE_PRODUCTS);

      const updatedProducts: Product[] = [];
      const resultingShelvesMap = new Map<string, Shelf>();
      let pendingAbort: ShelfMutationResult | null = null;

      const abortWith = (res: ShelfMutationResult) => {
        if (!pendingAbort) pendingAbort = res;
        try {
          tx.abort();
        } catch {
          safeResolve(pendingAbort);
        }
      };

      tx.oncomplete = () => {
        const shelves = Array.from(resultingShelvesMap.values()).sort((a, b) =>
          a.name.localeCompare(b.name)
        );
        safeResolve({
          success: true,
          updatedProducts,
          shelves,
        });
      };

      tx.onabort = (event) => {
        if (pendingAbort) {
          safeResolve(pendingAbort);
          return;
        }
        const txError = tx.error || (event.target as IDBTransaction)?.error;
        safeResolve({
          success: false,
          isQuotaError: isQuotaExceededError(txError),
          error: txError?.message || 'Transaction aborted: shelf was not deleted.',
        });
      };

      tx.onerror = (event) => {
        if (pendingAbort) return;
        const reqError = (event.target as IDBRequest)?.error || tx.error;
        abortWith({
          success: false,
          isQuotaError: isQuotaExceededError(reqError),
          error: reqError?.message || 'Failed to delete shelf.',
        });
      };

      const allShelvesReq = shelvesStore.getAll();
      allShelvesReq.onsuccess = () => {
        const allShelves = (allShelvesReq.result || []) as Shelf[];
        const target = allShelves.find((s) => s.id === shelfId);
        if (!target) {
          abortWith({
            success: false,
            error: 'Shelf not found.',
          });
          return;
        }

        const oldLower = target.name.trim().toLowerCase();
        for (const s of allShelves) {
          if (s.id !== shelfId) {
            resultingShelvesMap.set(s.id, s);
          }
        }

        const allProdsReq = productsStore.getAll();
        allProdsReq.onsuccess = () => {
          const allProds = (allProdsReq.result || []) as Product[];
          const matchingProds = allProds.filter(
            (p) => (p.category || '').trim().toLowerCase() === oldLower
          );

          if (matchingProds.length > 0) {
            const destLower = destinationName.toLowerCase();
            if (destLower === oldLower) {
              abortWith({
                success: false,
                error: 'Please choose a different shelf to move products into.',
              });
              return;
            }

            let destShelf = Array.from(resultingShelvesMap.values()).find(
              (s) => s.name.trim().toLowerCase() === destLower
            );
            if (!destShelf) {
              destShelf = {
                id: createShelfId(),
                name: destinationName,
                createdAt: Date.now(),
              };
              shelvesStore.put(destShelf);
              resultingShelvesMap.set(destShelf.id, destShelf);
            }

            for (const p of matchingProds) {
              const { imageUrl: _ignoredImageUrl, ...cleanProd } = p;
              const movedProd: Product = { ...(cleanProd as Product), category: destShelf.name };
              productsStore.put(movedProd);
              updatedProducts.push(movedProd);
            }
          }

          shelvesStore.delete(shelfId);
        };
      };
    } catch (err: any) {
      safeResolve({
        success: false,
        isQuotaError: isQuotaExceededError(err),
        error: err?.message || 'Database write error: shelf was not deleted.',
      });
    }
  });
}

/**
 * Deletes a shelf AND permanently deletes all products assigned to it
 * in ONE atomic IndexedDB transaction.
 */
export async function deleteShelfAndProductsInIDB(
  shelfId: string,
  overrideDb?: IDBDatabase
): Promise<ShelfMutationResult> {
  if (!shelfId) {
    return {
      success: false,
      error: 'Invalid shelf ID.',
    };
  }

  let db: IDBDatabase;
  try {
    db = overrideDb || (await openRepositoryDB());
  } catch (err: any) {
    return {
      success: false,
      isQuotaError: isQuotaExceededError(err),
      error: err?.message || 'Failed to open IndexedDB repository.',
    };
  }

  return new Promise<ShelfMutationResult>((resolve) => {
    let settled = false;
    const safeResolve = (res: ShelfMutationResult) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    try {
      if (
        !db.objectStoreNames.contains(STORE_SHELVES) ||
        !db.objectStoreNames.contains(STORE_PRODUCTS)
      ) {
        return safeResolve({
          success: false,
          error: 'Required IndexedDB stores are missing.',
        });
      }

      const tx = db.transaction([STORE_SHELVES, STORE_PRODUCTS], 'readwrite');
      const shelvesStore = tx.objectStore(STORE_SHELVES);
      const productsStore = tx.objectStore(STORE_PRODUCTS);

      const deletedProductIds: string[] = [];
      const resultingShelvesMap = new Map<string, Shelf>();
      let pendingAbort: ShelfMutationResult | null = null;

      const abortWith = (res: ShelfMutationResult) => {
        if (!pendingAbort) pendingAbort = res;
        try {
          tx.abort();
        } catch {
          safeResolve(pendingAbort);
        }
      };

      tx.oncomplete = () => {
        const shelves = Array.from(resultingShelvesMap.values()).sort((a, b) =>
          a.name.localeCompare(b.name)
        );
        safeResolve({
          success: true,
          shelves,
          deletedProductIds,
        });
      };

      tx.onabort = (event) => {
        if (pendingAbort) {
          safeResolve(pendingAbort);
          return;
        }
        const txError = tx.error || (event.target as IDBTransaction)?.error;
        safeResolve({
          success: false,
          isQuotaError: isQuotaExceededError(txError),
          error: txError?.message || 'Transaction aborted: shelf was not deleted.',
        });
      };

      tx.onerror = (event) => {
        if (pendingAbort) return;
        const reqError = (event.target as IDBRequest)?.error || tx.error;
        abortWith({
          success: false,
          isQuotaError: isQuotaExceededError(reqError),
          error: reqError?.message || 'Failed to delete shelf.',
        });
      };

      const allShelvesReq = shelvesStore.getAll();
      allShelvesReq.onsuccess = () => {
        const allShelves = (allShelvesReq.result || []) as Shelf[];
        const target = allShelves.find((s) => s.id === shelfId);
        if (!target) {
          abortWith({
            success: false,
            error: 'Shelf not found.',
          });
          return;
        }

        const oldLower = target.name.trim().toLowerCase();
        for (const s of allShelves) {
          if (s.id !== shelfId) {
            resultingShelvesMap.set(s.id, s);
          }
        }

        const allProdsReq = productsStore.getAll();
        allProdsReq.onsuccess = () => {
          const allProds = (allProdsReq.result || []) as Product[];
          const matchingProds = allProds.filter(
            (p) => (p.category || '').trim().toLowerCase() === oldLower
          );

          for (const p of matchingProds) {
            productsStore.delete(p.id);
            deletedProductIds.push(p.id);
          }

          shelvesStore.delete(shelfId);
        };
      };
    } catch (err: any) {
      safeResolve({
        success: false,
        isQuotaError: isQuotaExceededError(err),
        error: err?.message || 'Database write error: shelf was not deleted.',
      });
    }
  });
}
