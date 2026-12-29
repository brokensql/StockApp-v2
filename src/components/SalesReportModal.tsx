import React, { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { FileText, Download, X, Loader2, Check } from 'lucide-react';
import { toast } from 'sonner';
import { Product, SaleTransaction, UserProfile } from '../types';
import {
  ReportPeriod,
  getSalesReportPreview,
  generateAndDownloadSalesReportPdf,
} from '../utils/generateSalesReportPdf';
import { getCurrencySymbol } from '../utils/currency';

interface SalesReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  sales: SaleTransaction[];
  userProfile?: UserProfile;
  initialPeriod?: ReportPeriod;
}

const PERIOD_OPTIONS: { id: ReportPeriod; label: string }[] = [
  { id: 'day', label: 'Today' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
  { id: 'all', label: 'All' },
];

export const SalesReportModal: React.FC<SalesReportModalProps> = ({
  isOpen,
  onClose,
  products,
  sales,
  userProfile,
  initialPeriod = 'month',
}) => {
  const [selectedPeriod, setSelectedPeriod] = useState<ReportPeriod>(initialPeriod);
  const [isGenerating, setIsGenerating] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSelectedPeriod(initialPeriod);
    }
  }, [isOpen, initialPeriod]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isGenerating) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isGenerating, onClose]);

  const preview = useMemo(
    () =>
      getSalesReportPreview({
        period: selectedPeriod,
        products,
        sales,
        userProfile,
      }),
    // Re-read localStorage-backed expenses, loans, and goals each time the modal opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isOpen, selectedPeriod, products, sales, userProfile]
  );

  const currencySymbol = getCurrencySymbol(userProfile?.currency);
  const formatMoney = (val: number) => {
    const safe = typeof val === 'number' && !isNaN(val) ? val : 0;
    const sign = safe < 0 ? '-' : '';
    return `${sign}${currencySymbol}${Math.abs(safe).toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  const handleDownload = async () => {
    if (isGenerating) return;
    setIsGenerating(true);
    try {
      const result = await generateAndDownloadSalesReportPdf({
        period: selectedPeriod,
        products,
        sales,
        userProfile,
      });

      if (result.success) {
        toast.success(result.message || 'Sales report PDF downloaded!');
        onClose();
      } else {
        toast.error(result.error || 'Could not generate PDF report.');
      }
    } catch {
      toast.error('Something went wrong while generating the PDF.');
    } finally {
      setIsGenerating(false);
    }
  };

  const netValueClass = !preview.hasIncomeBasis
    ? 'text-[#68716C]'
    : preview.netIncome < 0
    ? 'text-[#D94841]'
    : 'text-[#2F7D32]';

  const grossValueClass = !preview.hasTrackedIncome
    ? 'text-[#68716C]'
    : preview.grossIncome < 0
    ? 'text-[#D94841]'
    : 'text-[#202522]';

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sales-report-modal-title"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => !isGenerating && onClose()}
            className="fixed inset-0 bg-black/40 backdrop-blur-[2px]"
          />

          {/* Modal Sheet */}
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            className="relative z-10 w-full max-w-[430px] bg-white rounded-t-[26px] sm:rounded-[26px] border border-[#E1E6E2] shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 pt-5 pb-3.5 flex items-center justify-between border-b border-[#F1F3F0]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-[#E8F3E8] text-[#2F7D32] flex items-center justify-center shrink-0">
                  <FileText size={18} strokeWidth={2.2} />
                </div>
                <div className="min-w-0">
                  <h2
                    id="sales-report-modal-title"
                    className="text-[16.5px] font-bold text-[#202522] leading-tight truncate"
                  >
                    Sales & Financial Report (PDF)
                  </h2>
                  <p className="text-[12px] text-[#68716C] leading-tight mt-0.5">
                    A4 summary with income, charts & store data
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                disabled={isGenerating}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#68716C] hover:text-[#202522] hover:bg-[#F3F5F4] transition-colors cursor-pointer disabled:opacity-50"
                aria-label="Close modal"
              >
                <X size={18} strokeWidth={2.2} />
              </button>
            </div>

            {/* Body */}
            <div className="px-5 py-4 space-y-4">
              {/* Period Selector */}
              <div>
                <span className="block text-[12px] font-semibold text-[#68716C] mb-2">
                  Report period
                </span>
                <div className="grid grid-cols-5 gap-1.5 bg-[#F4F6F4] p-1 rounded-full border border-[#E5E8E5]">
                  {PERIOD_OPTIONS.map((opt) => {
                    const isActive = selectedPeriod === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSelectedPeriod(opt.id)}
                        className={`h-8 rounded-full text-[12px] font-semibold transition-all cursor-pointer ${
                          isActive
                            ? 'bg-[#2F7D32] text-white shadow-xs'
                            : 'text-[#68716C] hover:text-[#202522]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live Document Preview Summary */}
              <div className="bg-[#F7F9FB] border border-[#E1E6E2] rounded-[20px] p-4 space-y-3">
                <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[#E5E8E5]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-bold text-[#202522] truncate">
                      {preview.storeName}
                    </p>
                    {preview.tinNumber && (
                      <p className="text-[11px] font-mono text-[#68716C] mt-0.5">
                        TIN: {preview.tinNumber}
                      </p>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-[11px] font-bold text-[#2F7D32] uppercase tracking-wide">
                      {preview.periodLabel}
                    </span>
                    <span className="block text-[11px] text-[#68716C] mt-0.5">
                      {preview.dateRangeLabel}
                    </span>
                  </div>
                </div>

                {/* Financial Figures (2x2 Grid) */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-white rounded-xl border border-[#E5E8E5] px-3 py-2">
                    <span className="block text-[10.5px] font-medium text-[#68716C]">
                      Revenue
                    </span>
                    <span className="block text-[13.5px] font-bold text-[#202522] tabular-nums truncate mt-0.5">
                      {formatMoney(preview.totalRevenue)}
                    </span>
                    <span className="block text-[10px] text-[#838C87] tabular-nums mt-0.5">
                      {preview.transactionCount} {preview.transactionCount === 1 ? 'sale' : 'sales'} • {preview.itemsSold} units
                    </span>
                  </div>
                  <div className="bg-white rounded-xl border border-[#E5E8E5] px-3 py-2">
                    <span className="block text-[10.5px] font-medium text-[#68716C]">
                      Gross income
                    </span>
                    <span
                      className={`block text-[13.5px] font-bold tabular-nums truncate mt-0.5 ${grossValueClass}`}
                    >
                      {preview.hasTrackedIncome ? formatMoney(preview.grossIncome) : '—'}
                    </span>
                    <span className="block text-[10px] text-[#838C87] truncate mt-0.5">
                      {!preview.hasTrackedIncome
                        ? 'Add original price'
                        : preview.trackedUnits < preview.totalIncomeUnits
                        ? `${preview.trackedUnits} of ${preview.totalIncomeUnits} units tracked`
                        : `${preview.grossMarginPct}% margin`}
                    </span>
                  </div>
                  <div className="bg-white rounded-xl border border-[#E5E8E5] px-3 py-2">
                    <span className="block text-[10.5px] font-medium text-[#68716C]">
                      Expenses
                    </span>
                    <span className="block text-[13.5px] font-bold text-[#202522] tabular-nums truncate mt-0.5">
                      {formatMoney(preview.totalExpenses)}
                    </span>
                    <span className="block text-[10px] text-[#838C87] tabular-nums mt-0.5">
                      {preview.expensesCount} {preview.expensesCount === 1 ? 'entry' : 'entries'}
                    </span>
                  </div>
                  <div className="bg-white rounded-xl border border-[#E5E8E5] px-3 py-2">
                    <span className="block text-[10.5px] font-medium text-[#68716C]">
                      Net income
                    </span>
                    <span
                      className={`block text-[13.5px] font-bold tabular-nums truncate mt-0.5 ${netValueClass}`}
                    >
                      {preview.hasIncomeBasis ? formatMoney(preview.netIncome) : '—'}
                    </span>
                    <span className="block text-[10px] text-[#838C87] truncate mt-0.5">
                      Gross minus expenses
                    </span>
                  </div>
                </div>

                {/* Snapshot Details */}
                <div className="space-y-1 pt-0.5 text-[11.5px] text-[#68716C]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      Top item:{' '}
                      <strong className="font-semibold text-[#202522]">
                        {preview.topProductName || 'None in period'}
                      </strong>
                    </span>
                    <span className="shrink-0 tabular-nums">
                      Stock: <strong className="text-[#2F7D32]">{preview.inStockCount}</strong> /{' '}
                      <strong className="text-[#E5A020]">{preview.lowStockCount}</strong> /{' '}
                      <strong className="text-[#D94841]">{preview.outOfStockCount}</strong>
                    </span>
                  </div>
                  {(preview.voidedCount > 0 || preview.unpaidLoansCount > 0) && (
                    <div className="flex items-center justify-between gap-2 tabular-nums text-[11px]">
                      {preview.unpaidLoansCount > 0 ? (
                        <span>
                          Unpaid loans:{' '}
                          <strong className="font-semibold text-[#C2780C]">
                            {formatMoney(preview.unpaidLoansTotal)}
                          </strong>{' '}
                          ({preview.unpaidLoansCount})
                        </span>
                      ) : (
                        <span />
                      )}
                      {preview.voidedCount > 0 && (
                        <span>
                          Voided:{' '}
                          <strong className="font-semibold text-[#D94841]">
                            {preview.voidedCount}
                          </strong>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Sections Included */}
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-2 border-t border-[#E5E8E5] text-[11.5px] text-[#49524D]">
                  {[
                    'Gross & net income',
                    'Expenses breakdown',
                    'Charts & top products',
                    'Goals, loans & restock',
                    'Payment & inventory mix',
                    'Transactions & voids',
                  ].map((item) => (
                    <div key={item} className="flex items-center gap-1.5">
                      <Check size={12.5} strokeWidth={2.5} className="text-[#2F7D32] shrink-0" />
                      <span className="truncate">{item}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer Action */}
            <div
              className="px-5 pt-1 pb-5"
              style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 20px))' }}
            >
              <button
                type="button"
                id="btn-download-sales-pdf"
                onClick={handleDownload}
                disabled={isGenerating}
                className="w-full h-12 rounded-full bg-[#2F7D32] hover:bg-[#256B29] active:bg-[#1E5A22] active:scale-[0.99] text-white font-semibold text-[14.5px] flex items-center justify-center gap-2 shadow-[0_4px_14px_rgba(47,125,50,0.25)] transition-all cursor-pointer disabled:opacity-60"
              >
                {isGenerating ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    <span>Generating PDF...</span>
                  </>
                ) : (
                  <>
                    <Download size={18} strokeWidth={2.2} />
                    <span>Download PDF Report</span>
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
