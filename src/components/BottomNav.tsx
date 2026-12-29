import React, { useState, useCallback } from 'react';
import {
  Home,
  Package,
  BarChart2,
  User,
  ScanLine,
} from 'lucide-react';
import { DraftSaleTransaction, NavTab, Product, SaleItem, SaleTransaction, Shelf } from '../types';
import type { SaleExecutionResult } from '../services/storageService';
import { BarcodeScannerModal, ScannerOriginContext } from './BarcodeScannerModal';
import { toast } from 'sonner';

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

interface NavItemConfig {
  id: NavTab;
  label: string;
  icon: React.ElementType;
}

const LEFT_NAV_ITEMS: NavItemConfig[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'store', label: 'Inventory', icon: Package },
];

const RIGHT_NAV_ITEMS: NavItemConfig[] = [
  { id: 'statistics', label: 'Stats', icon: BarChart2 },
  { id: 'profile', label: 'Profile', icon: User },
];

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onSelectTab,
  products = [],
  shelves = [],
  onOpenActiveSale,
  currencySymbol = '₱',
}) => {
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
            toast.error(`"${matched.name}" is out of stock (0 available)`);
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
          toast.error(`Barcode "${cleanCode}" not found in inventory`);
        }
      }
    },
    [products, onOpenActiveSale]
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
        title="Scan Barcode"
        currencySymbol={currencySymbol}
      />

      {/* Persistent Bottom Navigation Bar */}
      <nav
        id="bottom-nav-container"
        aria-label="Bottom Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 flex justify-center pointer-events-none"
      >
        <div className="w-full max-w-[430px] relative pointer-events-none">
          {/* Background Bar Silhouette with Curved Center Cutout */}
          <div
            id="bottom-nav-bar-bg"
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 flex flex-col filter-[drop-shadow(0_-4px_18px_rgba(32,37,34,0.06))]"
          >
            <div className="flex items-stretch h-[64px]">
              {/* Left Rounded Slab */}
              <div className="flex-1 bg-white border-l border-t border-[#E1E6E2] rounded-tl-[24px] sm:rounded-tl-[28px] -mr-px" />

              {/* Center Notched Cradle (108x64, exact 6px gap around 58px circle centered at 54, 9.5) */}
              <svg
                width="108"
                height="64"
                viewBox="0 0 108 64"
                fill="none"
                className="block w-[108px] h-[64px] flex-shrink-0 relative z-[1]"
              >
                <path
                  d="M 0 0.5 L 11.01 0.5 A 8 8 0 0 1 19.01 8.69 A 35 35 0 1 0 88.99 8.69 A 8 8 0 0 1 96.99 0.5 L 108 0.5 L 108 64 L 0 64 Z"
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
            className="relative z-40 px-2 h-[64px] flex items-center justify-between"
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
                    aria-label={item.label}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <Icon
                      size={22}
                      strokeWidth={isActive ? 2.3 : 1.8}
                      className={`transition-colors duration-150 ${
                        isActive
                          ? 'text-[#2F7D32]'
                          : 'text-[#929A95] hover:text-[#202522]'
                      }`}
                    />
                    <span
                      className={`text-[11px] mt-1 leading-none tracking-tight transition-colors duration-150 ${
                        isActive
                          ? 'text-[#2F7D32] font-semibold'
                          : 'text-[#929A95] font-medium'
                      }`}
                    >
                      {item.label}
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
                  aria-label="Scan Barcode"
                  title="Scan Barcode"
                  className="w-[58px] h-[58px] rounded-full bg-[#2F7D32] text-white flex items-center justify-center shadow-[0_6px_18px_rgba(47,125,50,0.36)] hover:bg-[#256B29] active:bg-[#1E5A22] hover:shadow-[0_8px_22px_rgba(47,125,50,0.44)] active:scale-95 transition-all duration-150 cursor-pointer focus-visible:outline-none"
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
                    aria-label={item.label}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <Icon
                      size={22}
                      strokeWidth={isActive ? 2.3 : 1.8}
                      className={`transition-colors duration-150 ${
                        isActive
                          ? 'text-[#2F7D32]'
                          : 'text-[#929A95] hover:text-[#202522]'
                      }`}
                    />
                    <span
                      className={`text-[11px] mt-1 leading-none tracking-tight transition-colors duration-150 ${
                        isActive
                          ? 'text-[#2F7D32] font-semibold'
                          : 'text-[#929A95] font-medium'
                      }`}
                    >
                      {item.label}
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
