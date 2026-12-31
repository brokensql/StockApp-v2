import React, { useState, useMemo } from 'react';
import { motion } from 'motion/react';
import { BarChart2, FileText, Download } from 'lucide-react';
import { Product, SaleTransaction } from '../types';
import { isCompletedSale, isTransactionInPHTPeriod } from '../utils/philippineDate';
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

  const handleTimeframeChange = (tf: RevenueTimeframe) => {
    setTimeframe(tf);
    onTimeframeChange?.(tf);
  };

  const completedSales = useMemo(() => sales.filter(isCompletedSale), [sales]);

  const filteredSales = useMemo(() => {
    if (completedSales.length === 0) return [];
    return completedSales.filter((s) => isTransactionInPHTPeriod(s, timeframe));
  }, [completedSales, timeframe]);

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

  const totalInventoryUnits = useMemo(
    () => products.reduce((sum, p) => sum + Math.max(0, p.stock || 0), 0),
    [products]
  );

  const ITEMS_SOLD_BAR_SEGMENTS = 18;
  const sellThroughRatio =
    totalItemsSold + totalInventoryUnits > 0
      ? totalItemsSold / (totalItemsSold + totalInventoryUnits)
      : 0;
  const filledItemsSoldBars =
    totalItemsSold <= 0
      ? 0
      : Math.max(1, Math.min(ITEMS_SOLD_BAR_SEGMENTS, Math.round(sellThroughRatio * ITEMS_SOLD_BAR_SEGMENTS)));

  const ORDER_RING_SEGMENTS = 18;
  const orderMilestone = useMemo(() => {
    const steps = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000];
    for (const step of steps) {
      if (totalTransactionsCount <= step) return step;
    }
    return Math.ceil(totalTransactionsCount / 5000) * 5000;
  }, [totalTransactionsCount]);

  const filledOrderSegments =
    totalTransactionsCount <= 0
      ? 0
      : Math.max(
          1,
          Math.min(
            ORDER_RING_SEGMENTS,
            Math.round((totalTransactionsCount / orderMilestone) * ORDER_RING_SEGMENTS)
          )
        );

  const orderRingPaths = useMemo(() => {
    const cx = 60;
    const cy = 60;
    const outerR = 56;
    const innerR = 39;
    const stepDeg = 360 / ORDER_RING_SEGMENTS;
    const gapDeg = 2.6;
    const startOffset = -90; // 12 o'clock

    const polarToCartesian = (r: number, deg: number) => {
      const rad = (deg * Math.PI) / 180;
      return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
    };

    return Array.from({ length: ORDER_RING_SEGMENTS }).map((_, idx) => {
      const a0 = startOffset + idx * stepDeg + gapDeg / 2;
      const a1 = startOffset + (idx + 1) * stepDeg - gapDeg / 2;
      const p0 = polarToCartesian(outerR, a0);
      const p1 = polarToCartesian(outerR, a1);
      const p2 = polarToCartesian(innerR, a1);
      const p3 = polarToCartesian(innerR, a0);
      return `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} A ${outerR} ${outerR} 0 0 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} L ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} A ${innerR} ${innerR} 0 0 0 ${p3.x.toFixed(2)} ${p3.y.toFixed(2)} Z`;
    });
  }, []);

  const getOrderSegmentFill = (idx: number): string => {
    if (idx >= filledOrderSegments) return '#F0F3F1';
    if (filledOrderSegments <= 1) return '#2F7D32';
    // Smooth gradient from soft sage (#CFE6D0) to brand green (#2F7D32)
    const t = idx / (filledOrderSegments - 1);
    const r = Math.round(207 + (47 - 207) * t);
    const g = Math.round(230 + (125 - 230) * t);
    const b = Math.round(208 + (50 - 208) * t);
    return `rgb(${r}, ${g}, ${b})`;
  };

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
        {/* 2. Symmetrical Activity Cards: Equal Square Items sold & Orders */}
        <section
          aria-label="Sales Activity Summary"
          className="select-none grid grid-cols-2 gap-3"
        >
          <div
            id="stats-items-sold-card"
            className="aspect-square bg-white border border-[#E5E8E5] rounded-[22px] p-4 shadow-[0_2px_10px_rgba(32,37,34,0.02)] min-w-0 flex flex-col justify-between"
          >
            <span className="text-[13.5px] font-medium text-[#68716C] block shrink-0">
              Items sold
            </span>
            <div className="flex-1 flex items-center justify-start min-h-0">
              <span className="text-[34px] sm:text-[38px] font-bold text-black tracking-[-0.04em] tabular-nums leading-none truncate">
                {totalItemsSold.toLocaleString('en-PH')}
              </span>
            </div>
            <div
              aria-hidden="true"
              className="flex items-center gap-[3px] w-full shrink-0"
            >
              {Array.from({ length: ITEMS_SOLD_BAR_SEGMENTS }).map((_, idx) => (
                <span
                  key={idx}
                  className={`flex-1 h-3.5 rounded-full transition-colors duration-300 ${
                    idx < filledItemsSoldBars ? 'bg-[#2F7D32]' : 'bg-[#E6EBE7]'
                  }`}
                />
              ))}
            </div>
          </div>

          <div
            id="stats-orders-card"
            className="aspect-square bg-white border border-[#E5E8E5] rounded-[22px] p-4 shadow-[0_2px_10px_rgba(32,37,34,0.02)] min-w-0 flex flex-col justify-between"
          >
            <span className="text-[13.5px] font-medium text-[#68716C] block shrink-0">
              Orders
            </span>
            <div className="flex-1 flex items-center justify-center min-h-0">
              <div className="relative h-[86%] max-h-[126px] aspect-square flex items-center justify-center">
                <svg
                  viewBox="0 0 120 120"
                  className="w-full h-full block"
                  aria-hidden="true"
                >
                  {orderRingPaths.map((d, idx) => (
                    <path
                      key={idx}
                      d={d}
                      fill={getOrderSegmentFill(idx)}
                      className="transition-colors duration-300"
                    />
                  ))}
                </svg>
                <span className="absolute inset-0 flex items-center justify-center px-3 text-[32px] sm:text-[34px] font-bold text-black tracking-[-0.04em] tabular-nums leading-none truncate">
                  {totalTransactionsCount.toLocaleString('en-PH')}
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
                            isLeader ? 'bg-[#2F7D32]' : 'bg-[#81B783]'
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
    </motion.div>
  );
};
