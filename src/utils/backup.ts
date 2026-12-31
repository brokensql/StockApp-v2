import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Media } from '@capacitor-community/media';
import {
  Product,
  SaleTransaction,
  Shelf,
  StockMovement,
  StockMovementReason,
  UserProfile,
  BackupSummary,
  ExpenseEntry,
  LoanEntry,
  LoanPayment,
  StoreGoals,
  CustomGoal,
  GoalTrackingPeriod,
  NoteEntry,
  NoteChecklistItem,
} from '../types';
import {
  getAllProducts,
  getAllSales,
  getAllStockMovements,
  getAllShelves,
  getProfileFromIDB,
  getReceiptSequenceFromIDB,
  restoreAllDataInIDB,
  hasCompletedMigration,
  isIndexedDBAvailable,
  LOCALSTORAGE_MIGRATED_FLAG,
} from '../db/indexedDbRepository';
import {
  getAllProductImages,
  saveProductImage,
  clearAllProductImages,
  getProfileImage,
  saveProfileImage,
  deleteProfileImage,
  pruneOrphanProductImages,
} from './imageStorage';
import { getPHTParts } from './philippineDate';
import {
  PROFILE_STORAGE_KEY,
  PROFILE_BACKUP_KEY,
  OWNER_NAME_BACKUP_KEY,
  STORE_NAME_BACKUP_KEY,
  HAS_ENTERED_NAME_KEY,
  PRODUCTS_STORAGE_KEY,
  SALES_STORAGE_KEY,
  SALES_STORAGE_MIRROR_KEY,
  ONBOARDED_STORAGE_KEY,
  CLEAN_SLATE_KEY,
  SALES_PAGE_CLEARED_IDS_KEY,
  RECEIPT_SEQUENCE_KEY,
  LOANS_STORAGE_KEY,
  GOALS_STORAGE_KEY,
  CUSTOM_GOALS_STORAGE_KEY,
  NOTES_STORAGE_KEY,
} from './storageKeys';
import { EXPENSES_STORAGE_KEY } from './expenses';

export interface BackupPayload {
  schemaVersion: 1 | 2;
  exportedAt: string;
  storeName: string;
  products: Product[];
  sales: SaleTransaction[];
  stockMovements?: StockMovement[];
  shelves?: Shelf[];
  loans?: LoanEntry[];
  expenses?: ExpenseEntry[];
  goals?: StoreGoals;
  customGoals?: CustomGoal[];
  notes?: NoteEntry[];
  profile: UserProfile;
  images: Record<string, string>;
  profileImage?: string | null;
  lastReceiptSeq?: number | string;
}

function readLocalJson<T>(key: string): T | undefined {
  if (typeof localStorage === 'undefined') return undefined;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return undefined;
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

function sanitizeLoanRecords(raw: unknown): LoanEntry[] {
  if (!Array.isArray(raw)) return [];
  const valid: LoanEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.id !== 'string' || !obj.id.trim()) continue;
    if (typeof obj.customerName !== 'string' || !obj.customerName.trim()) continue;
    const amount = Number(obj.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const payments: LoanPayment[] = Array.isArray(obj.payments)
      ? obj.payments
          .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
          .map((p, idx) => ({
            id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `pay_restore_${idx}`,
            amount: Number(p.amount),
            paidAt: typeof p.paidAt === 'string' ? p.paidAt : '',
          }))
          .filter((p) => Number.isFinite(p.amount) && p.amount > 0)
      : [];
    valid.push({
      id: obj.id.trim(),
      customerName: obj.customerName.trim(),
      amount,
      note: typeof obj.note === 'string' && obj.note.trim() ? obj.note.trim() : undefined,
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : '',
      isPaid: Boolean(obj.isPaid),
      payments,
    });
  }
  return valid;
}

function sanitizeExpenseRecords(raw: unknown): ExpenseEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((obj) => ({
      id: typeof obj.id === 'string' ? obj.id.trim() : '',
      label: typeof obj.label === 'string' ? obj.label.trim() : '',
      amount: Number(obj.amount),
      createdAt: Number(obj.createdAt),
      dateLabel: typeof obj.dateLabel === 'string' ? obj.dateLabel : '',
    }))
    .filter(
      (entry) =>
        entry.id.length > 0 &&
        entry.label.length > 0 &&
        Number.isFinite(entry.amount) &&
        entry.amount > 0 &&
        Number.isFinite(entry.createdAt)
    );
}

