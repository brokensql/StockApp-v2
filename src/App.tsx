/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef } from 'react';
import { Toaster, toast } from 'sonner';
import { LottieSplashScreen } from './components/LottieSplashScreen';
import { OnboardingScreen } from './components/OnboardingScreen';
import { HomeScreen } from './components/HomeScreen';
import { StoreScreen } from './components/StoreScreen';
import { SalesScreen } from './components/SalesScreen';
import { StatisticsScreen } from './components/StatisticsScreen';
import { ProfileScreen, type ProfileSection } from './components/ProfileScreen';
import { ActiveSaleScreen } from './components/ActiveSaleScreen';
import { GoalsScreen } from './components/GoalsScreen';
import { LoansScreen } from './components/LoansScreen';
import { NotesScreen } from './components/NotesScreen';
import { SalesReportModal } from './components/SalesReportModal';
import { BottomNav } from './components/BottomNav';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ArrowLeft } from 'lucide-react';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Capacitor } from '@capacitor/core';
import { NavTab, Product, SaleItem, SaleTransaction, Shelf, UserProfile } from './types';
import { ReportPeriod } from './utils/generateSalesReportPdf';
import { createCompleteSaleHandler } from './utils/saleHandler';
import {
  loadProducts,
  loadSales,
  loadShelves,
  loadProfile,
  saveProfile,
  putProduct,
  deleteProduct,
  putShelf,
  renameShelfInIDB,
  deleteShelfAndProductsInIDB,
  clearAllBusinessDataInIDB,
  completeSaleTransaction,
  voidSaleTransaction,
  migrateFromLocalStorage,
  getProfileFromIDB,
} from './services/storageService';
import { LOCALSTORAGE_MIGRATED_FLAG } from './db/indexedDbRepository';
import { clearExpenses } from './utils/expenses';
import { getCurrencySymbol } from './utils/currency';
import {
  deleteProductImage,
  clearAllProductImages,
  pruneOrphanProductImages,
  getProfileImage,
  deleteProfileImage,
} from './utils/imageStorage';
import {
  PROFILE_STORAGE_KEY,
  PROFILE_BACKUP_KEY,
  OWNER_NAME_BACKUP_KEY,
  STORE_NAME_BACKUP_KEY,
  HAS_ENTERED_NAME_KEY,
  PRODUCTS_STORAGE_KEY,
  SALES_STORAGE_KEY,
  ONBOARDED_STORAGE_KEY,
  SALES_PAGE_CLEARED_IDS_KEY,
  LOANS_STORAGE_KEY,
  GOALS_STORAGE_KEY,
  CUSTOM_GOALS_STORAGE_KEY,
  NOTES_STORAGE_KEY,
} from './utils/storageKeys';
import { useLanguage } from './i18n/LanguageContext';

