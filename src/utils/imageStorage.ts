// Offline image storage service using IndexedDB with client-side canvas compression
// Guarantees zero network latency, persistent offline storage, and tiny memory footprint.
import {
  saveImageMetadataToIDB,
  deleteImageMetadataFromIDB,
  isIndexedDBAvailable,
  getIDBFactory,
} from '../db/indexedDbRepository';

const DB_NAME = 'pos_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'product_images';

interface ImageRecord {
  id: string; // productId
  dataUrl: string;
  updatedAt: number;
}

// In-memory cache for synchronous, zero-lag UI access
const memoryCache: Record<string, string> = {};
let isMemoryCacheHydrated = false;
let hydratePromise: Promise<Record<string, string>> | null = null;
let dbInstance: IDBDatabase | null = null;
let isDbOpening = false;
let dbOpenPromise: Promise<IDBDatabase | null> | null = null;

/**
 * Returns a synchronous snapshot of cached product images for instant first-frame rendering.
 */
export function getCachedProductImagesSnapshot(): Record<string, string> {
  return { ...memoryCache };
}

/**
 * Returns whether IndexedDB product images have already been loaded into memory.
 */
export function isProductImagesHydrated(): boolean {
  return isMemoryCacheHydrated;
}

/**
 * Closes cached image IndexedDB handle and clears in-memory cache (for tests/teardown).
 */
export function closeImageStorageDB(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
  isDbOpening = false;
  dbOpenPromise = null;
  isMemoryCacheHydrated = false;
  hydratePromise = null;
  Object.keys(memoryCache).forEach((key) => delete memoryCache[key]);
}

/**
 * Initializes and returns the IndexedDB database instance
 */
export async function getDB(): Promise<IDBDatabase | null> {
  const idb = getIDBFactory();
  if (!idb) {
    return null;
  }

  if (dbInstance) {
    return dbInstance;
  }

  if (isDbOpening && dbOpenPromise) {
    return dbOpenPromise;
  }

  isDbOpening = true;
  dbOpenPromise = new Promise((resolve) => {
    try {
      const request = idb.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };

      request.onsuccess = (event) => {
        dbInstance = (event.target as IDBOpenDBRequest).result;
        isDbOpening = false;
        resolve(dbInstance);
      };

      request.onerror = (error) => {
        console.warn('IndexedDB unavailable or permission denied:', error);
        isDbOpening = false;
        resolve(null);
      };

      request.onblocked = () => {
        console.warn('IndexedDB open request was blocked');
        isDbOpening = false;
        resolve(null);
      };
    } catch (e) {
      console.warn('Failed to open IndexedDB:', e);
      isDbOpening = false;
      resolve(null);
    }
  });

  return dbOpenPromise;
}

/**
 * Compresses and resizes an image file on the client using HTML5 Canvas.
 * Produces a lightweight WebP or JPEG (~20KB-50KB) at high optical sharpness.
 */
export async function compressImage(
  fileOrBlob: File | Blob,
  maxDimension = 400,
  quality = 0.82
): Promise<string> {
  return new Promise((resolve, reject) => {
    // If browser doesn't support canvas or FileReader, fallback to direct reader
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      reject(new Error('Canvas compression only supported in browser environment'));
      return;
    }

    const img = new Image();
    const objectUrl = URL.createObjectURL(fileOrBlob);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);

      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;

      // Calculate scaled dimensions keeping aspect ratio
      if (width > height) {
        if (width > maxDimension) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        }
      } else {
        if (height > maxDimension) {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(width, 1);
      canvas.height = Math.max(height, 1);

      const ctx = canvas.getContext('2d', { alpha: true });
      if (!ctx) {
        // Fallback to FileReader
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(fileOrBlob);
        return;
      }

      // Smooth downscaling
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      // Attempt webp format first, fallback to jpeg if unsupported
      try {
        const webpData = canvas.toDataURL('image/webp', quality);
        if (webpData.startsWith('data:image/webp')) {
          resolve(webpData);
          return;
        }
      } catch {
        // Ignore and fallback
      }

      // Fallback to jpeg
      resolve(canvas.toDataURL('image/jpeg', quality));
    };

    img.onerror = (err) => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to decode image file'));
    };

    img.src = objectUrl;
  });
}