function sanitizeStoreGoals(raw: unknown): StoreGoals | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const parseTarget = (val: unknown): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const num = Number(val);
    return Number.isFinite(num) && num > 0 ? num : null;
  };
  return {
    dailyTarget: parseTarget(obj.dailyTarget),
    monthlyTarget: parseTarget(obj.monthlyTarget),
  };
}

function sanitizeCustomGoals(raw: unknown): CustomGoal[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((obj) => {
      const targetNum = Number(obj.targetAmount);
      const createdTs = Number(obj.createdTimestamp);
      const period: GoalTrackingPeriod | undefined =
        obj.period === 'day' ||
        obj.period === 'month' ||
        obj.period === 'since_created' ||
        obj.period === 'all'
          ? obj.period
          : undefined;
      return {
        id: typeof obj.id === 'string' ? obj.id.trim() : '',
        title: typeof obj.title === 'string' ? obj.title.trim() : '',
        completed: Boolean(obj.completed),
        createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : '',
        bannerColor: typeof obj.bannerColor === 'string' ? obj.bannerColor : undefined,
        targetAmount: Number.isFinite(targetNum) && targetNum > 0 ? targetNum : undefined,
        period,
        createdTimestamp: Number.isFinite(createdTs) && createdTs > 0 ? createdTs : undefined,
      };
    })
    .filter((g) => g.id.length > 0 && g.title.length > 0);
}

function sanitizeNoteRecords(raw: unknown): NoteEntry[] {
  if (!Array.isArray(raw)) return [];
  const valid: NoteEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.id !== 'string' || !obj.id.trim()) continue;
    const createdAt = Number(obj.createdAt);
    if (!Number.isFinite(createdAt)) continue;
    const updatedAt = Number(obj.updatedAt);
    const checklist: NoteChecklistItem[] = Array.isArray(obj.checklist)
      ? obj.checklist
          .filter(
            (c): c is Record<string, unknown> =>
              Boolean(c && typeof c === 'object') &&
              typeof (c as Record<string, unknown>).id === 'string' &&
              Boolean(((c as Record<string, unknown>).id as string).trim()) &&
              typeof (c as Record<string, unknown>).text === 'string'
          )
          .map((c) => ({
            id: (c.id as string).trim(),
            text: c.text as string,
            checked: Boolean(c.checked),
          }))
      : [];
    const color =
      typeof obj.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.color)
        ? obj.color
        : '#EEF2F5';
    valid.push({
      id: obj.id.trim(),
      title: typeof obj.title === 'string' ? obj.title : '',
      body: typeof obj.body === 'string' ? obj.body : '',
      checklist,
      pinned: Boolean(obj.pinned),
      color,
      createdAt,
      updatedAt: Number.isFinite(updatedAt) ? updatedAt : createdAt,
    });
  }
  return valid;
}

/**
 * Builds the comprehensive on-device backup JSON string containing all products,
 * sales ledger history, store identity, and compressed offline image assets.
 * Uses schemaVersion 2: normalized structure where product metadata and image assets
 * are cleanly separated to prevent multi-megabyte image duplication.
 */
