import { DraftSaleTransaction, Product, SaleTransaction, Shelf, UserProfile } from '../types';
import {
  PRODUCTS_STORAGE_KEY,
  SALES_STORAGE_KEY,
  SALES_STORAGE_MIRROR_KEY,
  PROFILE_STORAGE_KEY,
  PROFILE_BACKUP_KEY,
  OWNER_NAME_BACKUP_KEY,
  STORE_NAME_BACKUP_KEY,
  HAS_ENTERED_NAME_KEY,
  ONBOARDED_STORAGE_KEY,
} from '../utils/storageKeys';
import {
  openRepositoryDB,
  closeRepositoryDB,
  migrateFromLocalStorage,
  hasCompletedMigration,
  getAllProducts,
  getAllSales,
  saveAllProducts,
  saveAllSales,
  putProduct,
  putProducts,
  deleteProduct,
  getAllStockMovements,
  getStockMovementsByProduct,
  getAllShelves,
  putShelf,
  renameShelfInIDB,
  deleteShelfInIDB,
  deleteShelfAndProductsInIDB,
  restoreAllDataInIDB,
  clearAllBusinessDataInIDB,
  completeSaleTransactionInIDB,
  voidSaleTransactionInIDB,
  clearSalesTransactionsInIDB,
  isIndexedDBAvailable,
  getProfileFromIDB,
  saveProfileToIDB,
  getReceiptSequenceFromIDB,
  saveReceiptSequenceToIDB,
  incrementReceiptSequenceInIDB,
  getImageMetadataFromIDB,
  saveImageMetadataToIDB,
  getAllImageMetadataFromIDB,
  deleteImageMetadataFromIDB,
  checkStorageHealth,
  recoverCorruptedDatabase,
  LOCALSTORAGE_MIGRATED_FLAG,
  STORE_STOCK_MOVEMENTS,
  STORE_SHELVES,
  CompleteSaleOptions,
  SaleExecutionResult,
  VoidSaleResult,
  ProductMutationResult,
  ProductWriteOptions,
  ShelfMutationResult,
  StorageHealthReport,
  CorruptionRecoveryResult,
} from '../db/indexedDbRepository';

const DEFAULT_PROFILE: UserProfile = {
  ownerName: 'Store Owner',
  storeName: 'My Store',
  tinNumber: '',
  email: '',
  phone: '',
  address: '',
  businessType: 'Retail & Grocery',
  currency: 'PHP (₱)',
};

/**
 * Safely parses JSON from localStorage with corrupt-data protection.
 */
function safeParseStorage<T>(key: string): { data: T | null; isCorrupted: boolean } {
  if (typeof localStorage === 'undefined') {
    return { data: null, isCorrupted: false };
  }
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { data: null, isCorrupted: false };
    const parsed = JSON.parse(raw);
    return { data: parsed, isCorrupted: false };
  } catch (e) {
    console.error(`Corrupted storage detected for key "${key}":`, e);
    return { data: null, isCorrupted: true };
  }
}

/**
 * Ensures products have unique IDs and clean, non-duplicated SKUs.
 */
function deduplicateProducts(prods: Product[]): Product[] {
  const seenIds = new Set<string>();
  const seenSkus = new Set<string>();
  const deduplicated: Product[] = [];

  for (const p of prods) {
    if (!p || !p.id || seenIds.has(p.id)) continue;
    const cleanSku = p.sku ? p.sku.trim().toLowerCase() : '';

    if (cleanSku && seenSkus.has(cleanSku)) continue;

    seenIds.add(p.id);
    if (cleanSku) seenSkus.add(cleanSku);
    deduplicated.push(p);
  }

  return deduplicated;
}

/**
 * Reads legacy products from localStorage strictly as a READ-ONLY fallback
 * for un-migrated users.
 */
function readLegacyProductsFromLocalStorage(): Product[] {
  try {
    const { data } = safeParseStorage<Product[]>(PRODUCTS_STORAGE_KEY);
    if (data && Array.isArray(data)) {
      return deduplicateProducts(data);
    }
  } catch (e) {
    console.error('Failed to read legacy products from localStorage', e);
  }
  return [];
}

/**
 * Reads legacy sales from localStorage strictly as a READ-ONLY fallback
 * for un-migrated users. Only consults SALES_STORAGE_MIRROR_KEY if the
 * primary key is missing or corrupted — an explicit empty array in primary
 * is respected so deleted sales never resurrect.
 */
function readLegacySalesFromLocalStorage(): SaleTransaction[] {
  try {
    const primary = safeParseStorage<SaleTransaction[]>(SALES_STORAGE_KEY);
    if (primary.data && Array.isArray(primary.data)) {
      return primary.data;
    }

    if (primary.data === null || primary.isCorrupted) {
      const mirror = safeParseStorage<SaleTransaction[]>(SALES_STORAGE_MIRROR_KEY);
      if (mirror.data && Array.isArray(mirror.data) && mirror.data.length > 0) {
        console.warn('Recovered legacy sales from backup mirror.');
        return mirror.data;
      }
    }
  } catch (e) {
    console.error('Failed to read legacy sales from localStorage', e);
  }
  return [];
}

