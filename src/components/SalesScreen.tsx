import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Plus, Receipt, Search, X, SearchX, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { DraftSaleTransaction, Product, SaleTransaction, Shelf } from '../types';
import type { SaleExecutionResult } from '../services/storageService';
import { ActiveSaleScreen } from './ActiveSaleScreen';
import { TransactionDetailModal } from './TransactionDetailModal';
import {
  formatPHTDateOnly,
  getTransactionTimestamp,
} from '../utils/philippineDate';
import { SALES_PAGE_CLEARED_IDS_KEY } from '../utils/storageKeys';
import { BackupReminderModal } from './BackupReminderModal';
import { getStoredTIN } from '../utils/storeProfile';
import { useLanguage } from '../i18n/LanguageContext';

interface SalesScreenProps {
  products: Product[];
  shelves?: Shelf[];
  sales: SaleTransaction[];
  onCompleteSale: (transaction: DraftSaleTransaction) => Promise<SaleExecutionResult>;
  onVoidSale?: (
    saleId: string,
    reason: string,
    restoreStock?: boolean
  ) => boolean | Promise<boolean> | void;
  onStartNewSale?: () => void;
  isStartingSaleImmediately?: boolean;
  storeName?: string;
  tinNumber?: string;
  currencySymbol?: string;
}