export async function buildBackupPayload(overrideDb?: IDBDatabase): Promise<string> {
  const idbAvailable = Boolean(overrideDb) || isIndexedDBAvailable();
  const migrated = await hasCompletedMigration(overrideDb);

  // Load products from IndexedDB as primary; only fall back to localStorage if un-migrated
  let products: Product[] = [];
  if (idbAvailable) {
    try {
      products = await getAllProducts(overrideDb);
    } catch (e) {
      console.warn('IDB products read error during backup:', e);
    }
  }
  if (!migrated && products.length === 0 && typeof localStorage !== 'undefined') {
    try {
      const rawProds = localStorage.getItem(PRODUCTS_STORAGE_KEY);
      if (rawProds) {
        const parsed = JSON.parse(rawProds);
        if (Array.isArray(parsed)) products = parsed;
      }
    } catch (e) {
      console.error('Failed to read products for backup:', e);
    }
  }

  // Load sales from IndexedDB as primary; only fall back to localStorage if un-migrated
  let sales: SaleTransaction[] = [];
  if (idbAvailable) {
    try {
      sales = await getAllSales(overrideDb);
    } catch (e) {
      console.warn('IDB sales read error during backup:', e);
    }
  }
  if (!migrated && sales.length === 0 && typeof localStorage !== 'undefined') {
    try {
      const rawSales =
        localStorage.getItem(SALES_STORAGE_KEY) ||
        localStorage.getItem(SALES_STORAGE_MIRROR_KEY);
      if (rawSales) {
        const parsed = JSON.parse(rawSales);
        if (Array.isArray(parsed)) sales = parsed;
      }
    } catch (e) {
      console.error('Failed to read sales for backup:', e);
    }
  }

  // Load profile (IndexedDB primary, localStorage fallback if missing)
  let profile: UserProfile = {
    ownerName: 'Store Owner',
    storeName: 'My Store',
    email: '',
    phone: '',
    address: '',
    businessType: 'Retail & Grocery',
    currency: 'PHP (₱)',
  };
  let loadedProfileFromIdb = false;
  if (idbAvailable) {
    try {
      const idbProf = await getProfileFromIDB(overrideDb);
      if (idbProf) {
        profile = { ...profile, ...idbProf };
        loadedProfileFromIdb = true;
      }
    } catch (e) {
      console.warn('IDB profile read fallback:', e);
    }
  }
  if (!loadedProfileFromIdb && typeof localStorage !== 'undefined') {
    try {
      const rawProfile =
        localStorage.getItem(PROFILE_STORAGE_KEY) ||
        localStorage.getItem(PROFILE_BACKUP_KEY);
      if (rawProfile) {
        profile = { ...profile, ...JSON.parse(rawProfile) };
      }
      const ownerBackup = localStorage.getItem(OWNER_NAME_BACKUP_KEY);
      if (ownerBackup && ownerBackup.trim()) profile.ownerName = ownerBackup;
      const storeBackup = localStorage.getItem(STORE_NAME_BACKUP_KEY);
      if (storeBackup && storeBackup.trim()) profile.storeName = storeBackup;
    } catch (e) {
      console.error('Failed to read profile for backup:', e);
    }
  }

  // Load stock movements and shelves from IndexedDB
  let stockMovements: StockMovement[] = [];
  let shelves: Shelf[] = [];
  if (idbAvailable) {
    try {
      stockMovements = await getAllStockMovements(overrideDb);
    } catch (e) {
      console.warn('IDB stock movements read error during backup:', e);
    }
    try {
      shelves = await getAllShelves(overrideDb);
    } catch (e) {
      console.warn('IDB shelves read error during backup:', e);
    }
  }

  // Fetch images from IndexedDB
  const images = await getAllProductImages();
  const profileImage = await getProfileImage();

  // Normalized schemaVersion 2: store metadata only in products, images in separate map
  const cleanProducts: Product[] = products.map(({ imageUrl: _ignoredImageUrl, ...rest }) => rest);

  // Derive last receipt sequence from IndexedDB first, then localStorage/sales
  let maxSeq = 0;
  if (idbAvailable) {
    try {
      const idbSeq = await getReceiptSequenceFromIDB(overrideDb);
      if (idbSeq > maxSeq) maxSeq = idbSeq;
    } catch {
      // Non-fatal
    }
  }
  if (!migrated && typeof localStorage !== 'undefined') {
    const storedSeq = localStorage.getItem(RECEIPT_SEQUENCE_KEY);
    if (storedSeq) {
      const n = parseInt(storedSeq, 10);
      if (!isNaN(n) && n > maxSeq) maxSeq = n;
    }
  }
  for (const s of sales) {
    const match = (s.transactionNumber || s.id || '').match(/SA-(\d+)/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxSeq) maxSeq = n;
    }
  }

  const loans = sanitizeLoanRecords(readLocalJson(LOANS_STORAGE_KEY));
  const expenses = sanitizeExpenseRecords(readLocalJson(EXPENSES_STORAGE_KEY));
  const goals = sanitizeStoreGoals(readLocalJson(GOALS_STORAGE_KEY));
  const customGoals = sanitizeCustomGoals(readLocalJson(CUSTOM_GOALS_STORAGE_KEY));
  const notes = sanitizeNoteRecords(readLocalJson(NOTES_STORAGE_KEY));

  const payload: BackupPayload = {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    storeName: profile.storeName || 'My Store',
    products: cleanProducts,
    sales,
    stockMovements,
    shelves,
    loans,
    expenses,
    ...(goals ? { goals } : {}),
    customGoals,
    notes,
    profile,
    images,
    profileImage,
    lastReceiptSeq: maxSeq,
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Serializes and writes the backup file to on-device Documents (native) or downloads it (browser/PWA).
 * Returns the saved path or filename.
 */
export async function saveBackupFile(): Promise<string> {
  const payloadStr = await buildBackupPayload();
  const parts = getPHTParts(new Date());
  const yyyy = parts.year;
  const mm = String(parts.month).padStart(2, '0');
  const dd = String(parts.day).padStart(2, '0');
  const hh = String(parts.hour).padStart(2, '0');
  const min = String(parts.minute).padStart(2, '0');
  const filename = `stockapp-backup-${yyyy}${mm}${dd}-${hh}${min}.json`;

  const isNative =
    typeof window !== 'undefined' &&
    (Capacitor.isNativePlatform() ||
      (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());

  if (isNative) {
    // UTF-8 safe base64 encoding
    const base64Data = btoa(unescape(encodeURIComponent(payloadStr)));
    await Filesystem.writeFile({
      path: filename,
      data: base64Data,
      directory: Directory.Documents,
      recursive: true,
    });

    try {
      if (typeof (Media as unknown as { scanFile?: (opts: { path: string }) => Promise<void> }).scanFile === 'function') {
        await (Media as unknown as { scanFile: (opts: { path: string }) => Promise<void> }).scanFile({
          path: filename,
        });
      }
    } catch {
      // Optional gallery/file scan hook
    }

    return `Documents/${filename}`;
  }

  // Web / PWA browser environment
  const blob = new Blob([payloadStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return filename;
}

/**
 * Validates an individual product record from backup payload.
 */
function validateProductRecord(p: unknown, index: number): Product {
  if (!p || typeof p !== 'object') {
    throw new Error(`Corrupted product record at index ${index}: expected an object.`);
  }
  const obj = p as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) {
    throw new Error(`Corrupted product at index ${index}: missing or invalid product ID.`);
  }
  if (typeof obj.name !== 'string' || !obj.name.trim()) {
    throw new Error(`Corrupted product "${String(obj.id)}": missing or invalid product name.`);
  }
  const price = Number(obj.price);
  if (isNaN(price) || price < 0) {
    throw new Error(`Corrupted product "${String(obj.name)}": invalid price.`);
  }
  const stock = Number(obj.stock);
  if (isNaN(stock)) {
    throw new Error(`Corrupted product "${String(obj.name)}": invalid stock.`);
  }
  const rawOriginalPrice =
    obj.originalPrice !== undefined && obj.originalPrice !== null && obj.originalPrice !== ''
      ? Number(obj.originalPrice)
      : NaN;
  const originalPrice =
    Number.isFinite(rawOriginalPrice) && rawOriginalPrice >= 0 ? rawOriginalPrice : undefined;
  return {
    id: String(obj.id).trim(),
    name: String(obj.name).trim(),
    price,
    originalPrice,
    stock,
    category: typeof obj.category === 'string' ? obj.category : 'General',
    sku: typeof obj.sku === 'string' ? obj.sku : undefined,
    lowStockThreshold: typeof obj.lowStockThreshold === 'number' && !isNaN(obj.lowStockThreshold) ? obj.lowStockThreshold : 5,
    unit: typeof obj.unit === 'string' ? obj.unit : 'pcs',
  };
}

/**
 * Validates an individual sale transaction record from backup payload.
 */
function validateSaleRecord(s: unknown, index: number): SaleTransaction {
  if (!s || typeof s !== 'object') {
    throw new Error(`Corrupted sale record at index ${index}: expected an object.`);
  }
  const obj = s as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) {
    throw new Error(`Corrupted sale at index ${index}: missing or invalid transaction ID.`);
  }
  const total = Number(obj.total);
  if (isNaN(total) || total < 0) {
    throw new Error(`Corrupted sale at index ${index}: invalid total amount.`);
  }

  const base = obj as unknown as SaleTransaction;
  if (obj.status === 'voided') {
    return {
      ...base,
      status: 'voided',
      voidedAt:
        typeof obj.voidedAt === 'number' && !isNaN(obj.voidedAt)
          ? obj.voidedAt
          : undefined,
      voidReason:
        typeof obj.voidReason === 'string' && obj.voidReason.trim()
          ? obj.voidReason.trim()
          : undefined,
    };
  }

  const { voidedAt: _ignoredVoidedAt, voidReason: _ignoredVoidReason, ...rest } = base;
  return {
    ...rest,
    status: 'completed',
  };
}

const VALID_MOVEMENT_REASONS: ReadonlySet<StockMovementReason> = new Set([
  'sale',
  'void',
  'restock',
  'adjustment',
  'initial',
  'product_deleted',
]);

/**
 * Validates an individual stock movement record from backup payload.
 */
function validateStockMovementRecord(m: unknown, index: number): StockMovement {
  if (!m || typeof m !== 'object') {
    throw new Error(`Corrupted stock movement at index ${index}: expected an object.`);
  }
  const obj = m as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) {
    throw new Error(`Corrupted stock movement at index ${index}: missing or invalid ID.`);
  }
  if (typeof obj.productId !== 'string' || !obj.productId.trim()) {
    throw new Error(`Corrupted stock movement at index ${index}: missing productId.`);
  }
  const delta = Number(obj.delta);
  const stockAfter = Number(obj.stockAfter);
  const createdAt = Number(obj.createdAt);
  if (!Number.isFinite(delta) || !Number.isFinite(stockAfter) || stockAfter < 0) {
    throw new Error(`Corrupted stock movement "${String(obj.id)}": invalid stock numbers.`);
  }
  if (!Number.isFinite(createdAt)) {
    throw new Error(`Corrupted stock movement "${String(obj.id)}": invalid timestamp.`);
  }
  const reason = obj.reason as StockMovementReason;
  if (typeof obj.reason !== 'string' || !VALID_MOVEMENT_REASONS.has(reason)) {
    throw new Error(`Corrupted stock movement "${String(obj.id)}": invalid reason.`);
  }

  return {
    id: String(obj.id).trim(),
    productId: String(obj.productId).trim(),
    productName:
      typeof obj.productName === 'string' && obj.productName.trim()
        ? obj.productName.trim()
        : 'Unnamed Product',
    delta,
    stockAfter,
    reason,
    ...(typeof obj.refId === 'string' && obj.refId.trim() ? { refId: obj.refId.trim() } : {}),
    ...(typeof obj.note === 'string' && obj.note.trim() ? { note: obj.note.trim() } : {}),
    createdAt,
  };
}

/**
 * Validates an uploaded backup file and returns a summary without applying destructive changes.
 * Supports both schemaVersion 1 and schemaVersion 2 (including backups without stockMovements).
 */
export async function restoreBackupFromFile(file: File): Promise<BackupSummary> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('The selected file is not a valid JSON document.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup file structure: Root must be an object.');
  }

  const data = parsed as Record<string, unknown>;

  const version = Number(data.schemaVersion);
  if (version !== 1 && version !== 2) {
    throw new Error(
      `Unsupported backup schema version (${String(data.schemaVersion)}). Expected version 1 or 2.`
    );
  }

  if (!Array.isArray(data.products)) {
    throw new Error('Corrupted backup file: "products" must be a valid array.');
  }

  if (!Array.isArray(data.sales)) {
    throw new Error('Corrupted backup file: "sales" must be a valid array.');
  }

  if (data.stockMovements !== undefined && !Array.isArray(data.stockMovements)) {
    throw new Error('Corrupted backup file: "stockMovements" must be a valid array.');
  }

  if (data.shelves !== undefined && !Array.isArray(data.shelves)) {
    throw new Error('Corrupted backup file: "shelves" must be a valid array.');
  }

  // Deep validation of products, sales, optional stockMovements, and optional shelves
  for (let i = 0; i < data.products.length; i++) {
    validateProductRecord(data.products[i], i);
  }
  for (let i = 0; i < data.sales.length; i++) {
    validateSaleRecord(data.sales[i], i);
  }
  const movementCount = Array.isArray(data.stockMovements) ? data.stockMovements.length : 0;
  if (Array.isArray(data.stockMovements)) {
    for (let i = 0; i < data.stockMovements.length; i++) {
      validateStockMovementRecord(data.stockMovements[i], i);
    }
  }
  const shelfCount = Array.isArray(data.shelves) ? data.shelves.length : 0;
  const loanCount = Array.isArray(data.loans) ? sanitizeLoanRecords(data.loans).length : 0;
  const expenseCount = Array.isArray(data.expenses) ? sanitizeExpenseRecords(data.expenses).length : 0;
  const customGoalCount = Array.isArray(data.customGoals)
    ? sanitizeCustomGoals(data.customGoals).length
    : 0;
  const noteCount = Array.isArray(data.notes) ? sanitizeNoteRecords(data.notes).length : 0;

  const images = (data.images && typeof data.images === 'object') ? (data.images as Record<string, string>) : {};
  let imageCount = Object.keys(images).length;

  // For schemaVersion 1, also count embedded product images
  if (version === 1 && imageCount === 0) {
    let embeddedCount = 0;
    for (const p of data.products as Product[]) {
      if (p && p.imageUrl && typeof p.imageUrl === 'string' && p.imageUrl.startsWith('data:')) {
        embeddedCount++;
      }
    }
    imageCount = embeddedCount;
  }

  const storeName =
    typeof data.storeName === 'string' && data.storeName.trim()
      ? data.storeName
      : (data.profile as Record<string, unknown> | undefined)?.storeName
      ? String((data.profile as Record<string, unknown>).storeName)
      : 'My Store';

  return {
    schemaVersion: version as 1 | 2,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : new Date().toISOString(),
    storeName,
    productCount: data.products.length,
    salesCount: data.sales.length,
    imageCount,
    movementCount,
    shelfCount,
    loanCount,
    expenseCount,
    customGoalCount,
    noteCount,
    backupData: data,
  };
}

