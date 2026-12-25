import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { BarChart2, FileText, Download, X, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ExpenseEntry, Product, SaleTransaction } from '../types';
import { getPHTParts, isCompletedSale, isTransactionInPHTPeriod, PHILIPPINES_TIMEZONE } from '../utils/philippineDate';
import {
  loadExpenses,
  saveExpenses,
  isEpochInPHTPeriod,
  calculateGrossIncome,
  roundMoney,
} from '../utils/expenses';
import { RevenueStatisticsChart, RevenueTimeframe } from './RevenueStatisticsChart';

interface StatisticsScreenProps {
  products: Product[];
  sales: SaleTransaction[];
  currencySymbol?: string;
  onNavigateToStore?: (subTab?: 'inventory' | 'sales') => void;
  onOpenPdfReport?: (period: RevenueTimeframe) => void;
  onTimeframeChange?: (tf: RevenueTimeframe) => void;
}

export const StatisticsScreen: React.FC<StatisticsScreenProps> = ({
  products = [],
  sales = [],
  currencySymbol = '₱',
  onNavigateToStore,
  onOpenPdfReport,
  onTimeframeChange,
}) => {
  const [timeframe, setTimeframe] = useState<RevenueTimeframe>('day');
  const [expenses, setExpenses] = useState<ExpenseEntry[]>(loadExpenses);
  const [isExpensesModalOpen, setIsExpensesModalOpen] = useState(false);
  const [expenseLabel, setExpenseLabel] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(() => getPHTParts(new Date()).dateKey);

  useEffect(() => {
    if (!isExpensesModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsExpensesModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExpensesModalOpen]);

  const handleTimeframeChange = (tf: RevenueTimeframe) => {
    setTimeframe(tf);
    onTimeframeChange?.(tf);
  };

  const completedSales = useMemo(() => sales.filter(isCompletedSale), [sales]);

  const filteredSales = useMemo(() => {
    if (completedSales.length === 0) return [];
    return completedSales.filter((s) => isTransactionInPHTPeriod(s, timeframe));
  }, [completedSales, timeframe]);

  const totalRevenue = useMemo(
    () => filteredSales.reduce((acc, s) => acc + (s.total || 0), 0),
    [filteredSales]
  );

  const totalTransactionsCount = filteredSales.length;

  const totalItemsSold = useMemo(
    () =>
      filteredSales.reduce((acc, s) => {
        if (s.items && s.items.length > 0) {
          return acc + s.items.reduce((sum, item) => sum + (item.quantity || 1), 0);
        }
        return acc + (s.itemCount || 1);
      }, 0),
    [filteredSales]
  );

  const averageOrderValue =
    totalTransactionsCount > 0 ? totalRevenue / totalTransactionsCount : 0;

  // Top Selling Products Leaderboard (single clean product breakdown; duplicate donut removed)
  const topProducts = useMemo(() => {
    const productStats: Record<
      string,
      { id: string; name: string; quantity: number; revenue: number }
    > = {};

    filteredSales.forEach((sale) => {
      if (sale.items && sale.items.length > 0) {
        sale.items.forEach((item) => {
          const key = item.productId || item.name || 'Item';
          const displayName = item.name || 'Item';
          const qty = item.quantity || 1;
          if (!productStats[key]) {
            productStats[key] = {
              id: key,
              name: displayName,
              quantity: 0,
              revenue: 0,
            };
          } else if (displayName && productStats[key].name === 'Item') {
            productStats[key].name = displayName;
          }
          productStats[key].quantity += qty;
          productStats[key].revenue += (item.unitPrice || 0) * qty;
        });
      } else {
        const key = sale.primaryItemName || 'Product';
        if (!productStats[key]) {
          productStats[key] = {
            id: key,
            name: key,
            quantity: 0,
            revenue: 0,
          };
        }
        productStats[key].quantity += sale.itemCount || 1;
        productStats[key].revenue += sale.total;
      }
    });

    return Object.values(productStats)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);
  }, [filteredSales]);

  // Stock Health
  const stockHealth = useMemo(() => {
    const total = products.length;
    const inStock = products.filter((p) => p.stock > (p.lowStockThreshold ?? 5)).length;
    const lowStock = products.filter(
      (p) => p.stock > 0 && p.stock <= (p.lowStockThreshold ?? 5)
    ).length;
    const outOfStock = products.filter((p) => p.stock <= 0).length;

    return {
      total,
      inStock,
      lowStock,
      outOfStock,
      inStockPct: total > 0 ? Math.round((inStock / total) * 100) : 0,
      lowStockPct: total > 0 ? Math.round((lowStock / total) * 100) : 0,
      outOfStockPct: total > 0 ? Math.round((outOfStock / total) * 100) : 0,
    };
  }, [products]);

  const filteredExpenses = useMemo(
    () =>
      expenses
        .filter((entry) => isEpochInPHTPeriod(entry.createdAt, timeframe))
        .sort((a, b) => b.createdAt - a.createdAt),
    [expenses, timeframe]
  );

  const totalExpenses = useMemo(
    () => roundMoney(filteredExpenses.reduce((sum, entry) => sum + entry.amount, 0)),
    [filteredExpenses]
  );

  const grossIncomeData = useMemo(
    () => calculateGrossIncome(filteredSales, products),
    [filteredSales, products]
  );

  const hasIncomeBasis = grossIncomeData.hasTrackedItems || totalExpenses > 0;
  const netIncome = roundMoney(grossIncomeData.grossIncome - totalExpenses);
  const grossMarginPct =
    grossIncomeData.trackedRevenue > 0
      ? Math.round((grossIncomeData.grossIncome / grossIncomeData.trackedRevenue) * 100)
      : 0;

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = expenseLabel.trim();
    const numAmount = roundMoney(Number(expenseAmount));
    if (!trimmed) {
      toast.error('Enter an expense name');
      return;
    }
    if (isNaN(numAmount) || numAmount <= 0) {
      toast.error('Enter a valid amount');
      return;
    }

    const todayKey = getPHTParts(new Date()).dateKey;
    const chosenKey = /^\d{4}-\d{2}-\d{2}$/.test(expenseDate) ? expenseDate : todayKey;
    let createdAt = Date.now();
    if (chosenKey !== todayKey) {
      const [y, m, d] = chosenKey.split('-').map(Number);
      // Midday in PHT (UTC+8) guarantees the stored timestamp stays on the chosen calendar day
      createdAt = Date.UTC(y, m - 1, d, 12, 0, 0) - 8 * 60 * 60 * 1000;
    }

    const entryDateParts = getPHTParts(createdAt);
    const todayParts = getPHTParts(new Date());
    const dateLabel = new Intl.DateTimeFormat('en-PH', {
      timeZone: PHILIPPINES_TIMEZONE,
      month: 'short',
      day: 'numeric',
      year: entryDateParts.year !== todayParts.year ? 'numeric' : undefined,
    }).format(new Date(createdAt));

    const entry: ExpenseEntry = {
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: trimmed,
      amount: numAmount,
      createdAt,
      dateLabel,
    };

    const next = [entry, ...expenses];
    setExpenses(next);
    saveExpenses(next);
    setExpenseLabel('');
    setExpenseAmount('');
    setExpenseDate(todayKey);
    toast.success('Expense recorded');
  };

  const handleDeleteExpense = (id: string) => {
    const next = expenses.filter((entry) => entry.id !== id);
    setExpenses(next);
    saveExpenses(next);
    toast.success('Expense removed');
  };

  const formatCurrency = (val?: number | null) => {
    const num = typeof val === 'number' && !isNaN(val) ? val : 0;
    const sign = num < 0 ? '-' : '';
    return `${sign}${currencySymbol}${Math.abs(num).toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  return (
    <motion.div
      id="statistics-screen-view"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      className="w-full max-w-[430px] mx-auto px-5 pt-3 flex flex-col gap-4"
      style={{ paddingBottom: 'calc(7rem + env(safe-area-inset-bottom, 0px))' }}
    >
      {/* 1. Timeframe Switcher + Bar Chart Card (single Total Revenue source) */}
      <RevenueStatisticsChart
        sales={completedSales}
        timeframe={timeframe}
        currencySymbol={currencySymbol}
        onTimeframeChange={handleTimeframeChange}
      />

      {/* Synchronized Smooth Transition for Period Metrics */}
      <motion.div
        key={`stats-metrics-${timeframe}`}
        initial={{ opacity: 0.75, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className="flex flex-col gap-4"
      >
        {/* 2. Unified Income & Activity Summary Card */}
        <section aria-label="Income and Activity Summary" className="select-none">
          <div
            id="income-metrics-container"
            className="bg-white border border-[#E1E6E2] rounded-[22px] p-5 shadow-[0_2px_8px_rgba(32,37,34,0.02)]"
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-[16px] font-bold text-[#202522]">Income</h2>
              <button
                id="btn-open-expenses-modal"
                type="button"
                onClick={() => setIsExpensesModalOpen(true)}
                className="text-[13px] font-medium text-[#2F7D32] hover:text-[#256B29] transition-colors cursor-pointer whitespace-nowrap"
              >
                Expenses →
              </button>
            </div>

            {/* Primary 2-column row: Gross income | Net income */}
            <div className="grid grid-cols-2 divide-x divide-[#E1E6E2]">
              <div className="pr-3.5 min-w-0">
                <span className="text-[12px] font-medium text-[#68716C] block">
                  Gross income
                </span>
                <span
                  className={`text-[20px] sm:text-[22px] font-bold tabular-nums mt-1 block tracking-[-0.02em] leading-tight truncate ${
                    !grossIncomeData.hasTrackedItems
                      ? 'text-[#8E9791]'
                      : grossIncomeData.grossIncome >= 0
                      ? 'text-[#202522]'
                      : 'text-[#D94841]'
                  }`}
                >
                  {grossIncomeData.hasTrackedItems
                    ? formatCurrency(grossIncomeData.grossIncome)
                    : '—'}
                </span>
                <span className="text-[11.5px] text-[#8E9791] mt-1 block leading-tight truncate">
                  {!grossIncomeData.hasTrackedItems
                    ? 'Add original price'
                    : grossIncomeData.trackedUnits < grossIncomeData.totalUnits
                    ? `${grossIncomeData.trackedUnits} of ${grossIncomeData.totalUnits} items`
                    : `${grossMarginPct}% margin`}
                </span>
              </div>

              <div className="pl-4 min-w-0">
                <span className="text-[12px] font-medium text-[#68716C] block">
                  Net income
                </span>
                <span
                  className={`text-[20px] sm:text-[22px] font-bold tabular-nums mt-1 block tracking-[-0.02em] leading-tight truncate ${
                    !hasIncomeBasis
                      ? 'text-[#8E9791]'
                      : netIncome >= 0
                      ? 'text-[#2F7D32]'
                      : 'text-[#D94841]'
                  }`}
                >
                  {hasIncomeBasis ? formatCurrency(netIncome) : '—'}
                </span>
                <span className="text-[11.5px] text-[#8E9791] mt-1 block leading-tight truncate tabular-nums">
                  {totalExpenses > 0
                    ? `${formatCurrency(totalExpenses)} expenses`
                    : 'No expenses yet'}
                </span>
              </div>
            </div>

            {/* Quiet 3-column activity strip (non-redundant metrics only) */}
            <div className="grid grid-cols-3 gap-2 border-t border-[#EEF2EF] mt-4 pt-3.5">
              <div className="min-w-0">
                <span className="block text-[11px] font-medium text-[#8E9791]">
                  Items sold
                </span>
                <span className="block text-[14.5px] font-semibold text-[#202522] tabular-nums mt-0.5 truncate">
                  {totalItemsSold}
                </span>
              </div>
              <div className="min-w-0">
                <span className="block text-[11px] font-medium text-[#8E9791]">
                  Orders
                </span>
                <span className="block text-[14.5px] font-semibold text-[#202522] tabular-nums mt-0.5 truncate">
                  {totalTransactionsCount}
                </span>
              </div>
              <div className="min-w-0 text-right">
                <span className="block text-[11px] font-medium text-[#8E9791]">
                  Avg. order
                </span>
                <span className="block text-[14.5px] font-semibold text-[#202522] tabular-nums mt-0.5 truncate">
                  {formatCurrency(averageOrderValue)}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Top Selling Products (single unified breakdown, green theme) */}
        <section aria-label="Top Products" className="select-none">
          <div
            id="top-selling-products-container"
            className="bg-white border border-[#E1E6E2] rounded-[22px] p-5 shadow-[0_2px_8px_rgba(32,37,34,0.02)]"
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-[16px] font-bold text-[#202522]">Top products</h2>
              {onNavigateToStore && (
                <button
                  type="button"
                  onClick={() => onNavigateToStore('inventory')}
                  className="text-[13px] font-medium text-[#68716C] hover:text-[#202522] transition-colors cursor-pointer"
                >
                  Catalog →
                </button>
              )}
            </div>

            {topProducts.length === 0 ? (
              <div className="py-7 text-center text-[13.5px] text-[#68716C] flex flex-col items-center">
                <BarChart2 size={28} strokeWidth={1.5} className="text-[#9AA49E] mb-2" />
                <span>No sales yet.</span>
              </div>
            ) : (
              <div className="space-y-4">
                {topProducts.map((prod, idx) => {
                  const maxRevenue = topProducts[0]?.revenue || 1;
                  const fillPct = Math.max(8, (prod.revenue / maxRevenue) * 100);
                  const isLeader = idx === 0;

                  return (
                    <div key={prod.id}>
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-6 text-[12.5px] font-semibold tabular-nums shrink-0 ${
                              isLeader ? 'text-[#2F7D32]' : 'text-[#8E9791]'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <span className="font-semibold text-[#202522] truncate text-[14px] block leading-snug">
                              {prod.name}
                            </span>
                            <span className="text-[11.5px] text-[#8E9791] tabular-nums block leading-tight mt-0.5">
                              {prod.quantity} sold
                            </span>
                          </div>
                        </div>
                        <span className="font-semibold text-[#202522] text-[14px] tabular-nums shrink-0">
                          {formatCurrency(prod.revenue)}
                        </span>
                      </div>
                      <div className="ml-9 bg-[#F0F3F1] h-1.5 rounded-full overflow-hidden mt-2">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isLeader ? 'bg-[#2F7D32]' : 'bg-[#8FC092]'
                          }`}
                          style={{ width: `${fillPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* 4. Inventory Health (calm flat bars) */}
        <section aria-label="Inventory Health" className="select-none">
          <div
            id="inventory-health-container"
            className="bg-white border border-[#E1E6E2] rounded-[22px] p-5 shadow-[0_2px_8px_rgba(32,37,34,0.02)]"
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-[16px] font-bold text-[#202522]">Inventory health</h2>
              {onNavigateToStore && (
                <button
                  type="button"
                  onClick={() => onNavigateToStore('inventory')}
                  className="text-[13px] font-medium text-[#68716C] hover:text-[#202522] transition-colors cursor-pointer"
                >
                  Stock →
                </button>
              )}
            </div>

            <div className="space-y-4">
              {[
                {
                  id: 'in-stock',
                  label: 'In stock',
                  count: stockHealth.inStock,
                  percentage: stockHealth.inStockPct,
                  color: 'bg-[#2F7D32]',
                },
                {
                  id: 'low-stock',
                  label: 'Low stock',
                  count: stockHealth.lowStock,
                  percentage: stockHealth.lowStockPct,
                  color: 'bg-[#E5A020]',
                },
                {
                  id: 'out-of-stock',
                  label: 'Out of stock',
                  count: stockHealth.outOfStock,
                  percentage: stockHealth.outOfStockPct,
                  color: 'bg-[#D94841]',
                },
              ].map((metric) => (
                <div key={metric.id} className="w-full">
                  <div className="flex items-baseline justify-between mb-1.5">
                    <span className="text-[13px] font-medium text-[#68716C]">
                      {metric.label}
                    </span>
                    <span className="text-[13px] font-semibold text-[#202522] tabular-nums">
                      {metric.count}{' '}
                      <span className="text-[11.5px] font-medium text-[#8E9791]">
                        · {metric.percentage}%
                      </span>
                    </span>
                  </div>
                  <div className="w-full h-2 bg-[#F0F3F1] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ease-out ${metric.color}`}
                      style={{ width: `${metric.percentage}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 5. Sales Report PDF Export Card */}
        {onOpenPdfReport && (
          <section aria-label="Sales Report PDF" className="select-none">
            <div className="bg-white border border-[#E1E6E2] rounded-[22px] p-4 shadow-[0_2px_8px_rgba(32,37,34,0.02)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#E8F3E8] text-[#2F7D32] flex items-center justify-center shrink-0">
                  <FileText size={18} strokeWidth={2.1} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-[15px] font-bold text-[#202522] leading-snug truncate">
                    Sales report (PDF)
                  </h2>
                </div>
              </div>

              <button
                type="button"
                id="btn-open-pdf-report-card"
                onClick={() => onOpenPdfReport(timeframe)}
                className="shrink-0 h-10 px-4 rounded-full bg-[#2F7D32] hover:bg-[#256B29] active:scale-[0.98] text-white text-[13px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <Download size={14.5} strokeWidth={2.2} />
                <span>Export</span>
              </button>
            </div>
          </section>
        )}
      </motion.div>

      {/* Expenses Slide-Up Sheet */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isExpensesModalOpen && (
              <div
                id="expenses-modal-backdrop"
                className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#252825]/40 backdrop-blur-xs p-0 sm:p-4"
                role="dialog"
                aria-modal="true"
                aria-labelledby="expenses-modal-title"
              >
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="absolute inset-0"
                  onClick={() => setIsExpensesModalOpen(false)}
                  aria-hidden="true"
                />

                <motion.div
                  id="expenses-modal-sheet"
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

                  <div className="flex items-center justify-between gap-3 mb-4 shrink-0">
                    <h2
                      id="expenses-modal-title"
                      className="text-[17px] font-bold text-[#202522]"
                    >
                      Expenses
                    </h2>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[14px] font-semibold text-[#68716C] tabular-nums">
                        {formatCurrency(totalExpenses)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsExpensesModalOpen(false)}
                        className="w-9 h-9 -mr-1.5 rounded-full hover:bg-[#F1F4F2] text-[#68716C] hover:text-[#202522] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                        aria-label="Close"
                      >
                        <X size={18} />
                      </button>
                    </div>
                  </div>

                  <div className="overflow-y-auto space-y-5 px-1 -mx-1 pb-1">
                    <form onSubmit={handleAddExpense} className="space-y-2.5">
                      <input
                        id="expense-label-input"
                        type="text"
                        placeholder="Expense name (e.g. Electricity, delivery)"
                        value={expenseLabel}
                        onChange={(e) => setExpenseLabel(e.target.value)}
                        className="w-full h-11.5 px-4 rounded-xl bg-[#F4F6F5] text-[14px] text-[#202522] placeholder:text-[#8E9791] transition-colors focus:outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-[#2F7D32]/30"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          id="expense-amount-input"
                          type="number"
                          inputMode="decimal"
                          min="0.01"
                          step="any"
                          placeholder={`Amount (${currencySymbol})`}
                          value={expenseAmount}
                          onChange={(e) => setExpenseAmount(e.target.value)}
                          onWheel={(e) => e.currentTarget.blur()}
                          className="w-full min-w-0 h-11.5 px-4 rounded-xl bg-[#F4F6F5] text-[14px] text-[#202522] placeholder:text-[#8E9791] tabular-nums transition-colors focus:outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-[#2F7D32]/30"
                        />
                        <input
                          id="expense-date-input"
                          type="date"
                          max={getPHTParts(new Date()).dateKey}
                          value={expenseDate}
                          onChange={(e) => setExpenseDate(e.target.value)}
                          aria-label="Expense date"
                          className="w-full min-w-0 h-11.5 px-3 rounded-xl bg-[#F4F6F5] text-[13.5px] text-[#202522] transition-colors focus:outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-[#2F7D32]/30"
                        />
                      </div>
                      <button
                        type="submit"
                        className="w-full h-11.5 rounded-xl bg-[#2F7D32] hover:bg-[#256B29] active:scale-[0.99] text-white text-[14px] font-semibold cursor-pointer transition-all"
                      >
                        Add expense
                      </button>
                    </form>

                    <div>
                      {filteredExpenses.length === 0 ? (
                        <p className="text-[13px] text-[#8E9791] py-4 border-t border-[#EEF2EF] text-center">
                          No expenses yet.
                        </p>
                      ) : (
                        <div className="divide-y divide-[#EEF2EF] border-t border-b border-[#EEF2EF]">
                          {filteredExpenses.map((entry) => (
                            <div
                              key={entry.id}
                              className="flex items-center justify-between py-2.5 gap-2"
                            >
                              <div className="min-w-0">
                                <p className="text-[13.5px] font-medium text-[#202522] truncate">
                                  {entry.label}
                                </p>
                                <p className="text-[11.5px] text-[#68716C]">
                                  {entry.dateLabel}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-[13.5px] font-semibold text-[#D94841] tabular-nums">
                                  -{formatCurrency(entry.amount)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteExpense(entry.id)}
                                  className="w-8 h-8 -mr-1.5 rounded-lg hover:bg-red-50 text-[#9AA49E] hover:text-[#D94841] flex items-center justify-center cursor-pointer transition-colors"
                                  aria-label={`Remove expense ${entry.label}`}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </motion.div>
  );
};
