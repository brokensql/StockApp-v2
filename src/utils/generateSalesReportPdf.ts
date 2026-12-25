import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Product, SaleTransaction, UserProfile } from '../types';
import {
  getPHTParts,
  getPHTTodayMidnightEpoch,
  getPHTDaysInMonth,
  getTransactionTimestamp,
  isCompletedSale,
  isTransactionInPHTPeriod,
  PHILIPPINES_TIMEZONE,
} from './philippineDate';
import { getProductColor } from './productColors';
import { getStoredStoreName, getStoredTIN } from './storeProfile';

export type ReportPeriod = 'day' | 'week' | 'month' | 'year' | 'all';

export interface SalesReportOptions {
  period: ReportPeriod;
  products: Product[];
  sales: SaleTransaction[];
  userProfile?: UserProfile;
}

export interface SalesReportPreview {
  period: ReportPeriod;
  periodLabel: string;
  dateRangeLabel: string;
  storeName: string;
  tinNumber: string;
  totalRevenue: number;
  transactionCount: number;
  itemsSold: number;
  averageOrderValue: number;
  topProductName: string | null;
  topProductRevenue: number;
  inStockCount: number;
  lowStockCount: number;
  outOfStockCount: number;
}

// jsPDF built-in Helvetica uses WinAnsi encoding (no U+20B1 peso sign),
// so use clean currency code ("PHP " / "USD ") formatting across all PDF text.
function formatPhpPdf(amount: number, currencyCode: 'PHP' | 'USD' = 'PHP'): string {
  const safe = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
  return `${currencyCode} ${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatPhpCompactPdf(amount: number, currencyCode: 'PHP' | 'USD' = 'PHP'): string {
  const safe = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
  if (safe >= 1000000) return `${currencyCode} ${(safe / 1000000).toFixed(1)}M`;
  if (safe >= 10000) return `${currencyCode} ${(safe / 1000).toFixed(1)}k`;
  return `${currencyCode} ${Math.round(safe).toLocaleString('en-US')}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [47, 125, 50];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return [47, 125, 50];
  return [r, g, b];
}

function truncateToFit(text: string, maxChars: number): string {
  const str = (text || '').trim();
  if (str.length <= maxChars) return str;
  return `${str.slice(0, Math.max(1, maxChars - 3)).trimEnd()}...`;
}

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function formatDateShortPHT(dateInput: Date | number): string {
  const p = getPHTParts(dateInput);
  return `${MONTH_SHORT[p.month - 1]} ${String(p.day).padStart(2, '0')}, ${p.year}`;
}

function formatDateTimePHT(dateInput: Date | number): string {
  const d = typeof dateInput === 'number' ? new Date(dateInput) : dateInput;
  const valid = isNaN(d.getTime()) ? new Date() : d;
  const p = getPHTParts(valid);
  const hour12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  const ampm = p.hour >= 12 ? 'PM' : 'AM';
  const min = String(p.minute).padStart(2, '0');
  return `${MONTH_SHORT[p.month - 1]} ${String(p.day).padStart(2, '0')}, ${p.year} ${hour12}:${min} ${ampm}`;
}

export function getPeriodLabel(period: ReportPeriod): string {
  switch (period) {
    case 'day':
      return 'Today';
    case 'week':
      return 'This Week (7 Days)';
    case 'month':
      return 'This Month';
    case 'year':
      return 'This Year';
    case 'all':
    default:
      return 'All Time';
  }
}

function getDateRangeLabel(period: ReportPeriod, filteredSales: SaleTransaction[]): string {
  const now = new Date();
  const phtMidnight = getPHTTodayMidnightEpoch();
  const todayParts = getPHTParts(now);

  if (period === 'day') {
    return formatDateShortPHT(now);
  }
  if (period === 'week') {
    const startEpoch = phtMidnight - 6 * 24 * 3600 * 1000;
    return `${formatDateShortPHT(startEpoch)} - ${formatDateShortPHT(now)}`;
  }
  if (period === 'month') {
    return `${MONTH_SHORT[todayParts.month - 1]} 01 - ${String(todayParts.day).padStart(2, '0')}, ${todayParts.year}`;
  }
  if (period === 'year') {
    return `Jan 01 - ${MONTH_SHORT[todayParts.month - 1]} ${String(todayParts.day).padStart(2, '0')}, ${todayParts.year}`;
  }

  if (filteredSales.length === 0) {
    return `Up to ${formatDateShortPHT(now)}`;
  }
  const timestamps = filteredSales.map((s) => getTransactionTimestamp(s));
  const minTs = Math.min(...timestamps);
  const maxTs = Math.max(...timestamps);
  return `${formatDateShortPHT(minTs)} - ${formatDateShortPHT(maxTs)}`;
}

