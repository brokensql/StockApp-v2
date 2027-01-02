import React, { useState, useCallback } from 'react';
import { ScanLine } from 'lucide-react';
import { DraftSaleTransaction, NavTab, Product, SaleItem, SaleTransaction, Shelf } from '../types';
import type { SaleExecutionResult } from '../services/storageService';
import { BarcodeScannerModal, ScannerOriginContext } from './BarcodeScannerModal';
import { toast } from 'sonner';
import { useLanguage } from '../i18n/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import { useKeyboardOpen } from '../hooks/useKeyboardOpen';
import { useKeyboardOpen } from '../hooks/useKeyboardOpen';

interface BottomNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  products?: Product[];
  shelves?: Shelf[];
  sales?: SaleTransaction[];
  onAddProduct?: (product: Product) => boolean | Promise<boolean> | void;
  onCompleteSale?: (transaction: DraftSaleTransaction) => Promise<SaleExecutionResult>;
  onQuickNewSale?: () => void;
  onQuickAddProduct?: () => void;
  onOpenActiveSale?: (params: {
    items?: SaleItem[];
    originContext?: ScannerOriginContext;
  }) => void;
  currencySymbol?: string;
}

interface NavIconProps {
  filled?: boolean;
  className?: string;
}

const HOME_OUTER_PATH =
  'M10.72 2.86a2 2 0 0 1 2.56 0l7.5 6.25A2 2 0 0 1 21.5 10.65V19a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 19v-8.35a2 2 0 0 1 .72-1.54l7.5-6.25Z';
const HOME_DOOR_PATH =
  'M9.5 15.25a1.5 1.5 0 0 1 1.5-1.5h2a1.5 1.5 0 0 1 1.5 1.5V21.5h-5v-6.25Z';

const HomeNavIcon: React.FC<NavIconProps> = ({ filled = false, className }) => (
  <svg
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    {filled ? (
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d={`${HOME_OUTER_PATH} ${HOME_DOOR_PATH}`}
        fill="currentColor"
      />
    ) : (
      <>
        <path
          d={HOME_OUTER_PATH}
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={HOME_DOOR_PATH}
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    )}
  </svg>
);

const InventoryNavIcon: React.FC<NavIconProps> = ({ filled = false, className }) => (
  <svg
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    {filled ? (
      <>
        <path d="M12 2.5 19.6 6.85 12 11.1 4.4 6.85Z" fill="currentColor" fillOpacity="0.72" />
        <path d="M3.8 7.95 11.25 12.2v8.9L3.8 16.8Z" fill="currentColor" />
        <path d="M20.2 7.95 12.75 12.2v8.9l7.45-4.3Z" fill="currentColor" fillOpacity="0.86" />
      </>
    ) : (
      <>
        <path
          d="M12 2.5 20.2 7.2v9.6L12 21.5 3.8 16.8V7.2Z"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <path
          d="M3.8 7.2 12 11.9l8.2-4.7M12 11.9v9.6"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    )}
  </svg>
);

const StatsNavIcon: React.FC<NavIconProps> = ({ filled = false, className }) => (
  <svg
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill={filled ? 'currentColor' : 'none'}
    stroke={filled ? 'none' : 'currentColor'}
    strokeWidth="1.75"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="3.5" y="10.5" width="4.5" height="10" rx="1.6" />
    <rect x="9.75" y="3.5" width="4.5" height="17" rx="1.6" />
    <rect x="16" y="13" width="4.5" height="7.5" rx="1.6" />
  </svg>
);

const ProfileNavIcon: React.FC<NavIconProps> = ({ filled = false, className }) => (
  <svg
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill={filled ? 'currentColor' : 'none'}
    stroke={filled ? 'none' : 'currentColor'}
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <circle cx="12" cy="8" r="4.15" />
    <path d="M4.25 19.6C4.25 15.85 7.72 13.75 12 13.75s7.75 2.1 7.75 5.85c0 .77-.63 1.4-1.4 1.4H5.65c-.77 0-1.4-.63-1.4-1.4Z" />
  </svg>
);

interface NavItemConfig {
  id: NavTab;
  labelKey: TranslationKey;
  icon: React.FC<NavIconProps>;
}

const LEFT_NAV_ITEMS: NavItemConfig[] = [
  { id: 'home', labelKey: 'nav.home', icon: HomeNavIcon },
  { id: 'store', labelKey: 'nav.inventory', icon: InventoryNavIcon },
];

