import React, { useState, useMemo } from 'react';
import { motion } from 'motion/react';
import { HandCoins, Check, Plus, Trash2, Search, X } from 'lucide-react';
import { toast } from 'sonner';

const LOANS_STORAGE_KEY = 'sage_store_loans_v1';

interface LoanEntry {
  id: string;
  customerName: string;
  amount: number;
  note?: string;
  createdAt: string;
  isPaid: boolean;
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

export const LoansScreen: React.FC<LoansScreenProps> = ({ currencySymbol }) => {
  const [loans, setLoans] = useState<LoanEntry[]>(loadLoans);
  const [customerName, setCustomerName] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'unpaid' | 'paid'>('all');
  const [searchQuery, setSearchQuery] = useState('');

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
    if (!trimmed) {
      toast.error('Enter customer name');
      return;
    }
    if (isNaN(numericAmount) || numericAmount <= 0) {
      toast.error('Enter a valid amount');
      return;
    }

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
    toast.success('Loan recorded');
  };

  const togglePaid = (id: string) => {
    persistLoans(
      loans.map((loan) => (loan.id === id ? { ...loan, isPaid: !loan.isPaid } : loan))
    );
  };

  const deleteLoan = (id: string) => {
    persistLoans(loans.filter((loan) => loan.id !== id));
    toast.success('Loan removed');
  };

  const unpaidTotal = useMemo(
    () => loans.filter((l) => !l.isPaid).reduce((sum, l) => sum + l.amount, 0),
    [loans]
  );

  const paidTotal = useMemo(
    () => loans.filter((l) => l.isPaid).reduce((sum, l) => sum + l.amount, 0),
    [loans]
  );