function filterSalesForPeriod(sales: SaleTransaction[], period: ReportPeriod): SaleTransaction[] {
  const completed = sales.filter(isCompletedSale);
  if (period === 'all') {
    return [...completed].sort((a, b) => getTransactionTimestamp(b) - getTransactionTimestamp(a));
  }
  return completed
    .filter((s) => isTransactionInPHTPeriod(s, period))
    .sort((a, b) => getTransactionTimestamp(b) - getTransactionTimestamp(a));
}

function buildRevenueTrendPoints(
  sales: SaleTransaction[],
  filteredSales: SaleTransaction[],
  period: ReportPeriod
): { label: string; value: number }[] {
  const phtMidnight = getPHTTodayMidnightEpoch();
  const nowParts = getPHTParts(new Date());

  const byDate: Record<string, number> = {};
  const byHourToday: Record<number, number> = {};

  for (const s of sales) {
    if (!isCompletedSale(s)) continue;
    const ts = getTransactionTimestamp(s);
    const p = getPHTParts(ts);
    byDate[p.dateKey] = (byDate[p.dateKey] || 0) + (s.total || 0);
    if (p.dateKey === nowParts.dateKey) {
      byHourToday[p.hour] = (byHourToday[p.hour] || 0) + (s.total || 0);
    }
  }

  if (period === 'day') {
    const intervals = [
      { label: '4am', hours: [0, 1, 2, 3] },
      { label: '8am', hours: [4, 5, 6, 7] },
      { label: '12pm', hours: [8, 9, 10, 11] },
      { label: '4pm', hours: [12, 13, 14, 15] },
      { label: '8pm', hours: [16, 17, 18, 19] },
      { label: '12am', hours: [20, 21, 22, 23] },
    ];
    return intervals.map((iv) => ({
      label: iv.label,
      value: iv.hours.reduce((acc, h) => acc + (byHourToday[h] || 0), 0),
    }));
  }

  if (period === 'week') {
    const dayFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: PHILIPPINES_TIMEZONE,
      weekday: 'short',
    });
    const pts: { label: string; value: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const epoch = phtMidnight - (i * 24 - 12) * 3600 * 1000;
      const p = getPHTParts(epoch);
      pts.push({
        label: i === 0 ? 'Today' : dayFmt.format(new Date(epoch)),
        value: byDate[p.dateKey] || 0,
      });
    }
    return pts;
  }

  if (period === 'month') {
    const daysInMonth = getPHTDaysInMonth(nowParts.year, nowParts.month);
    const mm = String(nowParts.month).padStart(2, '0');
    const pts: { label: string; value: number }[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const dd = String(d).padStart(2, '0');
      const key = `${nowParts.year}-${mm}-${dd}`;
      pts.push({
        label: d === 1 || d % 5 === 0 || d === daysInMonth ? String(d) : '',
        value: byDate[key] || 0,
      });
    }
    return pts;
  }

  if (period === 'year') {
    const byMonth: Record<string, number> = {};
    for (const s of filteredSales) {
      const p = getPHTParts(getTransactionTimestamp(s));
      const key = `${p.year}-${String(p.month).padStart(2, '0')}`;
      byMonth[key] = (byMonth[key] || 0) + (s.total || 0);
    }
    return MONTH_SHORT.map((mName, idx) => {
      const key = `${nowParts.year}-${String(idx + 1).padStart(2, '0')}`;
      return { label: mName, value: byMonth[key] || 0 };
    });
  }

  // All time: last 6 calendar months (or up to 12 months spanning data)
  const byMonth: Record<string, number> = {};
  for (const s of filteredSales) {
    const p = getPHTParts(getTransactionTimestamp(s));
    const key = `${p.year}-${String(p.month).padStart(2, '0')}`;
    byMonth[key] = (byMonth[key] || 0) + (s.total || 0);
  }
  const pts: { label: string; value: number }[] = [];
  for (let offset = 5; offset >= 0; offset--) {
    let m = nowParts.month - offset;
    let y = nowParts.year;
    while (m <= 0) {
      m += 12;
      y -= 1;
    }
    const key = `${y}-${String(m).padStart(2, '0')}`;
    pts.push({
      label: MONTH_SHORT[m - 1],
      value: byMonth[key] || 0,
    });
  }
  return pts;
}

