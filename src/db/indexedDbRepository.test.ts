import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

class MemoryStorage implements Storage {
  private store: Record<string, string> = {};
  get length() {
    return Object.keys(this.store).length;
  }
  clear() {
    this.store = {};
  }
  getItem(key: string) {
    return this.store[key] ?? null;
  }
  key(index: number) {
    return Object.keys(this.store)[index] ?? null;
  }
  removeItem(key: string) {
    delete this.store[key];
  }
  setItem(key: string, value: string) {
    this.store[key] = String(value);
  }
}

if (typeof globalThis.localStorage === 'undefined') {
  (globalThis as any).localStorage = new MemoryStorage();
}

import {
  openRepositoryDB,
  closeRepositoryDB,
  completeSaleTransactionInIDB,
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
  voidSaleTransactionInIDB,
  migrateFromLocalStorage,
  getProfileFromIDB,
  saveProfileToIDB,
  getReceiptSequenceFromIDB,
  saveReceiptSequenceToIDB,
  incrementReceiptSequenceInIDB,
  getImageMetadataFromIDB,
  saveImageMetadataToIDB,
  getAllImageMetadataFromIDB,
  checkStorageHealth,
  recoverCorruptedDatabase,
  LOCALSTORAGE_MIGRATED_FLAG,
  REPOSITORY_DB_VERSION,
  STORE_PRODUCTS,
  STORE_SALES,
  STORE_PROFILE,
  STORE_RECEIPT_SEQUENCE,
  STORE_IMAGE_METADATA,
  STORE_STOCK_MOVEMENTS,
  STORE_SHELVES,
  STORE_META,
} from './indexedDbRepository';
import { setNextSimulatedFault } from './__testFaultInjection';
import {
  loadProducts,
  loadSales,
  completeSaleTransaction,
  clearSalesTransactions,
  voidSaleTransaction,
} from '../services/storageService';
import { createCompleteSaleHandler } from '../utils/saleHandler';
import {
  buildBackupPayload,
  restoreBackupFromFile,
  applyRestorePayload,
} from '../utils/backup';
import {
  isCompletedSale,
  calculatePHTSalesGrowth,
  generatePHTChartDataset,
} from '../utils/philippineDate';
import { getSalesReportPreview } from '../utils/generateSalesReportPdf';
import {
  closeImageStorageDB,
  saveProductImage,
  getAllProductImages,
} from '../utils/imageStorage';
import { DraftSaleTransaction, Product, SaleTransaction, UserProfile } from '../types';
import {
  PRODUCTS_STORAGE_KEY,
  SALES_STORAGE_KEY,
  SALES_STORAGE_MIRROR_KEY,
  PROFILE_STORAGE_KEY,
  CLEAN_SLATE_KEY,
  RECEIPT_SEQUENCE_KEY,
} from '../utils/storageKeys';

