import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Trash2, Search, X, Plus } from 'lucide-react';
import { toast } from 'sonner';
import loanPersonImg from '../assets/images/loan-person.webp';
import { LoanEntry, LoanPayment } from '../types';
import { LOANS_STORAGE_KEY } from '../utils/storageKeys';
import { useLanguage } from '../i18n/LanguageContext';

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function getPaidAmount(loan: LoanEntry): number {
  if (loan.payments && loan.payments.length > 0) {
    const sum = loan.payments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
    return Math.min(loan.amount, roundMoney(sum));
  }
  return loan.isPaid ? loan.amount : 0;
}

function getRemainingAmount(loan: LoanEntry): number {
  return Math.max(0, roundMoney(loan.amount - getPaidAmount(loan)));
}

function isLoanFullyPaid(loan: LoanEntry): boolean {
  return getRemainingAmount(loan) <= 0.001;
}

function formatTodayLabel(): string {
  return new Date().toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
}

function loadLoans(): LoanEntry[] {
  try {
    const raw = localStorage.getItem(LOANS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

interface LoansScreenProps {
  currencySymbol: string;
}

export const LoansScreen: React.FC<LoansScreenProps> = ({
  currencySymbol,
}) => {
  const { t, language } = useLanguage();
  const [loans, setLoans] = useState<LoanEntry[]>(loadLoans);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [selectedLoanId, setSelectedLoanId] = useState<string | null>(null);
  const [partialAmount, setPartialAmount] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loanToDelete, setLoanToDelete] = useState<LoanEntry | null>(null);

  const selectedLoan = useMemo(
    () => (selectedLoanId ? loans.find((l) => l.id === selectedLoanId) ?? null : null),
    [loans, selectedLoanId]
  );

  const persistLoans = (next: LoanEntry[]) => {
    setLoans(next);
    try {
      localStorage.setItem(LOANS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const closeAddModal = () => {
    setIsAddModalOpen(false);
    setCustomerName('');
    setAmount('');
    setNote('');
  };

  const closeDetailModal = () => {
    setSelectedLoanId(null);
    setPartialAmount('');
  };

  useEffect(() => {
    if (!isAddModalOpen && !selectedLoanId && !loanToDelete) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (loanToDelete) setLoanToDelete(null);
        else if (selectedLoanId) closeDetailModal();
        else if (isAddModalOpen) closeAddModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAddModalOpen, selectedLoanId, loanToDelete]);

  const handleAddLoan = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customerName.trim();
    const numericAmount = roundMoney(Number(amount));
    if (!trimmed) {
      toast.error(t('loans.nameRequired'));
      return;
    }
    if (isNaN(numericAmount) || numericAmount <= 0) {
      toast.error(t('loans.amountInvalid'));
      return;
    }

    const entry: LoanEntry = {
      id: `loan-${Date.now()}`,
      customerName: trimmed,
      amount: numericAmount,
      note: note.trim() || undefined,
      createdAt: formatTodayLabel(),
      isPaid: false,
      payments: [],
    };
    persistLoans([entry, ...loans]);
    closeAddModal();
    toast.success(t('loans.added'));
  };

  const recordPayment = (loanId: string, rawPayment: number) => {
    const paymentAmount = roundMoney(rawPayment);
    const target = loans.find((l) => l.id === loanId);
    if (!target) return;

    const remaining = getRemainingAmount(target);
    if (isNaN(paymentAmount) || paymentAmount <= 0) {
      toast.error(t('loans.amountInvalid'));
      return;
    }
    if (paymentAmount > remaining + 0.001) {
      toast.error(
        language === 'fil'
          ? `Lampas ang halaga sa natitirang balanse (${formatMoney(remaining)})`
          : `Amount exceeds remaining balance (${formatMoney(remaining)})`
      );
      return;
    }

    const existingPayments = target.payments ?? [];
    const newPayment: LoanPayment = {
      id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      amount: Math.min(paymentAmount, remaining),
      paidAt: formatTodayLabel(),
    };
    const nextPayments = [...existingPayments, newPayment];
    const nextPaidSum = nextPayments.reduce((sum, p) => sum + p.amount, 0);
    const fullyPaid = roundMoney(target.amount - nextPaidSum) <= 0.001;

    persistLoans(
      loans.map((l) =>
        l.id === loanId ? { ...l, payments: nextPayments, isPaid: fullyPaid } : l
      )
    );
    setPartialAmount('');
    toast.success(
      fullyPaid
        ? t('loans.paidInFull')
        : language === 'fil'
        ? `Naitala ang ${formatMoney(newPayment.amount)}`
        : `Recorded ${formatMoney(newPayment.amount)}`
    );
  };

  const handlePartialSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLoan) return;
    recordPayment(selectedLoan.id, Number(partialAmount));
  };

  const handleMarkPaidInFull = (loan: LoanEntry) => {
    const remaining = getRemainingAmount(loan);
    if (remaining <= 0) return;
    recordPayment(loan.id, remaining);
  };

  const removePayment = (loanId: string, paymentId: string) => {
    persistLoans(
      loans.map((l) => {
        if (l.id !== loanId) return l;
        const nextPayments = (l.payments ?? []).filter((p) => p.id !== paymentId);
        const nextPaidSum = nextPayments.reduce((sum, p) => sum + p.amount, 0);
        const fullyPaid = roundMoney(l.amount - nextPaidSum) <= 0.001;
        return { ...l, payments: nextPayments, isPaid: fullyPaid };
      })
    );
    toast.success(t('loans.paymentUndone'));
  };

  const reopenLegacyPaidLoan = (loanId: string) => {
    persistLoans(
      loans.map((l) => (l.id === loanId ? { ...l, isPaid: false, payments: [] } : l))
    );
    toast.success(language === 'fil' ? 'Minarkahang hindi pa bayad' : 'Marked as unpaid');
  };

  const togglePaid = (loan: LoanEntry) => {
    if (!isLoanFullyPaid(loan)) {
      handleMarkPaidInFull(loan);
      return;
    }

    // Protect multi-entry partial payment history from accidental 1-tap wipe
    if (loan.payments && loan.payments.length > 1) {
      setSelectedLoanId(loan.id);
      return;
    }

    reopenLegacyPaidLoan(loan.id);
  };

  const deleteLoan = (id: string) => {
    persistLoans(loans.filter((loan) => loan.id !== id));
    if (selectedLoanId === id) closeDetailModal();
    toast.success(t('loans.deleted'));
  };

  const unpaidTotal = useMemo(
    () => roundMoney(loans.reduce((sum, l) => sum + getRemainingAmount(l), 0)),
    [loans]
  );

  const paidTotal = useMemo(
    () => roundMoney(loans.reduce((sum, l) => sum + getPaidAmount(l), 0)),
    [loans]
  );

  const filteredLoans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return loans;
    return loans.filter((l) => {
      const matchName = l.customerName.toLowerCase().includes(q);
      const matchNote = l.note?.toLowerCase().includes(q) ?? false;
      return matchName || matchNote;
    });
  }, [loans, searchQuery]);

  const formatMoney = (val: number) =>
    `${currencySymbol}${Math.round(val).toLocaleString('en-PH', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })}`;

  const selectedPaid = selectedLoan ? getPaidAmount(selectedLoan) : 0;
  const selectedRemaining = selectedLoan ? getRemainingAmount(selectedLoan) : 0;
  const selectedProgress =
    selectedLoan && selectedLoan.amount > 0
      ? Math.min(100, Math.round((selectedPaid / selectedLoan.amount) * 100))
      : 0;
  const selectedIsFullyPaid = selectedLoan ? isLoanFullyPaid(selectedLoan) : false;

  return (
    <motion.div
      id="loans-screen-view"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="w-full px-5 pt-3 flex flex-col gap-4"
      style={{
        paddingBottom: 'calc(5.75rem + var(--safe-area-bottom, env(safe-area-inset-bottom, 0px)))',
      }}
    >
      {/* Search Bar + Add Loan Button (matches Inventory layout) */}
      <div className="flex items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-[#68716C]">
            <Search size={19} strokeWidth={2} />
          </div>
          <input
            id="loans-search-input"
            type="text"
            placeholder={t('loans.searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-12 sm:h-12.5 pl-11.5 pr-11 bg-white border border-[#E1E6E2] rounded-full text-[14.5px] text-[#202522] placeholder:text-[#68716C]/60 focus:outline-none focus:border-[#00A652] focus:ring-2 focus:ring-inset focus:ring-[#00A652]/25 shadow-[0_2px_6px_rgba(32,37,34,0.02)] transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 flex items-center justify-center cursor-pointer transition-colors"
              aria-label={language === 'fil' ? 'Burahin ang paghahanap' : 'Clear search'}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <button
          id="btn-add-loan"
          type="button"
          onClick={() => setIsAddModalOpen(true)}
          aria-label={t('loans.newLoan')}
          title={t('loans.newLoan')}
          className="h-12 sm:h-12.5 px-3.5 rounded-full bg-white/95 hover:bg-white active:scale-95 border border-[#E1E6E2] shadow-[0_2px_8px_rgba(32,37,34,0.06),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-sm text-[#202522] inline-flex items-center gap-1.5 cursor-pointer transition-all shrink-0"
        >
          <Plus size={16} strokeWidth={2.4} className="shrink-0" />
          <img
            src={loanPersonImg}
            alt=""
            aria-hidden="true"
            draggable={false}
            decoding="async"
            className="w-[22px] h-[28px] object-contain pointer-events-none select-none shrink-0"
          />
        </button>
      </div>

      {/* Separate Summary Cards (Unpaid balance & Collected) */}
      <section
        id="loans-summary-card"
        className="grid grid-cols-2 gap-3"
      >
        <div
          id="loans-unpaid-card"
          className="bg-white border border-[#E5E8E5] rounded-[14px] px-4 sm:px-5 py-4.5 sm:py-5 min-h-[104px] sm:min-h-[112px] shadow-[0_2px_10px_rgba(32,37,34,0.02)] flex flex-col justify-between min-w-0"
        >
          <span className="block text-[12.5px] sm:text-[13px] font-medium text-[#68716C] leading-tight">
            {t('loans.unpaidBalance')}
          </span>
          <span className="block text-[24px] sm:text-[26px] font-bold text-[#202522] tracking-[-0.025em] leading-tight tabular-nums truncate">
            {formatMoney(unpaidTotal)}
          </span>
        </div>
        <div
          id="loans-collected-card"
          className="bg-white border border-[#E5E8E5] rounded-[14px] px-4 sm:px-5 py-4.5 sm:py-5 min-h-[104px] sm:min-h-[112px] shadow-[0_2px_10px_rgba(32,37,34,0.02)] flex flex-col justify-between min-w-0"
        >
          <span className="block text-[12.5px] sm:text-[13px] font-medium text-[#68716C] leading-tight">
            {t('loans.collected')}
          </span>
          <span className="block text-[24px] sm:text-[26px] font-bold text-black tracking-[-0.025em] leading-tight tabular-nums truncate">
            {formatMoney(paidTotal)}
          </span>
        </div>
      </section>

      {/* Borrowers List Section */}
      <section className="space-y-3 pt-1">
        <h2 className="text-[16.5px] font-bold text-[#202522]">
          {t('loans.borrowers')}
        </h2>

        {/* Unboxed Empty State or Single Hairline-Divided List */}
        {filteredLoans.length === 0 ? (
          <div className="py-16 px-4 text-center flex flex-col items-center">
            <p className="text-[14.5px] font-semibold text-[#202522]">
              {loans.length === 0 ? t('loans.emptyTitle') : t('loans.noMatchTitle')}
            </p>
            <p className="text-[12.5px] text-[#68716C] mt-1 max-w-[260px] leading-relaxed">
              {loans.length === 0
                ? t('loans.emptyBody')
                : t('loans.noMatchBody')}
            </p>
          </div>
        ) : (
          <div className="bg-white rounded-[14px] border border-[#E5E8E5] divide-y divide-[#EEF2EF] shadow-[0_2px_10px_rgba(32,37,34,0.02)]">
            {filteredLoans.map((loan) => {
              const paidAmt = getPaidAmount(loan);
              const remainingAmt = getRemainingAmount(loan);
              const fullyPaid = isLoanFullyPaid(loan);
              const isPartial = paidAmt > 0 && !fullyPaid;
              const progressPct =
                loan.amount > 0 ? Math.min(100, Math.round((paidAmt / loan.amount) * 100)) : 0;

              return (
                <div
                  key={loan.id}
                  className="flex items-center px-4 py-3 gap-2"
                >
                  {/* 1-tap quick paid/unpaid checkmark */}
                  <button
                    type="button"
                    onClick={() => togglePaid(loan)}
                    className="w-9 h-11 -ml-1.5 flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label={
                      fullyPaid
                        ? language === 'fil'
                          ? `Markahang hindi pa bayad ang utang ni ${loan.customerName}`
                          : `Mark loan for ${loan.customerName} as unpaid`
                        : language === 'fil'
                        ? `Markahang bayad na nang buo ang utang ni ${loan.customerName}`
                        : `Mark loan for ${loan.customerName} as paid in full`
                    }
                  >
                    <span
                      className={`w-[22px] h-[22px] rounded-[6px] border-[1.5px] flex items-center justify-center transition-colors ${
                        fullyPaid
                          ? 'bg-[#00A652] border-[#00A652] text-white'
                          : isPartial
                          ? 'border-[#00A652] bg-[#E6F6EE] text-transparent'
                          : 'border-[#C6D0C8] bg-white text-transparent'
                      }`}
                    >
                      {fullyPaid ? (
                        <Check size={12.5} strokeWidth={2.75} />
                      ) : isPartial ? (
                        <span className="w-2 h-2 rounded-[2px] bg-[#00A652]" />
                      ) : null}
                    </span>
                  </button>

                  {/* Tapping borrower opens partial payment & history sheet */}
                  <button
                    type="button"
                    onClick={() => {
                      setPartialAmount('');
                      setSelectedLoanId(loan.id);
                    }}
                    className="flex items-center justify-between gap-3 flex-1 min-w-0 text-left cursor-pointer min-h-[44px] py-0.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-[14px] font-semibold truncate ${
                          fullyPaid ? 'line-through text-[#68716C]' : 'text-[#202522]'
                        }`}
                      >
                        {loan.customerName}
                      </p>
                      <p className="text-[12px] text-[#68716C] truncate mt-0.5 tabular-nums">
                        {isPartial
                          ? `${formatMoney(paidAmt)} ${t('common.paid')} · ${loan.note ? `${loan.note} · ` : ''}${loan.createdAt}`
                          : loan.note
                          ? `${loan.note} · ${loan.createdAt}`
                          : loan.createdAt}
                      </p>
                      {isPartial && (
                        <div className="mt-1.5 h-[2.5px] w-full max-w-[140px] rounded-full bg-[#EAEFEA] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#00A652] transition-all duration-300"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={`block text-[14px] font-semibold tabular-nums ${
                          fullyPaid ? 'text-[#68716C] line-through' : 'text-[#202522]'
                        }`}
                      >
                        {formatMoney(fullyPaid ? loan.amount : remainingAmt)}
                      </span>
                      {isPartial && (
                        <span className="block text-[11px] text-[#8E9791] tabular-nums">
                          {t('common.left')}
                        </span>
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setLoanToDelete(loan)}
                    className="w-9 h-10 -mr-1.5 rounded-xl hover:bg-red-50 text-[#9AA49E] hover:text-[#D94841] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                    aria-label={language === 'fil' ? `Alisin ang utang ni ${loan.customerName}` : `Remove loan for ${loan.customerName}`}
                  >
                    <Trash2 size={15.5} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Add Loan Bottom Sheet / Modal */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isAddModalOpen && (
              <div
                id="add-loan-modal-backdrop"
                className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#252825]/40 backdrop-blur-xs p-0 sm:p-4"
                role="dialog"
                aria-modal="true"
                aria-labelledby="add-loan-modal-title"
              >
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="absolute inset-0"
                  onClick={closeAddModal}
                  aria-hidden="true"
                />

                <motion.div
                  id="add-loan-modal-sheet"
                  initial={{ opacity: 0, y: 40 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 40 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className="relative w-full max-w-[430px] bg-white rounded-t-[28px] sm:rounded-[28px] shadow-2xl px-5 pt-3"
                  style={{
                    paddingBottom:
                      'calc(1.5rem + var(--safe-area-bottom, env(safe-area-inset-bottom, 0px)))',
                  }}
                >
                  <div className="w-10 h-1 rounded-full bg-[#DCE2DE] mx-auto mb-3 sm:hidden" />

                  <div className="flex items-center justify-between mb-5">
                    <h2
                      id="add-loan-modal-title"
                      className="text-[17px] font-bold text-[#202522]"
                    >
                      {t('loans.newLoan')}
                    </h2>
                    <button
                      type="button"
                      onClick={closeAddModal}
                      className="w-9 h-9 -mr-1.5 rounded-full hover:bg-[#F1F4F2] text-[#68716C] hover:text-[#202522] flex items-center justify-center cursor-pointer transition-colors"
                      aria-label={t('common.close')}
                    >
                      <X size={18} />
                    </button>
                  </div>

                  <form onSubmit={handleAddLoan} className="space-y-4">
                    <div>
                      <label
                        htmlFor="loan-customer-name"
                        className="block text-[12.5px] font-medium text-[#68716C] mb-1.5"
                      >
                        {t('loans.customerName')}
                      </label>
                      <input
                        id="loan-customer-name"
                        type="text"
                        autoFocus
                        placeholder={t('loans.customerPlaceholder')}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        className="w-full h-12 px-4 rounded-xl bg-[#F4F6F5] text-[14.5px] text-[#202522] placeholder:text-[#8E9791] transition-colors focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#00A652]/25"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="loan-amount"
                        className="block text-[12.5px] font-medium text-[#68716C] mb-1.5"
                      >
                        {t('loans.amount')} ({currencySymbol})
                      </label>
                      <input
                        id="loan-amount"
                        type="number"
                        inputMode="decimal"
                        min="0.01"
                        step="any"
                        placeholder="0.00"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        onWheel={(e) => e.currentTarget.blur()}
                        className="w-full h-12 px-4 rounded-xl bg-[#F4F6F5] text-[14.5px] text-[#202522] placeholder:text-[#8E9791] tabular-nums transition-colors focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#00A652]/25"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="loan-note"
                        className="block text-[12.5px] font-medium text-[#68716C] mb-1.5"
                      >
                        {t('loans.noteOptional')}
                      </label>
                      <input
                        id="loan-note"
                        type="text"
                        placeholder={t('loans.notePlaceholder')}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className="w-full h-12 px-4 rounded-xl bg-[#F4F6F5] text-[14.5px] text-[#202522] placeholder:text-[#8E9791] transition-colors focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#00A652]/25"
                      />
                    </div>

                    <button
                      type="submit"
                      className="w-full h-12 mt-2 rounded-2xl bg-[#00A652] hover:bg-[#008E46] active:scale-[0.99] text-white text-[14.5px] font-semibold cursor-pointer transition-all"
                    >
                      {t('loans.saveLoan')}
                    </button>
                  </form>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Borrower Payment & History Sheet */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {selectedLoan && (
              <div
                id="loan-detail-modal-backdrop"
                className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#252825]/40 backdrop-blur-xs p-0 sm:p-4"
                role="dialog"
                aria-modal="true"
                aria-labelledby="loan-detail-modal-title"
              >
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="absolute inset-0"
                  onClick={closeDetailModal}
                  aria-hidden="true"
                />

                <motion.div
                  id="loan-detail-modal-sheet"
                  initial={{ opacity: 0, y: 40 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 40 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className="relative w-full max-w-[430px] max-h-[85vh] flex flex-col bg-white rounded-t-[28px] sm:rounded-[28px] shadow-2xl px-5 pt-3"
                  style={{
                    paddingBottom:
                      'calc(1.5rem + var(--safe-area-bottom, env(safe-area-inset-bottom, 0px)))',
                  }}
                >
                  <div className="w-10 h-1 rounded-full bg-[#DCE2DE] mx-auto mb-3 sm:hidden shrink-0" />

                  <div className="flex items-start justify-between gap-3 mb-4 shrink-0">
                    <div className="min-w-0">
                      <h2
                        id="loan-detail-modal-title"
                        className="text-[17px] font-bold text-[#202522] truncate"
                      >
                        {selectedLoan.customerName}
                      </h2>
                      <p className="text-[12.5px] text-[#68716C] truncate mt-0.5">
                        {selectedLoan.note
                          ? `${selectedLoan.note} · ${selectedLoan.createdAt}`
                          : language === 'fil'
                          ? `Inutang noong ${selectedLoan.createdAt}`
                          : `Borrowed ${selectedLoan.createdAt}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={closeDetailModal}
                      className="w-9 h-9 -mr-1.5 -mt-0.5 rounded-full hover:bg-[#F1F4F2] text-[#68716C] hover:text-[#202522] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                      aria-label={t('common.close')}
                    >
                      <X size={18} />
                    </button>
                  </div>

                  <div className="overflow-y-auto space-y-5 px-1 -mx-1 pb-1">
                    {/* Open Unboxed Balance Progress */}
                    <div>
                      <span className="block text-[12px] font-medium text-[#68716C] mb-1">
                        {selectedIsFullyPaid ? t('loans.status') : t('loans.remainingBalance')}
                      </span>
                      <div className="flex items-baseline justify-between gap-3">
                        <span
                          className={`text-[30px] font-bold tracking-[-0.03em] leading-none tabular-nums ${
                            selectedIsFullyPaid ? 'text-[#00A652]' : 'text-[#202522]'
                          }`}
                        >
                          {selectedIsFullyPaid ? t('loans.paidInFull') : formatMoney(selectedRemaining)}
                        </span>
                        <span className="text-[12.5px] text-[#68716C] tabular-nums shrink-0">
                          {t('loans.ofAmount', { amount: formatMoney(selectedLoan.amount) })}
                        </span>
                      </div>
                      <div className="mt-3 h-1.5 w-full rounded-full bg-[#EDF1EE] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#00A652] transition-all duration-300"
                          style={{ width: `${selectedProgress}%` }}
                        />
                      </div>
                      <p className="mt-1.5 text-[12px] text-[#68716C] tabular-nums">
                        {t('loans.paidSoFar', { amount: formatMoney(selectedPaid) })}
                      </p>
                    </div>

                    {/* Add Partial or Full Payment */}
                    {!selectedIsFullyPaid && (
                      <div className="space-y-2.5">
                        <label
                          htmlFor="partial-payment-input"
                          className="block text-[12.5px] font-medium text-[#68716C]"
                        >
                          {t('loans.recordPayment')}
                        </label>
                        <form onSubmit={handlePartialSubmit} className="flex gap-2">
                          <input
                            id="partial-payment-input"
                            type="number"
                            inputMode="decimal"
                            min="0.01"
                            step="any"
                            placeholder={`${t('loans.paymentPlaceholder')} (${currencySymbol})`}
                            value={partialAmount}
                            onChange={(e) => setPartialAmount(e.target.value)}
                            onWheel={(e) => e.currentTarget.blur()}
                            className="flex-1 min-w-0 h-12 px-4 rounded-xl bg-[#F4F6F5] text-[14.5px] text-[#202522] placeholder:text-[#8E9791] tabular-nums transition-colors focus:outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-[#00A652]/30"
                          />
                          <button
                            type="submit"
                            className="h-12 px-5 rounded-xl bg-[#00A652] hover:bg-[#008E46] active:scale-[0.98] text-white text-[14px] font-semibold cursor-pointer shrink-0 transition-all"
                          >
                            {t('common.save')}
                          </button>
                        </form>
                        <button
                          type="button"
                          onClick={() => handleMarkPaidInFull(selectedLoan)}
                          className="w-full h-11 rounded-xl bg-[#E6F6EE] hover:bg-[#66CA97]/35 active:scale-[0.99] text-[#00A652] text-[13.5px] font-semibold cursor-pointer transition-all"
                        >
                          {t('loans.markPaidInFull')} ({formatMoney(selectedRemaining)})
                        </button>
                      </div>
                    )}

                    {/* Payment History */}
                    <div>
                      <h3 className="text-[12.5px] font-medium text-[#68716C] mb-2">
                        {t('loans.paymentHistory')}
                      </h3>

                      {selectedLoan.payments && selectedLoan.payments.length > 0 ? (
                        <div className="divide-y divide-[#EEF2EF] border-t border-b border-[#EEF2EF]">
                          {selectedLoan.payments.map((payment) => (
                            <div
                              key={payment.id}
                              className="flex items-center justify-between py-2.5 gap-2"
                            >
                              <span className="text-[13px] text-[#68716C]">
                                {payment.paidAt}
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-[13.5px] font-semibold text-[#00A652] tabular-nums">
                                  +{formatMoney(payment.amount)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => removePayment(selectedLoan.id, payment.id)}
                                  className="w-8 h-8 -mr-1.5 rounded-lg hover:bg-red-50 text-[#9AA49E] hover:text-[#D94841] flex items-center justify-center cursor-pointer transition-colors"
                                  aria-label={language === 'fil' ? `Alisin ang bayad na ${formatMoney(payment.amount)}` : `Remove payment of ${formatMoney(payment.amount)}`}
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : selectedLoan.isPaid ? (
                        <div className="flex items-center justify-between py-2.5 border-t border-b border-[#EEF2EF] gap-2">
                          <span className="text-[13px] text-[#68716C]">
                            {t('loans.markedPaidInFull')}
                          </span>
                          <button
                            type="button"
                            onClick={() => reopenLegacyPaidLoan(selectedLoan.id)}
                            className="text-[12.5px] font-semibold text-[#00A652] hover:underline cursor-pointer"
                          >
                            {t('common.undo')}
                          </button>
                        </div>
                      ) : (
                        <p className="text-[13px] text-[#8E9791] py-2 border-t border-[#EEF2EF]">
                          {t('loans.noPaymentsYet')}
                        </p>
                      )}
                    </div>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Delete Loan Confirmation Popup */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {loanToDelete && (
              <motion.div
                id="confirm-delete-loan-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="confirm-delete-loan-title"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px]"
                onClick={() => setLoanToDelete(null)}
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.96, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: 8 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="w-full max-w-sm bg-white rounded-2xl p-6 border border-[#E1E6E2] shadow-xl space-y-4"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="space-y-1.5">
                    <h3
                      id="confirm-delete-loan-title"
                      className="text-[17px] font-bold text-[#202522]"
                    >
                      {t('loans.deleteTitle', { name: loanToDelete.customerName })}
                    </h3>
                    <p className="text-[13.5px] text-[#68716C] leading-relaxed">
                      {t('loans.deleteBody')} ({formatMoney(loanToDelete.amount)})
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-2">
                    <button
                      type="button"
                      id="btn-cancel-delete-loan"
                      onClick={() => setLoanToDelete(null)}
                      className="h-10 px-4 rounded-xl border border-[#E1E6E2] text-[13.5px] font-semibold text-[#202522] hover:bg-gray-100 active:scale-95 transition-all cursor-pointer"
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      id="btn-confirm-delete-loan"
                      onClick={() => {
                        deleteLoan(loanToDelete.id);
                        setLoanToDelete(null);
                      }}
                      className="h-10 px-4 rounded-xl bg-[#D94841] hover:bg-[#B83832] active:bg-[#9B2F2A] text-white text-[13.5px] font-semibold active:scale-95 transition-all cursor-pointer shadow-xs"
                    >
                      {t('common.delete')}
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </motion.div>
  );
};