/**
 * Loads products from IndexedDB first.
 * Only falls back to localStorage for un-migrated users (when IDB is empty and migration has not run).
 */
export async function loadProducts(overrideDb?: IDBDatabase): Promise<Product[]> {
  if (overrideDb || isIndexedDBAvailable()) {
    try {
      const dbProducts = await getAllProducts(overrideDb);
      if (dbProducts.length > 0) {
        return deduplicateProducts(dbProducts);
      }

      const migrated = await hasCompletedMigration(overrideDb);
      if (migrated) {
        return [];
      }

      return readLegacyProductsFromLocalStorage();
    } catch (e) {
      console.error('Failed to load products from IndexedDB:', e);
    }
  }

  const migratedInStorage =
    typeof localStorage !== 'undefined' &&
    localStorage.getItem(LOCALSTORAGE_MIGRATED_FLAG) === 'true';
  if (migratedInStorage) {
    return [];
  }
  return readLegacyProductsFromLocalStorage();
}

/**
 * Loads sales from IndexedDB first.
 * Only falls back to localStorage for un-migrated users. Once migrated, an empty
 * IndexedDB sales store stays empty and never resurrects old mirror data.
 */
export async function loadSales(overrideDb?: IDBDatabase): Promise<SaleTransaction[]> {
  if (overrideDb || isIndexedDBAvailable()) {
    try {
      const dbSales = await getAllSales(overrideDb);
      if (dbSales.length > 0) {
        return dbSales;
      }

      const migrated = await hasCompletedMigration(overrideDb);
      if (migrated) {
        return [];
      }

      return readLegacySalesFromLocalStorage();
    } catch (e) {
      console.error('Failed to load sales from IndexedDB:', e);
    }
  }

  const migratedInStorage =
    typeof localStorage !== 'undefined' &&
    localStorage.getItem(LOCALSTORAGE_MIGRATED_FLAG) === 'true';
  if (migratedInStorage) {
    return [];
  }
  return readLegacySalesFromLocalStorage();
}

/**
 * Loads user-created shelves from IndexedDB.
 */
export async function loadShelves(overrideDb?: IDBDatabase): Promise<Shelf[]> {
  if (overrideDb || isIndexedDBAvailable()) {
    try {
      return await getAllShelves(overrideDb);
    } catch (e) {
      console.error('Failed to load shelves from IndexedDB:', e);
    }
  }
  return [];
}

/**
 * Loads profile settings from storage with fallback recovery.
 */
export function loadProfile(): UserProfile {
  if (typeof localStorage === 'undefined') {
    return DEFAULT_PROFILE;
  }
  try {
    const saved =
      localStorage.getItem(PROFILE_STORAGE_KEY) ||
      localStorage.getItem(PROFILE_BACKUP_KEY);
    let profile = { ...DEFAULT_PROFILE };
    if (saved) {
      profile = { ...DEFAULT_PROFILE, ...JSON.parse(saved) };
      delete profile.avatarUrl;
    }

    const ownerBackup = localStorage.getItem(OWNER_NAME_BACKUP_KEY);
    if (ownerBackup && ownerBackup.trim()) {
      profile.ownerName = ownerBackup;
    }
    const storeBackup = localStorage.getItem(STORE_NAME_BACKUP_KEY);
    if (storeBackup && storeBackup.trim()) {
      profile.storeName = storeBackup;
    }
    return profile;
  } catch (e) {
    console.error('Failed to load profile from localStorage', e);
  }
  return DEFAULT_PROFILE;
}

/**
 * Persists profile settings to IndexedDB and non-product/non-sale metadata keys in localStorage.
 */
export function saveProfile(userProfile: UserProfile): boolean {
  try {
    const { avatarUrl: _ignoredAvatar, ...profileWithoutAvatar } = userProfile;
    if (typeof localStorage !== 'undefined') {
      const serialized = JSON.stringify(profileWithoutAvatar);
      localStorage.setItem(PROFILE_STORAGE_KEY, serialized);
      localStorage.setItem(PROFILE_BACKUP_KEY, serialized);

      if (userProfile.ownerName && userProfile.ownerName.trim() && userProfile.ownerName !== 'Store Owner') {
        localStorage.setItem(OWNER_NAME_BACKUP_KEY, userProfile.ownerName);
        localStorage.setItem(HAS_ENTERED_NAME_KEY, 'true');
        localStorage.setItem(ONBOARDED_STORAGE_KEY, 'true');
      }
      if (userProfile.storeName && userProfile.storeName.trim() && userProfile.storeName !== 'My Store') {
        localStorage.setItem(STORE_NAME_BACKUP_KEY, userProfile.storeName);
        localStorage.setItem(HAS_ENTERED_NAME_KEY, 'true');
        localStorage.setItem(ONBOARDED_STORAGE_KEY, 'true');
      }
    }

    if (isIndexedDBAvailable()) {
      saveProfileToIDB(userProfile).catch((err) =>
        console.warn('Background IndexedDB profile save error:', err)
      );
    }
    return true;
  } catch (e) {
    console.error('Failed to save profile to localStorage:', e);
    if (isIndexedDBAvailable()) {
      saveProfileToIDB(userProfile).catch(() => {});
      return true;
    }
    return false;
  }
}