describe('Durable IndexedDB Repository - ACID Sales, Versioned Schema, Migration & Health', () => {
  let testDbName: string;
  let db: IDBDatabase;

  beforeEach(async () => {
    setNextSimulatedFault(null);
    testDbName = `test_stockapp_db_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    db = await openRepositoryDB(testDbName);

    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
  });

  afterEach(() => {
    setNextSimulatedFault(null);
    if (db) {
      db.close();
    }
    closeRepositoryDB();
    closeImageStorageDB();
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
  });

  it('1. Success: Completes sale, updates inventory, and appends sale ledger in one transaction', async () => {
    const productA: Product = {
      id: 'prod_a',
      name: 'Organic Milk 1L',
      category: 'Dairy',
      stock: 15,
      price: 95,
      lowStockThreshold: 3,
      sku: 'MILK-001',
    };

    const productB: Product = {
      id: 'prod_b',
      name: 'Whole Wheat Bread',
      category: 'Bakery',
      stock: 20,
      price: 65,
      lowStockThreshold: 5,
      sku: 'BREAD-001',
    };

    await saveAllProducts([productA, productB], db);

    const draftSale: DraftSaleTransaction = {
      id: 'tx_success_001',
      timestamp: '2026-10-04 10:00:00',
      createdAt: Date.now(),
      items: [
        { productId: 'prod_a', name: 'Organic Milk 1L', quantity: 3, unitPrice: 95 },
        { productId: 'prod_b', name: 'Whole Wheat Bread', quantity: 2, unitPrice: 65 },
      ],
      subtotal: 415,
      total: 415,
      paymentMethod: 'cash',
      itemCount: 5,
      primaryItemName: 'Organic Milk 1L',
    };

    const result = await completeSaleTransactionInIDB(draftSale, { db });

    expect(result.success).toBe(true);
    expect(result.transaction?.id).toBe('tx_success_001');
    expect(result.transaction?.transactionNumber).toBe('SA-01');
    expect(result.updatedProducts?.find((p) => p.id === 'prod_a')?.stock).toBe(12);
    expect(result.updatedProducts?.find((p) => p.id === 'prod_b')?.stock).toBe(18);

    const persistedProducts = await getAllProducts(db);
    expect(persistedProducts).toHaveLength(2);
    expect(persistedProducts.find((p) => p.id === 'prod_a')?.stock).toBe(12);
    expect(persistedProducts.find((p) => p.id === 'prod_b')?.stock).toBe(18);

    const persistedSales = await getAllSales(db);
    expect(persistedSales).toHaveLength(1);
    expect(persistedSales[0].id).toBe('tx_success_001');
    expect(persistedSales[0].transactionNumber).toBe('SA-01');
    expect(persistedSales[0].total).toBe(415);
  });

  it('2. Quota/write failure: Rolls back transaction completely; neither inventory nor ledger changes persist', async () => {
    const initialProduct: Product = {
      id: 'prod_quota_test',
      name: 'Gourmet Coffee Beans',
      category: 'Beverages',
      stock: 10,
      price: 350,
      lowStockThreshold: 2,
    };

    await saveAllProducts([initialProduct], db);

    const saleTransaction: DraftSaleTransaction = {
      id: 'tx_quota_fail',
      timestamp: '2026-10-04 10:15:00',
      items: [{ productId: 'prod_quota_test', name: 'Gourmet Coffee Beans', quantity: 3, unitPrice: 350 }],
      subtotal: 1050,
      total: 1050,
      paymentMethod: 'cash',
      itemCount: 3,
      primaryItemName: 'Gourmet Coffee Beans',
    };

    setNextSimulatedFault('sale_quota_error');
    const result = await completeSaleTransactionInIDB(saleTransaction, { db });

    expect(result.success).toBe(false);
    expect(result.isQuotaError).toBe(true);
    expect(result.error).toMatch(/quota exceeded/i);

    const persistedProducts = await getAllProducts(db);
    expect(persistedProducts.find((p) => p.id === 'prod_quota_test')?.stock).toBe(10);

    const persistedSales = await getAllSales(db);
    expect(persistedSales).toHaveLength(0);
  });

  it('3. Duplicate submission: Rejects duplicate sale ID and aborts transaction without modifying inventory', async () => {
    const product: Product = {
      id: 'prod_dup_test',
      name: 'Green Tea 100g',
      category: 'Beverages',
      stock: 10,
      price: 120,
      lowStockThreshold: 2,
    };
    await saveAllProducts([product], db);

    const saleTransaction: DraftSaleTransaction = {
      id: 'tx_unique_123',
      timestamp: '2026-10-04 10:30:00',
      items: [{ productId: 'prod_dup_test', name: 'Green Tea 100g', quantity: 2, unitPrice: 120 }],
      subtotal: 240,
      total: 240,
      paymentMethod: 'cash',
      itemCount: 2,
      primaryItemName: 'Green Tea 100g',
    };

    const firstResult = await completeSaleTransactionInIDB(saleTransaction, { db });
    expect(firstResult.success).toBe(true);

    const midProducts = await getAllProducts(db);
    expect(midProducts.find((p) => p.id === 'prod_dup_test')?.stock).toBe(8);

    const secondResult = await completeSaleTransactionInIDB(saleTransaction, { db });

    expect(secondResult.success).toBe(false);
    expect(secondResult.error).toMatch(/duplicate sale submission/i);

    const finalProducts = await getAllProducts(db);
    expect(finalProducts.find((p) => p.id === 'prod_dup_test')?.stock).toBe(8);

    const finalSales = await getAllSales(db);
    expect(finalSales).toHaveLength(1);
  });

  it('4. Simulated failure between inventory and ledger writes: Verifies atomic rollback', async () => {
    const initialProduct: Product = {
      id: 'prod_crash_test',
      name: 'Fresh Mangoes 1kg',
      category: 'Fruits',
      stock: 50,
      price: 180,
      lowStockThreshold: 5,
    };
    await saveAllProducts([initialProduct], db);

    const saleTransaction: DraftSaleTransaction = {
      id: 'tx_crash_sim',
      timestamp: '2026-10-04 10:45:00',
      items: [{ productId: 'prod_crash_test', name: 'Fresh Mangoes 1kg', quantity: 5, unitPrice: 180 }],
      subtotal: 900,
      total: 900,
      paymentMethod: 'cash',
      itemCount: 5,
      primaryItemName: 'Fresh Mangoes 1kg',
    };

    setNextSimulatedFault('sale_failure_between_writes');
    const result = await completeSaleTransactionInIDB(saleTransaction, { db });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/simulated failure between inventory/i);

    const persistedProducts = await getAllProducts(db);
    expect(persistedProducts.find((p) => p.id === 'prod_crash_test')?.stock).toBe(50);

    const persistedSales = await getAllSales(db);
    expect(persistedSales).toHaveLength(0);
  });

  it('5. Stores business-critical profile, receipt sequence, and image metadata in IndexedDB', async () => {
    // 1. Verify object stores exist in database
    expect(db.objectStoreNames.contains(STORE_PRODUCTS)).toBe(true);
    expect(db.objectStoreNames.contains(STORE_SALES)).toBe(true);
    expect(db.objectStoreNames.contains(STORE_PROFILE)).toBe(true);
    expect(db.objectStoreNames.contains(STORE_RECEIPT_SEQUENCE)).toBe(true);
    expect(db.objectStoreNames.contains(STORE_IMAGE_METADATA)).toBe(true);

    // 2. Test Profile persistence in IDB
    const profile: UserProfile = {
      ownerName: 'Maria Santos',
      storeName: 'Sari-Sari Store Manila',
      email: 'maria@example.com',
      phone: '09171234567',
      address: 'Manila, Philippines',
      businessType: 'Retail & Grocery',
      currency: 'PHP (₱)',
    };
    const savedProf = await saveProfileToIDB(profile, db);
    expect(savedProf).toBe(true);

    const loadedProf = await getProfileFromIDB(db);
    expect(loadedProf?.ownerName).toBe('Maria Santos');
    expect(loadedProf?.storeName).toBe('Sari-Sari Store Manila');

    // 3. Test Monotonic Receipt Sequence in IDB
    await saveReceiptSequenceToIDB(42, db);
    const loadedSeq = await getReceiptSequenceFromIDB(db);
    expect(loadedSeq).toBe(42);

    const nextSeq = await incrementReceiptSequenceInIDB(db);
    expect(nextSeq).toBe(43);
    expect(await getReceiptSequenceFromIDB(db)).toBe(43);

    // 4. Test Image Metadata in IDB
    await saveImageMetadataToIDB(
      {
        id: 'prod_coffee_beans',
        sizeBytes: 25400,
        mimeType: 'image/webp',
        updatedAt: Date.now(),
      },
      db
    );

    const meta = await getImageMetadataFromIDB('prod_coffee_beans', db);
    expect(meta?.id).toBe('prod_coffee_beans');
    expect(meta?.sizeBytes).toBe(25400);

    const allMeta = await getAllImageMetadataFromIDB(db);
    expect(allMeta).toHaveLength(1);
  });

  it('6. Safe and idempotent multi-store migration from localStorage', async () => {
    const legacyProducts: Product[] = [
      { id: 'p1', name: 'Product 1', category: 'General', stock: 10, price: 50, lowStockThreshold: 2 },
      { id: 'p2', name: 'Product 2', category: 'General', stock: 20, price: 100, lowStockThreshold: 5 },
    ];
    const legacySales: SaleTransaction[] = [
      {
        id: 'tx_legacy',
        transactionNumber: 'SA-05',
        timestamp: '2026-10-01 10:00:00',
        items: [{ productId: 'p1', name: 'Product 1', quantity: 1, unitPrice: 50 }],
        subtotal: 50,
        total: 50,
        paymentMethod: 'cash',
        itemCount: 1,
        primaryItemName: 'Product 1',
      },
    ];
    const legacyProfile: UserProfile = {
      ownerName: 'Juan Dela Cruz',
      storeName: 'Juan Store',
      email: '',
      phone: '',
      address: '',
      businessType: 'Retail & Grocery',
      currency: 'PHP (₱)',
    };

    localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(legacyProducts));
    localStorage.setItem(SALES_STORAGE_KEY, JSON.stringify(legacySales));
    localStorage.setItem(SALES_STORAGE_MIRROR_KEY, JSON.stringify(legacySales));
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(legacyProfile));
    localStorage.setItem(RECEIPT_SEQUENCE_KEY, '5');

    const firstRun = await migrateFromLocalStorage(db);
    expect(firstRun.migrated).toBe(true);
    expect(firstRun.productCount).toBe(2);
    expect(firstRun.saleCount).toBe(1);
    expect(firstRun.profileMigrated).toBe(true);
    expect(firstRun.receiptSeqMigrated).toBe(true);

    // Verify all stores
    const productsInDb = await getAllProducts(db);
    expect(productsInDb).toHaveLength(2);

    const salesInDb = await getAllSales(db);
    expect(salesInDb).toHaveLength(1);

    const profileInDb = await getProfileFromIDB(db);
    expect(profileInDb?.ownerName).toBe('Juan Dela Cruz');

    const seqInDb = await getReceiptSequenceFromIDB(db);
    expect(seqInDb).toBe(5);

    // Second run: must be idempotent and not duplicate
    const secondRun = await migrateFromLocalStorage(db);
    expect(secondRun.migrated).toBe(false);
    expect(secondRun.productCount).toBe(2);
    expect(secondRun.saleCount).toBe(1);
  });

  it('7. Do not automatically wipe valid data merely because a marker key is missing', async () => {
    // Scenario: User cleared cookies or marker key is absent, but IndexedDB contains valid inventory
    const valuableProduct: Product = {
      id: 'valuable_item_99',
      name: 'Premium Silk Fabric',
      category: 'Textiles',
      stock: 500,
      price: 1200,
      lowStockThreshold: 10,
    };
    await saveAllProducts([valuableProduct], db);

    // Explicitly ensure migration and clean-slate flags are missing
    localStorage.removeItem(LOCALSTORAGE_MIGRATED_FLAG);
    localStorage.removeItem(CLEAN_SLATE_KEY);

    // Run migration/check
    await migrateFromLocalStorage(db);

    // The repository MUST NOT wipe or drop existing products!
    const existingProducts = await getAllProducts(db);
    expect(existingProducts).toHaveLength(1);
    expect(existingProducts[0].id).toBe('valuable_item_99');
    expect(existingProducts[0].stock).toBe(500);
  });

  it('8. Storage health check provides accurate diagnostic status and store metrics', async () => {
    await saveAllProducts(
      [
        { id: 'p1', name: 'Item 1', category: 'General', stock: 10, price: 20, lowStockThreshold: 2 },
        { id: 'p2', name: 'Item 2', category: 'General', stock: 5, price: 40, lowStockThreshold: 1 },
      ],
      db
    );
    await saveReceiptSequenceToIDB(15, db);
    await saveProfileToIDB(
      {
        ownerName: 'Owner',
        storeName: 'Test Store',
        email: '',
        phone: '',
        address: '',
        businessType: 'Retail & Grocery',
        currency: 'PHP (₱)',
      },
      db
    );

    const report = await checkStorageHealth(db);

    expect(report.status).toBe('healthy');
    expect(report.database.isOpen).toBe(true);
    expect(report.stores.productsCount).toBe(2);
    expect(report.stores.profileConfigured).toBe(true);
    expect(report.stores.receiptSequence).toBe(15);
    expect(report.issues).toHaveLength(0);
  });

  it('9. Corruption recovery: Salvages valid products and sales from damaged records without destroying intact data', async () => {
    // Seed products store with 2 valid items and 1 corrupted/unreadable item (missing ID)
    const tx = db.transaction([STORE_PRODUCTS, STORE_SALES], 'readwrite');
    const prodStore = tx.objectStore(STORE_PRODUCTS);
    const salesStore = tx.objectStore(STORE_SALES);

    prodStore.put({ id: 'valid_p1', name: 'Valid Product 1', stock: 10, price: 100 });
    prodStore.put({ id: 'valid_p2', name: 'Valid Product 2', stock: 25, price: 50 });
    prodStore.put({ id: '', name: 'Damaged Product No ID', stock: 'corrupted' as any, price: NaN });

    salesStore.put({
      id: 'tx_valid_1',
      transactionNumber: 'SA-10',
      timestamp: '2026-10-04 12:00:00',
      items: [{ productId: 'valid_p1', name: 'Valid Product 1', quantity: 1, unitPrice: 100 }],
      total: 100,
    });
    salesStore.put({
      id: '', // Corrupted sale without ID
      transactionNumber: 'BROKEN',
      items: [],
      total: NaN,
    });

    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
    });

    // Run recovery
    const recoveryResult = await recoverCorruptedDatabase(db);

    expect(recoveryResult.success).toBe(true);
    expect(recoveryResult.salvagedProducts).toBe(2);
    expect(recoveryResult.salvagedSales).toBe(1);
    expect(recoveryResult.discardedCorruptCount).toBe(2);
    expect(recoveryResult.repairedReceiptSequence).toBe(10);

    // Verify sanitized store contents
    const cleanProducts = await getAllProducts(db);
    expect(cleanProducts).toHaveLength(2);
    expect(cleanProducts.map((p) => p.id)).toEqual(['valid_p1', 'valid_p2']);

    const cleanSales = await getAllSales(db);
    expect(cleanSales).toHaveLength(1);
    expect(cleanSales[0].id).toBe('tx_valid_1');
  });

  it('10. Per-record product writes: putProduct, putProducts (batch), and deleteProduct persist in IndexedDB', async () => {
    const p1: Product = {
      id: 'prod_single_1',
      name: 'Calamansi Juice 500ml',
      category: 'Beverages',
      price: 45,
      stock: 30,
      lowStockThreshold: 5,
      sku: 'CAL-500',
      imageUrl: 'data:image/webp;base64,AAAA',
    };
    const p2: Product = {
      id: 'prod_batch_2',
      name: 'Banana Chips 100g',
      category: 'Snacks',
      price: 60,
      stock: 12,
      lowStockThreshold: 3,
      sku: 'BAN-100',
    };
    const p3: Product = {
      id: 'prod_batch_3',
      name: 'Instant Coffee Pack',
      category: 'Beverages',
      price: 15,
      stock: 50,
      lowStockThreshold: 10,
    };

    // Insert single product
    const addRes = await putProduct(p1, db);
    expect(addRes).toEqual({ success: true });

    let persisted = await getAllProducts(db);
    expect(persisted).toHaveLength(1);
    expect(persisted[0].id).toBe('prod_single_1');
    // Image URLs are stored separately and stripped from product metadata store
    expect(persisted[0].imageUrl).toBeUndefined();

    // Update single product + add batch in ONE transaction
    const updatedP1 = { ...p1, stock: 22, price: 48 };
    const batchRes = await putProducts([updatedP1, p2, p3], db);
    expect(batchRes).toEqual({ success: true });

    persisted = await getAllProducts(db);
    expect(persisted).toHaveLength(3);
    expect(persisted.find((p) => p.id === 'prod_single_1')?.stock).toBe(22);
    expect(persisted.find((p) => p.id === 'prod_single_1')?.price).toBe(48);
    expect(persisted.find((p) => p.id === 'prod_batch_2')?.name).toBe('Banana Chips 100g');
    expect(persisted.find((p) => p.id === 'prod_batch_3')?.stock).toBe(50);

    // Delete one product
    const delRes = await deleteProduct('prod_batch_2', db);
    expect(delRes).toEqual({ success: true });

    persisted = await getAllProducts(db);
    expect(persisted).toHaveLength(2);
    expect(persisted.some((p) => p.id === 'prod_batch_2')).toBe(false);
    expect(persisted.some((p) => p.id === 'prod_single_1')).toBe(true);
    expect(persisted.some((p) => p.id === 'prod_batch_3')).toBe(true);
  });

  it('11. Failed writes: putProduct, putProducts, and deleteProduct return success:false and leave DB and caller state unchanged', async () => {
    const initial: Product = {
      id: 'prod_stable',
      name: 'Soy Sauce 385ml',
      category: 'Condiments',
      price: 28,
      stock: 14,
      lowStockThreshold: 4,
    };
    await putProduct(initial, db);

    // Simulate caller state (only mutated when result.success === true)
    let callerProductsState: Product[] = [initial];
    const applyPutIfOk = async (prod: Product) => {
      const res = await putProduct(prod, db);
      if (res.success) {
        callerProductsState = callerProductsState.some((p) => p.id === prod.id)
          ? callerProductsState.map((p) => (p.id === prod.id ? prod : p))
          : [prod, ...callerProductsState];
      }
      return res;
    };

    // Simulated quota error on putProduct
    setNextSimulatedFault('product_write_quota_error');
    const quotaFail = await applyPutIfOk({ ...initial, stock: 99 });
    expect(quotaFail.success).toBe(false);
    expect(quotaFail.isQuotaError).toBe(true);
    expect(quotaFail.error).toBeTruthy();
    expect(callerProductsState[0].stock).toBe(14);
    expect((await getAllProducts(db))[0].stock).toBe(14);

    // Simulated generic error on putProducts
    setNextSimulatedFault('product_write_error');
    const batchFail = await putProducts(
      [{ ...initial, stock: 1 }, { id: 'prod_new_fail', name: 'Vinegar', category: 'Condiments', price: 20, stock: 5, lowStockThreshold: 2 }],
      db
    );
    expect(batchFail.success).toBe(false);
    expect(batchFail.error).toBeTruthy();
    expect(await getAllProducts(db)).toHaveLength(1);
    expect((await getAllProducts(db))[0].stock).toBe(14);

    // Simulated failure on deleteProduct
    setNextSimulatedFault('product_write_error');
    const delFail = await deleteProduct('prod_stable', db);
    expect(delFail.success).toBe(false);
    expect(delFail.error).toBeTruthy();
    expect(await getAllProducts(db)).toHaveLength(1);

    // Real IndexedDB failure via closed database connection
    db.close();
    const closedWriteFail = await putProduct({ ...initial, stock: 0 }, db);
    expect(closedWriteFail.success).toBe(false);
    expect(closedWriteFail.error).toBeTruthy();
    const closedDelFail = await deleteProduct('prod_stable', db);
    expect(closedDelFail.success).toBe(false);
    expect(closedDelFail.error).toBeTruthy();

    // Reopen and verify original state remained untouched
    const reopened = await openRepositoryDB(testDbName);
    db = reopened;
    const afterReopen = await getAllProducts(reopened);
    expect(afterReopen).toHaveLength(1);
    expect(afterReopen[0].stock).toBe(14);
    expect(callerProductsState[0].stock).toBe(14);
  });

  it('12. Migration from seeded localStorage works, keeps legacy data read-only, and deleting all sales does not resurrect from old mirror', async () => {
    const legacyProducts: Product[] = [
      { id: 'leg_p1', name: 'Legacy Sugar 1kg', category: 'Pantry', price: 85, stock: 10, lowStockThreshold: 2 },
    ];
    const legacySales: SaleTransaction[] = [
      {
        id: 'leg_tx_1',
        transactionNumber: 'SA-12',
        timestamp: '2026-10-02 09:00:00',
        items: [{ productId: 'leg_p1', name: 'Legacy Sugar 1kg', quantity: 2, unitPrice: 85 }],
        subtotal: 170,
        total: 170,
        paymentMethod: 'cash',
        itemCount: 2,
        primaryItemName: 'Legacy Sugar 1kg',
      },
    ];

    localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(legacyProducts));
    localStorage.setItem(SALES_STORAGE_KEY, JSON.stringify(legacySales));
    localStorage.setItem(SALES_STORAGE_MIRROR_KEY, JSON.stringify(legacySales));
    localStorage.setItem(RECEIPT_SEQUENCE_KEY, '12');

    // Run migration from seeded localStorage
    const migration = await migrateFromLocalStorage(db);
    expect(migration.migrated).toBe(true);
    expect(migration.productCount).toBe(1);
    expect(migration.saleCount).toBe(1);
    expect(localStorage.getItem(LOCALSTORAGE_MIGRATED_FLAG)).toBe('true');

    // Legacy localStorage keys are NOT deleted automatically
    expect(localStorage.getItem(PRODUCTS_STORAGE_KEY)).toBeTruthy();
    expect(localStorage.getItem(SALES_STORAGE_MIRROR_KEY)).toBeTruthy();

    // loadProducts & loadSales return migrated data from IDB
    expect(await loadProducts(db)).toHaveLength(1);
    expect(await loadSales(db)).toHaveLength(1);

    // Delete all sales from IDB
    const clearRes = await clearSalesTransactions(['leg_tx_1'], legacySales, db);
    expect(clearRes.success).toBe(true);
    expect(clearRes.updatedSales).toHaveLength(0);

    // Delete all products from IDB
    const delProdRes = await deleteProduct('leg_p1', db);
    expect(delProdRes.success).toBe(true);

    // Legacy localStorage mirror still exists, but reloading / re-running migration MUST NOT resurrect deleted data
    expect(localStorage.getItem(SALES_STORAGE_MIRROR_KEY)).toBeTruthy();
    const reMigration = await migrateFromLocalStorage(db);
    expect(reMigration.migrated).toBe(false);
    expect(reMigration.saleCount).toBe(0);
    expect(reMigration.productCount).toBe(0);

    expect(await loadSales(db)).toEqual([]);
    expect(await loadProducts(db)).toEqual([]);
  });

  it('13. Backup export and restore round-trip commits to IndexedDB as primary store with rollback on failure', async () => {
    const prodA: Product = {
      id: 'bak_p1',
      name: 'Pandecoco Pack',
      category: 'Bakery',
      price: 40,
      stock: 18,
      lowStockThreshold: 4,
      sku: 'PAN-01',
    };
    const saleA: SaleTransaction = {
      id: 'bak_tx_1',
      transactionNumber: 'SA-21',
      timestamp: '2026-10-05 14:00:00',
      createdAt: 1759644000000,
      items: [{ productId: 'bak_p1', name: 'Pandecoco Pack', quantity: 2, unitPrice: 40 }],
      subtotal: 80,
      total: 80,
      paymentMethod: 'gcash',
      itemCount: 2,
      primaryItemName: 'Pandecoco Pack',
    };
    const profA: UserProfile = {
      ownerName: 'Elena Cruz',
      storeName: 'Elena Panaderia',
      email: 'elena@example.com',
      phone: '09170001122',
      address: 'Cebu City',
      businessType: 'Bakery',
      currency: 'PHP (₱)',
    };

    await putProduct(prodA, db);
    await saveAllSales([saleA], db);
    await saveProfileToIDB(profA, db);
    await saveReceiptSequenceToIDB(21, db);
    await saveProductImage('bak_p1', 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=');
    localStorage.setItem(LOCALSTORAGE_MIGRATED_FLAG, 'true');

    // 1. Export backup from IDB
    const exportedJson = await buildBackupPayload(db);
    const parsedExport = JSON.parse(exportedJson);
    expect(parsedExport.products).toHaveLength(1);
    expect(parsedExport.products[0].id).toBe('bak_p1');
    expect(parsedExport.sales).toHaveLength(1);
    expect(parsedExport.sales[0].id).toBe('bak_tx_1');
    expect(parsedExport.lastReceiptSeq).toBe(21);
    expect(parsedExport.images['bak_p1']).toBeTruthy();

    // Validate through restoreBackupFromFile
    const backupFile = new File([exportedJson], 'backup.json', { type: 'application/json' });
    const summary = await restoreBackupFromFile(backupFile);
    expect(summary.productCount).toBe(1);
    expect(summary.salesCount).toBe(1);
    expect(summary.storeName).toBe('Elena Panaderia');

    // 2. Replace current DB contents with different data to verify restore overwrites IDB cleanly
    const otherProd: Product = {
      id: 'tmp_other',
      name: 'Temp Item',
      category: 'General',
      price: 10,
      stock: 1,
      lowStockThreshold: 1,
    };
    await saveAllProducts([otherProd], db);
    await saveAllSales([], db);
    await saveReceiptSequenceToIDB(2, db);

    // Test rollback when restore fails during primary IDB write
    setNextSimulatedFault('restore_write_error');
    await expect(
      applyRestorePayload(summary.backupData, {
        db,
        skipReload: true,
      })
    ).rejects.toThrow(/restore/i);

    // Original temp item should still be preserved after failed restore rollback
    const afterFailedRestore = await getAllProducts(db);
    expect(afterFailedRestore).toHaveLength(1);
    expect(afterFailedRestore[0].id).toBe('tmp_other');
    expect(await getReceiptSequenceFromIDB(db)).toBe(2);

    // 3. Clear localStorage product/sales mirrors and perform actual restore
    localStorage.removeItem(PRODUCTS_STORAGE_KEY);
    localStorage.removeItem(SALES_STORAGE_KEY);
    localStorage.removeItem(SALES_STORAGE_MIRROR_KEY);

    await applyRestorePayload(summary.backupData, { db, skipReload: true });

    // Verify IndexedDB holds the restored data as primary store
    const restoredProducts = await getAllProducts(db);
    expect(restoredProducts).toHaveLength(1);
    expect(restoredProducts[0].id).toBe('bak_p1');
    expect(restoredProducts[0].stock).toBe(18);

    const restoredSales = await getAllSales(db);
    expect(restoredSales).toHaveLength(1);
    expect(restoredSales[0].id).toBe('bak_tx_1');

    const restoredProf = await getProfileFromIDB(db);
    expect(restoredProf?.storeName).toBe('Elena Panaderia');
    expect(await getReceiptSequenceFromIDB(db)).toBe(21);

    const restoredImages = await getAllProductImages();
    expect(restoredImages['bak_p1']).toBeTruthy();

    // Verify restore did NOT write product/sales mirrors to localStorage
    expect(localStorage.getItem(PRODUCTS_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(SALES_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(SALES_STORAGE_MIRROR_KEY)).toBeNull();
  });

  it('14. Un-migrated fallback reads legacy localStorage without mirror resurrection when primary is explicitly empty', async () => {
    const legacySale: SaleTransaction = {
      id: 'mirror_only_tx',
      transactionNumber: 'SA-01',
      timestamp: '2026-10-01 08:00:00',
      items: [],
      subtotal: 50,
      total: 50,
      paymentMethod: 'cash',
      itemCount: 1,
      primaryItemName: 'Water',
    };

    // User explicitly emptied SALES_STORAGE_KEY before migration while mirror still had stale data
    localStorage.setItem(SALES_STORAGE_KEY, JSON.stringify([]));
    localStorage.setItem(SALES_STORAGE_MIRROR_KEY, JSON.stringify([legacySale]));

    expect(await loadSales(db)).toEqual([]);

    // When primary is missing (or corrupted), un-migrated user recovers from mirror
    localStorage.removeItem(SALES_STORAGE_KEY);
    const recovered = await loadSales(db);
    expect(recovered).toHaveLength(1);
    expect(recovered[0].id).toBe('mirror_only_tx');
  });

  it('15. Void sale keeps the ledger record & receipt number, requires a reason, and rejects double-void', async () => {
    const prod: Product = {
      id: 'void_p1',
      name: 'Vinegar 385ml',
      category: 'Condiments',
      price: 25,
      stock: 20,
      lowStockThreshold: 5,
    };
    const sale: SaleTransaction = {
      id: 'tx_void_audit',
      transactionNumber: 'SA-42',
      timestamp: new Date().toISOString(),
      createdAt: Date.now(),
      items: [{ productId: 'void_p1', name: 'Vinegar 385ml', quantity: 2, unitPrice: 25 }],
      subtotal: 50,
      total: 50,
      paymentMethod: 'cash',
      itemCount: 2,
      primaryItemName: 'Vinegar 385ml',
    };

    await putProduct(prod, db);
    await saveAllSales([sale], db);

    // Blank reason is rejected
    const blankRes = await voidSaleTransactionInIDB('tx_void_audit', '   ', false, db);
    expect(blankRes.success).toBe(false);
    expect(blankRes.error).toMatch(/reason/i);

    // Valid void succeeds
    const voidRes = await voidSaleTransactionInIDB('tx_void_audit', 'Customer cancelled', false, db);
    expect(voidRes.success).toBe(true);
    expect(voidRes.voidedSale?.status).toBe('voided');
    expect(voidRes.voidedSale?.voidReason).toBe('Customer cancelled');
    expect(typeof voidRes.voidedSale?.voidedAt).toBe('number');
    expect(voidRes.voidedSale?.transactionNumber).toBe('SA-42');

    // Record is still present in IndexedDB with intact receipt number
    const persistedSales = await getAllSales(db);
    expect(persistedSales).toHaveLength(1);
    expect(persistedSales[0].id).toBe('tx_void_audit');
    expect(persistedSales[0].transactionNumber).toBe('SA-42');
    expect(persistedSales[0].status).toBe('voided');
    expect(persistedSales[0].voidReason).toBe('Customer cancelled');

    // Double-void must be rejected
    const doubleRes = await voidSaleTransactionInIDB('tx_void_audit', 'Duplicate attempt', true, db);
    expect(doubleRes.success).toBe(false);
    expect(doubleRes.error).toMatch(/already voided/i);

    // Stock remained unchanged because first void had restoreStock=false and double-void was rejected
    const persistedProducts = await getAllProducts(db);
    expect(persistedProducts[0].stock).toBe(20);
  });

  it('16. Void restores stock read from the live products store only when restoreStock is true', async () => {
    const prodA: Product = {
      id: 'rest_p1',
      name: 'Rice 1kg',
      category: 'Grains',
      price: 55,
      stock: 10,
      lowStockThreshold: 2,
    };
    const prodB: Product = {
      id: 'rest_p2',
      name: 'Cooking Oil',
      category: 'Pantry',
      price: 75,
      stock: 8,
      lowStockThreshold: 2,
    };

    await putProducts([prodA, prodB], db);

    const saleA: SaleTransaction = {
      id: 'tx_no_restore',
      transactionNumber: 'SA-101',
      timestamp: new Date().toISOString(),
      createdAt: Date.now(),
      items: [{ productId: 'rest_p1', name: 'Rice 1kg', quantity: 3, unitPrice: 55 }],
      subtotal: 165,
      total: 165,
      paymentMethod: 'cash',
      itemCount: 3,
      primaryItemName: 'Rice 1kg',
    };
    const saleB: SaleTransaction = {
      id: 'tx_with_restore',
      transactionNumber: 'SA-102',
      timestamp: new Date().toISOString(),
      createdAt: Date.now() + 1000,
      items: [
        { productId: 'rest_p1', name: 'Rice 1kg', quantity: 2, unitPrice: 55 },
        { productId: 'rest_p2', name: 'Cooking Oil', quantity: 4, unitPrice: 75 },
      ],
      subtotal: 410,
      total: 410,
      paymentMethod: 'gcash',
      itemCount: 6,
      primaryItemName: 'Rice 1kg',
    };

    await saveAllSales([saleA, saleB], db);

    // Void saleA with restoreStock=false -> stock stays untouched
    const resA = await voidSaleTransaction(
      'tx_no_restore',
      'Price adjustment',
      [saleA, saleB],
      [prodA, prodB],
      false,
      db
    );
    expect(resA.success).toBe(true);
    let currentProds = await getAllProducts(db);
    expect(currentProds.find((p) => p.id === 'rest_p1')?.stock).toBe(10);

    // Update prodA stock in IDB directly (simulating a restock between sale and void)
    await putProduct({ ...prodA, stock: 15 }, db);

    // Void saleB with stale caller products ([prodA: 10]) and restoreStock=true ->
    // MUST add back to live IDB stock (15 + 2 = 17), not stale caller stock (10 + 2 = 12)
    const resB = await voidSaleTransaction(
      'tx_with_restore',
      'Wrong checkout',
      [saleA, saleB],
      [prodA, prodB],
      true,
      db
    );
    expect(resB.success).toBe(true);
    currentProds = await getAllProducts(db);
    expect(currentProds.find((p) => p.id === 'rest_p1')?.stock).toBe(17);
    expect(currentProds.find((p) => p.id === 'rest_p2')?.stock).toBe(12);
  });

  it('17. Voided sales are excluded from every total/chart/report, while legacy sales without status count as completed', () => {
    const now = Date.now();
    // Legacy completed sale without `status` field
    const legacySale: SaleTransaction = {
      id: 'tx_legacy_completed',
      transactionNumber: 'SA-01',
      timestamp: new Date(now).toISOString(),
      createdAt: now,
      items: [{ productId: 'p1', name: 'Milk', quantity: 2, unitPrice: 100 }],
      subtotal: 200,
      total: 200,
      paymentMethod: 'cash',
      itemCount: 2,
      primaryItemName: 'Milk',
    };
    const voidedSale: SaleTransaction = {
      id: 'tx_voided_excluded',
      transactionNumber: 'SA-02',
      timestamp: new Date(now).toISOString(),
      createdAt: now,
      items: [{ productId: 'p1', name: 'Milk', quantity: 5, unitPrice: 100 }],
      subtotal: 500,
      total: 500,
      paymentMethod: 'gcash',
      itemCount: 5,
      primaryItemName: 'Milk',
      status: 'voided',
      voidedAt: now + 500,
      voidReason: 'Test void',
    };

    expect(isCompletedSale(legacySale)).toBe(true);
    expect(isCompletedSale(voidedSale)).toBe(false);

    const salesList = [legacySale, voidedSale];
    const growth = calculatePHTSalesGrowth(salesList);
    expect(growth.todayTotal).toBe(200);
    expect(growth.todayCount).toBe(1);
    expect(growth.thisWeekTotal).toBe(200);
    expect(growth.thisMonthTotal).toBe(200);
    expect(growth.thisMonthCount).toBe(1);

    const chart = generatePHTChartDataset(salesList, '7d');
    expect(chart.total).toBe(200);

    const reportPreview = getSalesReportPreview({
      period: 'all',
      products: [
        { id: 'p1', name: 'Milk', category: 'Dairy', price: 100, stock: 10, lowStockThreshold: 2 },
      ],
      sales: salesList,
    });
    expect(reportPreview.totalRevenue).toBe(200);
    expect(reportPreview.transactionCount).toBe(1);
    expect(reportPreview.itemsSold).toBe(2);
  });

  it('18. Backup export/import preserves void metadata and restores legacy backups without status as completed', async () => {
    const voidedSale: SaleTransaction = {
      id: 'bak_void_1',
      transactionNumber: 'SA-30',
      timestamp: '2026-10-05 15:00:00',
      createdAt: 1759647600000,
      items: [{ productId: 'bak_p1', name: 'Coffee', quantity: 1, unitPrice: 60 }],
      subtotal: 60,
      total: 60,
      paymentMethod: 'cash',
      itemCount: 1,
      primaryItemName: 'Coffee',
      status: 'voided',
      voidedAt: 1759648000000,
      voidReason: 'Damaged cup',
    };

    // Export and restore backup containing voided sale
    await putProduct(
      { id: 'bak_p1', name: 'Coffee', category: 'Drinks', price: 60, stock: 10, lowStockThreshold: 2 },
      db
    );
    await saveAllSales([voidedSale], db);
    localStorage.setItem(LOCALSTORAGE_MIGRATED_FLAG, 'true');

    const exportedJson = await buildBackupPayload(db);
    const parsedExport = JSON.parse(exportedJson);
    expect(parsedExport.sales[0].status).toBe('voided');
    expect(parsedExport.sales[0].voidedAt).toBe(1759648000000);
    expect(parsedExport.sales[0].voidReason).toBe('Damaged cup');

    // Old backup without `status` on sales
    const legacyBackupPayload = {
      ...parsedExport,
      sales: [
        {
          id: 'old_tx_no_status',
          transactionNumber: 'SA-09',
          timestamp: '2026-09-01 10:00:00',
          createdAt: 1756692000000,
          items: [{ productId: 'bak_p1', name: 'Coffee', quantity: 2, unitPrice: 60 }],
          subtotal: 120,
          total: 120,
          paymentMethod: 'cash',
          itemCount: 2,
          primaryItemName: 'Coffee',
        },
        parsedExport.sales[0],
      ],
    };

    const file = new File([JSON.stringify(legacyBackupPayload)], 'legacy-backup.json', {
      type: 'application/json',
    });
    const summary = await restoreBackupFromFile(file);
    await applyRestorePayload(summary.backupData, { db, skipReload: true });

    const restoredSales = await getAllSales(db);
    const restoredLegacy = restoredSales.find((s) => s.id === 'old_tx_no_status');
    const restoredVoided = restoredSales.find((s) => s.id === 'bak_void_1');

    expect(restoredLegacy?.status).toBe('completed');
    expect(restoredVoided?.status).toBe('voided');
    expect(restoredVoided?.voidedAt).toBe(1759648000000);
    expect(restoredVoided?.voidReason).toBe('Damaged cup');
  });

  it('19. Stock movements are created atomically with sales and voids, and rolled-back sales leave no movement', async () => {
    const prodA: Product = {
      id: 'mov_p1',
      name: 'Sparkling Water',
      category: 'Drinks',
      price: 35,
      stock: 10,
      lowStockThreshold: 2,
    };

    await putProduct(prodA, db);

    const saleOk: DraftSaleTransaction = {
      id: 'mov_tx_ok',
      timestamp: '2026-10-06 10:00:00',
      createdAt: 1759716000000,
      items: [{ productId: 'mov_p1', name: 'Sparkling Water', quantity: 4, unitPrice: 35 }],
      subtotal: 140,
      total: 140,
      paymentMethod: 'cash',
      itemCount: 4,
      primaryItemName: 'Sparkling Water',
    };

    const okRes = await completeSaleTransactionInIDB(saleOk, { db });
    expect(okRes.success).toBe(true);

    // Failed / rolled-back sale (between writes + quota error) must leave ZERO extra movements
    const saleFail: DraftSaleTransaction = {
      id: 'mov_tx_fail',
      timestamp: '2026-10-06 10:05:00',
      createdAt: 1759716300000,
      items: [{ productId: 'mov_p1', name: 'Sparkling Water', quantity: 2, unitPrice: 35 }],
      subtotal: 70,
      total: 70,
      paymentMethod: 'cash',
      itemCount: 2,
      primaryItemName: 'Sparkling Water',
    };

    setNextSimulatedFault('sale_failure_between_writes');
    const failRes1 = await completeSaleTransactionInIDB(saleFail, { db });
    expect(failRes1.success).toBe(false);

    setNextSimulatedFault('sale_quota_error');
    const failRes2 = await completeSaleTransactionInIDB(saleFail, { db });
    expect(failRes2.success).toBe(false);

    let movements = await getStockMovementsByProduct('mov_p1', db);
    expect(movements).toHaveLength(2); // initial (+10) and sale (-4)
    expect(movements.some((m) => m.refId === 'mov_tx_fail')).toBe(false);
    const saleMov = movements.find((m) => m.reason === 'sale');
    expect(saleMov?.delta).toBe(-4);
    expect(saleMov?.stockAfter).toBe(6);
    expect(saleMov?.refId).toBe('mov_tx_ok');

    // Void with restoreStock=true appends positive 'void' movement inside same transaction
    const voidRes = await voidSaleTransactionInIDB(
      'mov_tx_ok',
      'Wrong order',
      true,
      db
    );
    expect(voidRes.success).toBe(true);

    movements = await getStockMovementsByProduct('mov_p1', db);
    expect(movements).toHaveLength(3);
    const voidMov = movements.find((m) => m.reason === 'void');
    expect(voidMov?.delta).toBe(4);
    expect(voidMov?.stockAfter).toBe(10);
    expect(voidMov?.refId).toBe('mov_tx_ok');
    expect(voidMov?.note).toBe('Wrong order');
  });

  it('20. Removes silent stock clamp: deductions below 0 reject cleanly without writing or clamping', async () => {
    const prod: Product = {
      id: 'noclamp_p1',
      name: 'Sardines 155g',
      category: 'Canned Goods',
      price: 26,
      stock: 3,
      lowStockThreshold: 2,
    };
    await putProduct(prod, db);

    const oversellTx: DraftSaleTransaction = {
      id: 'tx_oversell',
      timestamp: '2026-10-06 11:00:00',
      createdAt: Date.now(),
      items: [{ productId: 'noclamp_p1', name: 'Sardines 155g', quantity: 5, unitPrice: 26 }],
      subtotal: 130,
      total: 130,
      paymentMethod: 'cash',
      itemCount: 5,
      primaryItemName: 'Sardines 155g',
    };

    // Live IDB check catches 3 - 5 < 0 without clamping
    const res = await completeSaleTransactionInIDB(oversellTx, { db });
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/insufficient stock/i);

    // Direct negative putProduct is rejected
    const negPut = await putProduct({ ...prod, stock: -1 }, db);
    expect(negPut.success).toBe(false);

    // Live stock remains untouched at 3 and only the 'initial' movement exists
    expect((await getAllProducts(db))[0].stock).toBe(3);
    expect(await getAllSales(db)).toHaveLength(0);
    const movements = await getStockMovementsByProduct('noclamp_p1', db);
    expect(movements).toHaveLength(1);
    expect(movements[0].reason).toBe('initial');
  });

  it('21. Manual edits log initial/restock/adjustment and product deletion logs product_deleted newest first', async () => {
    const prod: Product = {
      id: 'manual_p1',
      name: 'Brown Sugar 500g',
      category: 'Pantry',
      price: 45,
      stock: 10,
      lowStockThreshold: 3,
    };

    // 1. Add product -> 'initial'
    await putProduct(prod, db);
    // 2. Increase stock -> 'restock' (+8)
    await new Promise((r) => setTimeout(r, 5));
    await putProduct({ ...prod, stock: 18 }, db);
    // 3. Price-only edit -> no movement emitted
    await new Promise((r) => setTimeout(r, 5));
    await putProduct({ ...prod, stock: 18, price: 48 }, db);
    // 4. Decrease stock manually -> 'adjustment' (-6)
    await new Promise((r) => setTimeout(r, 5));
    await putProduct({ ...prod, stock: 12, price: 48 }, db);
    // 5. Delete product -> 'product_deleted' (-12, stockAfter: 0)
    await new Promise((r) => setTimeout(r, 5));
    await deleteProduct('manual_p1', db);

    const history = await getStockMovementsByProduct('manual_p1', db);
    expect(history).toHaveLength(4);
    // Newest first ordering
    expect(history.map((m) => m.reason)).toEqual([
      'product_deleted',
      'adjustment',
      'restock',
      'initial',
    ]);
    expect(history.map((m) => m.delta)).toEqual([-12, -6, 8, 10]);
    expect(history.map((m) => m.stockAfter)).toEqual([0, 12, 18, 10]);
    expect(await getAllProducts(db)).toHaveLength(0);
  });

  it('22. Database upgrade v2 -> v3 adds stock_movements store without losing existing products or sales', async () => {
    const upgradeDbName = `upgrade_v2_to_v3_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    // 1. Create a v2 database matching the previous schema
    const v2Db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(upgradeDbName, 2);
      req.onupgradeneeded = (event) => {
        const upgradeDb = (event.target as IDBOpenDBRequest).result;
        const pStore = upgradeDb.createObjectStore(STORE_PRODUCTS, { keyPath: 'id' });
        pStore.createIndex('sku', 'sku', { unique: false });
        pStore.createIndex('category', 'category', { unique: false });

        const sStore = upgradeDb.createObjectStore(STORE_SALES, { keyPath: 'id' });
        sStore.createIndex('timestamp', 'timestamp', { unique: false });
        sStore.createIndex('transactionNumber', 'transactionNumber', { unique: false });

        upgradeDb.createObjectStore(STORE_META, { keyPath: 'key' });
        upgradeDb.createObjectStore(STORE_PROFILE, { keyPath: 'key' });
        upgradeDb.createObjectStore(STORE_RECEIPT_SEQUENCE, { keyPath: 'key' });
        const imgStore = upgradeDb.createObjectStore(STORE_IMAGE_METADATA, { keyPath: 'id' });
        imgStore.createIndex('updatedAt', 'updatedAt', { unique: false });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

    expect(v2Db.version).toBe(2);
    expect(v2Db.objectStoreNames.contains(STORE_STOCK_MOVEMENTS)).toBe(false);

    // Seed existing v2 products and sales
    await new Promise<void>((resolve, reject) => {
      const tx = v2Db.transaction([STORE_PRODUCTS, STORE_SALES], 'readwrite');
      tx.objectStore(STORE_PRODUCTS).put({
        id: 'v2_prod_1',
        name: 'Legacy Soy Sauce',
        category: 'Condiments',
        price: 30,
        stock: 15,
        lowStockThreshold: 3,
      });
      tx.objectStore(STORE_SALES).put({
        id: 'v2_tx_1',
        transactionNumber: 'SA-07',
        timestamp: '2026-09-15 10:00:00',
        items: [{ productId: 'v2_prod_1', name: 'Legacy Soy Sauce', quantity: 1, unitPrice: 30 }],
        subtotal: 30,
        total: 30,
        paymentMethod: 'cash',
        itemCount: 1,
        primaryItemName: 'Legacy Soy Sauce',
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    v2Db.close();

    // 2. Reopen via openRepositoryDB (now at current version 4)
    const upgradedDb = await openRepositoryDB(upgradeDbName);
    try {
      expect(REPOSITORY_DB_VERSION).toBe(4);
      expect(upgradedDb.version).toBe(4);
      expect(upgradedDb.objectStoreNames.contains(STORE_STOCK_MOVEMENTS)).toBe(true);
      expect(upgradedDb.objectStoreNames.contains(STORE_SHELVES)).toBe(true);

      const tx = upgradedDb.transaction([STORE_STOCK_MOVEMENTS], 'readonly');
      const movStore = tx.objectStore(STORE_STOCK_MOVEMENTS);
      expect(movStore.indexNames.contains('productId')).toBe(true);
      expect(movStore.indexNames.contains('createdAt')).toBe(true);

      const v3Db = upgradedDb;

      // Existing v2 products and sales remain completely intact
      const products = await getAllProducts(v3Db);
      expect(products).toHaveLength(1);
      expect(products[0].id).toBe('v2_prod_1');
      expect(products[0].stock).toBe(15);

      const sales = await getAllSales(v3Db);
      expect(sales).toHaveLength(1);
      expect(sales[0].id).toBe('v2_tx_1');
      expect(sales[0].transactionNumber).toBe('SA-07');
    } finally {
      upgradedDb.close();
    }
  });

  it('23. Backup export/import carries stockMovements and still restores old backups without them', async () => {
    const prod: Product = {
      id: 'bak_mov_p1',
      name: 'Oat Milk',
      category: 'Drinks',
      price: 120,
      stock: 10,
      lowStockThreshold: 2,
    };
    await putProduct(prod, db);
    await new Promise((r) => setTimeout(r, 5));
    await putProduct({ ...prod, stock: 14 }, db);
    localStorage.setItem(LOCALSTORAGE_MIGRATED_FLAG, 'true');

    // 1. Export contains stockMovements
    const exportedJson = await buildBackupPayload(db);
    const parsedExport = JSON.parse(exportedJson);
    expect(Array.isArray(parsedExport.stockMovements)).toBe(true);
    expect(parsedExport.stockMovements).toHaveLength(2);

    // Wipe and restore with movements included
    await deleteProduct('bak_mov_p1', db);
    const fileWithMovements = new File([exportedJson], 'with-movements.json', {
      type: 'application/json',
    });
    const summaryWithMov = await restoreBackupFromFile(fileWithMovements);
    expect(summaryWithMov.movementCount).toBe(2);
    await applyRestorePayload(summaryWithMov.backupData, { db, skipReload: true });

    const restoredMovements = await getAllStockMovements(db);
    expect(restoredMovements).toHaveLength(2);
    expect(restoredMovements.map((m) => m.reason)).toEqual(['restock', 'initial']);

    // 2. Old backup payload without stockMovements field must restore cleanly
    const { stockMovements: _omitted, ...legacyPayload } = parsedExport;
    const legacyFile = new File([JSON.stringify(legacyPayload)], 'old-no-movements.json', {
      type: 'application/json',
    });
    const legacySummary = await restoreBackupFromFile(legacyFile);
    expect(legacySummary.movementCount).toBe(0);
    await applyRestorePayload(legacySummary.backupData, { db, skipReload: true });

    expect(await getAllProducts(db)).toHaveLength(1);
    expect(await getAllStockMovements(db)).toEqual([]);
  });

  it('24. Fault injection helper cannot be triggered when VITEST env is absent', async () => {
    const prevVitest = process.env.VITEST;
    delete process.env.VITEST;
    try {
      setNextSimulatedFault('product_write_error');
      const prod: Product = {
        id: 'prod_no_fault_in_prod',
        name: 'Safe Item',
        category: 'General',
        price: 10,
        stock: 5,
        lowStockThreshold: 1,
      };
      const res = await putProduct(prod, db);
      expect(res.success).toBe(true);
    } finally {
      if (prevVitest !== undefined) {
        process.env.VITEST = prevVitest;
      }
    }
  });

  it('25. Concurrent Promise.all completeSale calls on stock 1: exactly one succeeds, stock ends at 0, 1 sale & 1 movement', async () => {
    const scarceProd: Product = {
      id: 'race_p1',
      name: 'Last Bottle',
      category: 'Drinks',
      price: 50,
      stock: 1,
      lowStockThreshold: 1,
    };
    await saveAllProducts([scarceProd], db);

    const draft1: DraftSaleTransaction = {
      id: 'race_tx_1',
      timestamp: '2026-10-07 09:00:00',
      createdAt: 1759800000000,
      items: [{ productId: 'race_p1', name: 'Last Bottle', quantity: 1, unitPrice: 50 }],
      subtotal: 50,
      total: 50,
      paymentMethod: 'cash',
      itemCount: 1,
      primaryItemName: 'Last Bottle',
    };
    const draft2: DraftSaleTransaction = {
      id: 'race_tx_2',
      timestamp: '2026-10-07 09:00:01',
      createdAt: 1759800001000,
      items: [{ productId: 'race_p1', name: 'Last Bottle', quantity: 1, unitPrice: 50 }],
      subtotal: 50,
      total: 50,
      paymentMethod: 'gcash',
      itemCount: 1,
      primaryItemName: 'Last Bottle',
    };

    const results = await Promise.all([
      completeSaleTransaction(draft1, { db }),
      completeSaleTransaction(draft2, { db }),
    ]);

    const succeeded = results.filter((r) => r.success);
    const failed = results.filter((r) => !r.success);
    expect(succeeded).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(succeeded[0].transaction?.transactionNumber).toBe('SA-01');
    expect(failed[0].error).toMatch(/insufficient stock/i);

    const persistedProducts = await getAllProducts(db);
    expect(persistedProducts[0].stock).toBe(0);

    const persistedSales = await getAllSales(db);
    expect(persistedSales).toHaveLength(1);
    expect(persistedSales[0].id).toBe(succeeded[0].transaction?.id);

    const persistedMovements = await getAllStockMovements(db);
    expect(persistedMovements).toHaveLength(1);
    expect(persistedMovements[0].reason).toBe('sale');
    expect(persistedMovements[0].delta).toBe(-1);
    expect(persistedMovements[0].stockAfter).toBe(0);
  });

  it('26. Failed sale (fault injection) does not burn a receipt number; next success receives the same number', async () => {
    const prod: Product = {
      id: 'seq_fault_p1',
      name: 'Notebook',
      category: 'Stationery',
      price: 40,
      stock: 10,
      lowStockThreshold: 2,
    };
    await saveAllProducts([prod], db);

    const makeDraft = (id: string, ts: number): DraftSaleTransaction => ({
      id,
      timestamp: '2026-10-07 10:00:00',
      createdAt: ts,
      items: [{ productId: 'seq_fault_p1', name: 'Notebook', quantity: 1, unitPrice: 40 }],
      subtotal: 40,
      total: 40,
      paymentMethod: 'cash',
      itemCount: 1,
      primaryItemName: 'Notebook',
    });

    const firstOk = await completeSaleTransaction(makeDraft('tx_seq_1', 1000), { db });
    expect(firstOk.success).toBe(true);
    expect(firstOk.transaction?.transactionNumber).toBe('SA-01');

    setNextSimulatedFault('sale_quota_error');
    const quotaFail = await completeSaleTransaction(makeDraft('tx_seq_fail1', 2000), { db });
    expect(quotaFail.success).toBe(false);

    setNextSimulatedFault('sale_failure_between_writes');
    const crashFail = await completeSaleTransaction(makeDraft('tx_seq_fail2', 3000), { db });
    expect(crashFail.success).toBe(false);

    expect(await getReceiptSequenceFromIDB(db)).toBe(1);

    const secondOk = await completeSaleTransaction(makeDraft('tx_seq_2', 4000), { db });
    expect(secondOk.success).toBe(true);
    expect(secondOk.transaction?.transactionNumber).toBe('SA-02');
    expect(await getReceiptSequenceFromIDB(db)).toBe(2);
  });

  it('27. Sequential sales get SA-01, SA-02; after voiding SA-02 the next sale receives SA-03', async () => {
    const prod: Product = {
      id: 'seq_void_p1',
      name: 'Ballpen',
      category: 'Stationery',
      price: 15,
      stock: 10,
      lowStockThreshold: 2,
    };
    await saveAllProducts([prod], db);

    const makeDraft = (id: string, ts: number): DraftSaleTransaction => ({
      id,
      timestamp: '2026-10-07 11:00:00',
      createdAt: ts,
      items: [{ productId: 'seq_void_p1', name: 'Ballpen', quantity: 1, unitPrice: 15 }],
      subtotal: 15,
      total: 15,
      paymentMethod: 'cash',
      itemCount: 1,
      primaryItemName: 'Ballpen',
    });

    const res1 = await completeSaleTransaction(makeDraft('tx_sv_1', 1000), { db });
    expect(res1.success).toBe(true);
    expect(res1.transaction?.transactionNumber).toBe('SA-01');

    const res2 = await completeSaleTransaction(makeDraft('tx_sv_2', 2000), { db });
    expect(res2.success).toBe(true);
    expect(res2.transaction?.transactionNumber).toBe('SA-02');

    const voidRes = await voidSaleTransactionInIDB('tx_sv_2', 'Mistake', true, db);
    expect(voidRes.success).toBe(true);

    const res3 = await completeSaleTransaction(makeDraft('tx_sv_3', 3000), { db });
    expect(res3.success).toBe(true);
    expect(res3.transaction?.transactionNumber).toBe('SA-03');
    expect(await getReceiptSequenceFromIDB(db)).toBe(3);
  });

  it('28. Missing receipt_sequence record with existing SA-05 in sales store allocates SA-06', async () => {
    const prod: Product = {
      id: 'seq_gap_p1',
      name: 'Matcha Tea',
      category: 'Beverages',
      price: 90,
      stock: 10,
      lowStockThreshold: 2,
    };
    await saveAllProducts([prod], db);

    const existingSale: SaleTransaction = {
      id: 'tx_existing_05',
      transactionNumber: 'SA-05',
      timestamp: '2026-10-07 08:00:00',
      createdAt: 1759790000000,
      items: [{ productId: 'seq_gap_p1', name: 'Matcha Tea', quantity: 1, unitPrice: 90 }],
      subtotal: 90,
      total: 90,
      paymentMethod: 'cash',
      itemCount: 1,
      primaryItemName: 'Matcha Tea',
    };
    await saveAllSales([existingSale], db);

    // Ensure receipt_sequence has no record before commit
    expect(await getReceiptSequenceFromIDB(db)).toBe(0);

    const res = await completeSaleTransaction(
      {
        id: 'tx_next_06',
        timestamp: '2026-10-07 12:00:00',
        createdAt: 1759804000000,
        items: [{ productId: 'seq_gap_p1', name: 'Matcha Tea', quantity: 2, unitPrice: 90 }],
        subtotal: 180,
        total: 180,
        paymentMethod: 'cash',
        itemCount: 2,
        primaryItemName: 'Matcha Tea',
      },
      { db }
    );

    expect(res.success).toBe(true);
    expect(res.transaction?.transactionNumber).toBe('SA-06');
    expect(await getReceiptSequenceFromIDB(db)).toBe(6);
  });

  it('29. App-level handleCompleteSale updates state strictly from committed DB result after a conflicting stock change', async () => {
    const initialProd: Product = {
      id: 'app_conflict_p1',
      name: 'Espresso Shot',
      category: 'Coffee',
      price: 80,
      stock: 10,
      lowStockThreshold: 2,
    };
    await putProduct(initialProd, db);

    // Simulated React state in App (includes imageUrl, currently believes stock is 10)
    let productsState: Product[] = [
      { ...initialProd, imageUrl: 'data:image/webp;base64,PRESERVED_IMG' },
    ];
    let salesState: SaleTransaction[] = [];

    const handleCompleteSale = createCompleteSaleHandler({
      completeSale: (draft) => completeSaleTransaction(draft, { db }),
      setSales: (updater) => {
        salesState = updater(salesState);
      },
      setProducts: (updater) => {
        productsState = updater(productsState);
      },
    });

    // Conflicting stock change occurs directly in IndexedDB (10 -> 4) while UI state is stale (10)
    await putProduct({ ...initialProd, stock: 4 }, db);

    const result = await handleCompleteSale({
      id: 'tx_app_conflict',
      timestamp: '2026-10-07 13:00:00',
      createdAt: 1759810000000,
      items: [{ productId: 'app_conflict_p1', name: 'Espresso Shot', quantity: 2, unitPrice: 80 }],
      subtotal: 160,
      total: 160,
      paymentMethod: 'cash',
      itemCount: 2,
      primaryItemName: 'Espresso Shot',
    });

    expect(result.success).toBe(true);
    expect(result.transaction?.transactionNumber).toBe('SA-01');
    expect(salesState).toHaveLength(1);
    expect(salesState[0].transactionNumber).toBe('SA-01');

    // UI state must reflect DB post-commit stock (4 - 2 = 2), NOT stale client state (10 - 2 = 8),
    // and must preserve the existing imageUrl from state.
    expect(productsState[0].stock).toBe(2);
    expect(productsState[0].imageUrl).toBe('data:image/webp;base64,PRESERVED_IMG');
  });

  it('30. Draft sale with status "voided" is committed as "completed" and deducts stock normally', async () => {
    const prod: Product = {
      id: 'force_complete_p1',
      name: 'Iced Latte',
      category: 'Beverages',
      price: 110,
      stock: 8,
      lowStockThreshold: 2,
    };
    await putProduct(prod, db);

    const result = await completeSaleTransactionInIDB(
      {
        id: 'tx_draft_voided',
        timestamp: '2026-10-07 14:00:00',
        createdAt: 1759815000000,
        items: [{ productId: 'force_complete_p1', name: 'Iced Latte', quantity: 3, unitPrice: 110 }],
        subtotal: 330,
        total: 330,
        paymentMethod: 'cash',
        itemCount: 3,
        primaryItemName: 'Iced Latte',
        status: 'voided',
        voidedAt: 1759815000000,
        voidReason: 'Should be ignored on commit',
      },
      { db }
    );

    expect(result.success).toBe(true);
    expect(result.transaction?.status).toBe('completed');
    expect(result.transaction?.voidedAt).toBeUndefined();
    expect(result.transaction?.voidReason).toBeUndefined();

    const storedSales = await getAllSales(db);
    expect(storedSales).toHaveLength(1);
    expect(storedSales[0].status).toBe('completed');

    const storedProducts = await getAllProducts(db);
    expect(storedProducts[0].stock).toBe(5);

    const movements = await getAllStockMovements(db);
    const saleMovements = movements.filter((m) => m.reason === 'sale');
    expect(saleMovements).toHaveLength(1);
    expect(saleMovements[0].reason).toBe('sale');
    expect(saleMovements[0].delta).toBe(-3);
    expect(saleMovements[0].stockAfter).toBe(5);
  });

  it('31. Database upgrade v3 -> v4 keeps products, sales, and movements and seeds shelves from categories', async () => {
    const upgradeDbName = `stockapp_upgrade_v3_v4_${Date.now()}`;

    const v3Db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(upgradeDbName, 3);
      req.onupgradeneeded = (event) => {
        const upgradeDb = (event.target as IDBOpenDBRequest).result;
        const pStore = upgradeDb.createObjectStore(STORE_PRODUCTS, { keyPath: 'id' });
        pStore.createIndex('sku', 'sku', { unique: false });
        pStore.createIndex('category', 'category', { unique: false });

        const sStore = upgradeDb.createObjectStore(STORE_SALES, { keyPath: 'id' });
        sStore.createIndex('timestamp', 'timestamp', { unique: false });
        sStore.createIndex('transactionNumber', 'transactionNumber', { unique: false });

        upgradeDb.createObjectStore(STORE_META, { keyPath: 'key' });
        upgradeDb.createObjectStore(STORE_PROFILE, { keyPath: 'key' });
        upgradeDb.createObjectStore(STORE_RECEIPT_SEQUENCE, { keyPath: 'key' });
        const imgStore = upgradeDb.createObjectStore(STORE_IMAGE_METADATA, { keyPath: 'id' });
        imgStore.createIndex('updatedAt', 'updatedAt', { unique: false });

        const mStore = upgradeDb.createObjectStore(STORE_STOCK_MOVEMENTS, { keyPath: 'id' });
        mStore.createIndex('productId', 'productId', { unique: false });
        mStore.createIndex('createdAt', 'createdAt', { unique: false });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

    expect(v3Db.version).toBe(3);
    expect(v3Db.objectStoreNames.contains(STORE_SHELVES)).toBe(false);

    await new Promise<void>((resolve, reject) => {
      const tx = v3Db.transaction([STORE_PRODUCTS, STORE_SALES, STORE_STOCK_MOVEMENTS], 'readwrite');
      tx.objectStore(STORE_PRODUCTS).put({
        id: 'v3_p1',
        name: 'Milo 300g',
        category: 'Nestlé',
        price: 95,
        stock: 10,
        lowStockThreshold: 2,
      });
      tx.objectStore(STORE_PRODUCTS).put({
        id: 'v3_p2',
        name: 'Nescafe 50g',
        category: 'nestlé',
        price: 55,
        stock: 6,
        lowStockThreshold: 2,
      });
      tx.objectStore(STORE_PRODUCTS).put({
        id: 'v3_p3',
        name: 'Coke 1.5L',
        category: 'Coca-Cola',
        price: 75,
        stock: 12,
        lowStockThreshold: 3,
      });
      tx.objectStore(STORE_SALES).put({
        id: 'v3_tx_1',
        transactionNumber: 'SA-01',
        timestamp: '2026-10-01 09:00:00',
        items: [{ productId: 'v3_p1', name: 'Milo 300g', quantity: 1, unitPrice: 95 }],
        subtotal: 95,
        total: 95,
        paymentMethod: 'cash',
        itemCount: 1,
        primaryItemName: 'Milo 300g',
      });
      tx.objectStore(STORE_STOCK_MOVEMENTS).put({
        id: 'v3_mov_1',
        productId: 'v3_p1',
        productName: 'Milo 300g',
        delta: 10,
        stockAfter: 10,
        reason: 'initial',
        createdAt: 1759000000000,
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    v3Db.close();

    const v4Db = await openRepositoryDB(upgradeDbName);
    try {
      expect(v4Db.version).toBe(4);
      expect(v4Db.objectStoreNames.contains(STORE_SHELVES)).toBe(true);

      const shelves = await getAllShelves(v4Db);
      expect(shelves.map((s) => s.name).sort()).toEqual(['Coca-Cola', 'Nestlé']);

      const products = await getAllProducts(v4Db);
      expect(products).toHaveLength(3);
      const sales = await getAllSales(v4Db);
      expect(sales).toHaveLength(1);
      const movements = await getAllStockMovements(v4Db);
      expect(movements).toHaveLength(1);
    } finally {
      v4Db.close();
    }
  });

  it('32. putShelf creates empty shelves, rejects blank and duplicate names (case-insensitive), and respects quota fault', async () => {
    const created = await putShelf('  Nestlé  ', db);
    expect(created.success).toBe(true);
    expect(created.shelf?.name).toBe('Nestlé');

    const blankRes = await putShelf('   ', db);
    expect(blankRes.success).toBe(false);
    expect(blankRes.error).toMatch(/enter a shelf name/i);

    const dupRes = await putShelf('nestlé', db);
    expect(dupRes.success).toBe(false);
    expect(dupRes.error).toMatch(/already exists/i);

    setNextSimulatedFault('product_write_quota_error');
    const faultRes = await putShelf('San Miguel', db);
    expect(faultRes.success).toBe(false);

    const all = await getAllShelves(db);
    expect(all.map((s) => s.name)).toEqual(['Nestlé']);
  });

  it('33. renameShelfInIDB atomically renames shelf and updates all member products, rejecting conflicting names', async () => {
    const shelfA = await putShelf('Old Brand', db);
    const shelfB = await putShelf('Existing Brand', db);
    expect(shelfA.success && shelfB.success).toBe(true);

    await putProduct(
      {
        id: 'rn_p1',
        name: 'Item One',
        category: 'Old Brand',
        price: 20,
        stock: 5,
        lowStockThreshold: 1,
      },
      db
    );
    await putProduct(
      {
        id: 'rn_p2',
        name: 'Item Two',
        category: 'old brand',
        price: 30,
        stock: 8,
        lowStockThreshold: 2,
      },
      db
    );

    const conflict = await renameShelfInIDB(shelfA.shelf!.id, 'existing brand', db);
    expect(conflict.success).toBe(false);
    expect(conflict.error).toMatch(/already exists/i);

    const renamed = await renameShelfInIDB(shelfA.shelf!.id, 'New Brand', db);
    expect(renamed.success).toBe(true);
    expect(renamed.shelf?.name).toBe('New Brand');
    expect(renamed.updatedProducts).toHaveLength(2);

    const products = await getAllProducts(db);
    expect(products.every((p) => p.category === 'New Brand')).toBe(true);
  });

  it('34. deleteShelfInIDB removes empty shelves cleanly and moves products from non-empty shelves without deleting products', async () => {
    const emptyShelf = await putShelf('Unused Shelf', db);
    expect(emptyShelf.success).toBe(true);
    const delEmpty = await deleteShelfInIDB(emptyShelf.shelf!.id, 'General', db);
    expect(delEmpty.success).toBe(true);
    expect((await getAllShelves(db)).some((s) => s.id === emptyShelf.shelf!.id)).toBe(false);

    const targetShelf = await putShelf('Lucky Me', db);
    expect(targetShelf.success).toBe(true);
    await putProduct(
      {
        id: 'del_sh_p1',
        name: 'Pancit Canton',
        category: 'Lucky Me',
        price: 15,
        stock: 20,
        lowStockThreshold: 5,
      },
      db
    );

    const delNonEmpty = await deleteShelfInIDB(targetShelf.shelf!.id, 'General', db);
    expect(delNonEmpty.success).toBe(true);

    const shelvesAfter = await getAllShelves(db);
    expect(shelvesAfter.some((s) => s.name === 'Lucky Me')).toBe(false);
    expect(shelvesAfter.some((s) => s.name === 'General')).toBe(true);

    const productsAfter = await getAllProducts(db);
    expect(productsAfter).toHaveLength(1);
    expect(productsAfter[0].id).toBe('del_sh_p1');
    expect(productsAfter[0].category).toBe('General');
  });

  it('34b. deleteShelfAndProductsInIDB permanently deletes the shelf and its products without touching other shelves', async () => {
    const targetShelf = await putShelf('Snacks Box', db);
    const keepShelf = await putShelf('Drinks Box', db);
    expect(targetShelf.success).toBe(true);
    expect(keepShelf.success).toBe(true);

    await putProduct(
      {
        id: 'del_with_box_1',
        name: 'Chips',
        category: 'Snacks Box',
        price: 20,
        stock: 5,
        lowStockThreshold: 2,
      },
      db
    );
    await putProduct(
      {
        id: 'keep_other_box_1',
        name: 'Water',
        category: 'Drinks Box',
        price: 15,
        stock: 10,
        lowStockThreshold: 2,
      },
      db
    );

    const res = await deleteShelfAndProductsInIDB(targetShelf.shelf!.id, db);
    expect(res.success).toBe(true);
    expect(res.deletedProductIds).toEqual(['del_with_box_1']);

    const shelvesAfter = await getAllShelves(db);
    expect(shelvesAfter.some((s) => s.id === targetShelf.shelf!.id)).toBe(false);
    expect(shelvesAfter.some((s) => s.id === keepShelf.shelf!.id)).toBe(true);

    const productsAfter = await getAllProducts(db);
    expect(productsAfter.some((p) => p.id === 'del_with_box_1')).toBe(false);
    expect(productsAfter.some((p) => p.id === 'keep_other_box_1')).toBe(true);
  });

  it('35. putProduct and putProducts auto-create missing shelf records in the same transaction', async () => {
    await putProduct(
      {
        id: 'auto_sh_1',
        name: 'Bear Brand 150g',
        category: 'Dairy Shelf',
        price: 60,
        stock: 4,
        lowStockThreshold: 1,
      },
      db
    );
    await putProducts(
      [
        {
          id: 'auto_sh_2',
          name: 'Coke Zero',
          category: 'Soda Rack',
          price: 45,
          stock: 6,
          lowStockThreshold: 2,
        },
      ],
      db
    );

    const shelves = await getAllShelves(db);
    expect(shelves.map((s) => s.name).sort()).toEqual(['Dairy Shelf', 'Soda Rack']);
  });

  it('36. Backup export/import preserves empty shelves and restores legacy backups without shelves by deriving them from products', async () => {
    await putShelf('Empty Future Shelf', db);
    await putProduct(
      {
        id: 'bak_sh_p1',
        name: 'SkyFlakes',
        category: 'Biscuits',
        price: 10,
        stock: 25,
        lowStockThreshold: 5,
      },
      db
    );
    localStorage.setItem(LOCALSTORAGE_MIGRATED_FLAG, 'true');

    const exportedJson = await buildBackupPayload(db);
    const parsedExport = JSON.parse(exportedJson);
    expect(Array.isArray(parsedExport.shelves)).toBe(true);
    expect(parsedExport.shelves.map((s: { name: string }) => s.name).sort()).toEqual([
      'Biscuits',
      'Empty Future Shelf',
    ]);

    // Wipe and restore WITH shelves
    const fileWithShelves = new File([exportedJson], 'with-shelves.json', {
      type: 'application/json',
    });
    const summaryWithShelves = await restoreBackupFromFile(fileWithShelves);
    expect(summaryWithShelves.shelfCount).toBe(2);
    await applyRestorePayload(summaryWithShelves.backupData, { db, skipReload: true });

    const restoredShelves = await getAllShelves(db);
    expect(restoredShelves.map((s) => s.name).sort()).toEqual([
      'Biscuits',
      'Empty Future Shelf',
    ]);

    // Restore legacy backup WITHOUT shelves field -> derives 'Biscuits' from product.category
    const { shelves: _omittedShelves, ...legacyPayload } = parsedExport;
    const legacyFile = new File([JSON.stringify(legacyPayload)], 'legacy-no-shelves.json', {
      type: 'application/json',
    });
    const legacySummary = await restoreBackupFromFile(legacyFile);
    expect(legacySummary.shelfCount).toBe(0);
    await applyRestorePayload(legacySummary.backupData, { db, skipReload: true });

    const derivedShelves = await getAllShelves(db);
    expect(derivedShelves.map((s) => s.name)).toEqual(['Biscuits']);
  });
});
