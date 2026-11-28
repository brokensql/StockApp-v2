import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Target,
  HandCoins,
  AlertTriangle,
  Check,
  Plus,
  Trash2,
  ArrowRight,
  Package,
} from 'lucide-react';
import { Product, SaleTransaction } from '../types';
import { isTransactionInPHTPeriod } from '../utils/philippineDate';

const GOALS_STORAGE_KEY = 'sage_store_goals_v1';
const LOANS_STORAGE_KEY = 'sage_store_loans_v1';

interface StoreGoals {
  dailyTarget: number;
  monthlyTarget: number;
}

interface LoanEntry {
  id: string;
  customerName: string;
  amount: number;
  note?: string;
  createdAt: string;
  isPaid: boolean;
}

function loadGoals(): StoreGoals {
  try {
    const raw = localStorage.getItem(GOALS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        dailyTarget: Number(parsed.dailyTarget) > 0 ? Number(parsed.dailyTarget) : 1500,
        monthlyTarget: Number(parsed.monthlyTarget) > 0 ? Number(parsed.monthlyTarget) : 35000,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { dailyTarget: 1500, monthlyTarget: 35000 };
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

interface GoalsModalProps {
  isOpen: boolean;
  onClose: () => void;
  sales: SaleTransaction[];
  currencySymbol: string;
}

export const StoreGoalsModal: React.FC<GoalsModalProps> = ({
  isOpen,
  onClose,
  sales,
  currencySymbol,
}) => {
  const [goals, setGoals] = useState<StoreGoals>(loadGoals);
  const [dailyInput, setDailyInput] = useState<string>(() => String(loadGoals().dailyTarget));
  const [monthlyInput, setMonthlyInput] = useState<string>(() => String(loadGoals().monthlyTarget));
  const [savedFeedback, setSavedFeedback] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const todayTotal = useMemo(
    () =>
      sales
        .filter((s) => isTransactionInPHTPeriod(s, 'day'))
        .reduce((sum, s) => sum + (s.total || 0), 0),
    [sales]
  );

  const monthTotal = useMemo(
    () =>
      sales
        .filter((s) => isTransactionInPHTPeriod(s, 'month'))
        .reduce((sum, s) => sum + (s.total || 0), 0),
    [sales]
  );

  const dailyPct = goals.dailyTarget > 0 ? Math.min(100, Math.round((todayTotal / goals.dailyTarget) * 100)) : 0;
  const monthlyPct = goals.monthlyTarget > 0 ? Math.min(100, Math.round((monthTotal / goals.monthlyTarget) * 100)) : 0;

  const formatMoney = (val: number) =>
    `${currencySymbol}${val.toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const nextDaily = Math.max(1, Number(dailyInput) || goals.dailyTarget);
    const nextMonthly = Math.max(1, Number(monthlyInput) || goals.monthlyTarget);
    const updated = { dailyTarget: nextDaily, monthlyTarget: nextMonthly };
    setGoals(updated);
    setDailyInput(String(nextDaily));
    setMonthlyInput(String(nextMonthly));
    try {
      localStorage.setItem(GOALS_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore storage errors
    }
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 1800);
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45 backdrop-blur-xs"
          />
          <motion.div
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 28 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="relative z-10 w-full max-w-[430px] bg-white rounded-t-[26px] sm:rounded-[26px] p-5 pb-7 shadow-2xl border border-[#E5E8E5] max-h-[85vh] overflow-y-auto"
          >
            <div className="w-10 h-1 rounded-full bg-[#DCE2DE] mx-auto mb-4 sm:hidden" />
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#E8F3E8] text-[#2F7D32] flex items-center justify-center">
                  <Target size={18} strokeWidth={2.2} />
                </div>
                <div>
                  <h3 className="text-[16px] font-bold text-[#202522]">Sales Goals</h3>
                  <p className="text-[12px] text-[#68716C]">Track daily and monthly targets</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-10 h-10 rounded-full hover:bg-gray-100 flex items-center justify-center text-[#68716C] cursor-pointer"
                aria-label="Close goals"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-3 mb-5">
              <div className="p-3.5 rounded-2xl bg-[#F7F9FB] border border-[#E5E8E5]">
                <div className="flex items-center justify-between text-[13px] mb-1.5">
                  <span className="font-semibold text-[#202522]">Today&apos;s Progress</span>
                  <span className="font-semibold text-[#2F7D32] tabular-nums">{dailyPct}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#E5E8E5] overflow-hidden mb-1.5">
                  <div
                    className="h-full rounded-full bg-[#2F7D32] transition-all duration-300"
                    style={{ width: `${dailyPct}%` }}
                  />
                </div>
                <p className="text-[12px] text-[#68716C] tabular-nums">
                  {formatMoney(todayTotal)} of {formatMoney(goals.dailyTarget)}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-[#F7F9FB] border border-[#E5E8E5]">
                <div className="flex items-center justify-between text-[13px] mb-1.5">
                  <span className="font-semibold text-[#202522]">Monthly Progress</span>
                  <span className="font-semibold text-[#2F7D32] tabular-nums">{monthlyPct}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#E5E8E5] overflow-hidden mb-1.5">
                  <div
                    className="h-full rounded-full bg-[#2F7D32] transition-all duration-300"
                    style={{ width: `${monthlyPct}%` }}
                  />
                </div>
                <p className="text-[12px] text-[#68716C] tabular-nums">
                  {formatMoney(monthTotal)} of {formatMoney(goals.monthlyTarget)}
                </p>
              </div>
            </div>

            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-medium text-[#68716C] mb-1">
                    Daily target ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={dailyInput}
                    onChange={(e) => setDailyInput(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-[#DCE2DE] text-[14px] font-semibold text-[#202522] focus:outline-none focus:border-[#2F7D32]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#68716C] mb-1">
                    Monthly target ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={monthlyInput}
                    onChange={(e) => setMonthlyInput(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-[#DCE2DE] text-[14px] font-semibold text-[#202522] focus:outline-none focus:border-[#2F7D32]"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full h-11 rounded-xl bg-[#2F7D32] hover:bg-[#256B29] active:scale-[0.99] text-white text-[14px] font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                {savedFeedback ? (
                  <>
                    <Check size={16} />
                    <span>Goals Updated</span>
                  </>
                ) : (
                  <span>Save Goals</span>
                )}
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};

interface LoansModalProps {
  isOpen: boolean;
  onClose: () => void;
  currencySymbol: string;
}

export const StoreLoansModal: React.FC<LoansModalProps> = ({
  isOpen,
  onClose,
  currencySymbol,
}) => {
  const [loans, setLoans] = useState<LoanEntry[]>(loadLoans);
  const [customerName, setCustomerName] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const persistLoans = (next: LoanEntry[]) => {
    setLoans(next);
    try {
      localStorage.setItem(LOANS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const handleAddLoan = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customerName.trim();
    const numericAmount = Number(amount);
    if (!trimmed || isNaN(numericAmount) || numericAmount <= 0) return;

    const entry: LoanEntry = {
      id: `loan-${Date.now()}`,
      customerName: trimmed,
      amount: numericAmount,
      note: note.trim() || undefined,
      createdAt: new Date().toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }),
      isPaid: false,
    };
    persistLoans([entry, ...loans]);
    setCustomerName('');
    setAmount('');
    setNote('');
  };

  const togglePaid = (id: string) => {
    persistLoans(
      loans.map((loan) => (loan.id === id ? { ...loan, isPaid: !loan.isPaid } : loan))
    );
  };

  const deleteLoan = (id: string) => {
    persistLoans(loans.filter((loan) => loan.id !== id));
  };

  const unpaidTotal = useMemo(
    () => loans.filter((l) => !l.isPaid).reduce((sum, l) => sum + l.amount, 0),
    [loans]
  );

  const formatMoney = (val: number) =>
    `${currencySymbol}${val.toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45 backdrop-blur-xs"
          />
          <motion.div
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 28 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="relative z-10 w-full max-w-[430px] bg-white rounded-t-[26px] sm:rounded-[26px] p-5 pb-7 shadow-2xl border border-[#E5E8E5] max-h-[85vh] flex flex-col"
          >
            <div className="w-10 h-1 rounded-full bg-[#DCE2DE] mx-auto mb-4 sm:hidden" />
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#E8F3E8] text-[#2F7D32] flex items-center justify-center">
                  <HandCoins size={18} strokeWidth={2.2} />
                </div>
                <div>
                  <h3 className="text-[16px] font-bold text-[#202522]">Loans &amp; Credit</h3>
                  <p className="text-[12px] text-[#68716C] tabular-nums">
                    Unpaid balance: {formatMoney(unpaidTotal)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-10 h-10 rounded-full hover:bg-gray-100 flex items-center justify-center text-[#68716C] cursor-pointer"
                aria-label="Close loans"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleAddLoan} className="space-y-2.5 mb-4 p-3 rounded-2xl bg-[#F7F9FB] border border-[#E5E8E5]">
              <div className="grid grid-cols-5 gap-2">
                <input
                  type="text"
                  placeholder="Customer name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="col-span-3 h-11 px-3 rounded-xl bg-white border border-[#DCE2DE] text-[13.5px] text-[#202522] focus:outline-none focus:border-[#2F7D32]"
                />
                <input
                  type="number"
                  min="1"
                  step="any"
                  placeholder={`Amount (${currencySymbol})`}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="col-span-2 h-11 px-3 rounded-xl bg-white border border-[#DCE2DE] text-[13.5px] text-[#202522] focus:outline-none focus:border-[#2F7D32]"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Optional item or note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="flex-1 h-11 px-3 rounded-xl bg-white border border-[#DCE2DE] text-[13.5px] text-[#202522] focus:outline-none focus:border-[#2F7D32]"
                />
                <button
                  type="submit"
                  className="h-11 px-4 rounded-xl bg-[#2F7D32] hover:bg-[#256B29] text-white text-[13.5px] font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus size={16} />
                  <span>Add</span>
                </button>
              </div>
            </form>

            <div className="overflow-y-auto space-y-2 flex-1 pr-0.5">
              {loans.length === 0 ? (
                <div className="py-8 text-center text-[13px] text-[#68716C]">
                  No recorded store loans or customer credits yet.
                </div>
              ) : (
                loans.map((loan) => (
                  <div
                    key={loan.id}
                    className="flex items-center justify-between p-3 rounded-2xl border border-[#E5E8E5] bg-white gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => togglePaid(loan.id)}
                      className="flex items-center gap-2.5 text-left flex-1 min-w-0 cursor-pointer min-h-[44px]"
                    >
                      <span
                        className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                          loan.isPaid
                            ? 'bg-[#2F7D32] border-[#2F7D32] text-white'
                            : 'border-[#CBD3CD] bg-white text-transparent'
                        }`}
                      >
                        <Check size={13} strokeWidth={2.6} />
                      </span>
                      <div className="min-w-0">
                        <p
                          className={`text-[13.5px] font-semibold truncate ${
                            loan.isPaid ? 'line-through text-[#68716C]' : 'text-[#202522]'
                          }`}
                        >
                          {loan.customerName}
                        </p>
                        <p className="text-[11.5px] text-[#68716C] truncate">
                          {loan.note ? `${loan.note} · ${loan.createdAt}` : loan.createdAt}
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`text-[13.5px] font-bold tabular-nums ${
                          loan.isPaid ? 'text-[#68716C] line-through' : 'text-[#202522]'
                        }`}
                      >
                        {formatMoney(loan.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => deleteLoan(loan.id)}
                        className="w-9 h-9 rounded-xl hover:bg-red-50 text-[#68716C] hover:text-[#D94841] flex items-center justify-center cursor-pointer"
                        aria-label={`Remove loan for ${loan.customerName}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};

interface LowStockModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  onManageInventory: () => void;
}

export const LowStockAlertsModal: React.FC<LowStockModalProps> = ({
  isOpen,
  onClose,
  products,
  onManageInventory,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const alertItems = useMemo(
    () =>
      products
        .filter((p) => p.stock <= (p.lowStockThreshold ?? 5))
        .sort((a, b) => a.stock - b.stock),
    [products]
  );

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45 backdrop-blur-xs"
          />
          <motion.div
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 28 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="relative z-10 w-full max-w-[430px] bg-white rounded-t-[26px] sm:rounded-[26px] p-5 pb-7 shadow-2xl border border-[#E5E8E5] max-h-[85vh] flex flex-col"
          >
            <div className="w-10 h-1 rounded-full bg-[#DCE2DE] mx-auto mb-4 sm:hidden" />
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                  <AlertTriangle size={18} strokeWidth={2.2} />
                </div>
                <div>
                  <h3 className="text-[16px] font-bold text-[#202522]">Low Stock Alerts</h3>
                  <p className="text-[12px] text-[#68716C]">
                    {alertItems.length === 0
                      ? 'All products are well stocked'
                      : `${alertItems.length} ${alertItems.length === 1 ? 'item needs' : 'items need'} restocking`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-10 h-10 rounded-full hover:bg-gray-100 flex items-center justify-center text-[#68716C] cursor-pointer"
                aria-label="Close low stock alerts"
              >
                <X size={20} />
              </button>
            </div>

            <div className="overflow-y-auto space-y-2 flex-1 mb-4">
              {alertItems.length === 0 ? (
                <div className="py-8 text-center flex flex-col items-center">
                  <Package size={28} strokeWidth={1.6} className="text-[#2F7D32]/70 mb-2" />
                  <p className="text-[13.5px] font-medium text-[#202522]">Inventory looks healthy</p>
                  <p className="text-[12px] text-[#68716C] mt-0.5">
                    No items are currently below their alert threshold.
                  </p>
                </div>
              ) : (
                alertItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between p-3 rounded-2xl border border-[#E5E8E5] bg-[#F7F9FB]"
                  >
                    <div className="min-w-0 pr-3">
                      <p className="text-[13.5px] font-semibold text-[#202522] truncate">
                        {item.name}
                      </p>
                      <p className="text-[11.5px] text-[#68716C] truncate">
                        {item.category} · Alert at {item.lowStockThreshold}
                      </p>
                    </div>
                    <span
                      className={`text-[12.5px] font-bold tabular-nums shrink-0 ${
                        item.stock === 0 ? 'text-[#D94841]' : 'text-amber-700'
                      }`}
                    >
                      {item.stock === 0 ? 'Out of stock' : `${item.stock} left`}
                    </span>
                  </div>
                ))
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onManageInventory();
              }}
              className="w-full h-11 rounded-xl bg-[#2F7D32] hover:bg-[#256B29] text-white text-[14px] font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
            >
              <span>Open Inventory</span>
              <ArrowRight size={16} />
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