  const filteredLoans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return loans.filter((l) => {
      if (filterStatus === 'unpaid' && l.isPaid) return false;
      if (filterStatus === 'paid' && !l.isPaid) return false;
      if (q) {
        const matchName = l.customerName.toLowerCase().includes(q);
        const matchNote = l.note?.toLowerCase().includes(q) ?? false;
        return matchName || matchNote;
      }
      return true;
    });
  }, [loans, filterStatus, searchQuery]);

  const formatMoney = (val: number) =>
    `${currencySymbol}${val.toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  return (
    <motion.div
      id="loans-screen-view"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="w-full px-5 pt-2 flex flex-col gap-4"
      style={{
        paddingBottom: 'calc(6rem + env(safe-area-inset-bottom, 8px))',
      }}
    >
      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <div className="bg-white rounded-[18px] border border-[#E5E8E5] p-3.5 shadow-[0_1px_2px_rgba(32,37,34,0.03)]">
          <span className="block text-[12px] font-medium text-[#68716C] mb-1">Unpaid balance</span>
          <span className="block text-[19px] font-bold text-[#202522] tabular-nums">
            {formatMoney(unpaidTotal)}
          </span>
        </div>
        <div className="bg-white rounded-[18px] border border-[#E5E8E5] p-3.5 shadow-[0_1px_2px_rgba(32,37,34,0.03)]">
          <span className="block text-[12px] font-medium text-[#68716C] mb-1">Collected</span>
          <span className="block text-[19px] font-bold text-[#2F7D32] tabular-nums">
            {formatMoney(paidTotal)}
          </span>
        </div>
      </div>

      {/* Add Loan Form */}
      <form
        onSubmit={handleAddLoan}
        className="bg-white rounded-[18px] border border-[#E5E8E5] p-4 shadow-[0_1px_2px_rgba(32,37,34,0.03)] space-y-2.5"
      >
        <div className="flex items-center gap-2 mb-1">
          <div className="w-7 h-7 rounded-lg bg-[#E8F3E8] text-[#2F7D32] flex items-center justify-center">
            <HandCoins size={15} strokeWidth={2.2} />
          </div>
          <h2 className="text-[14.5px] font-bold text-[#202522]">Record new loan</h2>
        </div>

        <div className="grid grid-cols-5 gap-2">
          <input
            type="text"
            placeholder="Customer name"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            className="col-span-3 h-11 px-3 rounded-xl bg-[#F7F9FB] border border-[#DCE2DE] text-[13.5px] text-[#202522] focus:outline-none focus:border-[#2F7D32]"
          />
          <input
            type="number"
            min="1"
            step="any"
            placeholder={`Amount (${currencySymbol})`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="col-span-2 h-11 px-3 rounded-xl bg-[#F7F9FB] border border-[#DCE2DE] text-[13.5px] text-[#202522] focus:outline-none focus:border-[#2F7D32]"
          />
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            placeholder="Optional item or note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="flex-1 h-11 px-3 rounded-xl bg-[#F7F9FB] border border-[#DCE2DE] text-[13.5px] text-[#202522] focus:outline-none focus:border-[#2F7D32]"
          />
          <button
            type="submit"
            className="h-11 px-4 rounded-xl bg-[#2F7D32] hover:bg-[#256B29] active:scale-95 text-white text-[13.5px] font-semibold flex items-center gap-1 cursor-pointer shrink-0 transition-all"
          >
            <Plus size={16} />
            <span>Add</span>
          </button>
        </div>
      </form>

      {/* Filter & Search */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'unpaid', label: 'Unpaid' },
                { id: 'paid', label: 'Paid' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterStatus(tab.id)}
                className={`h-9 px-3.5 rounded-full text-[12.5px] font-semibold transition-colors cursor-pointer ${
                  filterStatus === tab.id
                    ? 'bg-[#202522] text-white'
                    : 'bg-white border border-[#E5E8E5] text-[#68716C] hover:text-[#202522]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-[12px] text-[#68716C] tabular-nums">
            {filteredLoans.length} {filteredLoans.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {loans.length > 0 && (
          <div className="relative">
            <Search
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#68716C] pointer-events-none"
            />
            <input
              type="text"
              placeholder="Search customer or note..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-11 pl-10 pr-9 rounded-xl bg-white border border-[#E5E8E5] text-[13.5px] text-[#202522] focus:outline-none focus:border-[#2F7D32]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[#68716C] hover:text-[#202522] cursor-pointer"
                aria-label="Clear search"
              >
                <X size={15} />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Loans List */}
      {filteredLoans.length === 0 ? (
        <div className="bg-white rounded-[18px] border border-[#E5E8E5] py-10 px-4 text-center flex flex-col items-center">
          <HandCoins size={30} strokeWidth={1.5} className="text-[#68716C]/60 mb-2" />
          <p className="text-[14px] font-semibold text-[#202522]">
            {loans.length === 0 ? 'No loans recorded yet' : 'No matching loans'}
          </p>
          <p className="text-[12.5px] text-[#68716C] mt-0.5 max-w-xs">
            {loans.length === 0
              ? 'Use the form above to track customer credits and mark them paid when settled.'
              : 'Try clearing your search or switching the status filter.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {filteredLoans.map((loan) => (
            <div
              key={loan.id}
              className="flex items-center justify-between p-3.5 rounded-[18px] border border-[#E5E8E5] bg-white gap-2 shadow-[0_1px_2px_rgba(32,37,34,0.02)]"
            >
              <button
                type="button"
                onClick={() => togglePaid(loan.id)}
                className="flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer min-h-[44px]"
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
                    className={`text-[14px] font-semibold truncate ${
                      loan.isPaid ? 'line-through text-[#68716C]' : 'text-[#202522]'
                    }`}
                  >
                    {loan.customerName}
                  </p>
                  <p className="text-[12px] text-[#68716C] truncate">
                    {loan.note ? `${loan.note} · ${loan.createdAt}` : loan.createdAt}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`text-[14px] font-bold tabular-nums ${
                    loan.isPaid ? 'text-[#68716C] line-through' : 'text-[#202522]'
                  }`}
                >
                  {formatMoney(loan.amount)}
                </span>
                <button
                  type="button"
                  onClick={() => deleteLoan(loan.id)}
                  className="w-10 h-10 rounded-xl hover:bg-red-50 text-[#68716C] hover:text-[#D94841] flex items-center justify-center cursor-pointer"
                  aria-label={`Remove loan for ${loan.customerName}`}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </motion.div>
  );
};
