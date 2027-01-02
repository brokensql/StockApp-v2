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
import { useLanguage } from '../i18n/LanguageContext';
import type { TranslationKey } from '../i18n/translations';

interface SalesReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  sales: SaleTransaction[];
  userProfile?: UserProfile;
  initialPeriod?: ReportPeriod;
}

const PERIOD_OPTIONS: { id: ReportPeriod; labelKey: TranslationKey }[] = [
  { id: 'day', labelKey: 'report.periodToday' },
  { id: 'week', labelKey: 'report.periodWeek' },
  { id: 'month', labelKey: 'report.periodMonth' },
  { id: 'year', labelKey: 'report.periodYear' },
  { id: 'all', labelKey: 'report.periodAll' },
];

export const SalesReportModal: React.FC<SalesReportModalProps> = ({
  isOpen,
  onClose,
  products,
  sales,
  userProfile,
  initialPeriod = 'month',
}) => {
  const { t, language } = useLanguage();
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
    const safe = typeof val === 'number' && !isNaN(val) ? Math.round(val) : 0;
    const sign = safe < 0 ? '-' : '';
    return `${sign}${currencySymbol}${Math.abs(safe).toLocaleString('en-PH', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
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
        toast.success(t('report.exported'));
        onClose();
      } else {
        toast.error(result.error || t('report.exportError'));
      }
    } catch {
      toast.error(t('report.exportError'));
    } finally {
      setIsGenerating(false);
    }
  };

  const netValueClass = !preview.hasIncomeBasis
    ? 'text-[#68716C]'
    : preview.netIncome < 0
    ? 'text-[#D94841]'
    : 'text-[#00A652]';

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
                <div className="w-9 h-9 rounded-full bg-[#E6F6EE] text-[#00A652] flex items-center justify-center shrink-0">
                  <FileText size={18} strokeWidth={2.2} />
                </div>
                <div className="min-w-0">
                  <h2
                    id="sales-report-modal-title"
                    className="text-[16.5px] font-bold text-[#202522] leading-tight truncate"
                  >
                    {t('report.title')}
                  </h2>
                  <p className="text-[12px] text-[#68716C] leading-tight mt-0.5">
                    {t('report.subtitle')}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                disabled={isGenerating}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#68716C] hover:text-[#202522] hover:bg-[#F3F5F4] transition-colors cursor-pointer disabled:opacity-50"
                aria-label={t('common.close')}
              >
                <X size={18} strokeWidth={2.2} />
              </button>
            </div>

            {/* Body */}
            <div className="px-5 py-4 space-y-4">
              {/* Period Selector */}
              <div>
                <span className="block text-[12px] font-semibold text-[#68716C] mb-2">
                  {t('report.period')}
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
                            ? 'bg-[#00A652] text-white shadow-xs'
                            : 'text-[#68716C] hover:text-[#202522]'
                        }`}
                      >
                        {t(opt.labelKey)}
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
                    <span className="block text-[11px] font-bold text-[#00A652] uppercase tracking-wide">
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
                      {t('report.revenue')}
                    </span>
                    <span className="block text-[13.5px] font-bold text-[#202522] tabular-nums truncate mt-0.5">
                      {formatMoney(preview.totalRevenue)}
                    </span>
                    <span className="block text-[10px] text-[#838C87] tabular-nums mt-0.5">
                      {preview.transactionCount} {preview.transactionCount === 1 ? t('common.sale') : t('common.sales')} • {preview.itemsSold} {t('common.units')}
                    </span>
                  </div>
                  <div className="bg-white rounded-xl border border-[#E5E8E5] px-3 py-2">
                    <span className="block text-[10.5px] font-medium text-[#68716C]">
                      {t('report.grossIncome')}
                    </span>
                    <span
                      className={`block text-[13.5px] font-bold tabular-nums truncate mt-0.5 ${grossValueClass}`}
                    >
                      {preview.hasTrackedIncome ? formatMoney(preview.grossIncome) : '—'}
                    </span>
                    <span className="block text-[10px] text-[#838C87] truncate mt-0.5">
                      {!preview.hasTrackedIncome
                        ? language === 'fil'
                          ? 'Magdagdag ng puhunan'
                          : 'Add original price'
                        : preview.trackedUnits < preview.totalIncomeUnits
                        ? language === 'fil'
                          ? `${preview.trackedUnits} sa ${preview.totalIncomeUnits} na piraso`
                          : `${preview.trackedUnits} of ${preview.totalIncomeUnits} units tracked`
                        : `${preview.grossMarginPct}% margin`}
                    </span>
                  </div>
                  <div className="bg-white rounded-xl border border-[#E5E8E5] px-3 py-2">
                    <span className="block text-[10.5px] font-medium text-[#68716C]">
                      {t('report.expenses')}
                    </span>
                    <span className="block text-[13.5px] font-bold text-[#202522] tabular-nums truncate mt-0.5">
                      {formatMoney(preview.totalExpenses)}
                    </span>
                    <span className="block text-[10px] text-[#838C87] tabular-nums mt-0.5">
                      {preview.expensesCount}{' '}
                      {language === 'fil'
                        ? 'gastos'
                        : preview.expensesCount === 1
                        ? 'entry'
                        : 'entries'}
                    </span>
                  </div>
                  <div className="bg-white rounded-xl border border-[#E5E8E5] px-3 py-2">
                    <span className="block text-[10.5px] font-medium text-[#68716C]">
                      {t('report.netIncome')}
                    </span>
                    <span
                      className={`block text-[13.5px] font-bold tabular-nums truncate mt-0.5 ${netValueClass}`}
                    >
                      {preview.hasIncomeBasis ? formatMoney(preview.netIncome) : '—'}
                    </span>
                    <span className="block text-[10px] text-[#838C87] truncate mt-0.5">
                      {language === 'fil' ? 'Kita bawas gastos' : 'Gross minus expenses'}
                    </span>
                  </div>
                </div>

                {/* Snapshot Details */}
                <div className="space-y-1 pt-0.5 text-[11.5px] text-[#68716C]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      {t('report.topItem')}{' '}
                      <strong className="font-semibold text-[#202522]">
                        {preview.topProductName || (language === 'fil' ? 'Wala pa' : 'None in period')}
                      </strong>
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {t('report.stock')} <strong className="text-[#00A652]">{preview.inStockCount}</strong> /{' '}
                      <strong className="text-[#E5A020]">{preview.lowStockCount}</strong> /{' '}
                      <strong className="text-[#D94841]">{preview.outOfStockCount}</strong>
                    </span>
                  </div>
                  {(preview.voidedCount > 0 || preview.unpaidLoansCount > 0) && (
                    <div className="flex items-center justify-between gap-2 tabular-nums text-[11px]">
                      {preview.unpaidLoansCount > 0 ? (
                        <span>
                          {t('report.unpaidLoans')}{' '}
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
                          {t('report.voided')}{' '}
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
                  {(language === 'fil'
                    ? [
                        'Kabuuang at netong kita',
                        'Detalye ng mga gastos',
                        'Tsart at mabentang produkto',
                        'Target, utang at stock',
                        'Paraan ng bayad at halo',
                        'Transaksyon at kinansela',
                      ]
                    : [
                        'Gross & net income',
                        'Expenses breakdown',
                        'Charts & top products',
                        'Goals, loans & restock',
                        'Payment & inventory mix',
                        'Transactions & voids',
                      ]
                  ).map((item) => (
                    <div key={item} className="flex items-center gap-1.5">
                      <Check size={12.5} strokeWidth={2.5} className="text-[#00A652] shrink-0" />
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
                className="w-full h-12 rounded-full bg-[#00A652] hover:bg-[#008E46] active:bg-[#00773B] active:scale-[0.99] text-white font-semibold text-[14.5px] flex items-center justify-center gap-2 shadow-[0_4px_14px_rgba(0,166,82,0.25)] transition-all cursor-pointer disabled:opacity-60"
              >
                {isGenerating ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    <span>{t('report.generatingPdf')}</span>
                  </>
                ) : (
                  <>
                    <Download size={18} strokeWidth={2.2} />
                    <span>{t('report.downloadPdf')}</span>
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