function buildAnalytics(options: SalesReportOptions) {
  const { period, products, sales, userProfile } = options;
  const filteredSales = filterSalesForPeriod(sales, period);

  const storeName = (userProfile?.storeName?.trim() || getStoredStoreName()).trim() || 'My Store';
  const ownerName = userProfile?.ownerName?.trim() || '';
  const businessType = userProfile?.businessType?.trim() || '';
  const tinNumber = (userProfile?.tinNumber?.trim() || getStoredTIN()).trim();

  const totalRevenue = filteredSales.reduce((acc, s) => acc + (s.total || 0), 0);
  const transactionCount = filteredSales.length;

  const itemsSold = filteredSales.reduce((acc, s) => {
    if (s.items && s.items.length > 0) {
      return acc + s.items.reduce((sum, it) => sum + (it.quantity || 1), 0);
    }
    return acc + (s.itemCount || 1);
  }, 0);

  const averageOrderValue = transactionCount > 0 ? totalRevenue / transactionCount : 0;

  const activeDaysSet = new Set(
    filteredSales.map((s) => getPHTParts(getTransactionTimestamp(s)).dateKey)
  );
  const activeDays = Math.max(filteredSales.length > 0 ? 1 : 0, activeDaysSet.size);

  // Top products aggregation
  const productMap: Record<
    string,
    { id: string; name: string; category: string; quantity: number; revenue: number }
  > = {};

  for (const sale of filteredSales) {
    if (sale.items && sale.items.length > 0) {
      for (const item of sale.items) {
        const key = item.productId || item.name;
        if (!productMap[key]) {
          productMap[key] = {
            id: key,
            name: item.name,
            category: item.category || 'General',
            quantity: 0,
            revenue: 0,
          };
        }
        const qty = item.quantity || 1;
        productMap[key].quantity += qty;
        productMap[key].revenue += (item.unitPrice || 0) * qty;
      }
    } else if (sale.primaryItemName) {
      const key = sale.primaryItemName;
      if (!productMap[key]) {
        productMap[key] = {
          id: key,
          name: sale.primaryItemName,
          category: 'General',
          quantity: 0,
          revenue: 0,
        };
      }
      productMap[key].quantity += sale.itemCount || 1;
      productMap[key].revenue += sale.total || 0;
    }
  }

  const rankedProducts = Object.values(productMap)
    .filter((p) => p.revenue > 0 || p.quantity > 0)
    .sort((a, b) => b.revenue - a.revenue)
    .map((p) => ({
      ...p,
      sharePct: totalRevenue > 0 ? (p.revenue / totalRevenue) * 100 : 0,
      color: getProductColor(p.id, products),
    }));

  // Payment method mix
  const paymentMix: Record<'cash' | 'gcash' | 'card', { label: string; count: number; total: number }> = {
    cash: { label: 'Cash', count: 0, total: 0 },
    gcash: { label: 'GCash', count: 0, total: 0 },
    card: { label: 'Card', count: 0, total: 0 },
  };
  for (const sale of filteredSales) {
    const method = sale.paymentMethod || 'cash';
    if (paymentMix[method]) {
      paymentMix[method].count += 1;
      paymentMix[method].total += sale.total || 0;
    }
  }

  // Inventory health
  const totalProductsCount = products.length;
  const inStockCount = products.filter((p) => p.stock > p.lowStockThreshold).length;
  const lowStockCount = products.filter((p) => p.stock > 0 && p.stock <= p.lowStockThreshold).length;
  const outOfStockCount = products.filter((p) => p.stock === 0).length;
  const inventoryValuation = products.reduce((acc, p) => acc + p.price * p.stock, 0);

  const trendPoints = buildRevenueTrendPoints(sales, filteredSales, period);

  return {
    period,
    periodLabel: getPeriodLabel(period),
    dateRangeLabel: getDateRangeLabel(period, filteredSales),
    storeName,
    ownerName,
    businessType,
    tinNumber,
    filteredSales,
    totalRevenue,
    transactionCount,
    itemsSold,
    averageOrderValue,
    activeDays,
    rankedProducts,
    paymentMix,
    totalProductsCount,
    inStockCount,
    lowStockCount,
    outOfStockCount,
    inventoryValuation,
    trendPoints,
  };
}