function getInitialOnboarded(): boolean {
  try {
    // 1. Direct explicit onboarded flag
    if (localStorage.getItem(ONBOARDED_STORAGE_KEY) === 'true') {
      return true;
    }

    // 2. Explicit entered name marker
    if (localStorage.getItem(HAS_ENTERED_NAME_KEY) === 'true') {
      localStorage.setItem(ONBOARDED_STORAGE_KEY, 'true');
      return true;
    }

    // 3. User already saved their custom name in standalone backup
    const savedName = localStorage.getItem(OWNER_NAME_BACKUP_KEY);
    if (savedName && savedName.trim() !== '' && savedName !== 'Store Owner') {
      localStorage.setItem(ONBOARDED_STORAGE_KEY, 'true');
      return true;
    }

    // 4. User profile already saved in localStorage with entered name or store
    const savedProfileStr =
      localStorage.getItem(PROFILE_STORAGE_KEY) ||
      localStorage.getItem(PROFILE_BACKUP_KEY);
    if (savedProfileStr) {
      const parsed = JSON.parse(savedProfileStr);
      if (
        (parsed.ownerName && parsed.ownerName.trim() !== '' && parsed.ownerName !== 'Store Owner') ||
        (parsed.storeName && parsed.storeName.trim() !== '' && parsed.storeName !== 'My Store')
      ) {
        localStorage.setItem(ONBOARDED_STORAGE_KEY, 'true');
        return true;
      }
    }

    // 5. Existing active store with saved products or sales (only before IDB migration)
    if (localStorage.getItem(LOCALSTORAGE_MIGRATED_FLAG) !== 'true') {
      const savedProductsStr = localStorage.getItem(PRODUCTS_STORAGE_KEY);
      if (savedProductsStr) {
        try {
          const prods = JSON.parse(savedProductsStr);
          if (Array.isArray(prods) && prods.length > 0) {
            localStorage.setItem(ONBOARDED_STORAGE_KEY, 'true');
            return true;
          }
        } catch {
          // Corrupted storage handled cleanly on boot
        }
      }

      const savedSalesStr = localStorage.getItem(SALES_STORAGE_KEY);
      if (savedSalesStr) {
        try {
          const salesList = JSON.parse(savedSalesStr);
          if (Array.isArray(salesList) && salesList.length > 0) {
            localStorage.setItem(ONBOARDED_STORAGE_KEY, 'true');
            return true;
          }
        } catch {
          // Corrupted storage handled cleanly on boot
        }
      }
    }
  } catch (e) {
    console.error('Failed to load onboarded state from localStorage', e);
  }
  return false;
}

function getInitialProfile(): UserProfile {
  return loadProfile();
}