export const SalesScreen: React.FC<SalesScreenProps> = ({
  products,
  shelves = [],
  sales,
  onCompleteSale,
  onVoidSale,
  onStartNewSale,
  isStartingSaleImmediately = false,
  storeName,
  tinNumber,
  currencySymbol = '₱',
}) => {
  const { language, t } = useLanguage();
  const [isActiveSaleOpen, setIsActiveSaleOpen] = useState(isStartingSaleImmediately);
  const [selectedTransaction, setSelectedTransaction] = useState<SaleTransaction | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMethod, setFilterMethod] = useState<'all' | 'cash' | 'gcash' | 'card'>('all');
  const [isClearHistoryModalOpen, setIsClearHistoryModalOpen] = useState(false);
  const [showClearBackupReminder, setShowClearBackupReminder] = useState(false);
  const [clearRange, setClearRange] = useState<'older_30' | 'older_90' | 'all'>('older_30');

  // Track sales cleared specifically from the Sales page view without touching global app data
  const [clearedSalesIds, setClearedSalesIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(SALES_PAGE_CLEARED_IDS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error('Failed to load cleared sales page IDs', e);
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(SALES_PAGE_CLEARED_IDS_KEY, JSON.stringify(clearedSalesIds));
    } catch (e) {
      console.error('Failed to save cleared sales page IDs', e);
    }
  }, [clearedSalesIds]);

  const clearedSet = useMemo(() => new Set(clearedSalesIds), [clearedSalesIds]);

  // Sales visible strictly in the Sales page (cleared sales are hidden only here)
  const visibleSales = useMemo(() => {
    if (clearedSet.size === 0) return sales;
    return sales.filter((s) => !clearedSet.has(s.id));
  }, [sales, clearedSet]);

  useEffect(() => {
    if (isStartingSaleImmediately) {
      setIsActiveSaleOpen(true);
    }
  }, [isStartingSaleImmediately]);

  // Compute date buckets for clearing history based on visible sales
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const ninetyDaysMs = 90 * 24 * 60 * 60 * 1000;

  const { salesOlderThan30, salesOlderThan90 } = useMemo(() => {
    const now = Date.now();
    const older30: SaleTransaction[] = [];
    const older90: SaleTransaction[] = [];

    for (const sale of visibleSales) {
      const ts = getTransactionTimestamp(sale);
      const age = now - ts;
      if (age > thirtyDaysMs) {
        older30.push(sale);
      }
      if (age > ninetyDaysMs) {
        older90.push(sale);
      }
    }

    return { salesOlderThan30: older30, salesOlderThan90: older90 };
  }, [visibleSales]);

  useEffect(() => {
    if (isClearHistoryModalOpen) {
      if (salesOlderThan30.length > 0) {
        setClearRange('older_30');
      } else if (salesOlderThan90.length > 0) {
        setClearRange('older_90');
      } else {
        setClearRange('all');
      }
    }
  }, [isClearHistoryModalOpen, salesOlderThan30.length, salesOlderThan90.length]);

  const targetSalesToClear = useMemo(() => {
    if (clearRange === 'older_30') return salesOlderThan30;
    if (clearRange === 'older_90') return salesOlderThan90;
    return visibleSales;
  }, [clearRange, salesOlderThan30, salesOlderThan90, visibleSales]);

  const hiddenCount = useMemo(() => {
    if (clearedSet.size === 0) return 0;
    return sales.filter((s) => clearedSet.has(s.id)).length;
  }, [sales, clearedSet]);

  const handleRestoreHiddenSales = () => {
    setClearedSalesIds([]);
    toast.success(t('sales.shownToast'));
  };

  const handleExecuteClearHistory = () => {
    if (targetSalesToClear.length === 0) return;
    const idsToClear = targetSalesToClear.map((s) => s.id);
    
    // Hide only inside the Sales page — does not delete from master sales (stats and PDF reports remain intact)
    setClearedSalesIds((prev) => Array.from(new Set([...prev, ...idsToClear])));
    setIsClearHistoryModalOpen(false);

    toast.success(t('sales.hiddenToast', { count: idsToClear.length }));
  };

  const formatCurrency = (val?: number | null) => {
    const num = typeof val === 'number' && !isNaN(val) ? Math.round(val) : 0;
    return `${currencySymbol}${num.toLocaleString('en-PH', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })}`;
  };

  const handleSaleCompleted = async (
    transaction: DraftSaleTransaction
  ): Promise<SaleExecutionResult> => {
    const result = await onCompleteSale(transaction);
    if (result.success) {
      setIsActiveSaleOpen(false);
    }
    return result;
  };

  const handleStartSale = () => {
    if (onStartNewSale) {
      onStartNewSale();
    } else {
      setIsActiveSaleOpen(true);
    }
  };

  const effectiveTIN = (tinNumber?.trim() || getStoredTIN())?.trim();

  // Filtered sales
  const filteredSales = useMemo(() => {
    return visibleSales.filter((sale) => {
      // Payment method filter
      if (filterMethod !== 'all' && sale.paymentMethod !== filterMethod) {
        return false;
      }

      // Search query filter
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase().trim();
        const matchesTx = sale.transactionNumber.toLowerCase().includes(q);
        const matchesPrimary = sale.primaryItemName.toLowerCase().includes(q);
        const matchesItems = sale.items.some((it) => it.name.toLowerCase().includes(q));
        const matchesTin = (sale.tinNumber || effectiveTIN || '').toLowerCase().includes(q);
        const matchesVoid =
          sale.status === 'voided' &&
          ('voided'.includes(q) || (sale.voidReason || '').toLowerCase().includes(q));
        if (!matchesTx && !matchesPrimary && !matchesItems && !matchesTin && !matchesVoid) {
          return false;
        }
      }

      return true;
    });
  }, [visibleSales, searchQuery, filterMethod, effectiveTIN]);

  const activeSelectedTransaction = useMemo(() => {
    if (!selectedTransaction) return null;
    return sales.find((s) => s.id === selectedTransaction.id) || selectedTransaction;
  }, [selectedTransaction, sales]);

  if (isActiveSaleOpen) {
    return (
      <ActiveSaleScreen
        products={products}
        shelves={shelves}
        storeName={storeName}
        tinNumber={effectiveTIN}
        currencySymbol={currencySymbol}
        onCompleteSale={handleSaleCompleted}
        onCancelSale={() => setIsActiveSaleOpen(false)}
      />
    );
  }

  return (
    <motion.div
      id="sales-overview-screen-view"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      className="w-full max-w-[430px] mx-auto px-5 pt-0.5"
      style={{ paddingBottom: 'calc(7rem + env(safe-area-inset-bottom, 0px))' }}
    >
      {/* Search and Filters */}
      {visibleSales.length > 0 && (
        <section aria-label="Search and filter sales" className="mb-4">
          {/* Rounded Search Bar matching Inventory (no plus button) */}
          <div className="relative mb-2.5">
            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-[#68716C]">
              <Search size={19} strokeWidth={2} />
            </div>
            <input
              id="sales-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('sales.searchPlaceholder')}
              className="w-full h-12 sm:h-12.5 pl-11.5 pr-11 bg-white border border-[#E1E6E2] rounded-full text-[14.5px] text-[#202522] placeholder:text-[#68716C]/60 focus:outline-none focus:border-[#00A652] focus:ring-2 focus:ring-[#00A652]/25 shadow-[0_2px_6px_rgba(32,37,34,0.02)] transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 flex items-center justify-center cursor-pointer transition-colors"
                aria-label={t('common.clear')}
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Smooth Transition Filter Buttons matching Inventory */}
          <nav
            aria-label={t('receipt.paymentMethod')}
            className="grid grid-cols-4 gap-1.5 sm:gap-2 w-full select-none"
          >
            {[
              { id: 'all', label: t('common.all') },
              { id: 'cash', label: t('common.cash') },
              { id: 'gcash', label: t('common.gcash') },
              { id: 'card', label: t('common.card') },
            ].map((filter) => {
              const isSelected = filterMethod === filter.id;
              return (
                <button
                  key={filter.id}
                  id={`sales-filter-${filter.id}`}
                  type="button"
                  onClick={() => setFilterMethod(filter.id as any)}
                  className="relative h-9 sm:h-9.5 px-2 rounded-full text-[12.5px] sm:text-[13px] font-medium whitespace-nowrap cursor-pointer flex items-center justify-center border border-[#E1E6E2] bg-white focus:outline-none"
                >
                  {isSelected && (
                    <motion.div
                      layoutId="sales-filter-active-pill"
                      className="absolute -inset-px bg-[#00A652] rounded-full shadow-xs"
                      transition={{
                        type: 'tween',
                        ease: [0.25, 0.1, 0.25, 1],
                        duration: 0.2,
                      }}
                    />
                  )}
                  <span
                    className={`relative z-10 transition-colors duration-150 text-center ${
                      isSelected ? 'text-white font-semibold' : 'text-[#68716C] hover:text-[#202522]'
                    }`}
                  >
                    {filter.label}
                  </span>
                </button>
              );
            })}
          </nav>
        </section>
      )}

      {/* Sales Transactions List */}
      <section aria-label="Sales transactions list" className="pt-1">
        {visibleSales.length > 0 && (
          <div className="flex items-center justify-between mb-3 px-0.5">
            <h2
              id="recent-sales-heading"
              className="text-[17px] font-bold text-[#202522]"
            >
              {t('sales.historyTitle')}
            </h2>
            <div className="flex items-center gap-3">
              {hiddenCount > 0 && (
                <button
                  type="button"
                  id="btn-restore-hidden-sales"
                  onClick={handleRestoreHiddenSales}
                  className="text-[12px] font-medium text-[#00A652] hover:underline cursor-pointer select-none"
                >
                  {t('sales.showHidden', { count: hiddenCount })}
                </button>
              )}
              <button
                type="button"
                id="btn-open-clear-sales-modal"
                onClick={() => setIsClearHistoryModalOpen(true)}
                className="text-[12px] font-medium text-[#929A95] hover:text-[#D94841] active:text-[#B83832] flex items-center gap-1.5 transition-colors cursor-pointer select-none"
                aria-label={t('sales.hideHistory')}
              >
                <Trash2 size={12.5} strokeWidth={1.8} />
                <span>{t('sales.hideHistory')}</span>
              </button>
            </div>
          </div>
        )}

        {visibleSales.length === 0 ? (
          /* Empty Sales State */
          <div
            id="empty-sales-state"
            className="py-14 text-center my-2 flex flex-col items-center"
          >
            <div className="w-12 h-12 rounded-full bg-[#F1F3F0] flex items-center justify-center text-[#929A95] mb-3">
              <Receipt size={24} strokeWidth={1.8} />
            </div>
            <h3 className="text-[15px] font-semibold text-[#202522] mb-1">
              {hiddenCount > 0 ? t('sales.allHiddenTitle') : t('sales.noSalesTitle')}
            </h3>
            <p className="text-[13.5px] leading-relaxed text-[#68716C] mb-5 max-w-[260px] mx-auto">
              {hiddenCount > 0 ? t('sales.allHiddenBody') : t('sales.noSalesBody')}
            </p>
            <div className="flex items-center gap-2.5">
              {hiddenCount > 0 && (
                <button
                  type="button"
                  id="btn-restore-hidden-sales-empty"
                  onClick={handleRestoreHiddenSales}
                  className="h-10 px-5 bg-white border border-[#E1E6E2] hover:bg-[#F4F6F4] text-[#202522] text-[13.5px] font-medium rounded-full cursor-pointer transition-colors"
                >
                  {t('sales.showHidden', { count: hiddenCount })}
                </button>
              )}
              <button
                type="button"
                onClick={handleStartSale}
                className="h-10 px-5 bg-[#00A652] hover:bg-[#008E46] active:bg-[#00773B] text-white text-[13.5px] font-medium rounded-full inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
              >
                <Plus size={16} strokeWidth={2.2} />
                <span>{t('sales.recordSale')}</span>
              </button>
            </div>
          </div>
        ) : filteredSales.length === 0 ? (
          /* Filter No Match */
          <div className="py-12 text-center my-2 flex flex-col items-center">
            <div className="w-11 h-11 rounded-full bg-[#F1F3F0] flex items-center justify-center text-[#929A95] mb-2.5">
              <SearchX size={20} strokeWidth={1.8} />
            </div>
            <p className="text-[14px] font-semibold text-[#202522] mb-1">
              {t('sales.noMatchingTitle')}
            </p>
            <p className="text-[13px] text-[#68716C] mb-4">
              {t('sales.noMatchingBody')}
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setFilterMethod('all');
              }}
              className="h-9 px-4 bg-white border border-[#E1E6E2] text-[#202522] text-[13px] font-medium rounded-full inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#F4F6F4] transition-colors"
            >
              <span>{t('sales.resetFilters')}</span>
            </button>
          </div>
        ) : (
          <div
            id="recent-sales-list-container"
            className="bg-white rounded-[14px] border border-[#E5E8E5] divide-y divide-[#EEF2EF] shadow-[0_2px_10px_rgba(32,37,34,0.02)] overflow-hidden"
          >
            {filteredSales.map((sale) => {
              const isVoided = sale.status === 'voided';
              const paymentLabel =
                sale.paymentMethod === 'gcash'
                  ? t('common.gcash')
                  : sale.paymentMethod === 'card'
                  ? t('common.card')
                  : t('common.cash');
              return (
                <button
                  key={sale.id || sale.transactionNumber}
                  id={`sale-row-${sale.id}`}
                  type="button"
                  onClick={() => setSelectedTransaction(sale)}
                  className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer transition-colors min-h-[54px] ${
                    isVoided
                      ? 'bg-[#FAFBFB]/70 hover:bg-[#F5F7F6] active:bg-[#EEF1F0]'
                      : 'hover:bg-[#FAFBFB] active:bg-[#F3F5F4]'
                  }`}
                  aria-label={`${sale.transactionNumber}${isVoided ? ` (${t('common.voided')})` : ''}`}
                >
                  {/* Left: Product & Transaction Details */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p
                        className={`text-[14px] font-semibold truncate ${
                          isVoided ? 'text-[#68716C]' : 'text-[#202522]'
                        }`}
                      >
                        {sale.primaryItemName}
                        {sale.items.length > 1 && (
                          <span className="text-[12px] font-normal text-[#8E9791] ml-1.5">
                            {t('common.moreCount', { count: sale.items.length - 1 })}
                          </span>
                        )}
                      </p>
                      {isVoided && (
                        <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-[#FDF0EF] border border-[#F5C6C3] text-[#D94841] text-[10px] font-bold tracking-wide uppercase leading-none">
                          {t('common.voided')}
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-[#68716C] truncate mt-0.5 tabular-nums">
                      {sale.itemCount} {sale.itemCount === 1 ? t('common.unit') : t('common.units')} · {paymentLabel} · {formatPHTDateOnly(getTransactionTimestamp(sale))}
                    </p>
                    {isVoided && sale.voidReason && (
                      <p className="text-[11px] text-[#D94841] mt-0.5 truncate leading-tight">
                        {t('common.reason')} {sale.voidReason}
                      </p>
                    )}
                  </div>

                  {/* Right: Amount */}
                  <div className="text-right shrink-0">
                    <span
                      className={`block text-[14px] font-semibold tabular-nums ${
                        isVoided ? 'text-[#929A95] line-through' : 'text-[#202522]'
                      }`}
                    >
                      {formatCurrency(sale.total)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Transaction Detail Receipt Modal */}
      <TransactionDetailModal
        isOpen={Boolean(activeSelectedTransaction)}
        transaction={activeSelectedTransaction}
        storeName={storeName || activeSelectedTransaction?.storeName}
        tinNumber={activeSelectedTransaction?.tinNumber || effectiveTIN}
        currencySymbol={currencySymbol}
        onClose={() => setSelectedTransaction(null)}
        onVoidSale={onVoidSale}
      />

      {/* Clear Sales History Modal */}
      <AnimatePresence>
        {isClearHistoryModalOpen && (
          <div
            id="clear-sales-modal-backdrop"
            className="fixed inset-0 z-[100] flex items-center justify-center bg-[#202522]/60 backdrop-blur-xs p-4"
          >
            <div
              className="fixed inset-0"
              onClick={() => setIsClearHistoryModalOpen(false)}
              aria-hidden="true"
            />
            <motion.div
              id="clear-sales-modal-dialog"
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="relative z-10 w-full max-w-[360px] bg-white rounded-2xl p-5 shadow-xl border border-[#E1E6E2]"
            >
              {/* Header */}
              <div className="flex items-start justify-between mb-2">
                <div>
                  <h3 className="text-[16px] font-bold text-[#202522]">
                    {t('sales.hideModalTitle')}
                  </h3>
                  <p className="text-[12px] text-[#68716C] mt-0.5">
                    {language === 'fil'
                      ? 'Hindi nabubura sa Estadistika o PDF reports'
                      : 'Does not delete from Stats or PDF reports'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsClearHistoryModalOpen(false)}
                  className="w-7 h-7 rounded-full bg-[#F1F3F0] hover:bg-[#E5E8E4] text-[#68716C] flex items-center justify-center transition-colors cursor-pointer"
                  aria-label={t('common.close')}
                >
                  <X size={15} />
                </button>
              </div>

              <p className="text-[12.5px] leading-relaxed text-[#68716C] mb-4">
                {t('sales.hideModalBody')}
              </p>

              {/* Options */}
              <div className="space-y-1.5 mb-5 select-none">
                <button
                  type="button"
                  onClick={() => setClearRange('older_30')}
                  className={`w-full p-2.5 rounded-xl text-left flex items-center justify-between transition-colors cursor-pointer ${
                    clearRange === 'older_30'
                      ? 'bg-[#E6F6EE] text-[#00A652]'
                      : 'bg-[#F7F9FB] hover:bg-[#F1F3F0] text-[#202522]'
                  }`}
                >
                  <div>
                    <p className="text-[13px] font-semibold">
                      {t('sales.hideOlder30')}
                    </p>
                    <p className="text-[11.5px] text-[#68716C]">
                      {language === 'fil' ? 'Mananatili ang tala ngayong buwan' : 'Preserves this month\'s records'}
                    </p>
                  </div>
                  <span className="text-[12px] font-semibold tabular-nums px-2 py-0.5 rounded-md bg-white/80">
                    {salesOlderThan30.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setClearRange('older_90')}
                  className={`w-full p-2.5 rounded-xl text-left flex items-center justify-between transition-colors cursor-pointer ${
                    clearRange === 'older_90'
                      ? 'bg-[#E6F6EE] text-[#00A652]'
                      : 'bg-[#F7F9FB] hover:bg-[#F1F3F0] text-[#202522]'
                  }`}
                >
                  <div>
                    <p className="text-[13px] font-semibold">
                      {t('sales.hideOlder90')}
                    </p>
                    <p className="text-[11.5px] text-[#68716C]">
                      {language === 'fil' ? 'Mananatili ang huling 3 buwan' : 'Preserves last 3 months'}
                    </p>
                  </div>
                  <span className="text-[12px] font-semibold tabular-nums px-2 py-0.5 rounded-md bg-white/80">
                    {salesOlderThan90.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setClearRange('all')}
                  className={`w-full p-2.5 rounded-xl text-left flex items-center justify-between transition-colors cursor-pointer ${
                    clearRange === 'all'
                      ? 'bg-[#FDF0EE] text-[#D94841]'
                      : 'bg-[#F7F9FB] hover:bg-[#F1F3F0] text-[#202522]'
                  }`}
                >
                  <div>
                    <p className="text-[13px] font-semibold">
                      {t('sales.hideAll')}
                    </p>
                    <p className="text-[11.5px] text-[#68716C]">
                      {language === 'fil' ? 'Alisin lahat sa listahan ng benta' : 'Clear all from Sales page view'}
                    </p>
                  </div>
                  <span className="text-[12px] font-semibold tabular-nums px-2 py-0.5 rounded-md bg-white/80">
                    {visibleSales.length}
                  </span>
                </button>
              </div>

              {/* Actions */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsClearHistoryModalOpen(false)}
                  className="flex-1 h-10 bg-[#F1F3F0] hover:bg-[#E5E8E4] text-[#202522] text-[13px] font-medium rounded-xl transition-colors cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  id="btn-confirm-clear-history"
                  onClick={() => setShowClearBackupReminder(true)}
                  disabled={targetSalesToClear.length === 0}
                  className="flex-1 h-10 bg-[#D94841] hover:bg-[#B83832] active:bg-[#9B2F2A] disabled:opacity-40 disabled:cursor-not-allowed text-white text-[13px] font-semibold rounded-xl transition-colors cursor-pointer shadow-xs"
                >
                  {targetSalesToClear.length === 0
                    ? language === 'fil'
                      ? 'Walang itatago'
                      : 'No sales to clear'
                    : targetSalesToClear.length === 1
                    ? t('sales.hideButton', { count: targetSalesToClear.length })
                    : t('sales.hideButtons', { count: targetSalesToClear.length })}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Backup Reminder before hiding sales */}
      <BackupReminderModal
        isOpen={showClearBackupReminder}
        title={t('sales.backupReminderTitle')}
        description={t('sales.backupReminderBody')}
        destructiveActionLabel={t('sales.hideHistory')}
        onProceed={() => {
          setShowClearBackupReminder(false);
          handleExecuteClearHistory();
        }}
        onCancel={() => setShowClearBackupReminder(false)}
      />
    </motion.div>
  );
};