export function getSalesReportPreview(options: SalesReportOptions): SalesReportPreview {
  const data = buildAnalytics(options);
  const top = data.rankedProducts[0] || null;
  return {
    period: data.period,
    periodLabel: data.periodLabel,
    dateRangeLabel: data.dateRangeLabel,
    storeName: data.storeName,
    tinNumber: data.tinNumber,
    totalRevenue: data.totalRevenue,
    transactionCount: data.transactionCount,
    itemsSold: data.itemsSold,
    averageOrderValue: data.averageOrderValue,
    topProductName: top ? top.name : null,
    topProductRevenue: top ? top.revenue : 0,
    inStockCount: data.inStockCount,
    lowStockCount: data.lowStockCount,
    outOfStockCount: data.outOfStockCount,
  };
}

export async function generateAndDownloadSalesReportPdf(
  options: SalesReportOptions
): Promise<{ success: boolean; filename?: string; message?: string; error?: string }> {
  try {
    const { jsPDF } = await import('jspdf');
    const data = buildAnalytics(options);
    const currencyCode: 'PHP' | 'USD' = options.userProfile?.currency?.includes('$') ? 'USD' : 'PHP';

    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    const pageW = 210;
    const pageH = 297;
    const margin = 14;
    const contentW = pageW - margin * 2; // 182mm

    // =========================================================================
    // 1. TOP ACCENT BAR & REPORT HEADER
    // =========================================================================
    doc.setFillColor(47, 125, 50); // #2F7D32
    doc.rect(0, 0, pageW, 3.2, 'F');

    let y = 13;

    // Left: Store Identity
    doc.setTextColor(32, 37, 34); // #202522
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.text(truncateToFit(data.storeName, 32), margin, y);

    let subY = y + 5.2;
    const metaBits = [data.ownerName, data.businessType].filter(Boolean);
    if (metaBits.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(104, 113, 108); // #68716C
      doc.text(truncateToFit(metaBits.join('  •  '), 48), margin, subY);
      subY += 4.2;
    }
    if (data.tinNumber) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(82, 91, 86);
      doc.text(`TIN: ${data.tinNumber}`, margin, subY);
      subY += 4.2;
    }

    // Right: Report Title & Period Meta
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.setTextColor(47, 125, 50);
    doc.text('SALES & INVENTORY REPORT', pageW - margin, y, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(32, 37, 34);
    doc.text(`${data.periodLabel}  (${data.dateRangeLabel})`, pageW - margin, y + 5.2, {
      align: 'right',
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(130, 138, 133);
    doc.text(`Generated ${formatDateTimePHT(new Date())} PHT`, pageW - margin, y + 9.6, {
      align: 'right',
    });

    y = Math.max(subY + 2, 28);
    doc.setDrawColor(225, 230, 226);
    doc.setLineWidth(0.35);
    doc.line(margin, y, pageW - margin, y);
    y += 5.5;

    // =========================================================================
    // 2. EXECUTIVE KPI SUMMARY CARDS (4 Fixed Columns)
    // =========================================================================
    const kpiGap = 3.5;
    const kpiW = (contentW - kpiGap * 3) / 4; // 42.875mm
    const kpiH = 21;

    const kpis = [
      {
        label: 'TOTAL REVENUE',
        value: formatPhpPdf(data.totalRevenue, currencyCode),
        sub: `${data.activeDays} active ${data.activeDays === 1 ? 'day' : 'days'}`,
        highlight: true,
      },
      {
        label: 'TRANSACTIONS',
        value: String(data.transactionCount),
        sub: `Avg ${formatPhpPdf(data.averageOrderValue, currencyCode)}`,
        highlight: false,
      },
      {
        label: 'ITEMS SOLD',
        value: `${data.itemsSold} units`,
        sub: `${data.rankedProducts.length} unique sold`,
        highlight: false,
      },
      {
        label: 'CATALOG VALUE',
        value: formatPhpCompactPdf(data.inventoryValuation, currencyCode),
        sub: `${data.totalProductsCount} catalog items`,
        highlight: false,
      },
    ];

    kpis.forEach((kpi, idx) => {
      const kx = margin + idx * (kpiW + kpiGap);
      if (kpi.highlight) {
        doc.setFillColor(237, 246, 231); // #EDF6E7
        doc.setDrawColor(183, 221, 179);
      } else {
        doc.setFillColor(250, 251, 250);
        doc.setDrawColor(225, 230, 226);
      }
      doc.roundedRect(kx, y, kpiW, kpiH, 3, 3, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(kpi.highlight ? 47 : 104, kpi.highlight ? 125 : 113, kpi.highlight ? 50 : 108);
      doc.text(kpi.label, kx + 3.5, y + 5.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(32, 37, 34);
      doc.text(truncateToFit(kpi.value, 16), kx + 3.5, y + 12.2);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(120, 128, 123);
      doc.text(truncateToFit(kpi.sub, 22), kx + 3.5, y + 17.5);
    });

    y += kpiH + 6;

    // =========================================================================
    // 3. CHARTS ROW: REVENUE TREND (LEFT) + TOP 5 PRODUCT DONUT (RIGHT)
    // =========================================================================
    const chartH = 58;
    const leftChartW = 102;
    const rightChartW = contentW - leftChartW - 4; // 76mm
    const leftX = margin;
    const rightX = margin + leftChartW + 4;

    // --- Left Card: Revenue Trend ---
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(225, 230, 226);
    doc.roundedRect(leftX, y, leftChartW, chartH, 3.5, 3.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(32, 37, 34);
    doc.text('Revenue Trend', leftX + 4.5, y + 6.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 128, 123);
    doc.text(data.periodLabel, leftX + leftChartW - 4.5, y + 6.8, { align: 'right' });

    const plotX = leftX + 16;
    const plotY = y + 12;
    const plotW = leftChartW - 21;
    const plotH = chartH - 21;

    const pts = data.trendPoints;
    const maxTrendVal = Math.max(...pts.map((p) => p.value), 10);

    // Horizontal gridlines & Y labels
    const yTicks = [0, 0.5, 1];
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    for (const t of yTicks) {
      const gy = plotY + plotH - t * plotH;
      doc.setDrawColor(238, 241, 239);
      doc.setLineWidth(0.25);
      doc.line(plotX, gy, plotX + plotW, gy);
      doc.setTextColor(140, 148, 143);
      const tickLabel =
        t === 0
          ? '0'
          : formatPhpCompactPdf(maxTrendVal * t, currencyCode).replace(`${currencyCode} `, '');
      doc.text(tickLabel, plotX - 2, gy + 1, { align: 'right' });
    }

    if (pts.length > 0) {
      const coords = pts.map((p, i) => {
        const px = pts.length === 1 ? plotX + plotW / 2 : plotX + (i / (pts.length - 1)) * plotW;
        const py = plotY + plotH - (p.value / maxTrendVal) * plotH;
        return { x: px, y: py, label: p.label, val: p.value };
      });

      // Soft green under-curve fill segments
      const baseLineY = plotY + plotH;
      doc.setFillColor(235, 245, 233);
      for (let i = 0; i < coords.length - 1; i++) {
        const c1 = coords[i];
        const c2 = coords[i + 1];
        // Draw two triangles forming the trapezoid under segment c1->c2
        doc.triangle(c1.x, c1.y, c2.x, c2.y, c2.x, baseLineY, 'F');
        doc.triangle(c1.x, c1.y, c2.x, baseLineY, c1.x, baseLineY, 'F');
      }

      // Redraw gridlines subtly over fill, then draw bold trend line
      for (const t of [0.5, 1]) {
        const gy = plotY + plotH - t * plotH;
        doc.setDrawColor(232, 236, 233);
        doc.setLineWidth(0.2);
        doc.line(plotX, gy, plotX + plotW, gy);
      }

      doc.setDrawColor(47, 125, 50);
      doc.setLineWidth(0.65);
      for (let i = 0; i < coords.length - 1; i++) {
        doc.line(coords[i].x, coords[i].y, coords[i + 1].x, coords[i + 1].y);
      }

      // Data points (skip crowding if 30 daily points)
      const showAllDots = coords.length <= 13;
      coords.forEach((c) => {
        if (showAllDots || c.val > 0) {
          doc.setFillColor(47, 125, 50);
          doc.circle(c.x, c.y, coords.length > 15 ? 0.65 : 0.9, 'F');
        }
        if (c.label) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.5);
          doc.setTextColor(120, 128, 123);
          doc.text(c.label, c.x, plotY + plotH + 4.2, { align: 'center' });
        }
      });
    }

    // --- Right Card: Top 5 Product Sales Donut ---
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(225, 230, 226);
    doc.roundedRect(rightX, y, rightChartW, chartH, 3.5, 3.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(32, 37, 34);
    doc.text('Top 5 Product Sales', rightX + 4.5, y + 6.8);

    const top5 = data.rankedProducts.slice(0, 5);
    const donutCx = rightX + 18.5;
    const donutCy = y + 33.5;
    const donutR = 13.5;
    const donutInnerR = 7.8;

    if (top5.length === 0 || data.totalRevenue <= 0) {
      doc.setDrawColor(225, 230, 226);
      doc.setLineWidth(3.5);
      doc.circle(donutCx, donutCy, (donutR + donutInnerR) / 2, 'S');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(140, 148, 143);
      doc.text('No sales recorded', rightX + 36, y + 32);
      doc.text('in this period.', rightX + 36, y + 36.2);
    } else {
      const top5Sum = top5.reduce((acc, item) => acc + item.revenue, 0) || 1;
      let startAng = -Math.PI / 2;

      for (const slice of top5) {
        const sliceAngle = (slice.revenue / top5Sum) * Math.PI * 2;
        const endAng = startAng + sliceAngle;
        const [cr, cg, cb] = hexToRgb(slice.color);
        doc.setFillColor(cr, cg, cb);

        const steps = Math.max(4, Math.ceil((sliceAngle / (Math.PI * 2)) * 72));
        const stepAng = sliceAngle / steps;
        for (let s = 0; s < steps; s++) {
          const a1 = startAng + s * stepAng;
          const a2 = startAng + (s + 1) * stepAng + 0.015; // slight overlap avoids hairline seams
          const x1 = donutCx + donutR * Math.cos(a1);
          const y1 = donutCy + donutR * Math.sin(a1);
          const x2 = donutCx + donutR * Math.cos(a2);
          const y2 = donutCy + donutR * Math.sin(a2);
          doc.triangle(donutCx, donutCy, x1, y1, x2, y2, 'F');
        }
        startAng = endAng;
      }

      // White inner cutout
      doc.setFillColor(255, 255, 255);
      doc.circle(donutCx, donutCy, donutInnerR, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(32, 37, 34);
      doc.text(`${top5.length} Top`, donutCx, donutCy - 0.3, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6);
      doc.setTextColor(120, 128, 123);
      doc.text('Items', donutCx, donutCy + 3, { align: 'center' });

      // Legend beside donut
      let legY = y + 16;
      const legX = rightX + 35.5;
      for (const item of top5) {
        const [cr, cg, cb] = hexToRgb(item.color);
        doc.setFillColor(cr, cg, cb);
        doc.circle(legX + 1.2, legY - 1, 1.3, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(32, 37, 34);
        doc.text(truncateToFit(item.name, 14), legX + 4, legY);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(104, 113, 108);
        doc.text(`${Math.round(item.sharePct)}%`, rightX + rightChartW - 3.5, legY, {
          align: 'right',
        });

        doc.setFontSize(6.4);
        doc.setTextColor(135, 143, 138);
        doc.text(formatPhpPdf(item.revenue, currencyCode), legX + 4, legY + 3.1);

        legY += 8.2;
      }
    }

    y += chartH + 5.5;

    // =========================================================================
    // 4. INVENTORY HEALTH & PAYMENT METHODS ROW
    // =========================================================================
    const midH = 34;
    const invW = 94;
    const payW = contentW - invW - 4; // 84mm
    const payX = margin + invW + 4;

    // --- Left: Inventory Health ---
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(225, 230, 226);
    doc.roundedRect(margin, y, invW, midH, 3.5, 3.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(32, 37, 34);
    doc.text('Inventory Health', margin + 4.5, y + 6.5);

    const totalInv = Math.max(1, data.totalProductsCount);
    const healthBars: { label: string; count: number; color: [number, number, number] }[] = [
      { label: 'In Stock', count: data.inStockCount, color: [47, 125, 50] },
      { label: 'Low Stock', count: data.lowStockCount, color: [229, 160, 32] },
      { label: 'Out of Stock', count: data.outOfStockCount, color: [217, 72, 65] },
    ];

    let hBarY = y + 12.5;
    healthBars.forEach((hb) => {
      const pct = data.totalProductsCount > 0 ? Math.round((hb.count / totalInv) * 100) : 0;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(85, 92, 88);
      doc.text(hb.label, margin + 4.5, hBarY);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(32, 37, 34);
      doc.text(`${hb.count} (${pct}%)`, margin + invW - 4.5, hBarY, { align: 'right' });

      const trackX = margin + 27;
      const trackW = invW - 46;
      doc.setFillColor(241, 243, 241);
      doc.roundedRect(trackX, hBarY - 2.6, trackW, 2.8, 1.4, 1.4, 'F');
      if (pct > 0) {
        doc.setFillColor(...hb.color);
        doc.roundedRect(trackX, hBarY - 2.6, Math.max(2.8, (pct / 100) * trackW), 2.8, 1.4, 1.4, 'F');
      }
      hBarY += 6.8;
    });

    // --- Right: Payment Methods ---
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(225, 230, 226);
    doc.roundedRect(payX, y, payW, midH, 3.5, 3.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(32, 37, 34);
    doc.text('Payment Breakdown', payX + 4.5, y + 6.5);

    let pRowY = y + 12.5;
    (['cash', 'gcash', 'card'] as const).forEach((mKey) => {
      const m = data.paymentMix[mKey];
      const pct = data.totalRevenue > 0 ? Math.round((m.total / data.totalRevenue) * 100) : 0;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(32, 37, 34);
      doc.text(`${m.label} (${m.count})`, payX + 4.5, pRowY);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(104, 113, 108);
      doc.text(`${formatPhpPdf(m.total, currencyCode)} • ${pct}%`, payX + payW - 4.5, pRowY, { align: 'right' });

      pRowY += 6.8;
    });

    y += midH + 6.5;

    // =========================================================================
    // HELPER: PAGE BREAK CHECK
    // =========================================================================
    const ensureSpace = (neededMm: number, repeatHeader?: () => void) => {
      if (y + neededMm > pageH - 18) {
        doc.addPage();
        doc.setFillColor(47, 125, 50);
        doc.rect(0, 0, pageW, 2.2, 'F');
        y = 14;
        if (repeatHeader) repeatHeader();
      }
    };

    // =========================================================================
    // 5. TOP SELLING PRODUCTS TABLE
    // =========================================================================
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(32, 37, 34);
    doc.text('Top Selling Products', margin, y);
    y += 3;

    const drawProductsTableHeader = () => {
      doc.setFillColor(242, 245, 243);
      doc.roundedRect(margin, y, contentW, 7, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(85, 92, 88);
      doc.text('#', margin + 3, y + 4.7);
      doc.text('PRODUCT NAME', margin + 11, y + 4.7);
      doc.text('CATEGORY', margin + 84, y + 4.7);
      doc.text('QTY', margin + 126, y + 4.7, { align: 'right' });
      doc.text('REVENUE', margin + 160, y + 4.7, { align: 'right' });
      doc.text('SHARE', margin + contentW - 3, y + 4.7, { align: 'right' });
      y += 8.2;
    };

    drawProductsTableHeader();

    const topTableRows = data.rankedProducts.slice(0, 10);
    if (topTableRows.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(130, 138, 133);
      doc.text('No product sales recorded in this period.', margin + 3, y + 5);
      y += 11;
    } else {
      topTableRows.forEach((prod, idx) => {
        ensureSpace(7, drawProductsTableHeader);
        if (idx % 2 === 1) {
          doc.setFillColor(250, 251, 250);
          doc.rect(margin, y - 1, contentW, 6.5, 'F');
        }
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(104, 113, 108);
        doc.text(String(idx + 1), margin + 3, y + 3.5);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(32, 37, 34);
        doc.text(truncateToFit(prod.name, 36), margin + 11, y + 3.5);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(104, 113, 108);
        doc.text(truncateToFit(prod.category || 'General', 18), margin + 84, y + 3.5);

        doc.setTextColor(32, 37, 34);
        doc.text(String(prod.quantity), margin + 126, y + 3.5, { align: 'right' });

        doc.setFont('helvetica', 'bold');
        doc.text(formatPhpPdf(prod.revenue, currencyCode), margin + 160, y + 3.5, { align: 'right' });

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(47, 125, 50);
        doc.text(`${prod.sharePct.toFixed(1)}%`, margin + contentW - 3, y + 3.5, {
          align: 'right',
        });

        y += 6.5;
      });
    }

    y += 5;

    // =========================================================================
    // 6. TRANSACTIONS LEDGER TABLE
    // =========================================================================
    ensureSpace(22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(32, 37, 34);
    doc.text(
      `Sales Transactions (${data.filteredSales.length})`,
      margin,
      y
    );
    y += 3;

    const drawTxTableHeader = () => {
      doc.setFillColor(242, 245, 243);
      doc.roundedRect(margin, y, contentW, 7, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(85, 92, 88);
      doc.text('RECEIPT #', margin + 3, y + 4.7);
      doc.text('DATE & TIME (PHT)', margin + 30, y + 4.7);
      doc.text('ITEMS', margin + 78, y + 4.7);
      doc.text('METHOD', margin + 144, y + 4.7);
      doc.text('TOTAL', margin + contentW - 3, y + 4.7, { align: 'right' });
      y += 8.2;
    };

    drawTxTableHeader();

    const ledgerRows = data.filteredSales.slice(0, 60);
    if (ledgerRows.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(130, 138, 133);
      doc.text('No sales transactions recorded in this period.', margin + 3, y + 5);
      y += 10;
    } else {
      ledgerRows.forEach((tx, idx) => {
        ensureSpace(7, drawTxTableHeader);
        if (idx % 2 === 1) {
          doc.setFillColor(250, 251, 250);
          doc.rect(margin, y - 1, contentW, 6.5, 'F');
        }
        const txDateStr = formatDateTimePHT(getTransactionTimestamp(tx));
        const itemsSummary =
          tx.items && tx.items.length > 0
            ? tx.items.map((it) => `${it.quantity}x ${it.name}`).join(', ')
            : `${tx.itemCount}x ${tx.primaryItemName}`;
        const methodLabel =
          tx.paymentMethod === 'gcash'
            ? 'GCash'
            : tx.paymentMethod === 'card'
            ? 'Card'
            : 'Cash';

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(32, 37, 34);
        doc.text(truncateToFit(tx.transactionNumber || '-', 14), margin + 3, y + 3.5);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(104, 113, 108);
        doc.text(truncateToFit(txDateStr, 25), margin + 30, y + 3.5);

        doc.setTextColor(32, 37, 34);
        doc.text(truncateToFit(itemsSummary, 34), margin + 78, y + 3.5);

        doc.setTextColor(104, 113, 108);
        doc.text(methodLabel, margin + 144, y + 3.5);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(32, 37, 34);
        doc.text(formatPhpPdf(tx.total, currencyCode), margin + contentW - 3, y + 3.5, { align: 'right' });

        y += 6.5;
      });

      if (data.filteredSales.length > ledgerRows.length) {
        ensureSpace(7);
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7.5);
        doc.setTextColor(120, 128, 123);
        doc.text(
          `Showing most recent ${ledgerRows.length} of ${data.filteredSales.length} transactions in period.`,
          margin + 3,
          y + 4
        );
      }
    }

    // =========================================================================
    // 7. FOOTER ON ALL PAGES
    // =========================================================================
    const totalPages = doc.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setDrawColor(230, 234, 231);
      doc.setLineWidth(0.25);
      doc.line(margin, pageH - 13, pageW - margin, pageH - 13);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(135, 143, 138);
      doc.text(
        `${truncateToFit(data.storeName, 30)}  •  Sales & Inventory Report  •  Offline Export`,
        margin,
        pageH - 8.5
      );
      doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 8.5, {
        align: 'right',
      });
    }

    // =========================================================================
    // 8. SAVE / DOWNLOAD PDF (CAPACITOR NATIVE + WEB BROWSER)
    // =========================================================================
    const todayKey = getPHTParts(new Date()).dateKey;
    const storeSlug =
      data.storeName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'store';
    const filename = `sales-report-${storeSlug}-${data.period}-${todayKey}.pdf`;

    const isNative =
      typeof window !== 'undefined' &&
      (Capacitor.isNativePlatform() ||
        (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());

    if (isNative) {
      const dataUri = doc.output('datauristring');
      const base64Data = dataUri.split(',')[1] || '';
      await Filesystem.writeFile({
        path: `StockApp/${filename}`,
        data: base64Data,
        directory: Directory.Documents,
        recursive: true,
      });
      return {
        success: true,
        filename,
        message: `Saved ${filename} to StockApp folder in Documents.`,
      };
    }

    const pdfBlob = doc.output('blob');
    const blobUrl = URL.createObjectURL(pdfBlob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();

    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
    }, 300);

    return {
      success: true,
      filename,
      message: 'Sales report PDF downloaded!',
    };
  } catch (err) {
    console.error('PDF generation failed:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Could not generate PDF report.',
    };
  }
}
