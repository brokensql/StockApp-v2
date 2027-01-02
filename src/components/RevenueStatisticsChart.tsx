import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { SaleTransaction } from '../types';
import {
  getPHTParts,
  getPHTTodayMidnightEpoch,
  getPHTYesterdayDateKey,
  getPHTDaysInMonth,
  getTransactionTimestamp,
  isCompletedSale,
  PHILIPPINES_TIMEZONE,
} from '../utils/philippineDate';
import { useLanguage } from '../i18n/LanguageContext';

export type RevenueTimeframe = 'day' | 'week' | 'month' | 'year';

interface RevenueStatisticsChartProps {
  sales: SaleTransaction[];
  timeframe: RevenueTimeframe;
  currencySymbol?: string;
  onTimeframeChange: (tf: RevenueTimeframe) => void;
}

interface ChartPoint {
  label: string;
  fullDate: string;
  currentValue: number;
  previousValue: number;
}

export const RevenueStatisticsChart: React.FC<RevenueStatisticsChartProps> = ({
  sales = [],
  timeframe,
  currencySymbol = '₱',
  onTimeframeChange,
}) => {
  const { t, language } = useLanguage();
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  // Group completed sales by Philippine dateKey (YYYY-MM-DD) and hour
  const { salesByDate, salesByHourToday, salesByHourYesterday } = useMemo(() => {
    const byDate: Record<string, number> = {};
    const byHourToday: Record<number, number> = {};
    const byHourYesterday: Record<number, number> = {};

    const todayParts = getPHTParts(new Date());
    const yesterdayDateKey = getPHTYesterdayDateKey();

    for (const s of sales) {
      if (!isCompletedSale(s)) continue;
      const epoch = getTransactionTimestamp(s);
      const parts = getPHTParts(epoch);
      byDate[parts.dateKey] = (byDate[parts.dateKey] || 0) + s.total;

      if (parts.dateKey === todayParts.dateKey) {
        byHourToday[parts.hour] = (byHourToday[parts.hour] || 0) + s.total;
      } else if (parts.dateKey === yesterdayDateKey) {
        byHourYesterday[parts.hour] = (byHourYesterday[parts.hour] || 0) + s.total;
      }
    }

    return {
      salesByDate: byDate,
      salesByHourToday: byHourToday,
      salesByHourYesterday: byHourYesterday,
    };
  }, [sales]);

  // Build timeframe dataset (aligned with Philippine Time)
  const { dataset, dateRangeText, totalCurrent, totalPrevious } = useMemo(() => {
    const phtMidnight = getPHTTodayMidnightEpoch();
    const now = new Date();
    const currentParts = getPHTParts(now);

    const monthNames = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];

    const formatDayMonthYear = (d: Date) => {
      const parts = getPHTParts(d);
      return `${String(parts.day).padStart(2, '0')} ${monthNames[parts.month - 1]}, ${parts.year}`;
    };

    const points: ChartPoint[] = [];
    let rangeStr = '';
    let currentSum = 0;
    let prevSum = 0;

    if (timeframe === 'week') {
      const startDate = new Date(phtMidnight - 6 * 24 * 3600 * 1000);
      const endDate = new Date(phtMidnight);
      rangeStr = `${formatDayMonthYear(startDate)} – ${formatDayMonthYear(endDate)}`;

      const dayFormatter = new Intl.DateTimeFormat('en-US', {
        timeZone: PHILIPPINES_TIMEZONE,
        weekday: 'short',
      });
      const fullDateFormatter = new Intl.DateTimeFormat('en-US', {
        timeZone: PHILIPPINES_TIMEZONE,
        weekday: 'long',
        month: 'short',
        day: 'numeric',
      });

      for (let i = 6; i >= 0; i--) {
        const currentEpoch = phtMidnight - (i * 24 - 12) * 3600 * 1000;
        const previousEpoch = currentEpoch - 7 * 24 * 3600 * 1000;

        const curDate = new Date(currentEpoch);
        const curParts = getPHTParts(currentEpoch);
        const prevParts = getPHTParts(previousEpoch);

        const curVal = salesByDate[curParts.dateKey] || 0;
        const prevVal = salesByDate[prevParts.dateKey] || 0;

        currentSum += curVal;
        prevSum += prevVal;

        points.push({
          label: dayFormatter.format(curDate),
          fullDate: fullDateFormatter.format(curDate),
          currentValue: curVal,
          previousValue: prevVal,
        });
      }
    } else if (timeframe === 'day') {
      rangeStr = formatDayMonthYear(now);
      const intervals = [
        { label: '4am', full: t('stats.todayInterval', { range: '12am – 4am' }), hours: [0, 1, 2, 3] },
        { label: '8am', full: t('stats.todayInterval', { range: '4am – 8am' }), hours: [4, 5, 6, 7] },
        { label: '12pm', full: t('stats.todayInterval', { range: '8am – 12pm' }), hours: [8, 9, 10, 11] },
        { label: '4pm', full: t('stats.todayInterval', { range: '12pm – 4pm' }), hours: [12, 13, 14, 15] },
        { label: '8pm', full: t('stats.todayInterval', { range: '4pm – 8pm' }), hours: [16, 17, 18, 19] },
        { label: '12am', full: t('stats.todayInterval', { range: '8pm – 12am' }), hours: [20, 21, 22, 23] },
      ];

      intervals.forEach((interval) => {
        let curVal = 0;
        let prevVal = 0;
        interval.hours.forEach((h) => {
          curVal += salesByHourToday[h] || 0;
          prevVal += salesByHourYesterday[h] || 0;
        });

        currentSum += curVal;
        prevSum += prevVal;

        points.push({
          label: interval.label,
          fullDate: interval.full,
          currentValue: curVal,
          previousValue: prevVal,
        });
      });
    } else if (timeframe === 'month') {
      const daysInCurrentMonth = getPHTDaysInMonth(currentParts.year, currentParts.month);
      const prevMonth = currentParts.month === 1 ? 12 : currentParts.month - 1;
      const prevYear = currentParts.month === 1 ? currentParts.year - 1 : currentParts.year;
      const prevDaysInMonth = getPHTDaysInMonth(prevYear, prevMonth);

      rangeStr = `${monthNames[currentParts.month - 1]} ${currentParts.year}`;

      const ranges: { startDay: number; endDay: number; label: string }[] = [
        { startDay: 1, endDay: 7, label: '1–7' },
        { startDay: 8, endDay: 14, label: '8–14' },
        { startDay: 15, endDay: 21, label: '15–21' },
        { startDay: 22, endDay: Math.min(28, daysInCurrentMonth), label: `22–${Math.min(28, daysInCurrentMonth)}` },
      ];
      if (daysInCurrentMonth > 28) {
        ranges.push({
          startDay: 29,
          endDay: daysInCurrentMonth,
          label: daysInCurrentMonth === 29 ? '29' : `29–${daysInCurrentMonth}`,
        });
      }

      ranges.forEach(({ startDay, endDay, label }) => {
        let curVal = 0;
        let prevVal = 0;

        for (let d = startDay; d <= endDay; d++) {
          const key = `${currentParts.year}-${String(currentParts.month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          curVal += salesByDate[key] || 0;

          if (d <= prevDaysInMonth) {
            const prevKey = `${prevYear}-${String(prevMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            prevVal += salesByDate[prevKey] || 0;
          }
        }

        currentSum += curVal;
        prevSum += prevVal;

        points.push({
          label,
          fullDate: `${monthNames[currentParts.month - 1]} ${label}`,
          currentValue: curVal,
          previousValue: prevVal,
        });
      });
    } else {
      rangeStr = `${currentParts.year}`;
      const months = ['Jan', 'Mar', 'May', 'Jul', 'Sep', 'Nov'];

      months.forEach((mName, idx) => {
        let curVal = 0;
        let prevVal = 0;
        const m1 = idx * 2 + 1;
        const m2 = idx * 2 + 2;

        Object.entries(salesByDate).forEach(([dateKey, val]) => {
          const numVal = Number(val) || 0;
          const [yStr, mStr] = dateKey.split('-');
          const y = parseInt(yStr, 10);
          const m = parseInt(mStr, 10);

          if (y === currentParts.year && (m === m1 || m === m2)) {
            curVal += numVal;
          } else if (y === currentParts.year - 1 && (m === m1 || m === m2)) {
            prevVal += numVal;
          }
        });

        currentSum += curVal;
        prevSum += prevVal;

        points.push({
          label: mName,
          fullDate: `${monthNames[m1 - 1]}–${monthNames[m2 - 1]} ${currentParts.year}`,
          currentValue: curVal,
          previousValue: prevVal,
        });
      });
    }

    return {
      dataset: points,
      dateRangeText: rangeStr,
      totalCurrent: currentSum,
      totalPrevious: prevSum,
    };
  }, [salesByDate, salesByHourToday, salesByHourYesterday, timeframe, t, language]);

  const maxBarValue = useMemo(() => {
    const highest = Math.max(...dataset.map((d) => d.currentValue), 0);
    if (highest <= 0) return 1000;
    if (highest <= 500) return 500;
    if (highest <= 1000) return 1000;
    if (highest <= 5000) return Math.ceil(highest / 1000) * 1000;
    if (highest <= 20000) return Math.ceil(highest / 2500) * 2500;
    return Math.ceil(highest / 5000) * 5000;
  }, [dataset]);

  const peakIndex = useMemo(() => {
    let best = -1;
    let highest = 0;
    dataset.forEach((d, idx) => {
      if (d.currentValue > highest) {
        highest = d.currentValue;
        best = idx;
      }
    });
    return best;
  }, [dataset]);

  const formatYTick = (val: number) => {
    if (val === 0) return '0';
    if (val >= 1000) {
      const k = val / 1000;
      return `${currencySymbol}${Number.isInteger(k) ? k : k.toFixed(1)}k`;
    }
    return `${currencySymbol}${val}`;
  };

  const formatCurrency = (val?: number | null) => {
    const num = typeof val === 'number' && !isNaN(val) ? val : 0;
    return `${currencySymbol}${num.toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  const selectedPoint =
    selectedIndex !== null && dataset[selectedIndex] ? dataset[selectedIndex] : null;

  const displayTitle = selectedPoint ? selectedPoint.fullDate : t('stats.totalRevenue');
  const displayAmount = selectedPoint ? selectedPoint.currentValue : totalCurrent;
  const compareBase = selectedPoint ? selectedPoint.previousValue : totalPrevious;
  const hasCompareBase = compareBase > 0;
  const isUp = displayAmount >= compareBase;
  const diffPct = hasCompareBase
    ? Math.abs(Math.round(((displayAmount - compareBase) / compareBase) * 100))
    : 0;

  const timeframeLabelMap: Record<RevenueTimeframe, string> = {
    day: t('stats.timeframeDay'),
    week: t('stats.timeframeWeek'),
    month: t('stats.timeframeMonth'),
    year: t('stats.timeframeYear'),
  };

  const vsPreviousLabelMap: Record<RevenueTimeframe, string> = {
    day: t('stats.vsPreviousDay'),
    week: t('stats.vsPreviousWeek'),
    month: t('stats.vsPreviousMonth'),
    year: t('stats.vsPreviousYear'),
  };

  return (
    <div id="revenue-statistics-section" className="w-full space-y-4">
      {/* 1. Timeframe Switcher Container (matches Loans filter bar) */}
      <div
        id="stats-timeframe-selector"
        className="bg-white border border-[#E1E6E2] rounded-full p-1.5 shadow-[0_2px_6px_rgba(32,37,34,0.02)] grid grid-cols-4 gap-0.5 select-none"
      >
        {(['day', 'week', 'month', 'year'] as RevenueTimeframe[]).map((tf) => {
          const isActive = timeframe === tf;
          const label = timeframeLabelMap[tf];

          return (
            <button
              key={tf}
              id={`btn-timeframe-${tf}`}
              type="button"
              onClick={() => {
                onTimeframeChange(tf);
                setSelectedIndex(null);
              }}
              className="relative py-2.5 flex items-center justify-center text-[13.5px] rounded-full transition-colors cursor-pointer select-none text-center whitespace-nowrap"
            >
              {isActive && (
                <motion.div
                  layoutId="activeTimeframePill"
                  className="absolute inset-0 bg-[#00A652] rounded-full shadow-[0_2px_8px_rgba(0,166,82,0.25)]"
                  transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                />
              )}
              <span
                className={`relative z-10 transition-colors duration-200 ${
                  isActive
                    ? 'text-white font-semibold'
                    : 'text-[#68716C] hover:text-[#202522] font-medium'
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>

      {/* 2. Unified Revenue Headline & Bar Graph Card */}
      <div className="bg-white border border-[#E1E6E2] rounded-[10px] p-5 shadow-[0_2px_8px_rgba(32,37,34,0.02)] select-none">
        {/* Card Header: Headline Total (or Selected Bar) */}
        <div className="mb-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-medium text-[#68716C] truncate">
              {displayTitle}
            </span>
            <span
              id="revenue-date-range-text"
              className="text-[11.5px] font-medium text-[#8E9791] text-right shrink-0 tabular-nums"
            >
              {dateRangeText}
            </span>
          </div>

          <div className="text-[30px] sm:text-[32px] font-bold text-[#202522] tracking-[-0.03em] leading-[1.1] tabular-nums mt-1">
            {formatCurrency(displayAmount)}
          </div>

          {hasCompareBase && (
            <div className="mt-1.5 flex items-center gap-1.5 text-[12px] font-medium tabular-nums">
              {isUp ? (
                <TrendingUp size={13.5} strokeWidth={2.2} className="text-[#00A652] shrink-0" />
              ) : (
                <TrendingDown size={13.5} strokeWidth={2.2} className="text-[#D94841] shrink-0" />
              )}
              <span className={isUp ? 'text-[#00A652]' : 'text-[#D94841]'}>
                {diffPct}% {vsPreviousLabelMap[timeframe]}
              </span>
            </div>
          )}
        </div>

        {/* Clean Interactive Bar Graph */}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={timeframe}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="w-full"
          >
            <div className="flex items-stretch gap-2.5 h-[156px]">
              {/* Subtle Y-axis labels */}
              <div className="flex flex-col justify-between pb-6 text-right shrink-0 min-w-[36px]">
                <span className="text-[10.5px] font-medium text-[#929A95] tabular-nums leading-none">
                  {formatYTick(maxBarValue)}
                </span>
                <span className="text-[10.5px] font-medium text-[#929A95] tabular-nums leading-none">
                  {formatYTick(Math.round(maxBarValue / 2))}
                </span>
                <span className="text-[10.5px] font-medium text-[#929A95] tabular-nums leading-none">
                  0
                </span>
              </div>

              {/* Bars + horizontal dashed guide lines */}
              <div className="relative flex-1 flex flex-col">
                <div className="relative flex-1">
                  {/* Guide lines */}
                  <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
                    <div className="w-full border-t border-dashed border-[#EDF1EE]" />
                    <div className="w-full border-t border-dashed border-[#EDF1EE]" />
                    <div className="w-full border-t border-[#E6ECE7]" />
                  </div>

                  {/* Interactive Columns */}
                  <div className="relative z-10 h-full flex items-end justify-between gap-2 px-1">
                    {dataset.map((pt, idx) => {
                      const ratio = maxBarValue > 0 ? pt.currentValue / maxBarValue : 0;
                      const heightPct =
                        pt.currentValue > 0 ? Math.max(8, Math.round(ratio * 100)) : 0;
                      const isSelected = selectedIndex === idx;
                      const isHighlighted =
                        selectedIndex !== null ? isSelected : idx === peakIndex && pt.currentValue > 0;

                      const barColor =
                        pt.currentValue === 0
                          ? 'bg-[#EAEFEA]'
                          : isHighlighted
                          ? 'bg-[#00A652]'
                          : selectedIndex !== null
                          ? 'bg-[#DCE5DD]'
                          : 'bg-[#66CA97]/45';

                      return (
                        <button
                          key={`${timeframe}-${pt.label}`}
                          type="button"
                          onClick={() => setSelectedIndex(isSelected ? null : idx)}
                          className="flex-1 h-full flex items-end justify-center group cursor-pointer focus-visible:outline-none"
                          aria-label={`${pt.fullDate}: ${formatCurrency(pt.currentValue)}`}
                          aria-pressed={isSelected}
                        >
                          <motion.div
                            initial={{ scaleY: 0 }}
                            animate={{ scaleY: 1 }}
                            transition={{
                              duration: 0.32,
                              delay: idx * 0.03,
                              ease: [0.16, 1, 0.3, 1],
                            }}
                            className={`w-full max-w-[30px] rounded-t-full transition-colors duration-150 origin-bottom ${barColor} ${
                              pt.currentValue > 0 && !isHighlighted
                                ? 'group-hover:bg-[#66CA97]'
                                : ''
                            }`}
                            style={{
                              height: pt.currentValue > 0 ? `${heightPct}%` : '4px',
                            }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* X-axis Labels */}
                <div className="h-6 pt-2 flex items-center justify-between gap-2 px-1">
                  {dataset.map((pt, idx) => {
                    const isSelected = selectedIndex === idx;
                    const isPeakDefault = selectedIndex === null && idx === peakIndex && pt.currentValue > 0;
                    return (
                      <button
                        key={`label-${timeframe}-${pt.label}`}
                        type="button"
                        onClick={() => setSelectedIndex(isSelected ? null : idx)}
                        className={`flex-1 text-center text-[11px] leading-none truncate cursor-pointer transition-colors ${
                          isSelected || isPeakDefault
                            ? 'text-[#202522] font-semibold'
                            : 'text-[#929A95] font-medium hover:text-[#202522]'
                        }`}
                      >
                        {pt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
};
