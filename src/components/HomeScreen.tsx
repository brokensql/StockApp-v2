import React, { useState, useMemo, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Receipt,
  ChevronDown,
  Eye,
  EyeOff,
  Store,
  TrendingUp,
  TrendingDown,
} from 'lucide-react';
import quickSalesIcon from '../assets/images/quick-sales.webp';
import quickGoalsIcon from '../assets/images/quick-goals.webp';
import quickLoansIcon from '../assets/images/quick-loans.webp';
import quickLowstockIcon from '../assets/images/quick-lowstock.webp';
import { NavTab, Product, SaleTransaction, UserProfile } from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { ReceiptTicketCard } from './ReceiptTicketCard';
import { MostSoldProductsCarousel } from './MostSoldProductsCarousel';
import { LowStockAlertsModal } from './StoreOverviewModals';
import { SwipeDeck } from '@/components/ui/swipe-deck';
import {
  calculatePHTSalesGrowth,
  getPHTParts,
  getPHTTodayMidnightEpoch,
  getTransactionTimestamp,
  isCompletedSale,
  isTransactionInPHTPeriod,
  PHILIPPINES_TIMEZONE,
} from '../utils/philippineDate';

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
  onNavigate,
  onNewSaleClick,
}) => {
  const [isPriceHidden, setIsPriceHidden] = useState<boolean>(false);
  const [activeTimeframe, setActiveTimeframe] = useState<TimeframeFilter>('today');
  const [isPeriodDropdownOpen, setIsPeriodDropdownOpen] = useState<boolean>(false);
  const [isLowStockModalOpen, setIsLowStockModalOpen] = useState<boolean>(false);

  const completedSales = useMemo(() => sales.filter((s) => isCompletedSale(s)), [sales]);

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

        let trendLabel = `${calculatedPercent}% store share`;
        let trendDirection: 'up' | 'down' | 'neutral' = 'neutral';

        if (yesterdayUnits > 0) {
          const diff = todayUnits - yesterdayUnits;
          const trendPct = Math.round((diff / yesterdayUnits) * 100);
          if (trendPct > 0) {
            trendLabel = `+${trendPct}% vs yesterday`;
            trendDirection = 'up';
          } else if (trendPct < 0) {
            trendLabel = `${trendPct}% vs yesterday`;
            trendDirection = 'down';
          } else {
            trendLabel = 'Same as yesterday';
            trendDirection = 'neutral';
          }
        } else if (todayUnits > 0) {
          trendLabel = `+${todayUnits} sold today`;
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
  }, [completedSales, products]);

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

  const currencySymbol = userProfile?.currency?.includes('$') ? '$' : '₱';
  const formatCurrency = (val?: number | null) => {
    const num = typeof val === 'number' && !isNaN(val) ? val : 0;
    return `${currencySymbol}${num.toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  const getPeriodLabel = () => {
    switch (activeTimeframe) {
      case 'today':
        return 'Today';
      case 'week':
        return 'This Week';
      case 'all':
        return 'All Time';
      case 'month':
      default:
        return 'This month';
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
        className="w-full relative z-30 select-none bg-[#F7F9FB] px-5"
        style={{
          paddingTop: 'calc(var(--safe-area-top, env(safe-area-inset-top, 0px)) + 14px)',
        }}
      >
        {/* Row 1: Store Identity (Left) + Privacy Toggle (Right) */}
        <div className="pt-2 pb-5 flex items-center justify-between gap-3 relative z-20">
          <button
            type="button"
            id="home-avatar-profile-button"
            onClick={() => onNavigate && onNavigate('profile')}
            className="flex items-center gap-3 cursor-pointer group focus-visible:outline-none min-w-0 min-h-[44px] text-left"
            aria-label="View Profile"
          >
            <div className="relative shrink-0">
              <div className="w-10 h-10 rounded-full bg-[#E8F3E8] ring-2 ring-white shadow-[0_2px_8px_rgba(32,37,34,0.06)] flex items-center justify-center overflow-hidden group-hover:scale-105 transition-transform">
                {userProfile?.avatarUrl ? (
                  <img
                    src={userProfile.avatarUrl}
                    alt={userProfile.ownerName || 'Profile'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover select-none"
                  />
                ) : (
                  <div className="w-full h-full bg-[#E8F3E8] flex items-center justify-center text-[#2F7D32] font-bold text-[14px]">
                    {userProfile?.ownerName ? userProfile.ownerName.charAt(0).toUpperCase() : 'S'}
                  </div>
                )}
              </div>
              <div className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#2F7D32] ring-2 ring-[#F7F9FB] flex items-center justify-center text-white">
                <Store size={8.5} strokeWidth={2.5} />
              </div>
            </div>
            <div className="min-w-0">
              <p className="text-[14.5px] font-bold text-[#202522] truncate leading-tight">
                {userProfile?.storeName || 'My Store'}
              </p>
              <p className="text-[12px] text-[#68716C] truncate mt-0.5 leading-tight">
                {userProfile?.ownerName || 'Store Owner'}
              </p>
            </div>
          </button>

          {/* Privacy Visibility Toggle */}
          <button
            type="button"
            id="home-balance-visibility-toggle"
            onClick={() => setIsPriceHidden((prev) => !prev)}
            className="w-10 h-10 rounded-full hover:bg-[#EBEEEB] active:bg-[#E1E6E2] flex items-center justify-center text-[#68716C] hover:text-[#202522] transition-colors cursor-pointer shrink-0 focus-visible:outline-none"
            aria-label={isPriceHidden ? 'Show balance' : 'Hide balance'}
          >
            {isPriceHidden ? (
              <EyeOff size={19} strokeWidth={2} />
            ) : (
              <Eye size={19} strokeWidth={2} />
            )}
          </button>
        </div>

        {/* Light Soft-Sage Sales Hero Container (no overflow-hidden so dropdown renders freely) */}
        <div className="relative z-20 min-h-[164px] sm:min-h-[172px] flex flex-col justify-between bg-gradient-to-br from-[#E8F3E8] via-[#E8F3E8]/55 to-white rounded-[26px] p-5 sm:p-6 border border-[#81B783]/35 shadow-[0_6px_22px_rgba(47,125,50,0.08)]">
          {/* Row 2: Kicker + Period Selector aligned on the same baseline */}
          <div className="flex items-center justify-between gap-2 relative z-30">
            <span className="text-[13.5px] font-medium text-[#68716C]">
              Current sales
            </span>

            {/* Timeframe / Period Selector */}
            <div className="relative">
              <button
                type="button"
                id="home-period-dropdown-button"
                onClick={() => setIsPeriodDropdownOpen((prev) => !prev)}
                className="flex items-center gap-1 h-8 px-3 -mr-1 rounded-full bg-white/85 hover:bg-white active:bg-[#E8F3E8] border border-[#81B783]/25 text-[#202522] text-[12.5px] font-medium shadow-[0_1px_3px_rgba(32,37,34,0.04)] transition-colors cursor-pointer"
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
                      className="absolute top-full mt-1.5 right-0 z-50 w-36 bg-white rounded-2xl p-1.5 shadow-xl border border-[#E1E6E2] text-[#202522]"
                    >
                      {(
                        [
                          { id: 'month', label: 'This month' },
                          { id: 'today', label: 'Today' },
                          { id: 'week', label: 'This Week' },
                          { id: 'all', label: 'All Time' },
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
                              ? 'bg-[#E8F3E8] text-[#2F7D32] font-semibold'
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

          {/* Row 3: Left-aligned Large Rolling Figure + Right-aligned 7-Day Real Line Graph */}
          <div className="pt-5 flex items-end justify-between gap-3 relative z-10">
            <div className="min-w-0">
              {isPriceHidden ? (
                <span className="text-[38px] sm:text-[42px] font-bold tracking-widest text-[#202522] leading-none block">
                  •••••••
                </span>
              ) : (
                <h1 className="text-[38px] sm:text-[42px] font-bold text-[#202522] tracking-[-0.035em] tabular-nums leading-[1.06]">
                  {formatCurrency(rollingBalance)}
                </h1>
              )}

              {/* Comparison indicator: hidden when diff is 0, no "than last day" suffix */}
              {comparisonData.isAllTime ? (
                <p className="mt-2.5 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#68716C] tabular-nums">
                  <Receipt size={13} strokeWidth={2} className="text-[#929A95] shrink-0" />
                  <span>
                    {completedSales.length} total {completedSales.length === 1 ? 'sale' : 'sales'}
                  </span>
                </p>
              ) : Math.abs(comparisonData.diff) >= 0.005 ? (
                <p
                  className={`mt-2.5 inline-flex items-center gap-1 text-[12.5px] font-semibold tabular-nums px-2.5 py-0.5 rounded-full border ${
                    comparisonData.diff > 0
                      ? 'bg-white/85 border-[#81B783]/35 text-[#2F7D32]'
                      : 'bg-[#FDF0EE] border-[#D94841]/25 text-[#D94841]'
                  }`}
                >
                  {comparisonData.diff > 0 ? (
                    <TrendingUp size={13.5} strokeWidth={2.3} className="shrink-0" />
                  ) : (
                    <TrendingDown size={13.5} strokeWidth={2.3} className="shrink-0" />
                  )}
                  <span>
                    {comparisonData.diff > 0 ? '+' : '-'}
                    {formatCurrency(Math.abs(comparisonData.diff))}
                  </span>
                </p>
              ) : null}
            </div>

            {/* 7-day real sales smooth line graph */}
            <svg
              width={last7DaysSparkline.width}
              height={last7DaysSparkline.height}
              viewBox={`0 0 ${last7DaysSparkline.width} ${last7DaysSparkline.height}`}
              fill="none"
              className="w-[116px] sm:w-[124px] h-[48px] sm:h-[52px] shrink-0 mb-0.5"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="home-sales-sparkline-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2F7D32" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#2F7D32" stopOpacity="0" />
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
                stroke={last7DaysSparkline.hasSales ? '#2F7D32' : '#81B783'}
                strokeOpacity={last7DaysSparkline.hasSales ? 1 : 0.55}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle
                cx={last7DaysSparkline.lastPoint.x}
                cy={last7DaysSparkline.lastPoint.y}
                r="3.2"
                fill={last7DaysSparkline.hasSales ? '#2F7D32' : '#81B783'}
                stroke="#FFFFFF"
                strokeWidth="1.8"
              />
            </svg>
          </div>
        </div>
      </div>

      {/* ============================================================ */}
      {/* CONTENT SECTION (CARDS & OVERVIEW)                            */}
      {/* ============================================================ */}
      <div className="flex-1 bg-[#F7F9FB] relative z-10 pt-5 px-5">
        {/* Section Header: Quick actions */}
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[16.5px] font-bold text-[#202522]">
            Quick actions
          </h2>
        </div>

        {/* 4 iOS-Style Squircle Quick Action Buttons with 3D Clay Icons */}
        <div className="grid grid-cols-4 gap-2.5 sm:gap-3 mb-6 w-full">
          {[
            {
              id: 'home-total-sales-card',
              label: 'Sales',
              ariaLabel: 'Total sales',
              iconSrc: quickSalesIcon,
              onClick: () => onNavigate && onNavigate('sales'),
            },
            {
              id: 'home-goals-card',
              label: 'Goals',
              ariaLabel: 'Goals',
              iconSrc: quickGoalsIcon,
              onClick: () => onNavigate && onNavigate('goals'),
            },
            {
              id: 'home-loans-card',
              label: 'Loans',
              ariaLabel: 'Loans',
              iconSrc: quickLoansIcon,
              onClick: () => onNavigate && onNavigate('loans'),
            },
            {
              id: 'home-low-stock-card',
              label: 'Low stock',
              ariaLabel: 'Low stock',
              iconSrc: quickLowstockIcon,
              onClick: () => setIsLowStockModalOpen(true),
            },
          ].map(({ id, label, ariaLabel, iconSrc, onClick }) => (
            <button
              key={id}
              id={id}
              type="button"
              onClick={onClick}
              aria-label={ariaLabel}
              className="group flex flex-col items-center gap-2 cursor-pointer select-none focus-visible:outline-none active:scale-95 transition-transform"
            >
              <div className="w-full max-w-[78px] aspect-square rounded-[22px] bg-white border border-[#E1E6E2] shadow-[0_2px_8px_rgba(32,37,34,0.04)] group-hover:bg-[#E8F3E8]/40 group-hover:border-[#81B783]/40 flex items-center justify-center p-2.5 transition-colors">
                <img
                  src={iconSrc}
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  decoding="async"
                  className="w-full h-full object-contain select-none pointer-events-none transition-transform duration-200 group-hover:scale-105"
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

        {/* In-app PWA install prompt banner */}
        <div className="-mx-1 mb-5">
          <PWAInstallButton variant="banner" />
        </div>

        {/* Transaction Section */}
        <section aria-label="Transaction" className="mb-4">
          <div className="flex items-center justify-between mb-3.5 px-0.5">
            <h2 className="text-[17px] font-bold text-[#202522]">
              Transaction
            </h2>

            <button
              type="button"
              onClick={() => onNavigate && onNavigate('sales')}
              className="text-[13px] font-semibold text-[#68716C] hover:text-[#202522] transition-colors cursor-pointer"
            >
              View all
            </button>
          </div>

          {completedSales.length === 0 ? (
            <div className="py-8 text-center flex flex-col items-center my-1">
              <Receipt size={32} strokeWidth={1.5} className="text-[#68716C]/60 mb-2.5" />
              <p className="text-[14px] font-semibold text-[#202522] mb-1">
                No transactions yet
              </p>
              <p className="text-[13px] text-[#68716C] mb-4 max-w-xs mx-auto">
                Complete your first checkout to generate and browse receipts here.
              </p>
              <button
                type="button"
                onClick={onNewSaleClick}
                className="inline-flex items-center justify-center px-6 py-3 bg-[#2F7D32] text-white text-[14px] font-semibold rounded-full hover:bg-[#256B29] active:bg-[#1E5A22] active:scale-98 transition-all cursor-pointer shadow-[0_4px_14px_rgba(47,125,50,0.25)]"
              >
                Record your first sale
              </button>
            </div>
          ) : (
            <div className="w-full pt-[50px] pb-1">
              <SwipeDeck<SaleTransaction>
                items={completedSales}
                itemKey={(sale) => sale.id || sale.transactionNumber}
                itemLabel={(sale) => `Receipt ${sale.transactionNumber || sale.id}`}
                label="Transaction receipts deck"
                emptyLabel="All transactions reviewed"
                height="auto"
                peek={3}
                threshold={88}
                stackPosition="top"
                transformOrigin="bottom center"
                cardClassName="absolute inset-x-2 top-0 select-none overflow-visible cursor-grab active:cursor-grabbing"
                showBadges={false}
                hideControls={true}
              >
                {(sale, { active }) => (
                  <div className="w-full select-none">
                    <ReceiptTicketCard
                      transaction={sale}
                      storeName={userProfile?.storeName || sale.storeName}
                      currencySymbol={currencySymbol}
                      hideThankYou
                      hideBrokenLine={!active}
                      isPeekingShadow={!active}
                      maxItems={2}
                    />
                  </div>
                )}
              </SwipeDeck>
            </div>
          )}
        </section>
      </div>

      <LowStockAlertsModal
        isOpen={isLowStockModalOpen}
        onClose={() => setIsLowStockModalOpen(false)}
        products={products}
        onManageInventory={() => onNavigate && onNavigate('store')}
      />
    </motion.div>
  );
};