/**
 * Atomically completes a sale transaction in IndexedDB:
 * Validates shelf stock against live database records, allocates the receipt number,
 * and persists inventory, sale ledger, stock movements, and receipt sequence in one transaction.
 */
export async function completeSaleTransaction(
  draftTransaction: DraftSaleTransaction,
  options?: CompleteSaleOptions
): Promise<SaleExecutionResult> {
  if (!Array.isArray(draftTransaction.items) || draftTransaction.items.length === 0) {
    return {
      success: false,
      error: 'Cannot complete sale: cart has no items.',
    };
  }

  if (!options?.db && !isIndexedDBAvailable()) {
    return {
      success: false,
      error: 'IndexedDB is unavailable: cannot complete sale.',
    };
  }

  return completeSaleTransactionInIDB(draftTransaction, options);
}

/**
 * Safely voids a sale transaction in IndexedDB, optionally restoring sold items to shelf stock
 * read from the products store inside the same transaction.
 */
export async function voidSaleTransaction(
  transactionId: string,
  reason: string,
  currentSales: SaleTransaction[],
  currentProducts: Product[],
  restoreStock = false,
  overrideDb?: IDBDatabase
): Promise<VoidSaleResult> {
  if (!overrideDb && !isIndexedDBAvailable()) {
    return {
      success: false,
      updatedSales: currentSales,
      updatedProducts: currentProducts,
      error: 'IndexedDB is unavailable: failed to void sale.',
    };
  }

  const res = await voidSaleTransactionInIDB(
    transactionId,
    reason,
    restoreStock,
    overrideDb
  );

  if (!res.success) {
    return {
      ...res,
      updatedSales: currentSales,
      updatedProducts: currentProducts,
    };
  }

  return res;
}

/**
 * Safely deletes multiple sales from history in IndexedDB.
 */
export async function clearSalesTransactions(
  saleIdsToDelete: string[],
  currentSales: SaleTransaction[],
  overrideDb?: IDBDatabase
): Promise<{ success: boolean; updatedSales: SaleTransaction[]; error?: string }> {
  if (!saleIdsToDelete || saleIdsToDelete.length === 0) {
    return { success: true, updatedSales: currentSales };
  }

  if (!overrideDb && !isIndexedDBAvailable()) {
    return {
      success: false,
      updatedSales: currentSales,
      error: 'IndexedDB is unavailable: failed to update sales ledger.',
    };
  }

  return clearSalesTransactionsInIDB(saleIdsToDelete, currentSales, overrideDb);
}

export {
  openRepositoryDB,
  closeRepositoryDB,
  migrateFromLocalStorage,
  hasCompletedMigration,
  getAllProducts,
  getAllSales,
  saveAllProducts,
  saveAllSales,
  putProduct,
  putProducts,
  deleteProduct,
  getAllStockMovements,
  getStockMovementsByProduct,
  getAllShelves,
  putShelf,
  renameShelfInIDB,
  deleteShelfInIDB,
  deleteShelfAndProductsInIDB,
  STORE_STOCK_MOVEMENTS,
  STORE_SHELVES,
  restoreAllDataInIDB,
  clearAllBusinessDataInIDB,
  completeSaleTransactionInIDB,
  voidSaleTransactionInIDB,
  clearSalesTransactionsInIDB,
  isIndexedDBAvailable,
  getProfileFromIDB,
  saveProfileToIDB,
  getReceiptSequenceFromIDB,
  saveReceiptSequenceToIDB,
  incrementReceiptSequenceInIDB,
  getImageMetadataFromIDB,
  saveImageMetadataToIDB,
  getAllImageMetadataFromIDB,
  deleteImageMetadataFromIDB,
  checkStorageHealth,
  recoverCorruptedDatabase,
};

export type {
  CompleteSaleOptions,
  SaleExecutionResult,
  VoidSaleResult,
  ProductMutationResult,
  ProductWriteOptions,
  ShelfMutationResult,
  StorageHealthReport,
  CorruptionRecoveryResult,
};
