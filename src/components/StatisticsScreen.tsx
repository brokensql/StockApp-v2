import React, { useState, useMemo } from 'react';
import { motion } from 'motion/react';
import {
  TrendingUp,
  BarChart2,
  Calendar,
  ShoppingBag,
  DollarSign,
  Package,
  Award,
  Medal,
  Gem,
  AlertTriangle,
  CheckCircle2,
  PieChart,
  ArrowUpRight,
} from 'lucide-react';
import { Product, SaleTransaction } from '../types';
import {
  getTransactionTimestamp,
  formatPHTTimestamp,
  getPHTParts,
  isTransactionInPHTPeriod,
} from '../utils/philippineDate';
import { RevenueStatisticsChart, RevenueTimeframe } from './RevenueStatisticsChart';
import { CategoryDonutChart } from './CategoryDonutChart';
import { getProductColor } from '../utils/productColors';

interface StatisticsScreenProps {
  products: Product[];
  sales: SaleTransaction[];
  onNavigateToStore?: (subTab?: 'inventory' | 'sales') => void;
}

export const StatisticsScreen: React.FC<StatisticsScreenProps> = ({
  products = [],
  sales = [],
  onNavigateToStore,
}) => {
  const [timeframe, setTimeframe] = useState<RevenueTimeframe>('day');

  // Filter sales based on selected timeframe in Philippine Time (Asia/Manila)
  const filteredSales = useMemo(() => {
    if (sales.length === 0) return [];
    return sales.filter((s) => isTransactionInPHTPeriod(s, timeframe));
  }, [sales, timeframe]);

  // Aggregate Metrics
  const totalRevenue = useMemo(() => {
    return filteredSales.reduce((acc, s) => acc + (s.total || 0), 0);
  }, [filteredSales]);

  const totalTransactionsCount = filteredSales.length;

  const totalItemsSold = useMemo(() => {
    return filteredSales.reduce((acc, s) => {
      if (s.items && s.items.length > 0) {
        return acc + s.items.reduce((sum, item) => sum + (item.quantity || 1), 0);
      }
      return acc + (s.itemCount || 1);
    }, 0);
  }, [filteredSales]);

  const averageOrderValue = useMemo(() => {
    if (totalTransactionsCount === 0) return 0;
    return totalRevenue / totalTransactionsCount;
  }, [totalRevenue, totalTransactionsCount]);

  // Total Inventory Valuation (Potential retail revenue from current shelf stock)
  const totalInventoryValuation = useMemo(() => {
    return products.reduce((acc, p) => acc + p.price * p.stock, 0);
  }, [products]);

  // Active days count in the selected period for the subtext
  const activeDaysInPeriod = useMemo(() => {
    if (timeframe === 'day') return 1;
    if (filteredSales.length === 0) return timeframe === 'week' ? 4 : 7;
    const daysSet = new Set(
      filteredSales.map((s) => {
        const ts = getTransactionTimestamp(s);
        return getPHTParts(ts).dateKey;
      })
    );
    return Math.max(1, daysSet.size);
  }, [filteredSales, timeframe]);

  // Top Selling Products Leaderboard
  const topProducts = useMemo(() => {
    const productStats: Record<
      string,
      { id: string; name: string; category: string; quantity: number; revenue: number }
    > = {};

    filteredSales.forEach((sale) => {
      if (sale.items && sale.items.length > 0) {
        sale.items.forEach((item) => {
          const key = item.productId || item.name;
          if (!productStats[key]) {
            productStats[key] = {
              id: key,
              name: item.name,
              category: item.category || 'General',
              quantity: 0,
              revenue: 0,
            };
          }
          productStats[key].quantity += item.quantity;
          productStats[key].revenue += item.unitPrice * item.quantity;
        });
      } else {
        const key = sale.primaryItemName;
        if (!productStats[key]) {
          productStats[key] = {
            id: key,
            name: sale.primaryItemName,
            category: 'General',
            quantity: 0,
            revenue: 0,
          };
        }
        productStats[key].quantity += sale.itemCount;
        productStats[key].revenue += sale.total;
      }
    });

    return Object.values(productStats)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);
  }, [filteredSales]);

  // Sales by Category Breakdown
  const categoryStats = useMemo(() => {
    const categories: Record<string, { count: number; revenue: number }> = {};

    filteredSales.forEach((sale) => {
      if (sale.items && sale.items.length > 0) {
        sale.items.forEach((item) => {
          const cat = item.category || 'General';
          if (!categories[cat]) {
            categories[cat] = { count: 0, revenue: 0 };
          }
          categories[cat].count += item.quantity;
          categories[cat].revenue += item.unitPrice * item.quantity;
        });
      } else {
        const cat = 'General';
        if (!categories[cat]) {
          categories[cat] = { count: 0, revenue: 0 };
        }
        categories[cat].count += sale.itemCount;
        categories[cat].revenue += sale.total;
      }
    });

    return Object.entries(categories)
      .map(([name, data]) => ({
        name,
        count: data.count,
        revenue: data.revenue,
        percentage: totalRevenue > 0 ? (data.revenue / totalRevenue) * 100 : 0,
      }))
      .sort((a, b) => b.revenue - a.revenue);
  }, [filteredSales, totalRevenue]);

  // Stock Health
  const stockHealth = useMemo(() => {
    const total = products.length;
    const inStock = products.filter((p) => p.stock > p.lowStockThreshold).length;
    const lowStock = products.filter((p) => p.stock > 0 && p.stock <= p.lowStockThreshold).length;
    const outOfStock = products.filter((p) => p.stock === 0).length;

    const inStockPct = total > 0 ? Math.round((inStock / total) * 100) : 0;
    const lowStockPct = total > 0 ? Math.round((lowStock / total) * 100) : 0;
    const outOfStockPct = total > 0 ? Math.round((outOfStock / total) * 100) : 0;

    return { total, inStock, lowStock, outOfStock, inStockPct, lowStockPct, outOfStockPct };
  }, [products]);

  const formatCurrency = (val?: number | null) => {
    const num = typeof val === 'number' && !isNaN(val) ? val : 0;
    return `₱${num.toLocaleString('en-PH', {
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
      className="w-full max-w-[430px] mx-auto px-5 pt-3.5"
      style={{ paddingBottom: 'calc(7rem + env(safe-area-inset-bottom, 0px))' }}
    >
      {/* Revenue & Sales Chart matching specified visual format */}
      <RevenueStatisticsChart
        sales={sales}
        timeframe={timeframe}
        onTimeframeChange={setTimeframe}
      />

      {/* Synchronized Smooth Transition for KPI Metrics & Analytics */}
      <motion.div
        key={`stats-metrics-${timeframe}`}
        initial={{ opacity: 0.7, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
      >
        {/* 2-Column KPI Metrics Container (Total Revenue & Items Sold) */}
        <section
          aria-label="Key Performance Indicators"
          className="mb-7 select-none"
        >
          <div
            id="kpi-metrics-container"
            className="bg-white border border-[#E1E6E2] rounded-[22px] sm:rounded-[24px] p-4.5 shadow-[0_2px_8px_rgba(32,37,34,0.02)] grid grid-cols-2 divide-x divide-[#E1E6E2]"
          >
            {/* 1. Total Revenue */}
            <div className="flex flex-col items-center text-center px-2.5">
              <div className="w-10 h-10 rounded-full bg-[#E8F3E8] text-[#2F7D32] flex items-center justify-center mb-2 flex-shrink-0">
                <TrendingUp size={19} strokeWidth={2.2} />
              </div>
              <span className="text-[12.5px] font-medium text-[#68716C] leading-tight block truncate">
                Total Revenue
              </span>
              <span className="text-[18px] sm:text-[20px] font-bold text-[#202522] tabular-nums mt-1 block tracking-tight leading-none">
                {formatCurrency(totalRevenue)}
              </span>
              <span className="text-[11.5px] text-[#929A95] mt-1.5 block leading-tight">
                {activeDaysInPeriod} {activeDaysInPeriod === 1 ? 'day' : 'days'} in period
              </span>
            </div>

            {/* 2. Items Sold */}
            <div className="flex flex-col items-center text-center px-2.5">
              <div className="w-10 h-10 rounded-full bg-[#E8F3E8] text-[#2F7D32] flex items-center justify-center mb-2 flex-shrink-0">
                <Package size={19} strokeWidth={2.2} />
              </div>
              <span className="text-[12.5px] font-medium text-[#68716C] leading-tight block truncate">
                Items Sold
              </span>
              <span className="text-[18px] sm:text-[20px] font-bold text-[#202522] tabular-nums mt-1 block tracking-tight leading-none">
                {totalItemsSold}
              </span>
              <span className="text-[11.5px] text-[#929A95] mt-1.5 block leading-tight">
                {products.length} catalog products
              </span>
            </div>
          </div>
        </section>

      {/* Top Selling Products Leaderboard */}
      <section aria-label="Top Products" className="mb-8">
        <div className="flex items-center justify-between mb-4 px-0.5">
          <h2 className="text-[17px] font-bold text-[#202522]">
            Top selling products
          </h2>
          {onNavigateToStore && (
            <button
              type="button"
              onClick={() => onNavigateToStore('inventory')}
              className="text-[13px] font-medium text-[#202522] hover:text-black hover:underline transition-colors cursor-pointer"
            >
              View catalog →
            </button>
          )}
        </div>

        {topProducts.length === 0 ? (
          <div className="py-8 text-center text-[14px] text-[#68716C] flex flex-col items-center">
            <BarChart2 size={32} strokeWidth={1.5} className="text-[#68716C]/60 mb-2" />
            <span>No sales recorded for this timeframe yet.</span>
          </div>
        ) : (
          <div className="space-y-4">
            {topProducts.map((prod) => {
              const maxRevenue = topProducts[0]?.revenue || 1;
              const fillPct = Math.max(8, (prod.revenue / maxRevenue) * 100);
              const prodColor = getProductColor(prod.id || prod.name, products);

              return (
                <div key={prod.name}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3 min-w-0 pr-2">
                      <div
                        className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 text-white shadow-xs"
                        style={{ backgroundColor: prodColor }}
                      >
                        <Gem size={17} strokeWidth={2.2} />
                      </div>
                      <span className="font-semibold text-[#202522] truncate text-[14.5px] sm:text-[15px]">
                        {prod.name}
                      </span>
                    </div>
                    <div className="text-right flex-shrink-0 tabular-nums">
                      <span className="font-semibold text-[#202522] text-[14.5px] sm:text-[15px] block leading-snug">
                        {formatCurrency(prod.revenue)}
                      </span>
                      <span className="text-[11.5px] text-[#929A95] block mt-0.5 leading-tight">
                        {prod.quantity} sold
                      </span>
                    </div>
                  </div>
                  {/* Visual Progress Bar matching product color */}
                  <div className="w-full bg-[#F1F3F0] h-1.5 rounded-full overflow-hidden mt-2.5">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${fillPct}%`, backgroundColor: prodColor }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Sales by Product Donut Chart (Top 5 product sales) */}
      <div className="mb-8">
        <CategoryDonutChart
          products={products}
          filteredSales={filteredSales}
          categories={categoryStats}
          totalRevenue={totalRevenue}
          formatCurrency={formatCurrency}
        />
      </div>

      {/* Inventory Health Section */}
      <section aria-label="Inventory Health" className="mb-7 select-none">
        <div
          id="inventory-health-container"
          className="bg-white border border-[#E1E6E2] rounded-[22px] sm:rounded-[24px] p-4.5 sm:p-5 shadow-[0_2px_8px_rgba(32,37,34,0.02)]"
        >
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-[17px] font-bold text-[#202522]">
              Inventory health
            </h2>
            {onNavigateToStore && (
              <button
                type="button"
                onClick={() => onNavigateToStore('inventory')}
                className="text-[13px] font-medium text-[#68716C] hover:text-[#202522] transition-colors cursor-pointer"
              >
                Manage stock →
              </button>
            )}
          </div>

          <div className="space-y-3.5">
            {[
              {
                id: 'in-stock',
                label: 'In Stock',
                count: stockHealth.inStock,
                percentage: stockHealth.inStockPct,
                gradient:
                  'linear-gradient(90deg, rgba(47, 125, 50, 0.08) 0%, rgba(47, 125, 50, 0.42) 55%, #2F7D32 100%)',
              },
              {
                id: 'low-stock',
                label: 'Low Stock',
                count: stockHealth.lowStock,
                percentage: stockHealth.lowStockPct,
                gradient:
                  'linear-gradient(90deg, rgba(229, 160, 32, 0.08) 0%, rgba(229, 160, 32, 0.45) 55%, #E5A020 100%)',
              },
              {
                id: 'out-of-stock',
                label: 'Out of Stock',
                count: stockHealth.outOfStock,
                percentage: stockHealth.outOfStockPct,
                gradient:
                  'linear-gradient(90deg, rgba(217, 72, 65, 0.08) 0%, rgba(217, 72, 65, 0.42) 55%, #D94841 100%)',
              },
            ].map((metric) => {
              const hasValue = metric.percentage > 0;
              const fitsInside = metric.percentage >= 24;

              return (
                <div key={metric.id} className="w-full">
                  <div className="flex items-baseline justify-between mb-1.5 px-0.5">
                    <span className="text-[13.5px] font-medium text-[#68716C]">
                      {metric.label}
                    </span>
                    <span className="text-[13.5px] font-semibold text-[#202522] tabular-nums">
                      {metric.count}
                    </span>
                  </div>

                  <div className="relative w-full h-8 bg-[#F3F4F3] rounded-full overflow-hidden flex items-center">
                    {hasValue && (
                      <div
                        className="h-full rounded-full transition-all duration-500 ease-out flex items-center justify-center shrink-0"
                        style={{
                          width: `${Math.max(10, metric.percentage)}%`,
                          background: metric.gradient,
                        }}
                      >
                        {fitsInside && (
                          <span className="text-[12.5px] font-semibold text-[#202522] tabular-nums px-2">
                            {metric.percentage}%
                          </span>
                        )}
                      </div>
                    )}

                    {!fitsInside && (
                      <span
                        className={`text-[12.5px] font-semibold tabular-nums ${
                          hasValue ? 'ml-2.5 text-[#202522]' : 'pl-3.5 text-[#68716C]'
                        }`}
                      >
                        {metric.percentage}%
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
      </motion.div>
    </motion.div>
  );
};
