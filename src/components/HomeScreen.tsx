import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  Receipt,
  ChevronDown,
  Eye,
  EyeOff,
  TrendingUp,
  TrendingDown,
  X,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import quickSalesIcon from '../assets/images/quick-sales.webp';
import quickGoalsIcon from '../assets/images/quick-goals.webp';
import quickLoansIcon from '../assets/images/quick-loans.webp';
import quickNotesIcon from '../assets/images/quick-notes.webp';
import { ExpenseEntry, NavTab, Product, SaleTransaction, StoreGoals, CustomGoal, UserProfile } from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { MostSoldProductsCarousel } from './MostSoldProductsCarousel';
import { TransactionDetailModal } from './TransactionDetailModal';
import { GoalTargetLottie, getGoalLottieVariant } from './GoalTargetLottie';
import {
  calculatePHTSalesGrowth,
  formatPHTDateOnly,
  getPHTParts,
  getPHTTodayMidnightEpoch,
  getTransactionTimestamp,
  isCompletedSale,
  isTransactionInPHTPeriod,
  PHILIPPINES_TIMEZONE,
} from '../utils/philippineDate';
import {
  calculateGrossIncome,
  isEpochInPHTPeriod,
  loadExpenses,
  roundMoney,
  saveExpenses,
} from '../utils/expenses';
import {
  buildUnifiedGoalCards,
  pickClosestGoal,
  loadCustomGoals,
  loadGoals,
} from '../utils/goals';
import { PASTEL_CARD_TEXT } from '../constants/pastelPalette';
import { useLanguage } from '../i18n/LanguageContext';
import { HIDE_SALES_DEFAULT_KEY } from '../utils/storageKeys';

interface HomeScreenProps {
  products?: Product[];
  sales?: SaleTransaction[];
  userProfile?: UserProfile;
  homeClickTrigger?: number;
  onNavigate?: (tab: NavTab) => void;
  onAddProductClick?: () => void;
  onNewSaleClick?: () => void;
}

type TimeframeFilter = 'month' | 'today' | 'week' | 'all';