export default function App() {
  const { t, language } = useLanguage();
  const [showSplash, setShowSplash] = useState<boolean>(true);
  const [hasOnboarded, setHasOnboarded] = useState<boolean>(getInitialOnboarded);
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [profileSection, setProfileSection] = useState<ProfileSection>('menu');
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<SaleTransaction[]>([]);
  const [shelves, setShelves] = useState<Shelf[]>([]);
  const [userProfile, setUserProfile] = useState<UserProfile>(getInitialProfile);
  const [homeClickTrigger, setHomeClickTrigger] = useState<number>(0);
  const [isPdfReportOpen, setIsPdfReportOpen] = useState<boolean>(false);
  const [pdfReportPeriod, setPdfReportPeriod] = useState<ReportPeriod>('month');

  useEffect(() => {
    let isMounted = true;

    // Request persistent storage from browser engine to prevent storage eviction
    if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(() => {});
    }

    // Migrate existing localStorage data once (idempotently), then load from IndexedDB first
    migrateFromLocalStorage()
      .then(async ({ migrated, productCount, saleCount }) => {
        if (migrated) {
          console.info(`Migrated ${productCount} products and ${saleCount} sales to IndexedDB repository.`);
        }
        const [dbProducts, dbSales, dbShelves, dbProfile] = await Promise.all([
          loadProducts(),
          loadSales(),
          loadShelves(),
          getProfileFromIDB(),
        ]);

        if (!isMounted) return;

        setProducts(dbProducts);
        setSales(dbSales);
        setShelves(dbShelves);
        if (dbProfile && dbProfile.storeName) {
          setUserProfile((prev) => ({ ...prev, ...dbProfile }));
        }

        if (
          dbProducts.length > 0 ||
          dbSales.length > 0 ||
          (dbProfile &&
            ((dbProfile.ownerName && dbProfile.ownerName.trim() !== '' && dbProfile.ownerName !== 'Store Owner') ||
              (dbProfile.storeName && dbProfile.storeName.trim() !== '' && dbProfile.storeName !== 'My Store')))
        ) {
          setHasOnboarded(true);
        }

        // Prune orphan images only AFTER hydrated products are loaded from IDB
        pruneOrphanProductImages(dbProducts.map((p) => p.id)).catch(() => {});
      })
      .catch((err) => {
        console.warn('IndexedDB initialization error:', err);
        toast.error('Failed to load store data from offline database.');
      });

    // Load offline profile avatar stored on device/phone
    getProfileImage().then((avatar) => {
      if (!isMounted) return;
      if (avatar) {
        setUserProfile((prev) => (prev.avatarUrl === avatar ? prev : { ...prev, avatarUrl: avatar }));
      } else {
        setUserProfile((prev) => (prev.avatarUrl ? { ...prev, avatarUrl: undefined } : prev));
      }
    }).catch(() => {});

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    saveProfile(userProfile);
  }, [userProfile]);

  useEffect(() => {
    const handleOffline = () => {
      toast.error(t('common.offline'));
    };

    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('offline', handleOffline);
    };
  }, [t]);

  const handleFinishOnboarding = (data: { ownerName: string; storeName: string }) => {
    const updated: UserProfile = {
      ...userProfile,
      ownerName: data.ownerName || userProfile.ownerName || 'Store Owner',
      storeName: data.storeName || userProfile.storeName || 'My Store',
    };
    setUserProfile(updated);
    setHasOnboarded(true);
    try {
      localStorage.setItem(ONBOARDED_STORAGE_KEY, 'true');
      localStorage.setItem(HAS_ENTERED_NAME_KEY, 'true');
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(updated));
      localStorage.setItem(PROFILE_BACKUP_KEY, JSON.stringify(updated));
      if (updated.ownerName && updated.ownerName !== 'Store Owner') {
        localStorage.setItem(OWNER_NAME_BACKUP_KEY, updated.ownerName);
      }
      if (updated.storeName && updated.storeName !== 'My Store') {
        localStorage.setItem(STORE_NAME_BACKUP_KEY, updated.storeName);
      }
    } catch (e) {
      console.error('Failed to save onboarded state', e);
    }
    setActiveTab('home');
  };

  const handleSkipOnboarding = () => {
    setHasOnboarded(true);
    try {
      localStorage.setItem(ONBOARDED_STORAGE_KEY, 'true');
      localStorage.setItem(HAS_ENTERED_NAME_KEY, 'true');
    } catch (e) {
      console.error('Failed to save onboarded state', e);
    }
    setActiveTab('home');
  };

  const handleResetAllData = async () => {
    const resetResult = await clearAllBusinessDataInIDB();
    if (!resetResult.success) {
      toast.error(resetResult.error || 'Failed to reset store data in database.');
      return;
    }

    clearAllProductImages().catch((err) =>
      console.error('Failed to clear product images from IDB on reset:', err)
    );
    deleteProfileImage().catch((err) =>
      console.error('Failed to clear profile image from IDB on reset:', err)
    );
    setProducts([]);
    setSales([]);
    setShelves([]);
    const defaultProfile: UserProfile = {
      ownerName: '',
      storeName: '',
      tinNumber: '',
      email: '',
      phone: '',
      address: '',
      businessType: 'Retail & Grocery',
      currency: 'PHP (₱)',
    };
    setUserProfile(defaultProfile);
    setHasOnboarded(false);
    try {
      localStorage.setItem(LOCALSTORAGE_MIGRATED_FLAG, 'true');
      localStorage.removeItem(ONBOARDED_STORAGE_KEY);
      localStorage.removeItem(HAS_ENTERED_NAME_KEY);
      localStorage.removeItem(OWNER_NAME_BACKUP_KEY);
      localStorage.removeItem(STORE_NAME_BACKUP_KEY);
      localStorage.removeItem(SALES_PAGE_CLEARED_IDS_KEY);
      localStorage.removeItem(LOANS_STORAGE_KEY);
      localStorage.removeItem(GOALS_STORAGE_KEY);
      localStorage.removeItem(CUSTOM_GOALS_STORAGE_KEY);
      localStorage.removeItem(NOTES_STORAGE_KEY);
      clearExpenses();
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(defaultProfile));
      localStorage.setItem(PROFILE_BACKUP_KEY, JSON.stringify(defaultProfile));
    } catch (e) {
      console.error('Failed to reset onboarding flags in localStorage', e);
    }
  };

  const [storeSubTab, setStoreSubTab] = useState<'inventory' | 'sales'>('inventory');
  const [isStartingSaleImmediately, setIsStartingSaleImmediately] = useState(false);
  const [isAddProductImmediately, setIsAddProductImmediately] = useState(false);
  const [activeSaleSession, setActiveSaleSession] = useState<{
    isOpen: boolean;
    initialItems?: SaleItem[];
    originContext?: {
      inputMethod: 'barcode' | 'key';
      productViewMode: 'shelves' | 'all';
      activeShelfName: string | null;
    };
  }>({ isOpen: false });

  // Cooperative deferral: track active sale state and dispatch pos-sale-closed when sale finishes
  const prevSaleActiveRef = useRef<boolean>(false);
  useEffect(() => {
    (window as unknown as { __posSaleActive?: boolean }).__posSaleActive = activeSaleSession.isOpen;
    if (prevSaleActiveRef.current && !activeSaleSession.isOpen) {
      window.dispatchEvent(new CustomEvent('pos-sale-closed'));
    }
    prevSaleActiveRef.current = activeSaleSession.isOpen;
  }, [activeSaleSession.isOpen]);

  // Dynamically synchronize Capacitor Android / iOS Status Bar style with current screen
  useEffect(() => {
    try {
      const isCapacitorNative =
        Capacitor.isNativePlatform() ||
        (typeof (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })
          .Capacitor?.isNativePlatform === 'function' &&
          (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })
            .Capacitor!.isNativePlatform!());

      if (isCapacitorNative) {
        if (activeTab === 'home' && !activeSaleSession.isOpen) {
          // Home screen has rich green header: use dark style (crisp white text/icons)
          StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
          StatusBar.setBackgroundColor({ color: '#00A652' }).catch(() => {});
        } else {
          // Other screens have off-white #F7F9FB header: use light style (crisp dark text/icons)
          StatusBar.setStyle({ style: Style.Light }).catch(() => {});
          StatusBar.setBackgroundColor({ color: '#F7F9FB' }).catch(() => {});
        }
      }
    } catch {
      // Graceful fallback for non-native environments
    }
  }, [activeTab, activeSaleSession.isOpen]);

  const handleSelectTab = (tab: NavTab) => {
    setProfileSection('menu');
    if (tab === 'home') {
      setHomeClickTrigger((prev) => prev + 1);
      setActiveTab('home');
    } else if (tab === 'inventory') {
      setStoreSubTab('inventory');
      setActiveTab('store');
    } else if (tab === 'sales') {
      setStoreSubTab('sales');
      setActiveTab('sales');
    } else {
      setActiveTab(tab);
    }
    setIsStartingSaleImmediately(false);
    setIsAddProductImmediately(false);
  };

  const handleQuickNewSale = () => {
    setActiveSaleSession({
      isOpen: true,
      initialItems: [],
    });
  };

  const handleQuickAddProduct = () => {
    setIsAddProductImmediately(true);
    setIsStartingSaleImmediately(false);
    setStoreSubTab('inventory');
    setActiveTab('store');
  };

  const handleAddProduct = async (newProduct: Product): Promise<boolean> => {
    const cleanSku = newProduct.sku?.trim().toLowerCase();
    const cleanName = newProduct.name.trim().toLowerCase();

    // Match ONLY on id or non-empty SKU for the merge/update path (F1)
    const existingIndex = products.findIndex((p) => {
      if (p.id === newProduct.id) return true;
      return Boolean(cleanSku && p.sku && p.sku.trim().toLowerCase() === cleanSku);
    });

    if (existingIndex >= 0) {
      const existing = products[existingIndex];
      const mergedProduct: Product = {
        ...existing,
        ...newProduct,
        id: existing.id, // Preserve original id
      };

      const result = await putProduct(mergedProduct);
      if (!result.success) {
        toast.error(
          result.isQuotaError
            ? 'Storage full — product changes were NOT saved.'
            : result.error || 'Failed to save product.',
          { duration: 8000 }
        );
        return false;
      }

      setProducts((prev) => {
        const idx = prev.findIndex((p) => p.id === mergedProduct.id);
        if (idx < 0) return [mergedProduct, ...prev];
        const updatedList = [...prev];
        updatedList[idx] = mergedProduct;
        return updatedList;
      });
      loadShelves().then(setShelves).catch(() => {});
      toast.success('Completed');
      return true;
    }

    // Check if only the name matches an existing product
    const isNameOnlyCollision = products.some(
      (p) => Boolean(cleanName && p.name.trim().toLowerCase() === cleanName)
    );

    const result = await putProduct(newProduct);
    if (!result.success) {
      toast.error(
        result.isQuotaError
          ? 'Storage full — product was NOT saved.'
          : result.error || 'Failed to save product.',
        { duration: 8000 }
      );
      return false;
    }

    setProducts((prev) => [newProduct, ...prev]);
    loadShelves().then(setShelves).catch(() => {});

    if (isNameOnlyCollision) {
      toast.warning('A different product with this name already exists — added as a new item.');
    } else {
      toast.success('Completed');
    }
    return true;
  };

  const handleUpdateProduct = async (updatedProduct: Product): Promise<boolean> => {
    const result = await putProduct(updatedProduct);
    if (!result.success) {
      toast.error(
        result.isQuotaError
          ? 'Storage full — product changes were NOT saved.'
          : result.error || 'Failed to update product.',
        { duration: 8000 }
      );
      return false;
    }

    setProducts((prev) =>
      prev.map((p) => (p.id === updatedProduct.id ? updatedProduct : p))
    );
    loadShelves().then(setShelves).catch(() => {});
    toast.success('Updated');
    return true;
  };

  const handleAddShelf = async (name: string): Promise<boolean> => {
    const result = await putShelf(name);
    if (!result.success || !result.shelf) {
      toast.error(result.error || 'Failed to create box.');
      return false;
    }
    setShelves((prev) =>
      [...prev, result.shelf!].sort((a, b) => a.name.localeCompare(b.name))
    );
    toast.success(`Box "${result.shelf.name}" created`);
    return true;
  };

  const handleRenameShelf = async (shelfId: string, newName: string): Promise<boolean> => {
    const result = await renameShelfInIDB(shelfId, newName);
    if (!result.success || !result.shelf) {
      toast.error(result.error || 'Failed to rename box.');
      return false;
    }

    const renamed = result.shelf;
    setShelves((prev) =>
      prev
        .map((s) => (s.id === renamed.id ? renamed : s))
        .sort((a, b) => a.name.localeCompare(b.name))
    );

    if (result.updatedProducts && result.updatedProducts.length > 0) {
      const updatedMap = new Map(result.updatedProducts.map((p) => [p.id, p]));
      setProducts((prev) =>
        prev.map((p) => {
          const updated = updatedMap.get(p.id);
          if (!updated) return p;
          return p.imageUrl ? { ...updated, imageUrl: p.imageUrl } : updated;
        })
      );
    }

    toast.success(`Renamed to "${renamed.name}"`);
    return true;
  };

  const handleDeleteShelf = async (shelfId: string): Promise<boolean> => {
    const result = await deleteShelfAndProductsInIDB(shelfId);
    if (!result.success) {
      toast.error(result.error || 'Failed to delete box.');
      return false;
    }

    if (result.shelves) {
      setShelves(result.shelves);
    } else {
      setShelves((prev) => prev.filter((s) => s.id !== shelfId));
    }

    const deletedIds = result.deletedProductIds || [];
    if (deletedIds.length > 0) {
      const deletedSet = new Set(deletedIds);
      setProducts((prev) => prev.filter((p) => !deletedSet.has(p.id)));
      for (const productId of deletedIds) {
        deleteProductImage(productId).catch((err) =>
          console.error('Failed to delete product image from IDB:', err)
        );
      }
      toast.success(
        `Box deleted · removed ${deletedIds.length} ${
          deletedIds.length === 1 ? 'product' : 'products'
        }`
      );
    } else {
      toast.success('Box deleted');
    }
    return true;
  };

  const handleDeleteProduct = async (productId: string): Promise<boolean> => {
    const result = await deleteProduct(productId);
    if (!result.success) {
      toast.error(
        result.error || 'Failed to delete product.',
        { duration: 8000 }
      );
      return false;
    }

    deleteProductImage(productId).catch((err) =>
      console.error('Failed to delete product image from IDB:', err)
    );
    setProducts((prev) => prev.filter((p) => p.id !== productId));
    toast.success('Deleted');
    return true;
  };

  const handleCompleteSale = createCompleteSaleHandler({
    completeSale: completeSaleTransaction,
    setSales,
    setProducts,
    onSuccess: (message) => toast.success(message),
    onError: (message, duration) =>
      toast.error(message, duration ? { duration } : undefined),
  });

  const handleVoidSale = async (
    transactionId: string,
    reason: string,
    restoreStock = false
  ): Promise<boolean> => {
    const result = await voidSaleTransaction(
      transactionId,
      reason,
      sales,
      products,
      restoreStock
    );

    if (!result.success) {
      toast.error(result.error || t('toast.saleVoidError'));
      return false;
    }

    if (result.updatedSales) {
      setSales(result.updatedSales);
    }
    if (result.updatedProducts) {
      setProducts((prev) =>
        result.updatedProducts!.map((prod) => {
          const existing = prev.find((p) => p.id === prod.id);
          return existing?.imageUrl ? { ...prod, imageUrl: existing.imageUrl } : prod;
        })
      );
    }

    const txNum = result.voidedSale?.transactionNumber || t('home.sales');
    toast.success(
      restoreStock
        ? t('toast.saleVoidedRestored', { id: txNum })
        : t('toast.saleVoided', { id: txNum })
    );
    return true;
  };

  const getProfileSectionTitle = (section: ProfileSection): string => {
    switch (section) {
      case 'store':
        return t('profile.storeDetails');
      case 'preferences':
        return language === 'fil' ? 'Mga kagustuhan' : 'Preferences';
      case 'receipts':
        return language === 'fil' ? 'Mga resibo' : 'Receipts';
      case 'inventory':
        return language === 'fil' ? 'Default ng imbentaryo' : 'Inventory defaults';
      case 'data':
        return t('profile.dataStorage');
      case 'help':
        return language === 'fil' ? 'Tulong at gabay' : 'Help & guide';
      case 'privacy':
        return language === 'fil' ? 'Privacy at patakaran' : 'Privacy & policy';
      case 'about':
        return language === 'fil' ? 'Tungkol sa app' : 'About';
      case 'menu':
      default:
        return t('header.profile');
    }
  };

  const getHeaderTitle = (tab: NavTab): string => {
    switch (tab) {
      case 'home':
        return t('header.home');
      case 'store':
      case 'inventory':
        return t('header.inventory');
      case 'sales':
        return t('header.sales');
      case 'goals':
        return t('header.goals');
      case 'loans':
        return t('header.loans');
      case 'notes':
        return t('header.notes');
      case 'statistics':
        return t('nav.stats');
      case 'profile':
        return getProfileSectionTitle(profileSection);
      default:
        return t('header.inventory');
    }
  };

  const currencySymbol = getCurrencySymbol(userProfile.currency);

  return (
    <div id="app-root" className="w-full min-h-[100dvh] bg-[#F7F9FB] font-sans antialiased text-[#202522] flex flex-col items-center">
      <Toaster
        position="top-center"
        toastOptions={{
          unstyled: false,
          className: 'custom-navy-toast',
          style: {
            backgroundColor: '#0F172A',
            color: '#FFFFFF',
            border: '1px solid rgba(51, 65, 85, 0.4)',
            outline: 'none',
            boxShadow: '0 8px 24px -4px rgba(15, 23, 42, 0.45)',
            borderRadius: '14px',
            padding: '8px 15px',
            minHeight: 'unset',
            fontSize: '13.5px',
            width: 'fit-content',
            maxWidth: 'calc(100vw - 32px)',
            left: 0,
            right: 0,
            marginLeft: 'auto',
            marginRight: 'auto',
          },
        }}
      />
      <OfflineIndicator />
      {showSplash && (
        <LottieSplashScreen
          appName={userProfile.storeName || 'StockApp'}
          onFinish={() => setShowSplash(false)}
        />
      )}
      {!hasOnboarded ? (
        <OnboardingScreen
          currentProfile={userProfile}
          onFinish={handleFinishOnboarding}
          onSkip={handleSkipOnboarding}
          onCancel={() => setHasOnboarded(true)}
        />
      ) : activeSaleSession.isOpen ? (
        /* Dedicated 1 Whole Page Sale / Checkout Screen */
        <div className="w-full max-w-[430px] min-h-[100dvh] flex flex-col relative bg-[#F7F9FB]">
          <ActiveSaleScreen
            products={products}
            shelves={shelves}
            storeName={userProfile.storeName}
            tinNumber={userProfile.tinNumber}
            currencySymbol={currencySymbol}
            onCompleteSale={handleCompleteSale}
            onCancelSale={() =>
              setActiveSaleSession({
                isOpen: false,
                initialItems: [],
                originContext: undefined,
              })
            }
            initialItems={activeSaleSession.initialItems}
            initialScannerContext={activeSaleSession.originContext}
          />
        </div>
      ) : (
        <div className="w-full max-w-[430px] min-h-[100dvh] flex flex-col relative bg-[#F7F9FB]">
          {/* Glassmorphic Page Header */}
          {activeTab !== 'home' && activeTab !== 'store' && activeTab !== 'inventory' && (
            <header
              id="page-header"
              className="sticky top-0 z-30 w-full bg-[#F7F9FB]/85 backdrop-blur-md select-none border-b border-transparent"
              style={{
                backdropFilter: 'blur(12px)',
                WebkitBackdropFilter: 'blur(12px)',
                paddingTop: 'var(--safe-area-top, env(safe-area-inset-top, 0px))',
              }}
            >
              {activeTab === 'sales' ||
              activeTab === 'goals' ||
              activeTab === 'loans' ||
              activeTab === 'notes' ||
              (activeTab === 'profile' && profileSection !== 'menu') ? (
                <div className="h-16 sm:h-[68px] px-5 flex items-center justify-between gap-2 relative">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (activeTab === 'profile' && profileSection !== 'menu') {
                          setProfileSection('menu');
                        } else {
                          handleSelectTab('home');
                        }
                      }}
                      className="p-1 -ml-1 text-[#202522] hover:text-[#68716C] active:scale-95 transition-all cursor-pointer flex items-center justify-center rounded-full hover:bg-black/5"
                      aria-label={
                        activeTab === 'profile' && profileSection !== 'menu'
                          ? t('common.back')
                          : t('common.backToHome')
                      }
                    >
                      <ArrowLeft size={24} strokeWidth={2.2} />
                    </button>
                    <h1
                      id="page-header-title"
                      className="text-[26px] sm:text-[28px] font-bold text-[#202522] tracking-[-0.02em] text-left leading-tight truncate"
                    >
                      {getHeaderTitle(activeTab)}
                    </h1>
                  </div>
                </div>
              ) : (
                <div className="h-16 sm:h-[68px] px-5 flex items-center justify-between gap-2 relative">
                  <h1
                    id="page-header-title"
                    className="text-[26px] sm:text-[28px] font-bold text-[#202522] tracking-[-0.02em] text-left truncate"
                  >
                    {getHeaderTitle(activeTab)}
                  </h1>
                </div>
              )}
            </header>
          )}

          {/* Screen Content */}
          <main className="flex-1">
            {activeTab === 'home' && (
              <HomeScreen
                products={products}
                sales={sales}
                userProfile={userProfile}
                homeClickTrigger={homeClickTrigger}
                onNavigate={handleSelectTab}
                onAddProductClick={() => {
                  setStoreSubTab('inventory');
                  setIsAddProductImmediately(true);
                  setActiveTab('store');
                }}
                onNewSaleClick={() => {
                  setActiveSaleSession({
                    isOpen: true,
                    initialItems: [],
                    initialUnrecognizedBarcode: null,
                  });
                }}
              />
            )}

            {(activeTab === 'store' || activeTab === 'inventory') && (
              <StoreScreen
                products={products}
                shelves={shelves}
                sales={sales}
                onAddProduct={handleAddProduct}
                onUpdateProduct={handleUpdateProduct}
                onDeleteProduct={handleDeleteProduct}
                onAddShelf={handleAddShelf}
                onRenameShelf={handleRenameShelf}
                onDeleteShelf={handleDeleteShelf}
                onCompleteSale={handleCompleteSale}
                initialSubTab={storeSubTab}
                initialAddModalOpen={isAddProductImmediately}
                isStartingSaleImmediately={isStartingSaleImmediately}
                currencySymbol={currencySymbol}
              />
            )}

            {activeTab === 'sales' && (
              <SalesScreen
                products={products}
                shelves={shelves}
                sales={sales}
                storeName={userProfile.storeName}
                tinNumber={userProfile.tinNumber}
                currencySymbol={currencySymbol}
                onCompleteSale={handleCompleteSale}
                onVoidSale={handleVoidSale}
                onStartNewSale={handleQuickNewSale}
              />
            )}

            {activeTab === 'goals' && (
              <GoalsScreen
                sales={sales}
                currencySymbol={currencySymbol}
              />
            )}

            {activeTab === 'loans' && (
              <LoansScreen
                currencySymbol={currencySymbol}
              />
            )}

            {activeTab === 'notes' && (
              <NotesScreen />
            )}

            {activeTab === 'statistics' && (
              <StatisticsScreen
                products={products}
                sales={sales}
                currencySymbol={currencySymbol}
                onNavigateToStore={(subTab) => {
                  if (subTab) setStoreSubTab(subTab);
                  setActiveTab('store');
                }}
                onOpenPdfReport={(period) => {
                  setPdfReportPeriod(period);
                  setIsPdfReportOpen(true);
                }}
              />
            )}

            {activeTab === 'profile' && (
              <ProfileScreen
                profile={userProfile}
                activeSection={profileSection}
                onChangeSection={setProfileSection}
                onUpdateProfile={(updated) => {
                  if (!updated.avatarUrl) {
                    deleteProfileImage().catch(() => {});
                  }
                  setUserProfile(updated);
                }}
                onResetAllData={handleResetAllData}
              />
            )}
          </main>

          {/* Persistent Floating Bottom Navigation */}
          <BottomNav
            activeTab={activeTab}
            onSelectTab={handleSelectTab}
            products={products}
            shelves={shelves}
            sales={sales}
            currencySymbol={currencySymbol}
            onAddProduct={handleAddProduct}
            onCompleteSale={handleCompleteSale}
            onQuickNewSale={handleQuickNewSale}
            onQuickAddProduct={handleQuickAddProduct}
            onOpenActiveSale={({ items, originContext }) => {
              setActiveSaleSession({
                isOpen: true,
                initialItems: items || [],
                originContext,
              });
            }}
          />

          <SalesReportModal
            isOpen={isPdfReportOpen}
            onClose={() => setIsPdfReportOpen(false)}
            products={products}
            sales={sales}
            userProfile={userProfile}
            initialPeriod={pdfReportPeriod}
          />
        </div>
      )}
    </div>
  );
}


