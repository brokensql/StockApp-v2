import React, { useState, useMemo, useEffect, useLayoutEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Plus,
  Minus,
  ArrowLeft,
  Check,
  AlertCircle,
  Package,
  Download,
  Loader2,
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
import { ConfettiExplosion } from './ui/ticket-confirmation-card';
import { useProductImages } from '../hooks/useProductImages';
import paymentCashImg from '../assets/images/payment-cash.webp';
import paymentGcashImg from '../assets/images/payment-gcash.webp';
import paymentCardImg from '../assets/images/payment-card.webp';
import { useLanguage } from '../i18n/LanguageContext';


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

const EMPTY_ITEMS: SaleItem[] = [];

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
  initialItems = EMPTY_ITEMS,
  initialScannerContext,
  storeName,
  tinNumber,
  currencySymbol = '₱',
}) => {
  const { t, language } = useLanguage();
  const [cart, setCart] = useState<SaleItem[]>(() =>
    sanitizeCartStock(initialItems, products)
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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showReceiptConfetti, setShowReceiptConfetti] = useState(false);
  const receiptContainerRef = useRef<HTMLDivElement>(null);
  const warningTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevInitialItemsRef = useRef<SaleItem[]>(initialItems);
  const productsRef = useRef<Product[]>(products);
  productsRef.current = products;
  const { images } = useProductImages();

  const showWarning = (message: string, durationMs = 3000) => {
    if (warningTimerRef.current) {
      clearTimeout(warningTimerRef.current);
    }
    setStockWarning(message);
    warningTimerRef.current = setTimeout(() => {
      setStockWarning(null);
      warningTimerRef.current = null;
    }, durationMs);
  };

  useEffect(() => {
    return () => {
      if (warningTimerRef.current) {
        clearTimeout(warningTimerRef.current);
      }
    };
  }, []);

  useLayoutEffect(() => {
    if (!completedTx) return;
    const scrollToTop = () => {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      let node: HTMLElement | null = document.getElementById('sale-success-full-page');
      while (node) {
        if (node.scrollTop > 0) node.scrollTop = 0;
        node = node.parentElement;
      }
    };
    scrollToTop();
    const rafId = requestAnimationFrame(scrollToTop);
    return () => cancelAnimationFrame(rafId);
  }, [completedTx]);

  useEffect(() => {
    if (!completedTx) {
      setShowReceiptConfetti(false);
      return;
    }
    const mountTimer = setTimeout(() => setShowReceiptConfetti(true), 1150);
    const unmountTimer = setTimeout(() => setShowReceiptConfetti(false), 7150);
    return () => {
      clearTimeout(mountTimer);
      clearTimeout(unmountTimer);
    };
  }, [completedTx]);

  const handleDownloadReceipt = async () => {
    if (!completedTx || isDownloading) return;
    setIsDownloading(true);
    try {
      const cardEl =
        (receiptContainerRef.current?.querySelector('#receipt-ticket-card') as HTMLElement) ||
        receiptContainerRef.current;
      const effectiveTin = (tinNumber?.trim() || completedTx.tinNumber?.trim() || getStoredTIN())?.trim();
      const txCashTendered = completedTx.cashTendered ?? (parsedTendered !== null ? parsedTendered : undefined);
      const txChangeAmount = completedTx.changeAmount ?? changeAmount;
      const result = await downloadReceiptTicket(
        cardEl,
        completedTx,
        txCashTendered !== undefined ? String(txCashTendered) : '',
        txChangeAmount,
        storeName || completedTx.storeName,
        effectiveTin,
        currencySymbol
      );
      if (result.success) {
        toast.success(t('checkout.receiptSaved'));
      } else {
        toast.error(result.error || t('checkout.receiptError'));
      }
    } catch (err) {
      console.error('Download receipt error:', err);
      toast.error(t('checkout.receiptError'));
    } finally {
      setIsDownloading(false);
    }
  };

  // Sync cart only when parent explicitly supplies a new initialItems array reference
  useEffect(() => {
    if (initialItems === prevInitialItemsRef.current) return;
    prevInitialItemsRef.current = initialItems;
    const sanitized = sanitizeCartStock(initialItems, productsRef.current);
    setCart(sanitized);
    if (initialItems.length > 0 && sanitized.length < initialItems.length) {
      showWarning(
        language === 'fil'
          ? 'Inalis ang ilang aytem dahil ubos na ang stock.'
          : 'Some items were excluded because they are out of stock.',
        3500
      );
    }
  }, [initialItems, language]);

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
      showWarning(
        language === 'fil'
          ? `Ubos na ang stock ng "${prod.name}" (0 natitira).`
          : `"${prod.name}" is out of stock (0 available).`,
        3000
      );
      return;
    }

    const remainingStock = getProductRemainingStock(prod.id);
    if (remainingStock <= 0) {
      showWarning(
        language === 'fil'
          ? `${prod.stock} piraso lang ang natitira para sa "${prod.name}".`
          : `Only ${prod.stock} units available for "${prod.name}".`,
        3000
      );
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
        showWarning(
          language === 'fil'
            ? `Ubos na ang stock ng "${existing.name}".`
            : `"${existing.name}" is out of stock.`,
          3000
        );
        return;
      }
      if (existing.quantity >= prod.stock) {
        showWarning(
          language === 'fil'
            ? `${prod.stock} piraso lang ang natitira para sa ${prod.name}.`
            : `Only ${prod.stock} units available for ${prod.name}.`,
          3000
        );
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
    paymentMethod === 'cash' && parsedTendered !== null && roundMoney(parsedTendered) < total;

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
    if (cart.length === 0 || isSubmitting) return;

    const freshValidation = validateCartStock(cart, products);
    if (!freshValidation.isValid) {
      const names = freshValidation.invalidItems.map((i) => `"${i.name}"`).join(', ');
      showWarning(
        language === 'fil'
          ? `Hindi matapos ang benta: ${names} ay ubos na o lampas sa stock.`
          : `Cannot complete sale: ${names} ${
              freshValidation.invalidItems.length === 1 ? 'is' : 'are'
            } out of stock or exceed inventory.`,
        4000
      );
      return;
    }

    if (isInvalidCash) {
      showWarning(
        language === 'fil'
          ? 'Maglagay ng tamang halaga ng cash (hindi negatibo, hanggang 2 decimal).'
          : 'Please enter a valid cash amount (non-negative, up to 2 decimal places).',
        3000
      );
      return;
    }

    if (isShortCash) {
      showWarning(t('checkout.insufficientCash'), 3000);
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

    setIsSubmitting(true);
    try {
      const result = await onCompleteSale(draftTransaction);
      if (result.success && result.transaction) {
        setCompletedTx(result.transaction);
      }
    } finally {
      setIsSubmitting(false);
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
        showWarning(
          language === 'fil'
            ? `Ubos na ang stock ng "${matched.name}" (0 natitira).`
            : `"${matched.name}" is out of stock (0 available).`,
          3000
        );
        return;
      }
      handleAddToCart(matched);
    } else {
      showWarning(
        language === 'fil'
          ? `Walang nahanap na produkto para sa "${cleanCode}".`
          : `No product found matching "${cleanCode}".`,
        3000
      );
    }
  };

  // FULL PAGE DIGITAL RECEIPT VIEW UPON COMPLETION
  if (completedTx) {
    return (
      <>
        {showReceiptConfetti && <ConfettiExplosion />}
        <motion.div
          id="sale-success-full-page"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          className="w-full max-w-[430px] mx-auto min-h-[100dvh] bg-[#F7F9FB] flex flex-col [overflow-anchor:none]"
        >
          {/* Sticky Top Header with Back Button & Download Receipt Button */}
          <header
            className="sticky top-0 z-30 w-full bg-[#F7F9FB]/95 backdrop-blur-md border-b border-transparent select-none px-5 py-3 flex-shrink-0 flex items-center justify-between gap-2"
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
              className="p-1 -ml-1 text-[#202522] hover:text-[#68716C] active:scale-95 transition-all cursor-pointer flex items-center justify-center rounded-full hover:bg-black/5"
              aria-label={t('common.back')}
            >
              <ArrowLeft size={24} strokeWidth={2.2} />
            </button>

            <button
              id="btn-download-receipt"
              type="button"
              onClick={handleDownloadReceipt}
              disabled={isDownloading}
              aria-label={t('receipt.download')}
              title={t('receipt.download')}
              className="h-11 px-3.5 rounded-full bg-white/95 hover:bg-white active:scale-95 border border-[#E1E6E2] shadow-[0_2px_8px_rgba(32,37,34,0.06),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-sm text-[#202522] inline-flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-65 shrink-0 select-none"
            >
              {isDownloading ? (
                <Loader2 size={16} strokeWidth={2.4} className="animate-spin shrink-0" />
              ) : (
                <Download size={16} strokeWidth={2.4} className="shrink-0" />
              )}
              <img
                src="/assets/aistudio/1000103619_e490fd5d.webp"
                alt=""
                aria-hidden="true"
                draggable={false}
                decoding="async"
                className="w-[24px] h-[24px] object-contain pointer-events-none select-none shrink-0"
              />
            </button>
          </header>

          <div
            className="pt-1 pb-10 flex-1 flex flex-col justify-start relative z-10"
            style={{
              paddingBottom: 'calc(2.5rem + env(safe-area-inset-bottom, 0px))',
            }}
          >
            {/* Layered Receipt Printer Slot + Feeding Receipt Ticket */}
            <div className="w-full flex-1 flex flex-col justify-start pb-2">
              <div className="relative w-full max-w-[426px] mx-auto">
                {/* 4-sided soft ambient shadow matching the exact outer bezel silhouette */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 inset-x-0 aspect-[3344/960] z-0"
                >
                  <div className="absolute left-[4%] right-[4.5%] top-[11.6%] bottom-[25.5%] rounded-[18px] shadow-[0_0_24px_rgba(20,24,22,0.34),0_6px_18px_rgba(0,0,0,0.2)]" />
                </div>

                {/* Layer 1 (Back): Full printer housing, recessed dark slot, lower lip & soft shadow */}
                <div className="relative w-full aspect-[3344/960] z-0">
                  <img
                    src="/assets/aistudio/1000103601_7cb5009f.webp"
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    className="w-full h-full object-fill select-none pointer-events-none block"
                  />
                </div>

                {/* Layer 2 (Middle): Clipped paper feed window starting exactly at slot mouth (36.2% of image height) */}
                <div
                  className="relative z-10 -mt-[18.32%] w-full"
                  style={{ clipPath: 'inset(0 -100px -100px -100px)' }}
                >
                  {/* Subtle inner mouth shadow cast onto the emerging paper */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 left-[10.5%] w-[78.5%] h-6 bg-gradient-to-b from-black/30 via-black/10 to-transparent z-20"
                  />

                  <motion.div
                    initial={{ y: '-100%' }}
                    animate={{ y: '0%' }}
                    transition={{
                      delay: 0.16,
                      duration: 1.55,
                      ease: [0.3, 0.55, 0.35, 1],
                    }}
                    className="ml-[10.5%] w-[78.5%] relative z-10 will-change-transform"
                  >
                    <div ref={receiptContainerRef} className="w-full">
                      <ReceiptTicketCard
                        transaction={completedTx}
                        cashTendered={completedTx.cashTendered}
                        changeAmount={completedTx.changeAmount ?? 0}
                        storeName={storeName || completedTx.storeName}
                        tinNumber={tinNumber || completedTx.tinNumber}
                        currencySymbol={currencySymbol}
                        showAllProducts={true}
                        enableConfetti={false}
                        flatTop={true}
                      />
                    </div>
                  </motion.div>
                </div>

                {/* Layer 3 (Front): Top outer bezel + brushed silver cutter bar above the paper exit line */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute top-0 inset-x-0 aspect-[3344/960] z-20"
                  style={{ clipPath: 'inset(0 0 63.8% 0)' }}
                >
                  <img
                    src="/assets/aistudio/1000103601_7cb5009f.webp"
                    alt=""
                    draggable={false}
                    className="w-full h-full object-fill block"
                  />
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      </>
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
          <div className="flex items-center gap-2 min-w-0">
            <button
              id="btn-back-to-home"
              type="button"
              onClick={handleBackToProducts}
              className="p-1 -ml-1 text-[#202522] hover:text-[#68716C] active:scale-95 flex items-center justify-center transition-all cursor-pointer rounded-full hover:bg-black/5 shrink-0"
              aria-label={t('common.back')}
            >
              <ArrowLeft size={24} strokeWidth={2.2} />
            </button>
            <div className="min-w-0">
              <h1
                id="active-sale-page-title"
                className="text-[26px] sm:text-[28px] font-bold text-[#202522] tracking-[-0.02em] leading-tight truncate"
              >
                {t('checkout.title')}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Quick Scan More Barcode Shortcut */}
            <button
              id="btn-scan-more-header"
              type="button"
              onClick={handleOpenScannerToAdd}
              className="h-10 pl-2.5 pr-2 rounded-full bg-white border border-[#E1E6E2] hover:bg-[#F7F9F8] active:scale-95 shadow-[0_2px_8px_rgba(32,37,34,0.05)] flex items-center gap-0.5 cursor-pointer transition-all shrink-0"
              aria-label={t('checkout.addProducts')}
              title={t('checkout.addProducts')}
            >
              <Plus size={18} strokeWidth={2.5} className="text-[#202522] shrink-0" />
              <span className="w-7 h-7 flex items-center justify-center shrink-0 overflow-hidden">
                <img
                  src="/assets/aistudio/1000103812_73758cbe.webp"
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="w-full h-full object-contain scale-[1.36] select-none pointer-events-none block"
                />
              </span>
            </button>
          </div>
        </div>
      </header>

      <div
        className="px-5 pt-3 flex-1 flex flex-col"
        style={{
          paddingBottom: 'calc(1.25rem + var(--safe-area-bottom, env(safe-area-inset-bottom, 0px)))',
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
                <img
                  src="/assets/aistudio/1000103620_7254759b.webp"
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="w-16 h-16 sm:w-20 sm:h-20 object-contain select-none pointer-events-none block"
                />
              </div>
              <p className="text-[15px] font-semibold text-[#202522]">
                {t('checkout.emptyTitle')}
              </p>
              <p className="text-[13.5px] text-[#68716C] mt-1 max-w-[240px] mx-auto">
                {t('checkout.emptyBody')}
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
                  (language === 'fil'
                    ? `${formatCurrency(item.unitPrice)} bawat isa`
                    : `${formatCurrency(item.unitPrice)} each`);

                return (
                  <div
                    key={item.productId}
                    id={`cart-item-${item.productId}`}
                    className={`group rounded-[20px] p-1.5 pr-3 sm:p-1.5 sm:pr-3.5 transition-all flex items-stretch gap-3 sm:gap-3.5 ${
                      isOutOfStock
                        ? 'bg-red-50/40 ring-1 ring-red-200'
                        : 'bg-white shadow-[0_2px_12px_rgba(32,37,34,0.03)]'
                    }`}
                  >
                    {/* Left: Inset Rounded Product Thumbnail */}
                    <div className="w-[100px] h-[100px] sm:w-[108px] sm:h-[108px] rounded-[16px] bg-[#EEF2F5] relative overflow-hidden flex-shrink-0 flex items-center justify-center">
                      <CheckoutCardImage
                        src={prod?.imageUrl || images[item.productId]}
                        alt={item.name}
                      />
                    </div>

                    {/* Right: Name, Subtitle, Top-Right X, Price & Pill Stepper */}
                    <div className="flex flex-col justify-between flex-1 min-w-0 py-1.5">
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
                                {t('common.out')}
                              </span>
                            ) : isExceedingStock ? (
                              <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200/80 px-1.5 py-0.5 rounded-md shrink-0">
                                {t('checkout.maxStock', { count: prod?.stock ?? 0 })}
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
                              aria-label={language === 'fil' ? `Alisin ang ${item.name}` : `Remove ${item.name} from sale`}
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
                            className="w-7 h-7 rounded-full bg-[#00A652] hover:bg-[#008E46] active:bg-[#00773B] text-white flex items-center justify-center active:scale-95 transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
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
          <div className="flex-1 flex flex-col gap-5">
            {/* Subtotal & Total Due Container */}
            <div
              id="checkout-totals-card"
              className="bg-white rounded-[12px] divide-y divide-[#F0F2F4] shadow-[0_2px_12px_rgba(32,37,34,0.03)] overflow-hidden"
            >
              <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                <span className="text-[13px] font-medium text-[#929A95]">
                  {t('checkout.subtotal')}
                </span>
                <span className="text-[13.5px] font-semibold text-[#202522] tabular-nums">
                  {formatCurrency(subtotal)}
                </span>
              </div>

              <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                <span className="text-[13.5px] font-semibold text-[#202522]">
                  {t('checkout.totalDue')}
                </span>
                <span className="text-[14px] font-bold text-[#00A652] tabular-nums">
                  {formatCurrency(total)}
                </span>
              </div>
            </div>

            {/* Payment Method Selector */}
            <div className="pt-2 space-y-2.5">
              <h2 className="text-[17px] font-bold text-[#202522]">
                {t('checkout.paymentMethod')}
              </h2>

              <div className="flex flex-col gap-2.5">
                {[
                  {
                    id: 'cash' as PaymentMethod,
                    label: t('common.cash'),
                    subtitle: t('checkout.cashDesc'),
                    image: paymentCashImg,
                  },
                  {
                    id: 'gcash' as PaymentMethod,
                    label: t('common.gcash'),
                    subtitle: t('checkout.gcashDesc'),
                    image: paymentGcashImg,
                  },
                  {
                    id: 'card' as PaymentMethod,
                    label: t('common.cards'),
                    subtitle: t('checkout.cardDesc'),
                    image: paymentCardImg,
                  },
                ].map((method) => {
                  const isSelected = paymentMethod === method.id;
                  const isCash = method.id === 'cash';
                  return (
                    <div key={method.id} className="relative">
                      <motion.button
                        type="button"
                        id={`payment-method-${method.id}`}
                        aria-pressed={isSelected}
                        whileTap={{ scale: 0.985 }}
                        onClick={() => {
                          setPaymentMethod(method.id);
                          if (method.id !== 'cash') {
                            setCashTendered('');
                          }
                        }}
                        className="relative z-20 w-full px-4 py-2.5 rounded-[8px] bg-white shadow-[0_2px_12px_rgba(32,37,34,0.03)] hover:bg-[#FAFBFB] flex items-center justify-between gap-3.5 text-left transition-colors duration-150 cursor-pointer select-none focus:outline-none focus:ring-0"
                      >
                        <img
                          src={method.image}
                          alt={method.label}
                          className="w-[52px] h-[38px] object-contain shrink-0 pointer-events-none select-none"
                        />

                        <div className="flex-1 min-w-0">
                          <p className="text-[15px] font-bold text-[#202522] leading-tight truncate">
                            {method.label}
                          </p>
                          <p className="text-[12px] font-medium leading-tight mt-0.5 truncate text-[#8E9791]">
                            {method.subtitle}
                          </p>
                        </div>

                        <span
                          aria-hidden="true"
                          className={`w-6 h-6 rounded-full shrink-0 flex items-center justify-center transition-colors duration-150 ${
                            isSelected
                              ? 'bg-[#00A652] text-white'
                              : 'bg-white border-[1.75px] border-[#C6D0C8]'
                          }`}
                        >
                          {isSelected && <Check size={13} strokeWidth={3} />}
                        </span>
                      </motion.button>

                      {/* Attached Gray Continuation Tray for Cash Received (Maya-style layered footer) */}
                      <AnimatePresence initial={false}>
                        {isCash && isSelected && (
                          <motion.div
                            key="cash-tray"
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                            className="relative z-10 overflow-hidden -mt-[8px]"
                          >
                            <div
                              id="cash-received-tray"
                              className="w-full bg-[#EEF2F5] rounded-b-[8px] pt-[18px] pb-3.5 px-4 space-y-2.5"
                            >
                                <label
                                  htmlFor="cash-tendered-input"
                                  className="block text-[12.5px] font-semibold text-[#555F59]"
                                >
                                  {t('checkout.cashReceived')}
                                </label>

                              <div
                                className={`flex items-center gap-1.5 pb-1.5 border-b transition-colors ${
                                  isInvalidCash
                                    ? 'border-[#D94841] focus-within:border-[#D94841]'
                                    : 'border-[#CFD7D2] focus-within:border-[#202522]'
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
                                  className={`w-full text-[15px] font-bold bg-transparent focus:outline-none placeholder:text-[#68716C]/45 ${
                                    isInvalidCash ? 'text-[#D94841]' : 'text-[#202522]'
                                  }`}
                                />
                              </div>

                              {isInvalidCash && (
                                <p id="cash-tendered-error" className="text-[12px] font-medium text-[#D94841]">
                                  {language === 'fil'
                                    ? 'Maglagay ng tamang halaga (hindi negatibo, hanggang 2 decimal).'
                                    : 'Enter a valid amount (non-negative, up to 2 decimal places).'}
                                </p>
                              )}

                              {/* Real-time Change Due / Short Info */}
                              {parsedTendered !== null && (parsedTendered > 0 || isShortCash) && (
                                <div className="pt-0.5 flex items-center justify-between text-[13px]">
                                  <span
                                    className={
                                      isShortCash
                                        ? 'text-[#D94841] font-medium'
                                        : 'text-[#555F59] font-semibold'
                                    }
                                  >
                                    {isShortCash ? t('checkout.shortBy') : t('checkout.changeDue')}
                                  </span>
                                  <span
                                    className={`tabular-nums font-bold text-[14.5px] ${
                                      isShortCash ? 'text-[#D94841]' : 'text-[#00A652]'
                                    }`}
                                  >
                                    {isShortCash
                                      ? formatCurrency(roundMoney(total - parsedTendered))
                                      : formatCurrency(changeAmount)}
                                  </span>
                                </div>
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Complete Sale CTA */}
            <div className="mt-auto pt-2">
              <button
                id="btn-complete-sale"
                type="button"
                onClick={handleFinalizeSale}
                disabled={isSubmitting || isInvalidCash || isShortCash || hasInvalidStock || cart.length === 0}
                className="w-full h-12 bg-[#00A652] hover:bg-[#008E46] active:bg-[#00773B] disabled:opacity-50 disabled:cursor-not-allowed text-white text-[15px] font-bold rounded-full flex items-center justify-center gap-2 cursor-pointer shadow-sm transition-all"
              >
                {isSubmitting && <Loader2 size={17} className="animate-spin" />}
                <span>{isSubmitting ? t('checkout.completing') : t('checkout.completeSale')}</span>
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
            showWarning(
              language === 'fil'
                ? 'Inalis ang ilang aytem dahil ubos na ang stock.'
                : 'Some items were excluded because they are out of stock.',
              3500
            );
          }
        }}
        title={t('nav.scanBarcode')}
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
                {t('checkout.removeItemTitle')}
              </h3>
              <p className="text-[13.5px] text-[#68716C] leading-relaxed">
                {t('checkout.removeItemBody', { name: itemToDelete.name })}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                id="btn-cancel-remove"
                onClick={() => setItemToDelete(null)}
                className="h-10 px-4 rounded-xl border border-[#E1E6E2] text-[13.5px] font-semibold text-[#202522] hover:bg-gray-100 active:scale-95 transition-all cursor-pointer"
              >
                {t('common.cancel')}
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
                {t('common.remove')}
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
};
