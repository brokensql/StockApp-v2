import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Download, Loader2, AlertTriangle, Ban } from 'lucide-react';
import { toast } from 'sonner';
import { SaleTransaction } from '../types';
import { ReceiptTicketCard } from './ReceiptTicketCard';
import { downloadReceiptTicket } from '../utils/downloadReceipt';
import { getStoredTIN } from '../utils/storeProfile';
import { useLanguage } from '../i18n/LanguageContext';

interface TransactionDetailModalProps {
  isOpen: boolean;
  transaction: SaleTransaction | null;
  storeName?: string;
  tinNumber?: string;
  currencySymbol?: string;
  onClose: () => void;
  onVoidSale?: (
    saleId: string,
    reason: string,
    restoreStock: boolean
  ) => boolean | Promise<boolean> | void;
}

export const TransactionDetailModal: React.FC<TransactionDetailModalProps> = ({
  isOpen,
  transaction,
  storeName,
  tinNumber,
  currencySymbol = '₱',
  onClose,
  onVoidSale,
}) => {
  const { t, language } = useLanguage();
  const [isDownloading, setIsDownloading] = useState(false);
  const [showVoidConfirm, setShowVoidConfirm] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [voidReasonError, setVoidReasonError] = useState<string | null>(null);
  const [restoreStock, setRestoreStock] = useState(false);
  const [isVoiding, setIsVoiding] = useState(false);
  const cardContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) {
      setShowVoidConfirm(false);
      setVoidReason('');
      setVoidReasonError(null);
      setRestoreStock(false);
      setIsVoiding(false);
    }
  }, [isOpen, transaction?.id]);

  if (!transaction) return null;

  const isVoided = transaction.status === 'voided';
  const effectiveStoreName = storeName || transaction.storeName;
  const effectiveTIN = tinNumber || transaction.tinNumber || getStoredTIN();

  const handleClose = () => {
    if (isVoiding) return;
    setShowVoidConfirm(false);
    setVoidReason('');
    setVoidReasonError(null);
    setRestoreStock(false);
    onClose();
  };

  const handleDownloadReceipt = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    try {
      const cardEl =
        (cardContainerRef.current?.querySelector('#receipt-ticket-card') as HTMLElement) ||
        cardContainerRef.current;
      const result = await downloadReceiptTicket(
        cardEl,
        transaction,
        transaction.cashTendered,
        transaction.changeAmount,
        effectiveStoreName,
        effectiveTIN,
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

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transaction || isVoided || isVoiding) return;

    const trimmedReason = voidReason.trim();
    if (!trimmedReason) {
      setVoidReasonError(
        language === 'fil'
          ? 'Maglagay ng dahilan para kanselahin ang bentang ito.'
          : 'Please enter a reason to void this sale.'
      );
      return;
    }

    setVoidReasonError(null);
    if (!onVoidSale) {
      setShowVoidConfirm(false);
      onClose();
      return;
    }

    setIsVoiding(true);
    try {
      const ok = await onVoidSale(transaction.id, trimmedReason, restoreStock);
      if (ok !== false) {
        setShowVoidConfirm(false);
        setVoidReason('');
        setRestoreStock(false);
        onClose();
      }
    } finally {
      setIsVoiding(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          id="transaction-modal-backdrop"
          className="fixed inset-0 z-[100] flex flex-col items-center justify-start sm:justify-center bg-[#252825]/70 backdrop-blur-sm p-4 pt-[calc(1.25rem+var(--safe-area-top,env(safe-area-inset-top,16px)))] pb-[calc(3rem+var(--safe-area-bottom,env(safe-area-inset-bottom,28px)))] overflow-y-auto"
        >
          {/* Backdrop Click Dismiss */}
          <div
            className="fixed inset-0"
            onClick={handleClose}
            aria-hidden="true"
          />

          <motion.div
            id="transaction-modal-sheet"
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 16 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-[380px] my-auto flex flex-col items-center"
          >
            {/* Top Close Bar */}
            <div className="w-full flex items-center justify-between mb-2.5 px-1">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-semibold text-white/90 drop-shadow-xs">
                  {t('receipt.title')}
                </span>
                {isVoided && (
                  <span className="px-2 py-0.5 rounded-md bg-[#D94841] text-white text-[10.5px] font-bold tracking-wider uppercase shadow-xs">
                    {t('common.voided')}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={handleClose}
                className="w-8 h-8 rounded-full bg-white/90 hover:bg-white text-[#252825] flex items-center justify-center transition-all cursor-pointer shadow-md active:scale-95"
                aria-label={t('common.close')}
              >
                <X size={17} strokeWidth={2.2} />
              </button>
            </div>

            {/* Authentic Receipt Ticket Card */}
            <div ref={cardContainerRef} className="w-full shadow-2xl rounded-2xl overflow-hidden">
              <ReceiptTicketCard
                transaction={transaction}
                storeName={effectiveStoreName}
                tinNumber={effectiveTIN}
                currencySymbol={currencySymbol}
                enableConfetti={false}
                showAllProducts={true}
              />
            </div>

            {/* Bottom Actions: Download Receipt & Void Sale */}
            <div className="w-full mt-3.5 flex flex-col gap-2">
              <button
                id="btn-download-transaction-receipt"
                type="button"
                onClick={handleDownloadReceipt}
                disabled={isDownloading}
                className="w-full h-12.5 bg-[#00A652] hover:bg-[#008E46] active:bg-[#00773B] active:scale-[0.99] text-white text-[14.5px] font-semibold rounded-full flex items-center justify-center gap-2 transition-all cursor-pointer shadow-[0_4px_14px_rgba(0,166,82,0.25)] disabled:opacity-75 disabled:cursor-not-allowed select-none"
              >
                {isDownloading ? (
                  <>
                    <Loader2 size={18} className="animate-spin text-white" />
                    <span>{t('receipt.saving')}</span>
                  </>
                ) : (
                  <>
                    <Download size={18} strokeWidth={2.2} />
                    <span>{t('receipt.download')}</span>
                  </>
                )}
              </button>

              {isVoided ? (
                <div className="w-full mt-0.5 px-3.5 py-2.5 rounded-xl bg-white/95 border border-[#F5C6C3] text-center">
                  <div className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#D94841]">
                    <Ban size={14} strokeWidth={2.2} />
                    <span>{t('receipt.voidedBanner')}</span>
                  </div>
                  {transaction.voidReason && (
                    <p className="text-[12px] text-[#68716C] mt-0.5 break-words">
                      {t('common.reason')} {transaction.voidReason}
                    </p>
                  )}
                </div>
              ) : (
                onVoidSale && (
                  <button
                    id="btn-void-sale-record"
                    type="button"
                    onClick={() => {
                      setVoidReason('');
                      setVoidReasonError(null);
                      setRestoreStock(false);
                      setShowVoidConfirm(true);
                    }}
                    className="w-auto mx-auto py-2 px-3 text-[#D94841] hover:text-[#B83832] active:text-[#9B2F2A] text-[13px] font-medium transition-colors cursor-pointer select-none text-center"
                  >
                    {t('receipt.voidSale')}
                  </button>
                )
              )}
            </div>
          </motion.div>

          {/* Void Sale Confirmation Pop-up: Centered on screen */}
          {showVoidConfirm && !isVoided && (
            <div
              id="void-sale-confirm-backdrop"
              onClick={(e) => {
                if (e.target === e.currentTarget && !isVoiding) {
                  setShowVoidConfirm(false);
                }
              }}
              className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
            >
              <motion.form
                onSubmit={handleConfirmVoid}
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.94 }}
                transition={{ duration: 0.16 }}
                id="void-sale-confirm-modal"
                className="w-full max-w-[350px] bg-white rounded-2xl p-5 shadow-2xl border border-[#E1E6E2] text-[#202522] flex flex-col"
              >
                <div className="flex items-center gap-2.5 text-[#D94841] mb-2 font-semibold text-[15px]">
                  <div className="w-8 h-8 rounded-full bg-[#FDF0EF] flex items-center justify-center shrink-0">
                    <AlertTriangle size={17} className="text-[#D94841]" />
                  </div>
                  <span>{t('receipt.voidConfirmTitle')} ({transaction.transactionNumber})</span>
                </div>

                <p className="text-[13px] text-[#68716C] mb-3.5 leading-relaxed">
                  {t('receipt.voidConfirmBody')}
                </p>

                <div className="mb-3.5">
                  <label
                    htmlFor="void-reason-input"
                    className="block text-[12px] font-semibold text-[#202522] mb-1.5"
                  >
                    {t('receipt.voidReason')} <span className="text-[#D94841]">*</span>
                  </label>
                  <input
                    id="void-reason-input"
                    type="text"
                    value={voidReason}
                    onChange={(e) => {
                      setVoidReason(e.target.value);
                      if (voidReasonError && e.target.value.trim()) {
                        setVoidReasonError(null);
                      }
                    }}
                    placeholder={t('receipt.voidReasonPlaceholder')}
                    disabled={isVoiding}
                    autoFocus
                    className={`w-full h-10.5 px-3 bg-white border rounded-xl text-[13.5px] text-[#202522] placeholder:text-[#929A95] focus:outline-none transition-colors ${
                      voidReasonError
                        ? 'border-[#D94841] focus:border-[#D94841]'
                        : 'border-[#DCE2DE] focus:border-[#D94841]'
                    }`}
                  />
                  {voidReasonError && (
                    <p id="void-reason-error" className="text-[11.5px] text-[#D94841] mt-1 font-medium">
                      {voidReasonError}
                    </p>
                  )}
                </div>

                <label className="flex items-center gap-2.5 mb-4 text-[13px] text-[#202522] cursor-pointer select-none bg-[#FAFBFB] p-2.5 rounded-xl border border-[#E1E6E2]">
                  <input
                    id="void-restore-stock-checkbox"
                    type="checkbox"
                    checked={restoreStock}
                    onChange={(e) => setRestoreStock(e.target.checked)}
                    disabled={isVoiding}
                    className="w-4 h-4 rounded text-[#00A652] accent-[#00A652] focus:ring-[#00A652] cursor-pointer"
                  />
                  <span>{t('receipt.restoreStock')}</span>
                </label>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowVoidConfirm(false)}
                    disabled={isVoiding}
                    className="flex-1 h-10.5 bg-[#F1F3F0] hover:bg-[#E5E8E4] active:bg-[#DDE1DD] text-[#202522] text-[13.5px] font-medium rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    id="btn-confirm-void-sale"
                    type="submit"
                    disabled={isVoiding}
                    className="flex-1 h-10.5 bg-[#D94841] hover:bg-[#B83832] active:bg-[#9B2F2A] text-white text-[13.5px] font-medium rounded-xl transition-colors cursor-pointer shadow-sm disabled:opacity-60 flex items-center justify-center gap-1.5"
                  >
                    {isVoiding ? (
                      <>
                        <Loader2 size={15} className="animate-spin" />
                        <span>{t('receipt.voiding')}</span>
                      </>
                    ) : (
                      <span>{t('receipt.voidSale')}</span>
                    )}
                  </button>
                </div>
              </motion.form>
            </div>
          )}
        </div>
      )}
    </AnimatePresence>
  );
};