const RIGHT_NAV_ITEMS: NavItemConfig[] = [
  { id: 'statistics', labelKey: 'nav.stats', icon: StatsNavIcon },
  { id: 'profile', labelKey: 'nav.profile', icon: ProfileNavIcon },
];

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onSelectTab,
  products = [],
  shelves = [],
  onOpenActiveSale,
  currencySymbol = '₱',
}) => {
  const { t } = useLanguage();
  const isKeyboardOpen = useKeyboardOpen();
  // Barcode Scanner states
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  // Directly open camera scanner on center button click
  const handleCenterButtonClick = useCallback(() => {
    setIsScannerOpen(true);
  }, []);

  const handleCloseScanner = useCallback(() => {
    setIsScannerOpen(false);
  }, []);

  const handleScanSuccess = useCallback(
    (barcode: string) => {
      setIsScannerOpen(false);
      const cleanCode = barcode.trim();

      // Find product matching barcode by SKU, ID, or Name
      const matched = products.find(
        (p) =>
          (p.sku && p.sku.trim().toLowerCase() === cleanCode.toLowerCase()) ||
          p.id.toLowerCase() === cleanCode.toLowerCase() ||
          p.name.trim().toLowerCase() === cleanCode.toLowerCase()
      );

      if (onOpenActiveSale) {
        if (matched) {
          if (Number(matched.stock) <= 0) {
            toast.error(t('nav.scanErrorOutOfStock', { name: matched.name }));
            return;
          }

          onOpenActiveSale({
            items: [
              {
                productId: matched.id,
                name: matched.name,
                unitPrice: matched.price,
                originalPrice:
                  typeof matched.originalPrice === 'number' &&
                  !isNaN(matched.originalPrice) &&
                  matched.originalPrice >= 0
                    ? matched.originalPrice
                    : undefined,
                quantity: 1,
                category: matched.category,
              },
            ],
            originContext: {
              inputMethod: 'barcode',
              productViewMode: 'all',
              activeShelfName: null,
            },
          });
        } else {
          toast.error(t('nav.scanErrorNotFound', { code: cleanCode }));
        }
      }
    },
    [products, onOpenActiveSale, t]
  );

  const handleProceedToSale = useCallback(
    (
      items: SaleItem[],
      _unrecognizedBarcode?: string | null,
      originContext?: ScannerOriginContext
    ) => {
      setIsScannerOpen(false);
      const validItems = items.filter((item) => {
        const prod = products.find((p) => p.id === item.productId);
        return prod && Number(prod.stock) > 0;
      });
      if (onOpenActiveSale && validItems.length > 0) {
        onOpenActiveSale({ items: validItems, originContext });
      }
    },
    [onOpenActiveSale, products]
  );

  return (
    <>
      {/* Direct Camera Barcode Scanner - transitions into 1 Whole Page ActiveSaleScreen on scan/checkout */}
      <BarcodeScannerModal
        isOpen={isScannerOpen}
        onClose={handleCloseScanner}
        onScanSuccess={handleScanSuccess}
        onProceedToActiveSale={handleProceedToSale}
        products={products}
        shelves={shelves}
        title={t('nav.scanBarcode')}
        currencySymbol={currencySymbol}
      />

      {/* Persistent Bottom Navigation Bar */}
      <nav
        id="bottom-nav-container"
        aria-label="Bottom Navigation"
        className={`fixed bottom-0 left-0 right-0 z-40 flex justify-center pointer-events-none ${
          isKeyboardOpen ? 'hidden' : ''
        }`}
      >
        <div className="w-full max-w-[430px] relative pointer-events-none">
          {/* Background Bar Silhouette with Curved Center Cutout */}
          <div
            id="bottom-nav-bar-bg"
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 flex flex-col filter-[drop-shadow(0_-4px_18px_rgba(32,37,34,0.06))]"
          >
            <div className="flex items-stretch h-[74px]">
              {/* Left Rounded Slab */}
              <div className="flex-1 bg-white border-l border-t border-[#E1E6E2] rounded-tl-[24px] sm:rounded-tl-[28px] -mr-px" />

              {/* Center Notched Cradle (108x74, exact 6px gap around 58px circle centered at 54, 9.5) */}
              <svg
                width="108"
                height="74"
                viewBox="0 0 108 74"
                fill="none"
                className="block w-[108px] h-[74px] flex-shrink-0 relative z-[1]"
              >
                <path
                  d="M 0 0.5 L 11.01 0.5 A 8 8 0 0 1 19.01 8.69 A 35 35 0 1 0 88.99 8.69 A 8 8 0 0 1 96.99 0.5 L 108 0.5 L 108 74 L 0 74 Z"
                  fill="#FFFFFF"
                />
                <path
                  d="M 0 0.5 L 11.01 0.5 A 8 8 0 0 1 19.01 8.69 A 35 35 0 1 0 88.99 8.69 A 8 8 0 0 1 96.99 0.5 L 108 0.5"
                  stroke="#E1E6E2"
                  strokeWidth="1"
                  fill="none"
                />
              </svg>

              {/* Right Rounded Slab */}
              <div className="flex-1 bg-white border-r border-t border-[#E1E6E2] rounded-tr-[24px] sm:rounded-tr-[28px] -ml-px" />
            </div>

            {/* Safe-Area Bottom Extension (seamless pure white on home-indicator devices) */}
            <div
              className="w-full bg-white border-x border-[#E1E6E2]"
              style={{ height: 'var(--safe-area-bottom, env(safe-area-inset-bottom, 0px))' }}
            />
          </div>

          {/* Interactive Foreground Row */}
          <div
            id="bottom-nav-bar"
            className="relative z-40 px-2 h-[74px] flex items-center justify-between"
            style={{
              marginBottom: 'var(--safe-area-bottom, env(safe-area-inset-bottom, 0px))',
            }}
          >
            {/* Left Navigation Items */}
            <div className="flex-1 flex items-center justify-around pointer-events-auto">
              {LEFT_NAV_ITEMS.map((item) => {
                const isActive =
                  item.id === 'store'
                    ? activeTab === 'store' || activeTab === 'inventory'
                    : activeTab === item.id;
                const Icon = item.icon;

                return (
                  <button
                    key={item.id}
                    id={`nav-tab-${item.id}`}
                    type="button"
                    onClick={() => onSelectTab(item.id)}
                    className="flex-1 flex flex-col items-center justify-center py-1 cursor-pointer select-none focus-visible:outline-none active:scale-95 transition-transform duration-100 bg-transparent"
                    aria-label={t(item.labelKey)}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <Icon
                      filled={isActive}
                      className={`transition-colors duration-150 ${
                        isActive
                          ? 'text-[#00A652]'
                          : 'text-[#929A95] hover:text-[#202522]'
                      }`}
                    />
                    <span
                      className={`text-[11px] mt-1 leading-none tracking-tight transition-colors duration-150 ${
                        isActive
                          ? 'text-[#00A652] font-semibold'
                          : 'text-[#929A95] font-medium'
                      }`}
                    >
                      {t(item.labelKey)}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Center Spacer matching the 108px SVG notch width */}
            <div className="w-[100px] sm:w-[104px] flex-shrink-0 h-full relative">
              <div className="absolute left-1/2 -translate-x-1/2 -top-[19.5px] pointer-events-auto z-50">
                <button
                  id="nav-center-action-btn"
                  type="button"
                  onClick={handleCenterButtonClick}
                  aria-label={t('nav.scanBarcode')}
                  title={t('nav.scanBarcode')}
                  className="w-[58px] h-[58px] rounded-full bg-[#00A652] text-white flex items-center justify-center shadow-[0_6px_18px_rgba(0,166,82,0.36)] hover:bg-[#008E46] active:bg-[#00773B] hover:shadow-[0_8px_22px_rgba(0,166,82,0.44)] active:scale-95 transition-all duration-150 cursor-pointer focus-visible:outline-none"
                >
                  <ScanLine size={26} strokeWidth={2.3} />
                </button>
              </div>
            </div>

            {/* Right Navigation Items */}
            <div className="flex-1 flex items-center justify-around pointer-events-auto">
              {RIGHT_NAV_ITEMS.map((item) => {
                const isActive = activeTab === item.id;
                const Icon = item.icon;

                return (
                  <button
                    key={item.id}
                    id={`nav-tab-${item.id}`}
                    type="button"
                    onClick={() => onSelectTab(item.id)}
                    className="flex-1 flex flex-col items-center justify-center py-1 cursor-pointer select-none focus-visible:outline-none active:scale-95 transition-transform duration-100 bg-transparent"
                    aria-label={t(item.labelKey)}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <Icon
                      filled={isActive}
                      className={`transition-colors duration-150 ${
                        isActive
                          ? 'text-[#00A652]'
                          : 'text-[#929A95] hover:text-[#202522]'
                      }`}
                    />
                    <span
                      className={`text-[11px] mt-1 leading-none tracking-tight transition-colors duration-150 ${
                        isActive
                          ? 'text-[#00A652] font-semibold'
                          : 'text-[#929A95] font-medium'
                      }`}
                    >
                      {t(item.labelKey)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </nav>
    </>
  );
};