export interface RestoreOptions {
  db?: IDBDatabase;
  skipReload?: boolean;
}

/**
 * Restores all records wholesale from a validated backup payload in a staged, transactional manner.
 * 1. Validates all records and image payloads.
 * 2. Takes complete snapshots of existing IndexedDB repository, image stores, and localStorage metadata.
 * 3. Writes images to IndexedDB. If write fails, rolls back IndexedDB images to original snapshot.
 * 4. Commits products, sales, profile, receipt sequence, and migration state atomically to IndexedDB
 *    as the primary store. On failure, rolls back both repository IndexedDB and image stores.
 * 5. Updates non-product/non-sale metadata flags in localStorage (without writing product/sales mirrors).
 * 6. Prunes obsolete orphan images and reloads the application (unless skipReload is set).
 */
export async function applyRestorePayload(
  backupData: unknown,
  options?: RestoreOptions
): Promise<void> {
  if (!backupData || typeof backupData !== 'object') {
    throw new Error('Invalid backup data payload.');
  }

  if (!options?.db && !isIndexedDBAvailable()) {
    throw new Error('IndexedDB is unavailable: cannot restore backup.');
  }

  const payload = backupData as BackupPayload;
  if (!Array.isArray(payload.products) || !Array.isArray(payload.sales)) {
    throw new Error('Backup data contains invalid product or sales structures.');
  }

  // 1. Validate all product, sale, and optional stock movement entities before touching any storage
  const validatedProducts = payload.products.map((p, i) => validateProductRecord(p, i));
  const validatedSales = payload.sales.map((s, i) => validateSaleRecord(s, i));
  const validatedMovements: StockMovement[] = Array.isArray(payload.stockMovements)
    ? payload.stockMovements.map((m, i) => validateStockMovementRecord(m, i))
    : [];
  const validatedShelves: Shelf[] = Array.isArray(payload.shelves)
    ? payload.shelves
        .filter((s): s is Shelf => Boolean(s && typeof s === 'object' && typeof s.name === 'string' && s.name.trim()))
        .map((s, i) => ({
          id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : `shelf_restore_${Date.now()}_${i}`,
          name: s.name.trim(),
          createdAt: typeof s.createdAt === 'number' && Number.isFinite(s.createdAt) ? s.createdAt : Date.now() + i,
        }))
    : [];

  // 2. Snapshot current localStorage metadata for rollback (no product/sale mirrors written)
  const hasLocalStorage = typeof localStorage !== 'undefined';
  const localStorageSnapshot: Record<string, string | null> = hasLocalStorage
    ? {
        [PROFILE_STORAGE_KEY]: localStorage.getItem(PROFILE_STORAGE_KEY),
        [PROFILE_BACKUP_KEY]: localStorage.getItem(PROFILE_BACKUP_KEY),
        [OWNER_NAME_BACKUP_KEY]: localStorage.getItem(OWNER_NAME_BACKUP_KEY),
        [STORE_NAME_BACKUP_KEY]: localStorage.getItem(STORE_NAME_BACKUP_KEY),
        [ONBOARDED_STORAGE_KEY]: localStorage.getItem(ONBOARDED_STORAGE_KEY),
        [HAS_ENTERED_NAME_KEY]: localStorage.getItem(HAS_ENTERED_NAME_KEY),
        [CLEAN_SLATE_KEY]: localStorage.getItem(CLEAN_SLATE_KEY),
        [SALES_PAGE_CLEARED_IDS_KEY]: localStorage.getItem(SALES_PAGE_CLEARED_IDS_KEY),
        [LOCALSTORAGE_MIGRATED_FLAG]: localStorage.getItem(LOCALSTORAGE_MIGRATED_FLAG),
        [LOANS_STORAGE_KEY]: localStorage.getItem(LOANS_STORAGE_KEY),
        [EXPENSES_STORAGE_KEY]: localStorage.getItem(EXPENSES_STORAGE_KEY),
        [GOALS_STORAGE_KEY]: localStorage.getItem(GOALS_STORAGE_KEY),
        [CUSTOM_GOALS_STORAGE_KEY]: localStorage.getItem(CUSTOM_GOALS_STORAGE_KEY),
        [NOTES_STORAGE_KEY]: localStorage.getItem(NOTES_STORAGE_KEY),
      }
    : {};

  // 3. Snapshot current IndexedDB repository & image states for rollback
  const [
    originalProducts,
    originalSales,
    originalMovements,
    originalShelves,
    originalProfile,
    originalSeq,
    originalImages,
    originalAvatar,
  ] = await Promise.all([
    getAllProducts(options?.db),
    getAllSales(options?.db),
    getAllStockMovements(options?.db),
    getAllShelves(options?.db),
    getProfileFromIDB(options?.db),
    getReceiptSequenceFromIDB(options?.db),
    getAllProductImages(),
    getProfileImage(),
  ]);

  const rollbackImages = async () => {
    try {
      await clearAllProductImages();
      for (const [id, dataUrl] of Object.entries(originalImages)) {
        await saveProductImage(id, dataUrl);
      }
      if (originalAvatar) {
        await saveProfileImage(originalAvatar);
      } else {
        await deleteProfileImage();
      }
    } catch (e) {
      console.error('Critical rollback failure in IndexedDB images:', e);
    }
  };

  const rollbackRepository = async () => {
    try {
      await restoreAllDataInIDB(
        {
          products: originalProducts,
          sales: originalSales,
          stockMovements: originalMovements,
          shelves: originalShelves,
          profile: originalProfile,
          receiptSequence: originalSeq,
        },
        options?.db
      );
    } catch (e) {
      console.error('Critical rollback failure in IndexedDB repository:', e);
    }
  };

  const rollbackLocalStorage = () => {
    if (!hasLocalStorage) return;
    for (const [key, val] of Object.entries(localStorageSnapshot)) {
      if (val !== null) {
        localStorage.setItem(key, val);
      } else {
        localStorage.removeItem(key);
      }
    }
  };

  // 4. Stage images from payload (supporting both v2 images map and legacy v1 embedded images)
  const stagedImages: Record<string, string> = {};
  if (payload.images && typeof payload.images === 'object') {
    for (const [productId, dataUrl] of Object.entries(payload.images)) {
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
        stagedImages[productId] = dataUrl;
      }
    }
  }

  for (const p of payload.products) {
    if (p.id && p.imageUrl && typeof p.imageUrl === 'string' && p.imageUrl.startsWith('data:')) {
      if (!stagedImages[p.id]) {
        stagedImages[p.id] = p.imageUrl;
      }
    }
  }

  const avatarDataUrl =
    (typeof payload.profileImage === 'string' && payload.profileImage.startsWith('data:') && payload.profileImage) ||
    (typeof payload.profile?.avatarUrl === 'string' && payload.profile.avatarUrl.startsWith('data:') && payload.profile.avatarUrl) ||
    null;

  // 5. Transactional write of images to IndexedDB
  try {
    await clearAllProductImages();
    for (const [productId, dataUrl] of Object.entries(stagedImages)) {
      await saveProductImage(productId, dataUrl);
    }

    if (avatarDataUrl) {
      await saveProfileImage(avatarDataUrl);
    } else {
      await deleteProfileImage();
    }
  } catch (err) {
    console.error('Failed to write images during restore, rolling back IndexedDB:', err);
    await rollbackImages();
    throw new Error(
      `Image restoration failed (${err instanceof Error ? err.message : 'storage quota exceeded'}). Original state was preserved.`
    );
  }

  // 6. Prepare clean products & profile for IndexedDB primary commit
  const safeProducts = validatedProducts.map(({ imageUrl: _ignoredImageUrl, ...rest }) => rest);

  const userProfile = payload.profile || {
    ownerName: 'Store Owner',
    storeName: payload.storeName || 'My Store',
    email: '',
    phone: '',
    address: '',
    businessType: 'Retail & Grocery',
    currency: 'PHP (₱)',
  };
  const { avatarUrl: _ignoredAvatar, ...cleanProfile } = userProfile;

  let restoredSeq = 0;
  if (payload.lastReceiptSeq) {
    const parsedSeq = parseInt(String(payload.lastReceiptSeq), 10);
    if (!isNaN(parsedSeq) && parsedSeq > 0) {
      restoredSeq = parsedSeq;
    }
  }
  for (const s of validatedSales) {
    const match = (s.transactionNumber || s.id || '').match(/SA-(\d+)/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > restoredSeq) restoredSeq = n;
    }
  }

  // 7. Commit primary store data atomically to IndexedDB
  const idbResult = await restoreAllDataInIDB(
    {
      products: safeProducts,
      sales: validatedSales,
      stockMovements: validatedMovements,
      shelves: validatedShelves,
      profile: cleanProfile,
      receiptSequence: restoredSeq,
    },
    options?.db
  );

  if (!idbResult.success) {
    console.error('IndexedDB primary restore failed, rolling back:', idbResult.error);
    await rollbackImages();
    await rollbackRepository();
    rollbackLocalStorage();
    throw new Error(
      idbResult.error || 'Failed to commit restored data to IndexedDB. Original state was preserved.'
    );
  }

  // 8. Update non-product/non-sale metadata flags in localStorage (rollback everything on error)
  if (hasLocalStorage) {
    try {
      localStorage.setItem(LOCALSTORAGE_MIGRATED_FLAG, 'true');
      localStorage.setItem(CLEAN_SLATE_KEY, 'true');
      localStorage.setItem(ONBOARDED_STORAGE_KEY, 'true');
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(cleanProfile));
      localStorage.setItem(PROFILE_BACKUP_KEY, JSON.stringify(cleanProfile));

      if (cleanProfile.ownerName && cleanProfile.ownerName.trim()) {
        localStorage.setItem(OWNER_NAME_BACKUP_KEY, cleanProfile.ownerName);
        localStorage.setItem(HAS_ENTERED_NAME_KEY, 'true');
      }
      if (cleanProfile.storeName && cleanProfile.storeName.trim()) {
        localStorage.setItem(STORE_NAME_BACKUP_KEY, cleanProfile.storeName);
        localStorage.setItem(HAS_ENTERED_NAME_KEY, 'true');
      }

      localStorage.removeItem(SALES_PAGE_CLEARED_IDS_KEY);

      // Restore companion localStorage stores only when explicitly included in the backup
      if (Array.isArray(payload.loans)) {
        localStorage.setItem(LOANS_STORAGE_KEY, JSON.stringify(sanitizeLoanRecords(payload.loans)));
      }
      if (Array.isArray(payload.expenses)) {
        localStorage.setItem(
          EXPENSES_STORAGE_KEY,
          JSON.stringify(sanitizeExpenseRecords(payload.expenses))
        );
      }
      if (payload.goals !== undefined) {
        const sanitizedGoals = sanitizeStoreGoals(payload.goals);
        if (sanitizedGoals) {
          localStorage.setItem(GOALS_STORAGE_KEY, JSON.stringify(sanitizedGoals));
        }
      }
      if (Array.isArray(payload.customGoals)) {
        localStorage.setItem(
          CUSTOM_GOALS_STORAGE_KEY,
          JSON.stringify(sanitizeCustomGoals(payload.customGoals))
        );
      }
      if (Array.isArray(payload.notes)) {
        localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(sanitizeNoteRecords(payload.notes)));
      }
    } catch (err) {
      console.error('Failed to commit metadata during restore, rolling back all stores:', err);
      rollbackLocalStorage();
      await rollbackImages();
      await rollbackRepository();
      throw new Error(
        `Restore failed during metadata commit (${err instanceof Error ? err.message : 'storage error'}). Original state was restored.`
      );
    }
  }

  // 9. Prune obsolete orphan images that are no longer part of restored product set
  try {
    const activeProductIds = validatedProducts.map((p) => p.id);
    await pruneOrphanProductImages(activeProductIds, Boolean(avatarDataUrl));
  } catch (pruneErr) {
    console.warn('Non-fatal: failed to prune orphan images after restore commit:', pruneErr);
  }

  // 10. Reload application to cleanly mount all state from verified restored data
  if (!options?.skipReload && typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
    window.location.reload();
  }
}