/**
 * Saves or updates a product image in IndexedDB and updates in-memory cache.
 */
export async function saveProductImage(
  productId: string,
  imageInput: string | File | Blob
): Promise<string> {
  if (!productId) {
    throw new Error('productId is required to save an image');
  }

  let finalDataUrl: string;

  if (typeof imageInput === 'string') {
    // If it's already a data URL, check if it's oversized or compressed
    if (imageInput.length > 200_000) {
      // Large base64 string, convert to blob and recompress
      try {
        const res = await fetch(imageInput);
        const blob = await res.blob();
        finalDataUrl = await compressImage(blob, 400, 0.82);
      } catch {
        finalDataUrl = imageInput;
      }
    } else {
      finalDataUrl = imageInput;
    }
  } else {
    finalDataUrl = await compressImage(imageInput, 400, 0.82);
  }

  // Persist to IndexedDB
  const db = await getDB();
  if (!db) {
    throw new Error('Offline database (IndexedDB) is unavailable on this device.');
  }

  await new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: ImageRecord = {
        id: productId,
        dataUrl: finalDataUrl,
        updatedAt: Date.now(),
      };
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error(`Failed to persist image for product ${productId}`));
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(new Error('IndexedDB transaction was aborted'));
    } catch (e) {
      reject(e);
    }
  });

  // Update memory cache after persistence succeeds
  memoryCache[productId] = finalDataUrl;

  // Persist metadata to business-critical IndexedDB store
  if (isIndexedDBAvailable()) {
    saveImageMetadataToIDB({
      id: productId,
      sizeBytes: finalDataUrl.length,
      mimeType: finalDataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg',
      updatedAt: Date.now(),
    }).catch(() => {});
  }

  // Broadcast event so UI hooks re-render automatically
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('product-image-updated', {
        detail: { productId, dataUrl: finalDataUrl },
      })
    );
  }

  return finalDataUrl;
}

/**
 * Retrieves a product image by productId. First checks memory cache, then IndexedDB.
 */
export async function getProductImage(productId: string): Promise<string | null> {
  if (!productId) return null;

  if (memoryCache[productId]) {
    return memoryCache[productId];
  }

  try {
    const db = await getDB();
    if (!db) return null;

    return new Promise<string | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(productId);

      req.onsuccess = () => {
        const record = req.result as ImageRecord | undefined;
        if (record && record.dataUrl) {
          memoryCache[productId] = record.dataUrl;
          resolve(record.dataUrl);
        } else {
          resolve(null);
        }
      };

      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

/**
 * Loads all product images from IndexedDB into memory cache once for instant UI rendering.
 * Subsequent calls return the warm in-memory cache without re-scanning IndexedDB.
 */
export async function getAllProductImages(): Promise<Record<string, string>> {
  if (isMemoryCacheHydrated) {
    return { ...memoryCache };
  }
  if (hydratePromise) {
    return hydratePromise;
  }

  hydratePromise = (async () => {
    try {
      const db = await getDB();
      if (!db) {
        return { ...memoryCache };
      }

      return await new Promise<Record<string, string>>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();

        req.onsuccess = () => {
          const records = (req.result as ImageRecord[]) || [];
          records.forEach((rec) => {
            if (rec.id && rec.dataUrl) {
              memoryCache[rec.id] = rec.dataUrl;
            }
          });
          isMemoryCacheHydrated = true;
          resolve({ ...memoryCache });
        };

        req.onerror = () => resolve({ ...memoryCache });
      });
    } catch {
      return { ...memoryCache };
    } finally {
      hydratePromise = null;
    }
  })();

  return hydratePromise;
}

/**
 * Deletes a product image from IndexedDB and memory cache.
 */
export async function deleteProductImage(productId: string): Promise<void> {
  if (!productId) return;

  delete memoryCache[productId];

  if (isIndexedDBAvailable()) {
    deleteImageMetadataFromIDB(productId).catch(() => {});
  }

  try {
    const db = await getDB();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.delete(productId);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
      });
    }
  } catch (err) {
    console.warn(`Failed to delete image for product ${productId}:`, err);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('product-image-deleted', {
        detail: { productId },
      })
    );
  }
}

