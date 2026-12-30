import React, { useState, useMemo, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Plus,
  Minus,
  ArrowLeft,
  Check,
  AlertCircle,
  Camera,
  Package,
  Download,
  Loader2,
  Banknote,
  Smartphone,
  CreditCard,
  ShoppingCart,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { DraftSaleTransaction, Product, SaleItem, SaleTransaction, PaymentMethod, Shelf } from '../types';
import type { SaleExecutionResult } from '../services/storageService';
import { formatPHTTimestamp } from '../utils/philippineDate';
import { roundMoney, parseStrictCashAmount } from '../utils/currency';
import {
  validateCartStock,
  sanitizeCartStock,
  getProductAvailableStock,
} from '../utils/stockValidation';
import { downloadReceiptTicket } from '../utils/downloadReceipt';
import { generateEntityId } from '../utils/idGenerator';
import { getStoredTIN } from '../utils/storeProfile';
import { BarcodeScannerModal, ScannerOriginContext } from './BarcodeScannerModal';
import { ReceiptTicketCard } from './ReceiptTicketCard';
import { useProductImages } from '../hooks/useProductImages';


const CheckoutCardImage: React.FC<{ src?: string | null; alt: string }> = ({ src, alt }) => {
  const [error, setError] = useState(false);

  if (!src || error) {
    return (
      <div className="absolute inset-0 w-full h-full bg-[#EEF2F5] flex items-center justify-center text-[#8E948F]">
        <Package size={22} strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setError(true)}
      className="absolute inset-0 w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
    />
  );
};

interface ActiveSaleScreenProps {
  products: Product[];
  shelves?: Shelf[];
  onCompleteSale: (transaction: DraftSaleTransaction) => Promise<SaleExecutionResult>;
  onCancelSale: () => void;
  initialItems?: SaleItem[];
  initialScannerContext?: ScannerOriginContext;
  storeName?: string;
  tinNumber?: string;
  currencySymbol?: string;
}

const DEFAULT_SCANNER_CONTEXT: ScannerOriginContext = {
  inputMethod: 'key',
  productViewMode: 'shelves',
  activeShelfName: null,
};

export const ActiveSaleScreen: React.FC<ActiveSaleScreenProps> = ({
  products,
  shelves = [],
  onCompleteSale,
  onCancelSale,
  initialItems = [],
  initialScannerContext,
  storeName,
  tinNumber,
  currencySymbol = '₱',
}) => {
  const [cart, setCart] = useState<SaleItem[]>(() =>
    sanitizeCartStock(initialItems || [], products)
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cashTendered, setCashTendered] = useState<string>('');
  const [completedTx, setCompletedTx] = useState<SaleTransaction | null>(null);
  const [stockWarning, setStockWarning] = useState<string | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerReturnContext, setScannerReturnContext] = useState<ScannerOriginContext>(
    () => initialScannerContext || DEFAULT_SCANNER_CONTEXT
  );
  const [scannerSeedCart, setScannerSeedCart] = useState<SaleItem[]>([]);
  const [scannerSeedContext, setScannerSeedContext] = useState<ScannerOriginContext>(
    () => initialScannerContext || DEFAULT_SCANNER_CONTEXT
  );
  const [scannerOpenedFromBack, setScannerOpenedFromBack] = useState(false);
  const proceededFromScannerRef = useRef(false);
  const [itemToDelete, setItemToDelete] = useState<{ id: string; name: string } | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const receiptContainerRef = useRef<HTMLDivElement>(null);
  const { images } = useProductImages();

  const handleDownloadReceipt = async () => {
    if (!completedTx || isDownloading) return;
    setIsDownloading(true);
    try {
      const cardEl =
        (receiptContainerRef.current?.querySelector('#receipt-ticket-card') as HTMLElement) ||
        receiptContainerRef.current;
      const effectiveTin = (tinNumber?.trim() || completedTx.tinNumber?.trim() || getStoredTIN())?.trim();
      const result = await downloadReceiptTicket(
        cardEl,
        completedTx,
        parsedTendered !== null ? String(parsedTendered) : '',
        changeAmount,
        storeName || completedTx.storeName,
        effectiveTin,
        currencySymbol
      );
      if (result.success) {
        toast.success(result.message || 'Receipt saved to StockApp album in gallery!');
      } else {
        toast.error(result.error || 'Failed to download receipt');
      }
    } catch (err) {
      console.error('Download receipt error:', err);
      toast.error('Could not download receipt');
    } finally {
      setIsDownloading(false);
    }
  };

  // Sync initialItems when prop changes from parent (e.g. from fresh barcode scan)
  useEffect(() => {
    if (initialItems) {
      const sanitized = sanitizeCartStock(initialItems, products);
      setCart(sanitized);
      if (initialItems.length > 0 && sanitized.length < initialItems.length) {
        setStockWarning('Some items were excluded because they are out of stock.');
        setTimeout(() => setStockWarning(null), 3500);
      }
    }
  }, [initialItems, products]);

  // Keep return context synced if parent supplies a new origin context
  useEffect(() => {
    if (initialScannerContext) {
      setScannerReturnContext(initialScannerContext);
    }
  }, [initialScannerContext]);

  const handleBackToProducts = () => {
    proceededFromScannerRef.current = false;
    setScannerOpenedFromBack(true);
    setScannerSeedCart(cart);
    setScannerSeedContext(scannerReturnContext);
    setIsScannerOpen(true);
  };

  const handleOpenScannerToAdd = () => {
    proceededFromScannerRef.current = false;
    setScannerOpenedFromBack(false);
    setScannerSeedCart(cart);
    setScannerSeedContext({
      inputMethod: 'barcode',
      productViewMode: scannerReturnContext.productViewMode,
      activeShelfName: scannerReturnContext.activeShelfName,
    });
    setIsScannerOpen(true);
  };

  // Quick lookup of available stock considering items currently in cart
  const getProductRemainingStock = (productId: string) => {
    const available = getProductAvailableStock(productId, products);
    if (available <= 0) return 0;
    const inCart = cart.find((item) => item.productId === productId)?.quantity || 0;
    return Math.max(0, available - inCart);
  };

  // Add product to cart
  const handleAddToCart = (product: Product) => {
    const prod = products.find((p) => p.id === product.id) || product;
    if (prod.stock <= 0) {
      setStockWarning(`"${prod.name}" is out of stock (0 available).`);
      setTimeout(() => setStockWarning(null), 3000);
      return;
    }

    const remainingStock = getProductRemainingStock(prod.id);
    if (remainingStock <= 0) {
      setStockWarning(`Only ${prod.stock} units available for "${prod.name}".`);
      setTimeout(() => setStockWarning(null), 3000);
      return;
    }

    setStockWarning(null);
    setCart((prev) => {
      const existing = prev.find((item) => item.productId === prod.id);
      if (existing) {
        if (existing.quantity >= prod.stock) {
          return prev;
        }
        return prev.map((item) =>
          item.productId === prod.id
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      }
      return [
        ...prev,
        {
          productId: prod.id,
          name: prod.name,
          unitPrice: prod.price,
          originalPrice:
            typeof prod.originalPrice === 'number' && !isNaN(prod.originalPrice) && prod.originalPrice >= 0
              ? prod.originalPrice
              : undefined,
          quantity: 1,
          category: prod.category,
        },
      ];
    });
  };

  // Adjust quantity - if minus is clicked and drops to zero, show confirmation popup
  const handleUpdateQuantity = (productId: string, delta: number) => {
    const prod = products.find((p) => p.id === productId);
    const existing = cart.find((item) => item.productId === productId);
    if (!existing) return;

    if (delta > 0) {
      if (!prod || prod.stock <= 0) {
        setStockWarning(`"${existing.name}" is out of stock.`);
        setTimeout(() => setStockWarning(null), 3000);
        return;
      }
      if (existing.quantity >= prod.stock) {
        setStockWarning(`Only ${prod.stock} units available for ${prod.name}.`);
        setTimeout(() => setStockWarning(null), 3000);
        return;
      }
      setStockWarning(null);
      setCart((prev) =>
        prev.map((item) =>
          item.productId === productId
            ? { ...item, quantity: item.quantity + 1 }
            : item
        )
      );
    } else {
      setStockWarning(null);
      if (existing.quantity <= 1) {
        // Show confirmation popup when drops to zero
        setItemToDelete({ id: productId, name: prod?.name || existing.name });
      } else {
        setCart((prev) =>
          prev.map((item) =>
            item.productId === productId
              ? { ...item, quantity: item.quantity - 1 }
              : item
          )
        );
      }
    }
  };

  const handleRemoveItem = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  };

  // Check for any cart items that are invalid (out of stock or exceeding stock)
  const cartStockValidation = useMemo(() => {
    return validateCartStock(cart, products);
  }, [cart, products]);

  const hasInvalidStock = !cartStockValidation.isValid;

  // Calculations
  const subtotal = useMemo(() => {
    return roundMoney(cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0));
  }, [cart]);

  const total = subtotal;

  const totalItemsCount = useMemo(() => {
    return cart.reduce((sum, item) => sum + item.quantity, 0);
  }, [cart]);

  // Cash calculation & strict validation
  const isCashEmpty = cashTendered.trim() === '';
  const parsedTendered = isCashEmpty ? null : parseStrictCashAmount(cashTendered);
  const isInvalidCash = paymentMethod === 'cash' && !isCashEmpty && parsedTendered === null;
  const changeAmount =
    parsedTendered !== null ? roundMoney(Math.max(0, parsedTendered - total)) : 0;
  const isShortCash =
    paymentMethod === 'cash' && parsedTendered !== null && parsedTendered < total;

  // Format currency using selected store currency symbol
  const formatCurrency = (val?: number | null) => {
    const num = typeof val === 'number' && !isNaN(val) ? val : 0;
    return `${currencySymbol}${num.toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  // Handle finalize sale
  const handleFinalizeSale = async () => {
    if (cart.length === 0) return;

    const freshValidation = validateCartStock(cart, products);
    if (!freshValidation.isValid) {
      const names = freshValidation.invalidItems.map((i) => `"${i.name}"`).join(', ');
      setStockWarning(
        `Cannot complete sale: ${names} ${
          freshValidation.invalidItems.length === 1 ? 'is' : 'are'
        } out of stock or exceed inventory.`
      );
      setTimeout(() => setStockWarning(null), 4000);
      return;
    }

    if (isInvalidCash) {
      setStockWarning('Please enter a valid cash amount (non-negative, up to 2 decimal places).');
      setTimeout(() => setStockWarning(null), 3000);
      return;
    }

    if (isShortCash) {
      setStockWarning('Cash received is less than total amount due.');
      setTimeout(() => setStockWarning(null), 3000);
      return;
    }

    // Generate draft transaction in Philippine Time (Asia/Manila, UTC+8);
    // receipt number & live stock deduction happen atomically inside the IndexedDB transaction
    const now = new Date();
    const nowEpoch = now.getTime();
    const timeStr = formatPHTTimestamp(now);
    const effectiveTin = (tinNumber?.trim() || getStoredTIN())?.trim();

    const draftTransaction: DraftSaleTransaction = {
      id: generateEntityId('tx'),
      timestamp: timeStr,
      createdAt: nowEpoch,
      items: cart,
      subtotal: roundMoney(subtotal),
      total: roundMoney(total),
      paymentMethod,
      itemCount: totalItemsCount,
      primaryItemName: cart[0].name,
      storeName: storeName || 'My Store',
      tinNumber: effectiveTin || undefined,
      cashTendered:
        paymentMethod === 'cash' && parsedTendered !== null ? roundMoney(parsedTendered) : undefined,
      changeAmount:
        paymentMethod === 'cash' && parsedTendered !== null && changeAmount > 0
          ? roundMoney(changeAmount)
          : undefined,
    };

    const result = await onCompleteSale(draftTransaction);
    if (result.success && result.transaction) {
      setCompletedTx(result.transaction);
    }
  };

  const handleScanSuccess = (barcode: string) => {
    proceededFromScannerRef.current = true;
    setIsScannerOpen(false);
    const cleanCode = barcode.trim();
    const matched = products.find(
      (p) =>
        (p.sku && p.sku.trim().toLowerCase() === cleanCode.toLowerCase()) ||
        p.id.toLowerCase() === cleanCode.toLowerCase() ||
        p.name.trim().toLowerCase() === cleanCode.toLowerCase()
    );

    if (matched) {
      if (matched.stock <= 0) {
        setStockWarning(`"${matched.name}" is out of stock (0 available).`);
        setTimeout(() => setStockWarning(null), 3000);
        return;
      }
      handleAddToCart(matched);
    } else {
      setStockWarning(`No product found matching "${cleanCode}".`);
      setTimeout(() => setStockWarning(null), 3000);
    }
  };

  // Cash quick presets
  const cashPresets = useMemo(() => {
    const base = [50, 100, 200, 500, 1000];
    const roundedTotal = Math.ceil(total);
    const presets = base.filter((b) => b >= roundedTotal);
    return presets.length > 0 ? presets.slice(0, 4) : [roundedTotal];
  }, [total]);

  // FULL PAGE DIGITAL RECEIPT VIEW UPON COMPLETION
  if (completedTx) {
    return (
      <motion.div
        id="sale-success-full-page"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-[430px] mx-auto min-h-[100dvh] bg-[#F7F9FB] flex flex-col"
      >
        {/* Sticky Top Header with Back Button */}
        <header
          className="sticky top-0 z-30 w-full bg-[#F7F9FB]/95 backdrop-blur-md border-b border-transparent select-none px-4 py-3 flex-shrink-0"
          style={{
            paddingTop: 'calc(var(--safe-area-top, env(safe-area-inset-top, 0px)) + 10px)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
          }}
        >
          <button
            id="btn-receipt-back-to-home"
            type="button"
            onClick={onCancelSale}
            className="p-1 -ml-1 text-[#202522] hover:text-[#68716C] active:scale-95 transition-all cursor-pointer flex items-center gap-1.5"
            aria-label="Back"
          >
            <ArrowLeft size={22} strokeWidth={2.2} />
            <span className="text-[15px] font-semibold text-[#202522]">Back</span>
          </button>
        </header>

        <div
          className="px-4 pt-2 pb-8 flex-1 flex flex-col justify-between"
          style={{
            paddingBottom: 'calc(2rem + env(safe-area-inset-bottom, 0px))',
          }}
        >
          {/* Printable / Downloadable Receipt Ticket with Full Product Breakdown */}
          <div ref={receiptContainerRef} className="w-full flex-1 flex flex-col justify-start pb-2">
            <ReceiptTicketCard
              transaction={completedTx}
              cashTendered={parsedTendered !== null ? parsedTendered : undefined}
              changeAmount={changeAmount}
              storeName={storeName || completedTx.storeName}
              tinNumber={tinNumber || completedTx.tinNumber}
              currencySymbol={currencySymbol}
              showAllProducts={true}
            />
          </div>

          {/* Bottom Download Receipt Action - Guaranteed no overlap with ticket */}
          <div
            className="pt-6 pb-2 w-full flex-shrink-0 mt-4"
            style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom, 0px))' }}
          >
            <button
              id="btn-download-receipt"
              type="button"
              onClick={handleDownloadReceipt}
              disabled={isDownloading}
              className="w-full h-13 bg-[#2F7D32] hover:bg-[#256B29] active:bg-[#1E5A22] text-white text-[15.5px] font-semibold rounded-full flex items-center justify-center gap-2.5 cursor-pointer shadow-[0_4px_16px_rgba(47,125,50,0.28)] active:scale-[0.98] transition-all disabled:opacity-75 select-none"
              aria-label="Download receipt"
            >
              {isDownloading ? (
                <>
                  <Loader2 size={19} className="animate-spin" />
                  <span>Downloading receipt...</span>
                </>
              ) : (
                <>
                  <Download size={19} strokeWidth={2.2} />
                  <span>Download receipt</span>
                </>
              )}
            </button>
          </div>
        </div>
      </motion.div>
    );
  }

  // 1 WHOLE PAGE SALE CHECKOUT SCREEN
  return (
    <motion.div
      id="active-sale-full-page"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      className="w-full max-w-[430px] mx-auto min-h-[100dvh] bg-[#F7F9FB] flex flex-col"
    >
      {/* Sticky Top Header so it doesn't get covered when scrolling */}
      <header
        className="sticky top-0 z-30 w-full bg-[#F7F9FB]/95 backdrop-blur-md border-b border-transparent select-none px-5 py-3 flex-shrink-0"
        style={{
          paddingTop: 'calc(var(--safe-area-top, env(safe-area-inset-top, 0px)) + 10px)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
        }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              id="btn-back-to-home"
              type="button"
              onClick={handleBackToProducts}
              className="p-1 -ml-1 text-[#202522] hover:text-[#68716C] flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Back to products"
            >
              <ArrowLeft size={22} />
            </button>
            <div>
              <h1
                id="active-sale-page-title"
                className="text-[24px] sm:text-[26px] font-bold text-[#202522] tracking-tight leading-tight"
              >
                Sale Checkout
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Quick Scan More Barcode Shortcut */}
            <button
              id="btn-scan-more-header"
              type="button"
              onClick={handleOpenScannerToAdd}
              className="h-9 px-3 rounded-full bg-[#2F7D32] hover:bg-[#256B29] active:bg-[#1E5A22] text-white text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
              title="Add products"
            >
              <Camera size={15} />
              <span>Add</span>
            </button>
          </div>
        </div>
      </header>

      <div
        className="px-5 pt-3 flex-1 flex flex-col justify-between"
        style={{
          paddingBottom: 'calc(7rem + env(safe-area-inset-bottom, 0px))',
        }}
      >
        {/* Stock Warning Banner */}
        {stockWarning && (
          <div
            id="stock-warning-banner"
            className="mb-3.5 p-3 bg-[#D94841]/10 border border-[#D94841]/25 rounded-2xl text-[13px] text-[#202522] flex items-center gap-2.5"
          >
            <AlertCircle size={16} className="text-[#D94841] flex-shrink-0" />
            <span className="flex-1">{stockWarning}</span>
          </div>
        )}

        {/* Scanned Items in Current Sale */}
        <section aria-label="Current sale items" className="mb-6">
          {cart.length === 0 ? (
            <div
              id="empty-cart-state"
              className="py-10 text-center flex flex-col items-center"
            >
              <div className="w-36 h-24 sm:w-44 sm:h-28 rounded-full bg-white border border-[#E1E6E2] shadow-[0_6px_24px_rgba(32,37,34,0.06)] flex items-center justify-center mb-3.5 select-none pointer-events-none p-2">
                <ShoppingCart size={36} className="text-[#2F7D32]" strokeWidth={2} />
              </div>
              <p className="text-[15px] font-semibold text-[#202522]">
                No products in sale yet
              </p>
              <p className="text-[13.5px] text-[#68716C] mt-1 max-w-[240px] mx-auto">
                Scan customer items using the camera scanner.
              </p>
            </div>
          ) : (
            <div id="scanned-items-list" className="space-y-3">
              {cart.map((item) => {
                const prod = products.find((p) => p.id === item.productId);
                const isOutOfStock = !prod || prod.stock <= 0;
                const isExceedingStock = prod ? item.quantity > prod.stock : false;
                const subtitle =
                  prod?.unit?.trim() ||
                  item.category ||
                  prod?.category ||
                  `${formatCurrency(item.unitPrice)} each`;

                return (
                  <div
                    key={item.productId}
                    id={`cart-item-${item.productId}`}
                    className={`group rounded-[20px] p-3 sm:p-3.5 transition-all flex items-stretch gap-3.5 ${
                      isOutOfStock
                        ? 'bg-red-50/40 ring-1 ring-red-200'
                        : 'bg-white shadow-[0_2px_12px_rgba(32,37,34,0.03)]'
                    }`}
                  >
                    {/* Left: Inset Rounded Product Thumbnail */}
                    <div className="w-[84px] h-[84px] sm:w-[92px] sm:h-[92px] rounded-[14px] bg-[#EEF2F5] relative overflow-hidden flex-shrink-0 flex items-center justify-center">
                      <CheckoutCardImage
                        src={prod?.imageUrl || images[item.productId]}
                        alt={item.name}
                      />
                    </div>

                    {/* Right: Name, Subtitle, Top-Right X, Price & Pill Stepper */}
                    <div className="flex flex-col justify-between flex-1 min-w-0 py-0.5">
                      {/* Top: Product Name, Subtitle & Top-Right X */}
                      <div className="min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h3
                            className="text-[15.5px] sm:text-[16px] font-bold text-[#202522] leading-snug truncate"
                            title={item.name}
                          >
                            {item.name}
                          </h3>
                          <div className="flex items-center gap-1 shrink-0 -mt-1 -mr-1">
                            {isOutOfStock ? (
                              <span className="text-[10px] font-semibold text-[#D94841] bg-[#FDF0EE] border border-[#FADCDA] px-1.5 py-0.5 rounded-md shrink-0">
                                Out
                              </span>
                            ) : isExceedingStock ? (
                              <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200/80 px-1.5 py-0.5 rounded-md shrink-0">
                                Max {prod?.stock}
                              </span>
                            ) : null}
                            <button
                              type="button"
                              id={`btn-remove-cart-item-${item.productId}`}
                              onClick={() =>
                                setItemToDelete({
                                  id: item.productId,
                                  name: prod?.name || item.name,
                                })
                              }
                              className="w-7 h-7 rounded-full hover:bg-red-50 active:scale-95 text-[#9AA49E] hover:text-[#D94841] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                              aria-label={`Remove ${item.name} from sale`}
                            >
                              <X size={16} strokeWidth={2} />
                            </button>
                          </div>
                        </div>
                        <p className="text-[12.5px] font-medium text-[#8E9791] truncate mt-0.5">
                          {subtitle}
                        </p>
                      </div>

                      {/* Bottom: Total Line Price & Pill Quantity Stepper */}
                      <div className="flex items-center justify-between gap-x-2 pt-1 mt-auto">
                        <div className="flex items-baseline gap-1.5 min-w-0 shrink-0">
                          <span className="text-[16px] sm:text-[17px] font-bold text-[#202522] tabular-nums">
                            {formatCurrency(item.quantity * item.unitPrice)}
                          </span>
                          {item.quantity > 1 && (
                            <span className="text-[11px] text-[#8E9791] tabular-nums hidden sm:inline">
                              ({formatCurrency(item.unitPrice)} ea)
                            </span>
                          )}
                        </div>

                        <div className="inline-flex items-center bg-[#F3F5F7] rounded-full p-1 gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleUpdateQuantity(item.productId, -1)}
                            className="w-7 h-7 rounded-full bg-white shadow-2xs flex items-center justify-center text-[#202522] hover:bg-gray-50 active:scale-95 transition-all cursor-pointer"
                            aria-label="Decrease quantity"
                          >
                            <Minus size={13} strokeWidth={2.2} />
                          </button>

                          <span className="min-w-[20px] text-center text-[13.5px] font-bold text-[#202522] tabular-nums">
                            {item.quantity}
                          </span>

                          <button
                            type="button"
                            onClick={() => handleUpdateQuantity(item.productId, 1)}
                            disabled={!prod || prod.stock <= 0 || item.quantity >= prod.stock}
                            className="w-7 h-7 rounded-full bg-[#202522] hover:bg-[#323835] text-white flex items-center justify-center active:scale-95 transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                            aria-label="Increase quantity"
                          >
                            <Plus size={13} strokeWidth={2.2} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Subtotal, Total Due, Cash Received & Final CTA */}
        {cart.length > 0 && (
          <div className="space-y-5 mb-6">
            {/* Subtotal & Total Due Container */}
            <div
              id="checkout-totals-card"
              className="bg-white rounded-[20px] divide-y divide-[#F0F2F4] shadow-[0_2px_12px_rgba(32,37,34,0.03)] overflow-hidden"
            >
              <div className="px-5 py-4 flex items-center justify-between gap-3">
                <span className="text-[14.5px] font-medium text-[#929A95]">
                  Subtotal
                </span>
                <span className="text-[15px] font-semibold text-[#202522] tabular-nums">
                  {formatCurrency(subtotal)}
                </span>
              </div>

              <div className="px-5 py-4 flex items-center justify-between gap-3">
                <span className="text-[15px] font-semibold text-[#202522]">
                  Total Due
                </span>
                <span className="text-[15.5px] font-bold text-[#2F7D32] tabular-nums">
                  {formatCurrency(total)}
                </span>
              </div>
            </div>

            {/* Payment Method Selector */}
            <div className="pt-2 space-y-2.5">
              <label className="block text-[13px] font-bold text-[#202522]">
                Payment Method
              </label>

              <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
                {[
                  {
                    id: 'cash' as PaymentMethod,
                    label: 'Cash',
                    subtitle: 'Bills & coins',
                    icon: Banknote,
                    activeIconBg: 'bg-[#E8F3E8]',
                    activeIconColor: 'text-[#2F7D32]',
                  },
                  {
                    id: 'gcash' as PaymentMethod,
                    label: 'GCash',
                    subtitle: 'E-Wallet QR',
                    icon: Smartphone,
                    activeIconBg: 'bg-[#E0F2FE]',
                    activeIconColor: 'text-[#0284C7]',
                  },
                  {
                    id: 'card' as PaymentMethod,
                    label: 'Cards',
                    subtitle: 'Debit / Credit',
                    icon: CreditCard,
                    activeIconBg: 'bg-[#F3E8FF]',
                    activeIconColor: 'text-[#7E22CE]',
                  },
                ].map((method) => {
                  const isSelected = paymentMethod === method.id;
                  const IconComp = method.icon;
                  return (
                    <motion.button
                      key={method.id}
                      type="button"
                      id={`payment-method-${method.id}`}
                      whileTap={{ scale: 0.96 }}
                      onClick={() => {
                        setPaymentMethod(method.id);
                        if (method.id !== 'cash') {
                          setCashTendered('');
                        }
                      }}
                      className={`relative p-2.5 sm:p-3 rounded-2xl border transition-colors duration-200 cursor-pointer flex flex-col items-center text-center gap-1.5 select-none focus:outline-none ${
                        isSelected
                          ? 'bg-[#E8F3E8] border-[#2F7D32] shadow-2xs ring-1 ring-[#2F7D32]'
                          : 'bg-white border-[#E1E6E2] hover:border-[#D0D7D2] hover:bg-[#FAFBFB]'
                      }`}
                    >
                      {/* Curated color shade icon container */}
                      <motion.div
                        layout
                        transition={{ duration: 0.2 }}
                        className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center transition-colors duration-200 ${
                          isSelected
                            ? `${method.activeIconBg} ${method.activeIconColor}`
                            : 'bg-[#F4F6F4] text-[#68716C]'
                        }`}
                      >
                        <IconComp size={19} strokeWidth={2.2} />
                      </motion.div>

                      <div className="min-w-0 w-full">
                        <p
                          className={`text-[12.5px] sm:text-[13px] font-bold truncate transition-colors duration-200 ${
                            isSelected ? 'text-[#202522]' : 'text-[#68716C]'
                          }`}
                        >
                          {method.label}
                        </p>
                        <span
                          className={`text-[10px] sm:text-[10.5px] font-medium block truncate transition-colors duration-200 ${
                            isSelected ? 'text-[#2F7D32]' : 'text-[#8E948F]'
                          }`}
                        >
                          {method.subtitle}
                        </span>
                      </div>

                      {/* Selected check pill with micro spring animation */}
                      <AnimatePresence>
                        {isSelected && (
                          <motion.div
                            initial={{ scale: 0, rotate: -30, opacity: 0 }}
                            animate={{ scale: 1, rotate: 0, opacity: 1 }}
                            exit={{ scale: 0, rotate: 30, opacity: 0 }}
                            transition={{ type: 'spring', stiffness: 500, damping: 28 }}
                            className="absolute top-1.5 right-1.5 w-3.5 h-3.5 rounded-full bg-[#2F7D32] text-white flex items-center justify-center shadow-2xs"
                          >
                            <Check size={9} strokeWidth={3} />
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </motion.button>
                  );
                })}
              </div>
            </div>

            {/* Method Specific Details (Cash Tendered only; no popups for GCash/Cards) */}
            {paymentMethod === 'cash' && (
              <div className="overflow-hidden">
                <AnimatePresence mode="wait">
                  <motion.div
                    key="cash"
                    initial={{ opacity: 0, y: 8, filter: 'blur(3px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    exit={{ opacity: 0, y: -8, filter: 'blur(3px)' }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  >
                    {/* Cash Received Stacked Section */}
                    <div className="pt-1 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="cash-tendered-input"
                          className="block text-[13px] font-bold text-[#202522]"
                        >
                          Cash received
                        </label>
                        {cashPresets.length > 0 && (
                          <div className="flex items-center gap-1.5">
                            {cashPresets.map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setCashTendered(preset.toString())}
                                className="px-2 py-0.5 rounded-md bg-[#F4F6F4] hover:bg-[#EAEAEA] active:scale-95 text-[11px] font-bold text-[#202522] transition-all cursor-pointer border border-[#E1E6E2]"
                              >
                                {currencySymbol}{preset}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div
                        className={`flex items-center gap-1.5 pb-2 border-b transition-colors ${
                          isInvalidCash
                            ? 'border-[#D94841] focus-within:border-[#D94841]'
                            : 'border-[#E1E6E2] focus-within:border-[#202522]'
                        }`}
                      >
                        <span className="text-[15px] font-bold text-[#202522]">{currencySymbol}</span>
                        <input
                          id="cash-tendered-input"
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          aria-invalid={isInvalidCash}
                          aria-describedby={isInvalidCash ? 'cash-tendered-error' : undefined}
                          placeholder={total.toFixed(2)}
                          value={cashTendered}
                          onChange={(e) => setCashTendered(e.target.value)}
                          className={`w-full text-[15px] font-bold bg-transparent focus:outline-none placeholder:text-[#68716C]/40 ${
                            isInvalidCash ? 'text-[#D94841]' : 'text-[#202522]'
                          }`}
                        />
                      </div>

                      {isInvalidCash && (
                        <p id="cash-tendered-error" className="text-[12px] font-medium text-[#D94841]">
                          Enter a valid amount (non-negative, up to 2 decimal places).
                        </p>
                      )}

                      {/* Real-time Change Due / Short Info */}
                      {parsedTendered !== null && (parsedTendered > 0 || isShortCash) && (
                        <div className="pt-1 flex items-center justify-between text-[13.5px]">
                          <span
                            className={
                              isShortCash
                                ? 'text-[#D94841] font-medium'
                                : 'text-[#202522] font-semibold'
                            }
                          >
                            {isShortCash ? 'Short by:' : 'Change due:'}
                          </span>
                          <span
                            className={`tabular-nums font-bold text-[15px] ${
                              isShortCash ? 'text-[#D94841]' : 'text-[#202522]'
                            }`}
                          >
                            {isShortCash
                              ? formatCurrency(total - parsedTendered)
                              : formatCurrency(changeAmount)}
                          </span>
                        </div>
                      )}
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>
            )}

            {/* Complete Sale CTA */}
            <div className="pt-2">
              <button
                id="btn-complete-sale"
                type="button"
                onClick={handleFinalizeSale}
                disabled={isInvalidCash || isShortCash || hasInvalidStock || cart.length === 0}
                className="w-full h-12 bg-[#2F7D32] hover:bg-[#256B29] active:bg-[#1E5A22] disabled:opacity-50 disabled:cursor-not-allowed text-white text-[15px] font-bold rounded-full flex items-center justify-center cursor-pointer shadow-sm transition-all"
              >
                <span>Complete Sale</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Barcode Scanner / Product Selection Modal */}
      <BarcodeScannerModal
        isOpen={isScannerOpen}
        onClose={() => {
          setIsScannerOpen(false);
          const didProceed = proceededFromScannerRef.current;
          proceededFromScannerRef.current = false;
          const wasFromBack = scannerOpenedFromBack;
          setScannerOpenedFromBack(false);
          if (!didProceed && wasFromBack) {
            onCancelSale();
          }
        }}
        onScanSuccess={handleScanSuccess}
        products={products}
        shelves={shelves}
        currencySymbol={currencySymbol}
        initialCart={scannerSeedCart}
        initialInputMethod={scannerSeedContext.inputMethod}
        initialProductViewMode={scannerSeedContext.productViewMode}
        initialActiveShelfName={scannerSeedContext.activeShelfName}
        onProceedToActiveSale={(items, _unrecognizedBarcode, context) => {
          proceededFromScannerRef.current = true;
          if (context) {
            setScannerReturnContext(context);
          }
          const sanitized = sanitizeCartStock(items || [], products);
          setCart(sanitized);
          if (items && items.length > 0 && sanitized.length < items.length) {
            setStockWarning('Some items were excluded because they are out of stock.');
            setTimeout(() => setStockWarning(null), 3500);
          }
        }}
        title="Scan Barcode"
      />

      {/* Minimalist Black and White Confirmation Popup for Item Removal */}
      {itemToDelete && (
        <div
          id="confirm-removal-modal"
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px]"
          onClick={() => setItemToDelete(null)}
        >
          <div
            className="w-full max-w-sm bg-white rounded-2xl p-6 border border-[#E1E6E2] shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h3 className="text-[17px] font-bold text-[#202522]">
                Remove item
              </h3>
              <p className="text-[13.5px] text-[#68716C] leading-relaxed">
                Do you want to remove <span className="font-semibold text-[#202522]">{itemToDelete.name}</span> from this sale?
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                id="btn-cancel-remove"
                onClick={() => setItemToDelete(null)}
                className="h-10 px-4 rounded-xl border border-[#E1E6E2] text-[13.5px] font-semibold text-[#202522] hover:bg-gray-100 active:scale-95 transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                id="btn-confirm-remove"
                onClick={() => {
                  handleRemoveItem(itemToDelete.id);
                  setItemToDelete(null);
                }}
                className="h-10 px-4 rounded-xl bg-[#D94841] hover:bg-[#B83832] active:bg-[#9B2F2A] text-white text-[13.5px] font-semibold active:scale-95 transition-all cursor-pointer shadow-xs"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
};
