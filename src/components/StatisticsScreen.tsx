import React, { useState, useMemo } from 'react';
import { motion } from 'motion/react';
import {
  BarChart2,
  Download,
  PackageCheck,
  AlertTriangle,
  PackageX,
  TrendingUp,
} from 'lucide-react';
import { Product, SaleTransaction } from '../types';
import { isCompletedSale, isTransactionInPHTPeriod } from '../utils/philippineDate';
import { RevenueStatisticsChart, RevenueTimeframe } from './RevenueStatisticsChart';
import { FireLottie } from './FireLottie';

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

  const handleTimeframeChange = (tf: RevenueTimeframe) => {
    setTimeframe(tf);
    onTimeframeChange?.(tf);
  };

  const completedSales = useMemo(() => sales.filter(isCompletedSale), [sales]);

  const filteredSales = useMemo(() => {
    if (completedSales.length === 0) return [];
    return completedSales.filter((s) => isTransactionInPHTPeriod(s, timeframe));
  }, [completedSales, timeframe]);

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

  const totalInventoryUnits = useMemo(
    () => products.reduce((sum, p) => sum + Math.max(0, p.stock || 0), 0),
    [products]
  );

  const sellThroughTotal = totalItemsSold + totalInventoryUnits;
  const sellThroughRatio =
    sellThroughTotal > 0 ? totalItemsSold / sellThroughTotal : 0;
  const sellThroughPct = Math.round(sellThroughRatio * 100);
  const itemsSoldRingRadius = 39.5;
  const itemsSoldRingCircumference = 2 * Math.PI * itemsSoldRingRadius;
  const clampedSellThroughRatio =
    totalItemsSold > 0 ? Math.max(0.04, Math.min(1, sellThroughRatio)) : 0;
  const itemsSoldRingDashOffset =
    itemsSoldRingCircumference * (1 - clampedSellThroughRatio);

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
      className="w-full max-w-[430px] mx-auto px-3 pt-3 flex flex-col gap-4"
      style={{ paddingBottom: 'calc(7rem + env(safe-area-inset-bottom, 0px))' }}
    >
      {/* 1. Timeframe Switcher + Bar Chart Card (single Total Revenue source) */}
      <RevenueStatisticsChart
        sales={completedSales}
        timeframe={timeframe}
        currencySymbol={currencySymbol}
        onTimeframeChange={handleTimeframeChange}
      />

      {/* 2. Items Sold Summary Card */}
      <section aria-label="Items Sold Summary" className="select-none">
        <div
          id="stats-items-sold-card"
          className="w-full bg-white border border-[#E5E8E5] rounded-[10px] px-5 py-4 shadow-[0_2px_10px_rgba(32,37,34,0.02)] flex items-center justify-between gap-4"
        >
          <div className="min-w-0">
            <div className="flex items-baseline gap-0.5 tabular-nums leading-none min-w-0">
              <span className="text-[38px] sm:text-[42px] font-bold text-[#111111] tracking-[-0.03em] truncate">
                {totalItemsSold.toLocaleString('en-PH')}
              </span>
              <span className="text-[19px] sm:text-[21px] font-medium text-[#8E9791] shrink-0">
                /{sellThroughTotal.toLocaleString('en-PH')}
              </span>
            </div>
            <div className="flex items-center gap-2.5 mt-2.5 flex-wrap">
              <span className="text-[13.5px] font-medium text-[#68716C] leading-none">
                Items sold
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#F3F6F4] px-2.5 py-1 text-[12px] font-semibold text-[#202522] tabular-nums leading-none">
                <TrendingUp size={12} strokeWidth={2.4} className="text-[#00A652]" />
                {sellThroughPct}%
              </span>
            </div>
          </div>

          <div className="relative w-[92px] h-[92px] sm:w-[98px] sm:h-[98px] shrink-0 flex items-center justify-center">
            <svg
              viewBox="0 0 100 100"
              className="w-full h-full block"
              aria-hidden="true"
            >
              <circle
                cx="50"
                cy="50"
                r={itemsSoldRingRadius}
                fill="none"
                stroke="#E6EBE7"
                strokeWidth="15"
              />
              {totalItemsSold > 0 && (
                <circle
                  cx="50"
                  cy="50"
                  r={itemsSoldRingRadius}
                  fill="none"
                  stroke="#00A652"
                  strokeWidth="15"
                  strokeLinecap="round"
                  strokeDasharray={itemsSoldRingCircumference}
                  strokeDashoffset={itemsSoldRingDashOffset}
                  transform="rotate(-90 50 50)"
                  className="transition-[stroke-dashoffset] duration-500 ease-out"
                />
              )}
            </svg>
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <FireLottie className="w-[54px] h-[54px] sm:w-[58px] sm:h-[58px]" />
            </div>
          </div>
        </div>
      </section>

      {/* Synchronized Smooth Transition for Period Metrics */}
      <motion.div
        key={`stats-metrics-${timeframe}`}
        initial={{ opacity: 0.75, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className="flex flex-col gap-4"
      >

        {/* 3. Top Selling Products (single unified breakdown, green theme) */}
        <section aria-label="Top Products" className="select-none">
          <div className="flex items-center justify-between mb-3 px-0.5">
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

          <div
            id="top-selling-products-container"
            className="bg-white border border-[#E1E6E2] rounded-[10px] p-5 shadow-[0_2px_8px_rgba(32,37,34,0.02)]"
          >
            {topProducts.length === 0 ? (
              <div className="py-7 text-center text-[13.5px] text-[#68716C] flex flex-col items-center">
                <BarChart2 size={28} strokeWidth={1.5} className="text-[#9AA49E] mb-2" />
                <span>No sales yet.</span>
              </div>
            ) : (
              <div className="space-y-4">
                {topProducts.map((prod, idx) => {
                  const maxRevenue = topProducts[0]?.revenue || 1;
                  const TOP_PRODUCT_BAR_SEGMENTS = 96;
                  const filledSegments =
                    prod.revenue <= 0
                      ? 0
                      : Math.max(
                          1,
                          Math.min(
                            TOP_PRODUCT_BAR_SEGMENTS,
                            Math.round((prod.revenue / maxRevenue) * TOP_PRODUCT_BAR_SEGMENTS)
                          )
                        );
                  const isLeader = idx === 0;
                  const barViewWidth = TOP_PRODUCT_BAR_SEGMENTS * 2 - 1;
                  const barFillWidth = filledSegments <= 0 ? 0 : filledSegments * 2 - 1;
                  const patternId = `top-prod-bars-${timeframe}-${idx}`;
                  const maskId = `top-prod-mask-${timeframe}-${idx}`;

                  return (
                    <div key={prod.id}>
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="font-semibold text-[#202522] truncate text-[14px] block leading-snug">
                            {prod.name}
                          </span>
                          <span className="text-[11.5px] text-[#8E9791] tabular-nums block leading-tight mt-0.5">
                            {prod.quantity} sold
                          </span>
                        </div>
                        <span className="font-semibold text-[#202522] text-[14px] tabular-nums shrink-0">
                          {formatCurrency(prod.revenue)}
                        </span>
                      </div>
                      <svg
                        viewBox={`0 0 ${barViewWidth} 16`}
                        preserveAspectRatio="none"
                        className="w-full h-4 block mt-2"
                        aria-hidden="true"
                      >
                        <defs>
                          <pattern
                            id={patternId}
                            width="2"
                            height="16"
                            patternUnits="userSpaceOnUse"
                          >
                            <rect x="0" y="0" width="1.15" height="16" rx="0.575" fill="white" />
                          </pattern>
                          <mask id={maskId}>
                            <rect
                              x="0"
                              y="0"
                              width={barViewWidth}
                              height="16"
                              fill={`url(#${patternId})`}
                            />
                          </mask>
                        </defs>
                        <g mask={`url(#${maskId})`}>
                          <rect x="0" y="0" width={barViewWidth} height="16" fill="#E6EBE7" />
                          {barFillWidth > 0 && (
                            <rect
                              x="0"
                              y="0"
                              width={barFillWidth}
                              height="16"
                              fill={isLeader ? '#00A652' : '#66CA97'}
                              className="transition-[width] duration-300 ease-out"
                            />
                          )}
                        </g>
                      </svg>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* 4. Inventory Health (3 circular progress ring cards) */}
        <section aria-label="Inventory Health" className="select-none">
          <div id="inventory-health-container">
            <div className="flex items-center justify-between mb-3 px-0.5">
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

            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2.5">
              {[
                {
                  id: 'in-stock',
                  label: 'In stock',
                  count: stockHealth.inStock,
                  percentage: stockHealth.inStockPct,
                  strokeColor: '#00A652',
                  iconColor: 'text-[#00A652]',
                  Icon: PackageCheck,
                },
                {
                  id: 'low-stock',
                  label: 'Low stock',
                  count: stockHealth.lowStock,
                  percentage: stockHealth.lowStockPct,
                  strokeColor: '#E5A020',
                  iconColor: 'text-[#E5A020]',
                  Icon: AlertTriangle,
                },
                {
                  id: 'out-of-stock',
                  label: 'Out of stock',
                  count: stockHealth.outOfStock,
                  percentage: stockHealth.outOfStockPct,
                  strokeColor: '#D94841',
                  iconColor: 'text-[#D94841]',
                  Icon: PackageX,
                },
              ].map((metric) => {
                const radius = 30;
                const circumference = 2 * Math.PI * radius;
                const clampedPct =
                  metric.count > 0
                    ? Math.max(4, Math.min(100, metric.percentage))
                    : 0;
                const strokeDashoffset =
                  circumference * (1 - clampedPct / 100);
                const MetricIcon = metric.Icon;

                return (
                  <div
                    key={metric.id}
                    id={`inventory-health-${metric.id}`}
                    className="bg-white border border-[#E5E8E5] rounded-[10px] px-3 py-2.5 sm:px-3.5 sm:py-3 shadow-[0_2px_10px_rgba(32,37,34,0.02)] flex flex-col justify-between min-w-0"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] sm:text-[12px] font-medium text-[#68716C] leading-tight whitespace-nowrap truncate">
                        {metric.label}
                      </p>
                      <div className="flex items-baseline gap-0.5 tabular-nums leading-none min-w-0 mt-1">
                        <span className="text-[19px] sm:text-[21px] font-bold text-[#202522] tracking-[-0.03em]">
                          {metric.count}
                        </span>
                        <span className="text-[11.5px] sm:text-[12.5px] font-medium text-[#8E9791] truncate">
                          /{stockHealth.total}
                        </span>
                      </div>
                    </div>

                    <div className="relative w-full max-w-[66px] sm:max-w-[70px] aspect-square mx-auto mt-2.5 flex items-center justify-center">
                      <svg
                        viewBox="0 0 80 80"
                        className="w-full h-full block"
                        aria-hidden="true"
                      >
                        <circle
                          cx="40"
                          cy="40"
                          r={radius}
                          fill="none"
                          stroke="#E6EBE7"
                          strokeWidth="11"
                        />
                        {metric.count > 0 && (
                          <circle
                            cx="40"
                            cy="40"
                            r={radius}
                            fill="none"
                            stroke={metric.strokeColor}
                            strokeWidth="11"
                            strokeLinecap="round"
                            strokeDasharray={circumference}
                            strokeDashoffset={strokeDashoffset}
                            transform="rotate(-90 40 40)"
                            className="transition-[stroke-dashoffset] duration-500 ease-out"
                          />
                        )}
                      </svg>
                      <div
                        className={`absolute inset-0 flex items-center justify-center ${metric.iconColor}`}
                      >
                        <MetricIcon size={18} strokeWidth={2.2} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 5. Sales Report PDF Export Card */}
        {onOpenPdfReport && (
          <section aria-label="Sales Report PDF" className="select-none">
            <div className="bg-[#E0F0FF] rounded-[10px] p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-[15px] font-bold text-[#111111] leading-snug truncate">
                  Sales report (PDF)
                </h2>
                <p className="text-[12.5px] font-medium text-[#555555] leading-snug mt-0.5">
                  Download a summary for this period.
                </p>
              </div>

              <button
                type="button"
                id="btn-open-pdf-report-card"
                onClick={() => onOpenPdfReport(timeframe)}
                className="shrink-0 h-10 px-4 rounded-[8px] bg-[#00A652] hover:bg-[#008E46] active:scale-[0.98] text-white text-[13px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <Download size={14.5} strokeWidth={2.2} />
                <span>Export</span>
              </button>
            </div>
          </section>
        )}
      </motion.div>
    </motion.div>
  );
};