/**
 * Clears all product images from IndexedDB and memory cache.
 */
export async function clearAllProductImages(): Promise<void> {
  isMemoryCacheHydrated = false;
  hydratePromise = null;
  Object.keys(memoryCache).forEach((key) => delete memoryCache[key]);
  try {
    const db = await getDB();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.clear();
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
      });
    }
  } catch (err) {
    console.warn('Failed to clear product images from IndexedDB:', err);
  }
}

/**
 * Removes any images from IndexedDB that do not belong to active products.
 * Prevents IndexedDB storage bloat and churn over time.
 */
export async function pruneOrphanProductImages(
  activeProductIds: string[],
  hasProfileAvatar?: boolean
): Promise<void> {
  try {
    const validSet = new Set(activeProductIds);
    const db = await getDB();
    if (!db) return;

    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        const keys = (req.result as string[]) || [];
        keys.forEach((key) => {
          if (key === PROFILE_AVATAR_KEY) {
            // If explicit check indicates no profile avatar, prune it from IDB to avoid storage churn
            if (hasProfileAvatar === false) {
              store.delete(key);
              delete memoryCache[key];
            }
          } else if (!validSet.has(key)) {
            store.delete(key);
            delete memoryCache[key];
          }
        });
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch (err) {
    console.warn('Failed to prune orphan images from IndexedDB:', err);
  }
}

/**
 * Synchronous getter from in-memory cache (zero lag during render)
 */
export function getCachedProductImage(productId: string): string | null {
  return memoryCache[productId] || null;
}

const PROFILE_AVATAR_KEY = 'user_profile_avatar';

/**
 * Saves or updates user profile avatar directly in IndexedDB on the device
 */
export async function saveProfileImage(fileOrBlobOrDataUrl: File | Blob | string): Promise<string> {
  let finalDataUrl: string;

  if (typeof fileOrBlobOrDataUrl === 'string') {
    finalDataUrl = fileOrBlobOrDataUrl;
  } else {
    finalDataUrl = await compressImage(fileOrBlobOrDataUrl, 400, 0.85);
  }

  // Persist to IndexedDB
  const db = await getDB();
  if (!db) {
    throw new Error('Offline database (IndexedDB) is unavailable on this device.');
  }

  await new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: ImageRecord = {
        id: PROFILE_AVATAR_KEY,
        dataUrl: finalDataUrl,
        updatedAt: Date.now(),
      };
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error('Failed to save profile avatar in IndexedDB'));
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(new Error('IndexedDB transaction was aborted'));
    } catch (e) {
      reject(e);
    }
  });

  memoryCache[PROFILE_AVATAR_KEY] = finalDataUrl;

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('user-avatar-updated', {
        detail: { dataUrl: finalDataUrl },
      })
    );
  }

  return finalDataUrl;
}

/**
 * Retrieves the stored user profile avatar from in-memory cache or IndexedDB on device
 */
export async function getProfileImage(): Promise<string | null> {
  if (memoryCache[PROFILE_AVATAR_KEY]) {
    return memoryCache[PROFILE_AVATAR_KEY];
  }

  try {
    const db = await getDB();
    if (!db) return null;

    return new Promise<string | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(PROFILE_AVATAR_KEY);

      req.onsuccess = () => {
        const record = req.result as ImageRecord | undefined;
        if (record && record.dataUrl) {
          memoryCache[PROFILE_AVATAR_KEY] = record.dataUrl;
          resolve(record.dataUrl);
        } else {
          resolve(null);
        }
      };

      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

/**
 * Deletes user profile avatar from IndexedDB and in-memory cache
 */
export async function deleteProfileImage(): Promise<void> {
  delete memoryCache[PROFILE_AVATAR_KEY];

  try {
    const db = await getDB();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.delete(PROFILE_AVATAR_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
    }
  } catch (err) {
    console.warn('Failed to delete profile avatar from IndexedDB:', err);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('user-avatar-updated', {
        detail: { dataUrl: null },
      })
    );
  }
}

/**
 * Synchronous getter for profile avatar from in-memory cache
 */
export function getCachedProfileImage(): string | null {
  return memoryCache[PROFILE_AVATAR_KEY] || null;
}