function useRollingNumber(target: number, active: boolean, durationMs = 680): number {
  const [displayValue, setDisplayValue] = useState<number>(() => (active ? 0 : target));
  const currentRef = useRef<number>(0);

  useEffect(() => {
    if (!active) {
      currentRef.current = 0;
      setDisplayValue(0);
      return;
    }

    const safeTarget = Number.isFinite(target) ? target : 0;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || safeTarget === currentRef.current) {
      currentRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    const startValue = currentRef.current;
    const delta = safeTarget - startValue;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Cubic ease-out for a smooth deceleration into the exact final amount
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = progress >= 1 ? safeTarget : startValue + delta * eased;
      currentRef.current = next;
      setDisplayValue(next);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, active, durationMs]);

  return displayValue;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  products = [],
  sales = [],
  userProfile,
  homeClickTrigger,
  onNavigate,
  onNewSaleClick,
}) => {
  const { language, t } = useLanguage();
  const [isPriceHidden, setIsPriceHidden] = useState<boolean>(() => {
    try {
      return localStorage.getItem(HIDE_SALES_DEFAULT_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [activeTimeframe, setActiveTimeframe] = useState<TimeframeFilter>('today');
  const [isPeriodDropdownOpen, setIsPeriodDropdownOpen] = useState<boolean>(false);
  const [expenses, setExpenses] = useState<ExpenseEntry[]>(loadExpenses);
  const [storeGoals, setStoreGoals] = useState<StoreGoals>(loadGoals);
  const [customGoals, setCustomGoals] = useState<CustomGoal[]>(loadCustomGoals);
  const [isExpensesModalOpen, setIsExpensesModalOpen] = useState<boolean>(false);
  const [selectedTransaction, setSelectedTransaction] = useState<SaleTransaction | null>(null);
  const [expenseLabel, setExpenseLabel] = useState<string>('');
  const [expenseAmount, setExpenseAmount] = useState<string>('');
  const [expenseDate, setExpenseDate] = useState<string>(() => getPHTParts(new Date()).dateKey);

  useEffect(() => {
    setExpenses(loadExpenses());
    setStoreGoals(loadGoals());
    setCustomGoals(loadCustomGoals());
  }, [homeClickTrigger]);

  useEffect(() => {
    const syncLocalData = () => {
      setExpenses(loadExpenses());
      setStoreGoals(loadGoals());
      setCustomGoals(loadCustomGoals());
    };
    window.addEventListener('focus', syncLocalData);
    window.addEventListener('storage', syncLocalData);
    return () => {
      window.removeEventListener('focus', syncLocalData);
      window.removeEventListener('storage', syncLocalData);
    };
  }, []);

  const completedSales = useMemo(() => sales.filter((s) => isCompletedSale(s)), [sales]);

  const recentTransactions = useMemo(
    () =>
      [...completedSales]
        .sort((a, b) => getTransactionTimestamp(b) - getTransactionTimestamp(a))
        .slice(0, 7),
    [completedSales]
  );

  // Sales metrics (strictly exclude voided transactions)
  const totalSalesRevenue = useMemo(() => {
    return completedSales.reduce((acc, s) => acc + (s.total || 0), 0);
  }, [completedSales]);

  // All-time most sold products (strictly exclude voided transactions)
  const topSoldProducts = useMemo(() => {
    const soldMap = new Map<
      string,
      {
        productId: string;
        name: string;
        totalSold: number;
        category?: string;
        revenue: number;
        dateSales: Map<string, number>;
        txEvents: { timestamp: number; qty: number }[];
      }
    >();

    let totalAllUnitsSold = 0;

    for (const sale of completedSales) {
      if (!sale.items || !Array.isArray(sale.items)) continue;
      const txTime = getTransactionTimestamp(sale);
      const dateKey = getPHTParts(txTime).dateKey;

      for (const item of sale.items) {
        const key = item.productId || item.name;
        const qty = Number(item.quantity) || 0;
        const price = Number(item.unitPrice) || 0;
        const rev = qty * price;
        totalAllUnitsSold += qty;

        let current = soldMap.get(key);
        if (!current) {
          const matchedProduct = products.find(
            (p) => p.id === item.productId || p.name.toLowerCase() === item.name.toLowerCase()
          );
          current = {
            productId: item.productId,
            name: item.name || matchedProduct?.name || 'Product',
            totalSold: 0,
            revenue: 0,
            category: item.category || matchedProduct?.category,
            dateSales: new Map<string, number>(),
            txEvents: [],
          };
          soldMap.set(key, current);
        }

        current.totalSold += qty;
        current.revenue += rev;
        if (item.name && !current.name) current.name = item.name;
        if (!current.category && item.category) current.category = item.category;

        const currentDayQty = current.dateSales.get(dateKey) || 0;
        current.dateSales.set(dateKey, currentDayQty + qty);
        current.txEvents.push({ timestamp: txTime, qty });
      }
    }

    // Last 7 calendar days in Philippine Time (6 days ago -> Today)
    const phtTodayMidnight = getPHTTodayMidnightEpoch();
    const weekdayFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: PHILIPPINES_TIMEZONE,
      weekday: 'narrow',
    });
    const last7Days: { dateKey: string; label: string }[] = [];
    for (let i = 6; i >= 0; i--) {
      const noonEpoch = phtTodayMidnight - (i * 24 - 12) * 60 * 60 * 1000;
      const parts = getPHTParts(noonEpoch);
      last7Days.push({
        dateKey: parts.dateKey,
        label: weekdayFormatter.format(new Date(noonEpoch)),
      });
    }
    const todayKey = last7Days[6].dateKey;
    const yesterdayKey = last7Days[5].dateKey;

    return Array.from(soldMap.values())
      .filter((item) => item.totalSold > 0)
      .sort((a, b) => b.totalSold - a.totalSold)
      .slice(0, 3)
      .map((item) => {
        // 1. Exact mathematical percentage share of all store items sold
        const calculatedPercent =
          totalAllUnitsSold > 0
            ? Math.round((item.totalSold / totalAllUnitsSold) * 100)
            : 0;

        // 2. Real 7-day daily units sold in PHT (no synthetic or interpolated values)
        const historyPoints = last7Days.map((d) => item.dateSales.get(d.dateKey) || 0);
        const historyLabels = last7Days.map((d) => d.label);

        // 3. Real Trend Direction & Label
        const todayUnits = item.dateSales.get(todayKey) || 0;
        const yesterdayUnits = item.dateSales.get(yesterdayKey) || 0;

        let trendLabel = t('home.storeShare', { pct: calculatedPercent });
        let trendDirection: 'up' | 'down' | 'neutral' = 'neutral';

        if (yesterdayUnits > 0) {
          const diff = todayUnits - yesterdayUnits;
          const trendPct = Math.round((diff / yesterdayUnits) * 100);
          if (trendPct > 0) {
            trendLabel = t('home.vsYesterday', { pct: `+${trendPct}` });
            trendDirection = 'up';
          } else if (trendPct < 0) {
            trendLabel = t('home.vsYesterday', { pct: `${trendPct}` });
            trendDirection = 'down';
          } else {
            trendLabel = t('home.sameAsYesterday');
            trendDirection = 'neutral';
          }
        } else if (todayUnits > 0) {
          trendLabel = t('home.soldToday', { count: `+${todayUnits}` });
          trendDirection = 'up';
        }

        return {
          productId: item.productId,
          name: item.name,
          totalSold: item.totalSold,
          revenue: item.revenue,
          category: item.category,
          percentage: calculatedPercent,
          trendLabel,
          trendDirection,
          historyPoints,
          historyLabels,
        };
      });
  }, [completedSales, products, t]);

  // Sales in current month (PHT)
  const currentMonthSales = useMemo(() => {
    return completedSales
      .filter((s) => isTransactionInPHTPeriod(s, 'month'))
      .reduce((acc, s) => acc + (s.total || 0), 0);
  }, [completedSales]);

  // Growth calculation in PHT
  const growthMetrics = useMemo(() => calculatePHTSalesGrowth(completedSales), [completedSales]);
  const todaySalesTotal = growthMetrics?.todayTotal ?? 0;

  // Selected period displayed values
  const displayedSalesTotal = useMemo(() => {
    switch (activeTimeframe) {
      case 'today':
        return todaySalesTotal;
      case 'week':
        return growthMetrics?.thisWeekTotal ?? 0;
      case 'all':
        return totalSalesRevenue;
      case 'month':
      default:
        return currentMonthSales;
    }
  }, [activeTimeframe, todaySalesTotal, growthMetrics, totalSalesRevenue, currentMonthSales]);

  // Current Balance reflects sales revenue generated within the app
  const currentBalance = displayedSalesTotal;
  const rollingBalance = useRollingNumber(currentBalance, !isPriceHidden);

  // Gross income and Net income scoped identically to activeTimeframe
  const incomeSummary = useMemo(() => {
    const periodKey =
      activeTimeframe === 'today'
        ? 'day'
        : activeTimeframe === 'week'
        ? 'week'
        : activeTimeframe === 'month'
        ? 'month'
        : 'all';

    const periodSales =
      periodKey === 'all'
        ? completedSales
        : completedSales.filter((s) => isTransactionInPHTPeriod(s, periodKey));
    const periodExpenses = (
      periodKey === 'all'
        ? expenses
        : expenses.filter((entry) => isEpochInPHTPeriod(entry.createdAt, periodKey))
    )
      .slice()
      .sort((a, b) => b.createdAt - a.createdAt);

    const totalExpenses = roundMoney(
      periodExpenses.reduce((sum, entry) => sum + entry.amount, 0)
    );
    const grossIncomeData = calculateGrossIncome(periodSales, products);
    const hasIncomeBasis = grossIncomeData.hasTrackedItems || totalExpenses > 0;
    const netIncome = roundMoney(grossIncomeData.grossIncome - totalExpenses);

    return {
      grossIncome: grossIncomeData.grossIncome,
      hasTrackedItems: grossIncomeData.hasTrackedItems,
      totalExpenses,
      hasIncomeBasis,
      netIncome,
      periodExpenses,
    };
  }, [activeTimeframe, completedSales, expenses, products]);

  const targetGrossIncome = incomeSummary.hasTrackedItems ? incomeSummary.grossIncome : 0;
  const targetNetIncome = incomeSummary.hasIncomeBasis ? incomeSummary.netIncome : 0;
  const rollingGrossIncome = useRollingNumber(targetGrossIncome, !isPriceHidden);
  const rollingNetIncome = useRollingNumber(targetNetIncome, !isPriceHidden);
  const grossHasCents = Math.abs(roundMoney(targetGrossIncome) - Math.round(roundMoney(targetGrossIncome))) >= 0.005;
  const netHasCents = Math.abs(roundMoney(targetNetIncome) - Math.round(roundMoney(targetNetIncome))) >= 0.005;

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = expenseLabel.trim();
    const numAmount = roundMoney(Number(expenseAmount));
    if (!trimmed) {
      toast.error(t('home.expenseNameRequired'));
      return;
    }
    if (isNaN(numAmount) || numAmount <= 0) {
      toast.error(t('home.expenseAmountInvalid'));
      return;
    }

    const todayKey = getPHTParts(new Date()).dateKey;
    const chosenKey = /^\d{4}-\d{2}-\d{2}$/.test(expenseDate) ? expenseDate : todayKey;
    let createdAt = Date.now();
    if (chosenKey !== todayKey) {
      const [y, m, d] = chosenKey.split('-').map(Number);
      // Midday in PHT (UTC+8) keeps the entry on the selected calendar day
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
    toast.success(t('home.expenseAdded'));
  };

  const handleDeleteExpense = (id: string) => {
    const next = expenses.filter((entry) => entry.id !== id);
    setExpenses(next);
    saveExpenses(next);
    toast.success(t('home.expenseRemoved'));
  };

  const currencySymbol = userProfile?.currency?.includes('$') ? '$' : '₱';
  const formatCurrency = (val?: number | null) => {
    const num = typeof val === 'number' && !isNaN(val) ? roundMoney(val) : 0;
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(num);
    const hasCents = Math.abs(abs - Math.round(abs)) >= 0.005;
    return `${sign}${currencySymbol}${abs.toLocaleString('en-PH', {
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: hasCents ? 2 : 0,
    })}`;
  };
  const currentBalanceHasCents = Math.abs(roundMoney(currentBalance) - Math.round(roundMoney(currentBalance))) >= 0.005;

  const { closestGoal, closestGoalLottieVariant } = useMemo(() => {
    const allCards = buildUnifiedGoalCards(
      sales,
      storeGoals,
      customGoals,
      currencySymbol,
      language
    );
    const closest = pickClosestGoal(allCards);
    if (!closest) {
      return { closestGoal: null, closestGoalLottieVariant: 'target' as const };
    }
    const idx = allCards.findIndex((card) => card.id === closest.id);
    return {
      closestGoal: closest,
      closestGoalLottieVariant: getGoalLottieVariant(idx >= 0 ? idx : 0),
    };
  }, [sales, storeGoals, customGoals, currencySymbol, language]);

  const getPeriodLabel = () => {
    switch (activeTimeframe) {
      case 'today':
        return t('home.periodToday');
      case 'week':
        return t('home.periodWeek');
      case 'all':
        return t('home.periodAll');
      case 'month':
      default:
        return t('home.periodMonth');
    }
  };

  // Derive relative comparison diff based on activeTimeframe
  const comparisonData = useMemo(() => {
    switch (activeTimeframe) {
      case 'today':
        return { diff: growthMetrics?.dayGrowthDiff ?? 0, isAllTime: false };
      case 'week':
        return { diff: growthMetrics?.growthDiff ?? 0, isAllTime: false };
      case 'month':
        return { diff: growthMetrics?.monthGrowthDiff ?? 0, isAllTime: false };
      case 'all':
      default:
        return { diff: 0, isAllTime: true };
    }
  }, [activeTimeframe, growthMetrics]);

  // Real 7-day sales revenue totals (PHT) mapped to a smooth non-overshooting SVG sparkline
  const last7DaysSparkline = useMemo(() => {
    const phtTodayMidnight = getPHTTodayMidnightEpoch();
    const dailyTotals = new Map<string, number>();

    for (const sale of completedSales) {
      const key = getPHTParts(getTransactionTimestamp(sale)).dateKey;
      dailyTotals.set(key, (dailyTotals.get(key) || 0) + (sale.total || 0));
    }

    const days: { dateKey: string; total: number; isToday: boolean }[] = [];
    for (let i = 6; i >= 0; i--) {
      const noonEpoch = phtTodayMidnight - (i * 24 - 12) * 60 * 60 * 1000;
      const dateKey = getPHTParts(noonEpoch).dateKey;
      days.push({
        dateKey,
        total: dailyTotals.get(dateKey) || 0,
        isToday: i === 0,
      });
    }

    const width = 108;
    const height = 44;
    const padX = 5;
    const padTop = 7;
    const padBottom = 6;
    const innerW = width - padX * 2;
    const innerH = height - padTop - padBottom;
    const baseY = height - padBottom;
    const max = Math.max(...days.map((d) => d.total), 0);

    const points = days.map((d, idx) => {
      const x = padX + (days.length > 1 ? (idx / (days.length - 1)) * innerW : innerW / 2);
      const y = max > 0 ? padTop + (1 - d.total / max) * innerH : baseY;
      return { x, y, total: d.total, isToday: d.isToday };
    });

    // Horizontal-tangent cubic Bezier stays strictly within adjacent y bounds (no overshoot)
    let linePath = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      const midX = ((prev.x + curr.x) / 2).toFixed(1);
      linePath += ` C ${midX} ${prev.y.toFixed(1)}, ${midX} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
    }

    const first = points[0];
    const last = points[points.length - 1];
    const areaPath = `${linePath} L ${last.x.toFixed(1)} ${baseY.toFixed(1)} L ${first.x.toFixed(1)} ${baseY.toFixed(1)} Z`;

    return { width, height, linePath, areaPath, lastPoint: last, hasSales: max > 0 };
  }, [completedSales]);

  return (
    <motion.div
      id="home-screen-view"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
      className="w-full max-w-[430px] mx-auto min-h-screen flex flex-col bg-[#F7F9FB]"
      style={{
        paddingBottom: 'calc(5.75rem + env(safe-area-inset-bottom, 8px))',
      }}
    >
      {/* ============================================================ */}
      {/* TOP HERO HEADER (LEFT-ALIGNED EDITORIAL, NO GRADIENT/CARD)    */}
      {/* ============================================================ */}
      <div
        id="home-hero-header"
        className="w-full relative z-30 select-none bg-[#F7F9FB] px-3"
        style={{
          paddingTop: 'calc(var(--safe-area-top, env(safe-area-inset-top, 0px)) + 16px)',
        }}
      >
        {/* White Sales Hero Container matching Most sold products cards */}
        <div className="relative z-20 min-h-[164px] sm:min-h-[172px] flex flex-col bg-white rounded-[14px] pt-3.5 pb-3.5 px-5 sm:pt-4 sm:pb-4 sm:px-6 border border-[#E5E8E5] shadow-[0_2px_10px_rgba(32,37,34,0.02)]">
          {/* Main Row: Left (Sales label flush above figure) + Right (eye toggle + 7-Day sparkline) */}
          <div className="flex items-start justify-between gap-3 relative z-10">
            <div className="min-w-0 flex flex-col">
              <span className="text-[13.5px] font-medium text-[#68716C] leading-none">
                {t('home.sales')}
              </span>
              {isPriceHidden ? (
                <span className="text-[32px] sm:text-[35px] font-bold text-black tracking-widest leading-[1.06] block">
                  ••••••
                </span>
              ) : (
                <h1 className="text-[32px] sm:text-[35px] font-bold text-black tracking-[-0.035em] tabular-nums leading-[1.06]">
                  {formatCurrency(currentBalanceHasCents ? rollingBalance : Math.round(rollingBalance))}
                </h1>
              )}

              {/* Comparison indicator: hidden when diff is 0, no container or +/- sign */}
              {comparisonData.isAllTime ? (
                <p className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#68716C] tabular-nums">
                  <Receipt size={13} strokeWidth={2} className="text-[#929A95] shrink-0" />
                  <span>
                    {completedSales.length === 1
                      ? t('home.totalSale', { count: completedSales.length })
                      : t('home.totalSales', { count: completedSales.length })}
                  </span>
                </p>
              ) : !isPriceHidden && Math.abs(comparisonData.diff) >= 0.005 ? (
                <p
                  className={`mt-1.5 inline-flex items-center gap-1 text-[12.5px] font-semibold tabular-nums ${
                    comparisonData.diff > 0 ? 'text-[#00A652]' : 'text-[#D94841]'
                  }`}
                >
                  {comparisonData.diff > 0 ? (
                    <TrendingUp size={13.5} strokeWidth={2.3} className="shrink-0" />
                  ) : (
                    <TrendingDown size={13.5} strokeWidth={2.3} className="shrink-0" />
                  )}
                  <span>{formatCurrency(Math.abs(comparisonData.diff))}</span>
                </p>
              ) : null}
            </div>

            <div className="flex flex-col items-end shrink-0 gap-1">
              <button
                type="button"
                id="home-balance-visibility-toggle"
                onClick={() => setIsPriceHidden((prev) => !prev)}
                className="w-8 h-8 -mr-1.5 -mt-1.5 rounded-full hover:bg-[#F1F4F2] active:bg-[#E1E6E2] flex items-center justify-center text-[#68716C] hover:text-[#202522] transition-colors cursor-pointer shrink-0 focus-visible:outline-none"
                aria-label={isPriceHidden ? t('home.showAmount') : t('home.hideAmount')}
              >
                {isPriceHidden ? (
                  <EyeOff size={18} strokeWidth={2} />
                ) : (
                  <Eye size={18} strokeWidth={2} />
                )}
              </button>

              {/* 7-day real sales smooth line graph */}
              <svg
                width={last7DaysSparkline.width}
                height={last7DaysSparkline.height}
                viewBox={`0 0 ${last7DaysSparkline.width} ${last7DaysSparkline.height}`}
                fill="none"
                className="w-[116px] sm:w-[124px] h-[48px] sm:h-[52px] shrink-0"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="home-sales-sparkline-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#00A652" stopOpacity="0.18" />
                    <stop offset="100%" stopColor="#00A652" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {last7DaysSparkline.hasSales && (
                  <path
                    d={last7DaysSparkline.areaPath}
                    fill="url(#home-sales-sparkline-fill)"
                  />
                )}
                <path
                  d={last7DaysSparkline.linePath}
                  stroke={last7DaysSparkline.hasSales ? '#00A652' : '#66CA97'}
                  strokeOpacity={last7DaysSparkline.hasSales ? 1 : 0.55}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle
                  cx={last7DaysSparkline.lastPoint.x}
                  cy={last7DaysSparkline.lastPoint.y}
                  r="3.2"
                  fill={last7DaysSparkline.hasSales ? '#00A652' : '#66CA97'}
                  stroke="#FFFFFF"
                  strokeWidth="1.8"
                />
              </svg>
            </div>
          </div>

          {/* Bottom Row: Containerless Period Selector anchored at the very bottom */}
          <div className="mt-auto pt-3 flex items-center justify-start relative z-30">
            <div className="relative">
              <button
                type="button"
                id="home-period-dropdown-button"
                onClick={() => setIsPeriodDropdownOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 py-0.5 text-[#202522] hover:text-[#00A652] text-[13px] font-semibold bg-transparent transition-colors cursor-pointer focus-visible:outline-none"
              >
                <span className="whitespace-nowrap">{getPeriodLabel()}</span>
                <ChevronDown
                  size={14}
                  strokeWidth={2.2}
                  className={`text-[#68716C] transition-transform duration-200 ${
                    isPeriodDropdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {/* Dropdown Menu */}
              <AnimatePresence>
                {isPeriodDropdownOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setIsPeriodDropdownOpen(false)}
                    />
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95, y: -4 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: -4 }}
                      transition={{ duration: 0.15 }}
                      className="absolute top-full mt-1.5 left-0 z-50 w-36 bg-white rounded-[14px] p-1.5 shadow-xl border border-[#E1E6E2] text-[#202522]"
                    >
                      {(
                        [
                          { id: 'month', label: t('home.periodMonth') },
                          { id: 'today', label: t('home.periodToday') },
                          { id: 'week', label: t('home.periodWeek') },
                          { id: 'all', label: t('home.periodAll') },
                        ] as const
                      ).map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => {
                            setActiveTimeframe(option.id);
                            setIsPeriodDropdownOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 text-[12.5px] rounded-xl font-medium transition-colors cursor-pointer ${
                            activeTimeframe === option.id
                              ? 'bg-[#E6F6EE] text-[#00A652] font-semibold'
                              : 'text-[#202522] hover:bg-[#F4F6F4]'
                          }`}
                        >
                          {option.label}
                        </button>
                      ))}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Attached Gray Continuation Tray (Maya-style layered footer): Gross/Net Income + Add expenses */}
        <div
          id="home-income-summary-tray"
          className="relative z-10 w-full -mt-[14px] pt-[26px] sm:pt-[28px] pb-3.5 sm:pb-4 px-4 sm:px-5 bg-[#EEF2F5] rounded-b-[14px] flex items-center justify-between gap-3"
        >
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('statistics')}
            aria-label="View income and expenses in statistics"
            className="flex items-start gap-7 sm:gap-9 min-w-0 text-left cursor-pointer focus-visible:outline-none"
          >
            <div className="min-w-0">
              <p className="text-[11.5px] font-medium text-[#68716C] leading-tight whitespace-nowrap">
                {t('home.grossIncome')}
              </p>
              <p className="mt-0.5 text-[15px] sm:text-[15.5px] font-bold text-black tabular-nums leading-tight truncate">
                {isPriceHidden
                  ? '••••'
                  : formatCurrency(grossHasCents ? rollingGrossIncome : Math.round(rollingGrossIncome))}
              </p>
            </div>

            <div className="min-w-0">
              <p className="text-[11.5px] font-medium text-[#68716C] leading-tight whitespace-nowrap">
                {t('home.netIncome')}
              </p>
              <p className="mt-0.5 text-[15px] sm:text-[15.5px] font-bold text-black tabular-nums leading-tight truncate">
                {isPriceHidden
                  ? '••••'
                  : formatCurrency(netHasCents ? rollingNetIncome : Math.round(rollingNetIncome))}
              </p>
            </div>
          </button>

          <button
            type="button"
            id="home-add-expenses-button"
            onClick={() => {
              setExpenses(loadExpenses());
              setExpenseDate(getPHTParts(new Date()).dateKey);
              setIsExpensesModalOpen(true);
            }}
            className="shrink-0 h-9 px-3.5 rounded-[8px] bg-[#00A652] hover:bg-[#008E46] active:bg-[#00773B] active:scale-[0.98] text-white text-[12px] sm:text-[12.5px] font-semibold whitespace-nowrap transition-all cursor-pointer focus-visible:outline-none"
          >
            {t('home.addExpenses')}
          </button>
        </div>
      </div>

      {/* ============================================================ */}
      {/* CONTENT SECTION (CARDS & OVERVIEW)                            */}
      {/* ============================================================ */}
      <div className="flex-1 bg-[#F7F9FB] relative z-10 pt-5 px-5">
        {/* Section Header: Quick actions */}
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[16.5px] font-bold text-[#202522]">
            {t('home.quickActions')}
          </h2>
        </div>

        {/* 4 iOS-Style Squircle Quick Action Buttons with 3D Clay Icons */}
        <div className="grid grid-cols-4 gap-2 mb-6 w-full">
          {[
            {
              id: 'home-total-sales-card',
              label: t('home.actionSales'),
              ariaLabel: t('home.actionSales'),
              iconSrc: quickSalesIcon,
              onClick: () => onNavigate && onNavigate('sales'),
            },
            {
              id: 'home-goals-card',
              label: t('home.actionGoals'),
              ariaLabel: t('home.actionGoals'),
              iconSrc: quickGoalsIcon,
              onClick: () => onNavigate && onNavigate('goals'),
            },
            {
              id: 'home-loans-card',
              label: t('home.actionLoans'),
              ariaLabel: t('home.actionLoans'),
              iconSrc: quickLoansIcon,
              onClick: () => onNavigate && onNavigate('loans'),
            },
            {
              id: 'home-notes-card',
              label: t('home.actionNotes'),
              ariaLabel: t('home.actionNotes'),
              iconSrc: quickNotesIcon,
              onClick: () => onNavigate && onNavigate('notes'),
            },
          ].map(({ id, label, ariaLabel, iconSrc, onClick }) => (
            <button
              key={id}
              id={id}
              type="button"
              onClick={onClick}
              aria-label={ariaLabel}
              className="group w-full flex flex-col items-center gap-2 cursor-pointer select-none focus-visible:outline-none active:scale-95 transition-transform"
            >
              <div className="w-full h-[88px] sm:h-[94px] rounded-[14px] bg-[#EEF2F5] group-hover:bg-[#E6F6EE]/70 flex items-center justify-center transition-colors">
                <img
                  src={iconSrc}
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  decoding="async"
                  className="w-[42px] h-[42px] sm:w-[46px] sm:h-[46px] object-contain select-none pointer-events-none transition-transform duration-200 group-hover:scale-105"
                />
              </div>
              <span className="text-[12.5px] font-medium text-[#202522] leading-tight text-center tracking-[-0.01em] whitespace-nowrap">
                {label}
              </span>
            </button>
          ))}
        </div>

        {/* Most Sold Products (Carousel) */}
        <MostSoldProductsCarousel
          items={topSoldProducts}
          onItemClick={() => onNavigate && onNavigate('store')}
        />

        {/* Closest Goal to Completion */}
        {closestGoal && (
          <section aria-label={t('home.goal')} className="mb-6">
            <div className="flex items-center justify-between mb-3.5 px-0.5">
              <h2 className="text-[17px] font-bold text-[#202522]">
                {t('home.goal')}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate && onNavigate('goals')}
                className="text-[13px] font-semibold text-[#68716C] hover:text-[#202522] transition-colors cursor-pointer"
              >
                {t('common.viewAll')}
              </button>
            </div>

            <button
              id="home-closest-goal-card"
              type="button"
              onClick={() => onNavigate && onNavigate('goals')}
              className="w-full text-left rounded-[14px] overflow-hidden bg-[#EEF2F5] cursor-pointer active:scale-[0.99] transition-transform focus-visible:outline-none block"
            >
              <div
                className="relative overflow-hidden px-5 py-4 min-h-[82px] sm:min-h-[88px] flex items-center"
                style={{ backgroundColor: closestGoal.bannerColor }}
              >
                <GoalTargetLottie variant={closestGoalLottieVariant} />
                <h3
                  className="relative z-10 pr-[76px] text-[19px] sm:text-[21px] font-bold tracking-[-0.02em] leading-snug min-w-0 line-clamp-2 break-words"
                  style={{ color: PASTEL_CARD_TEXT.title }}
                >
                  {closestGoal.title}
                </h3>
              </div>

              <div className="px-5 pt-4 pb-5">
                <p
                  className={`text-[13px] font-semibold leading-snug ${
                    typeof closestGoal.target === 'number' || closestGoal.pct === 100
                      ? 'text-[#00A652]'
                      : ''
                  }`}
                  style={
                    typeof closestGoal.target !== 'number' && closestGoal.pct < 100
                      ? { color: PASTEL_CARD_TEXT.subtitle }
                      : undefined
                  }
                >
                  {closestGoal.eyebrow}
                </p>

                {typeof closestGoal.current === 'number' &&
                  typeof closestGoal.target === 'number' && (
                    <div className="mt-2 flex items-baseline gap-1.5 min-w-0 flex-wrap">
                      <span
                        className="text-[22px] sm:text-[24px] font-bold tracking-[-0.025em] tabular-nums leading-tight"
                        style={{ color: PASTEL_CARD_TEXT.title }}
                      >
                        {formatCurrency(closestGoal.current)}
                      </span>
                      <span
                        className="text-[13px] sm:text-[14px] font-medium tabular-nums leading-tight"
                        style={{ color: PASTEL_CARD_TEXT.subtitle }}
                      >
                        / {formatCurrency(closestGoal.target)}
                      </span>
                    </div>
                  )}

                <div className="mt-3 flex items-center gap-3">
                  <div
                    role="progressbar"
                    aria-valuenow={closestGoal.pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="flex-1 flex items-center gap-1.5"
                  >
                    {Array.from({ length: 10 }).map((_, idx) => {
                      const filled =
                        closestGoal.pct <= 0
                          ? 0
                          : closestGoal.pct >= 100
                          ? 10
                          : Math.max(
                              1,
                              Math.min(10, Math.round((closestGoal.pct / 100) * 10))
                            );
                      return (
                        <span
                          key={idx}
                          className={`flex-1 h-2 rounded-full transition-colors duration-300 ${
                            idx < filled ? 'bg-[#00A652]' : 'bg-white'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <span
                    className="text-[13px] font-semibold tabular-nums shrink-0"
                    style={{ color: PASTEL_CARD_TEXT.subtitle }}
                  >
                    {closestGoal.pct}%
                  </span>
                </div>
              </div>
            </button>
          </section>
        )}

        {/* In-app PWA install prompt banner */}
        <div className="-mx-1 mb-5">
          <PWAInstallButton variant="banner" />
        </div>

        {/* Transaction Section */}
        <section aria-label={t('home.transaction')} className="mb-4">
          <div className="flex items-center justify-between mb-3 px-0.5">
            <h2 className="text-[17px] font-bold text-[#202522]">
              {t('home.transaction')}
            </h2>
          </div>

          {recentTransactions.length === 0 ? (
            <div className="py-8 text-center flex flex-col items-center my-1">
              <Receipt size={32} strokeWidth={1.5} className="text-[#68716C]/60 mb-2.5" />
              <p className="text-[14px] font-semibold text-[#202522] mb-1">
                {t('home.noTransactionsTitle')}
              </p>
              <p className="text-[13px] text-[#68716C] mb-4 max-w-xs mx-auto">
                {t('home.noTransactionsBody')}
              </p>
              <button
                type="button"
                onClick={onNewSaleClick}
                className="inline-flex items-center justify-center px-6 py-3 bg-[#00A652] text-white text-[14px] font-semibold rounded-full hover:bg-[#008E46] active:bg-[#00773B] active:scale-98 transition-all cursor-pointer shadow-[0_4px_14px_rgba(0,166,82,0.25)]"
              >
                {t('home.recordFirstSale')}
              </button>
            </div>
          ) : (
            <div
              id="home-transactions-list"
              className="bg-white rounded-[14px] border border-[#E5E8E5] divide-y divide-[#EEF2EF] shadow-[0_2px_10px_rgba(32,37,34,0.02)] overflow-hidden"
            >
              {recentTransactions.map((sale) => {
                const paymentLabel =
                  sale.paymentMethod === 'gcash'
                    ? t('common.gcash')
                    : sale.paymentMethod === 'card'
                    ? t('common.card')
                    : t('common.cash');
                return (
                  <button
                    key={sale.id || sale.transactionNumber}
                    type="button"
                    onClick={() => setSelectedTransaction(sale)}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer hover:bg-[#FAFBFB] active:bg-[#F3F5F4] transition-colors min-h-[54px]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-semibold text-[#202522] truncate">
                        {sale.primaryItemName}
                        {sale.items.length > 1 && (
                          <span className="text-[12px] font-normal text-[#8E9791] ml-1.5">
                            {t('common.moreCount', { count: sale.items.length - 1 })}
                          </span>
                        )}
                      </p>
                      <p className="text-[12px] text-[#68716C] truncate mt-0.5 tabular-nums">
                        {sale.itemCount} {sale.itemCount === 1 ? t('common.unit') : t('common.units')} · {paymentLabel} · {formatPHTDateOnly(getTransactionTimestamp(sale))}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="block text-[14px] font-semibold tabular-nums text-[#202522]">
                        {formatCurrency(sale.total)}
                      </span>
                    </div>
                  </button>
                );
              })}

              <button
                id="home-transactions-see-more"
                type="button"
                onClick={() => onNavigate && onNavigate('sales')}
                className="w-full py-3.5 px-4 text-center text-[13.5px] font-semibold text-[#00A652] hover:bg-[#FAFBFB] active:bg-[#F3F5F4] transition-colors cursor-pointer"
              >
                {t('common.seeMore')}
              </button>
            </div>
          )}
        </section>
      </div>

      <TransactionDetailModal
        isOpen={Boolean(selectedTransaction)}
        transaction={selectedTransaction}
        storeName={userProfile?.storeName}
        tinNumber={userProfile?.tinNumber}
        currencySymbol={currencySymbol}
        onClose={() => setSelectedTransaction(null)}
      />

      {/* Expenses Slide-Up Sheet */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isExpensesModalOpen && (
              <div
                id="home-expenses-modal-backdrop"
                className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#252825]/40 backdrop-blur-xs p-0 sm:p-4"
                role="dialog"
                aria-modal="true"
                aria-labelledby="home-expenses-modal-title"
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
                  id="home-expenses-modal-sheet"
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
                      id="home-expenses-modal-title"
                      className="text-[17px] font-bold text-[#202522]"
                    >
                      {t('home.expensesTitle')}
                    </h2>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[14px] font-semibold text-[#68716C] tabular-nums">
                        {formatCurrency(incomeSummary.totalExpenses)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsExpensesModalOpen(false)}
                        className="w-9 h-9 -mr-1.5 rounded-full hover:bg-[#F1F4F2] text-[#68716C] hover:text-[#202522] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                        aria-label={t('common.close')}
                      >
                        <X size={18} />
                      </button>
                    </div>
                  </div>

                  <div className="overflow-y-auto space-y-5 px-1 -mx-1 pb-1">
                    <form onSubmit={handleAddExpense} className="space-y-2.5">
                      <input
                        id="home-expense-label-input"
                        type="text"
                        placeholder={t('home.expenseNamePlaceholder')}
                        value={expenseLabel}
                        onChange={(e) => setExpenseLabel(e.target.value)}
                        className="w-full h-11.5 px-4 rounded-xl bg-[#F4F6F5] text-[14px] text-[#202522] placeholder:text-[#8E9791] transition-colors focus:outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-[#00A652]/30"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          id="home-expense-amount-input"
                          type="number"
                          inputMode="decimal"
                          min="0.01"
                          step="any"
                          placeholder={`${t('home.expenseAmountPlaceholder')} (${currencySymbol})`}
                          value={expenseAmount}
                          onChange={(e) => setExpenseAmount(e.target.value)}
                          onWheel={(e) => e.currentTarget.blur()}
                          className="w-full min-w-0 h-11.5 px-4 rounded-xl bg-[#F4F6F5] text-[14px] text-[#202522] placeholder:text-[#8E9791] tabular-nums transition-colors focus:outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-[#00A652]/30"
                        />
                        <input
                          id="home-expense-date-input"
                          type="date"
                          max={getPHTParts(new Date()).dateKey}
                          value={expenseDate}
                          onChange={(e) => setExpenseDate(e.target.value)}
                          aria-label={t('home.expenseDate')}
                          className="w-full min-w-0 h-11.5 px-3 rounded-xl bg-[#F4F6F5] text-[13.5px] text-[#202522] transition-colors focus:outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-[#00A652]/30"
                        />
                      </div>
                      <button
                        type="submit"
                        className="w-full h-11.5 rounded-xl bg-[#00A652] hover:bg-[#008E46] active:scale-[0.99] text-white text-[14px] font-semibold cursor-pointer transition-all"
                      >
                        {t('home.addExpense')}
                      </button>
                    </form>

                    <div>
                      {incomeSummary.periodExpenses.length === 0 ? (
                        <p className="text-[13px] text-[#8E9791] py-4 border-t border-[#EEF2EF] text-center">
                          {t('home.noExpensesYet')}
                        </p>
                      ) : (
                        <div className="divide-y divide-[#EEF2EF] border-t border-b border-[#EEF2EF]">
                          {incomeSummary.periodExpenses.map((entry) => (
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
                                  aria-label={`${t('home.removeExpenseAria')} ${entry.label}`}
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
