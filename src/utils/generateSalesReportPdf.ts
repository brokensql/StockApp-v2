import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import {
  CustomGoal,
  ExpenseEntry,
  LoanEntry,
  Product,
  SaleTransaction,
  StoreGoals,
  UserProfile,
} from '../types';
import {
  getPHTParts,
  getPHTTodayMidnightEpoch,
  getPHTDaysInMonth,
  getTransactionTimestamp,
  isCompletedSale,
  isTransactionInPHTPeriod,
  PHILIPPINES_TIMEZONE,
} from './philippineDate';
import {
  calculateGrossIncome,
  isEpochInPHTPeriod,
  loadExpenses,
  roundMoney,
} from './expenses';
import {
  CUSTOM_GOALS_STORAGE_KEY,
  GOALS_STORAGE_KEY,
  LOANS_STORAGE_KEY,
} from './storageKeys';
import { getProductColor } from './productColors';
import { getStoredStoreName, getStoredTIN } from './storeProfile';

export type ReportPeriod = 'day' | 'week' | 'month' | 'year' | 'all';

export interface SalesReportOptions {
  period: ReportPeriod;
  products: Product[];
  sales: SaleTransaction[];
  userProfile?: UserProfile;
  expenses?: ExpenseEntry[];
  loans?: LoanEntry[];
  goals?: StoreGoals;
  customGoals?: CustomGoal[];
}

export interface SalesReportPreview {
  period: ReportPeriod;
  periodLabel: string;
  dateRangeLabel: string;
  storeName: string;
  tinNumber: string;
  totalRevenue: number;
  grossIncome: number;
  grossMarginPct: number;
  hasTrackedIncome: boolean;
  trackedUnits: number;
  totalIncomeUnits: number;
  totalExpenses: number;
  expensesCount: number;
  netIncome: number;
  hasIncomeBasis: boolean;
  transactionCount: number;
  itemsSold: number;
  averageOrderValue: number;
  voidedCount: number;
  voidedTotal: number;
  topProductName: string | null;
  topProductRevenue: number;
  inStockCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  unpaidLoansTotal: number;
  unpaidLoansCount: number;
}

// jsPDF built-in Helvetica uses WinAnsi encoding (no U+20B1 peso sign),
// so use clean currency code ("PHP " / "USD ") formatting across all PDF text.
function formatPhpPdf(amount: number, currencyCode: 'PHP' | 'USD' = 'PHP'): string {
  const safe = typeof amount === 'number' && !isNaN(amount) ? Math.round(amount) : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  return `${sign}${currencyCode} ${abs.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

function formatPhpCompactPdf(amount: number, currencyCode: 'PHP' | 'USD' = 'PHP'): string {
  const safe = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  if (abs >= 1000000) return `${sign}${currencyCode} ${(abs / 1000000).toFixed(0)}M`;
  if (abs >= 10000) return `${sign}${currencyCode} ${(abs / 1000).toFixed(0)}k`;
  return `${sign}${currencyCode} ${Math.round(abs).toLocaleString('en-US')}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0, 166, 82];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return [0, 166, 82];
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

function safeLoadLoans(): LoanEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(LOANS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (l): l is LoanEntry =>
        Boolean(l) &&
        typeof l.id === 'string' &&
        typeof l.customerName === 'string' &&
        typeof l.amount === 'number' &&
        !isNaN(l.amount)
    );
  } catch {
    return [];
  }
}

function safeLoadGoals(): StoreGoals {
  try {
    if (typeof localStorage === 'undefined') {
      return { dailyTarget: 1500, monthlyTarget: 35000 };
    }
    const raw = localStorage.getItem(GOALS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const parseTarget = (val: unknown, fallback: number): number | null => {
        if (val === null || val === '') return null;
        const num = Number(val);
        return Number.isFinite(num) && num > 0 ? num : fallback;
      };
      return {
        dailyTarget:
          parsed && 'dailyTarget' in parsed
            ? parseTarget(parsed.dailyTarget, 1500)
            : 1500,
        monthlyTarget:
          parsed && 'monthlyTarget' in parsed
            ? parseTarget(parsed.monthlyTarget, 35000)
            : 35000,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { dailyTarget: 1500, monthlyTarget: 35000 };
}

function safeLoadCustomGoals(): CustomGoal[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CUSTOM_GOALS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (g): g is CustomGoal =>
        Boolean(g) && typeof g.id === 'string' && typeof g.title === 'string'
    );
  } catch {
    return [];
  }
}

function getLoanPaidAmount(loan: LoanEntry): number {
  if (loan.payments && loan.payments.length > 0) {
    const sum = loan.payments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
    return Math.min(loan.amount, roundMoney(sum));
  }
  return loan.isPaid ? loan.amount : 0;
}

function getLoanRemainingAmount(loan: LoanEntry): number {
  return Math.max(0, roundMoney(loan.amount - getLoanPaidAmount(loan)));
}

function isLoanFullyPaid(loan: LoanEntry): boolean {
  return getLoanRemainingAmount(loan) <= 0.001;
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

function filterVoidedSalesForPeriod(sales: SaleTransaction[], period: ReportPeriod): SaleTransaction[] {
  const voided = sales.filter((s) => !isCompletedSale(s));
  if (period === 'all') {
    return [...voided].sort((a, b) => getTransactionTimestamp(b) - getTransactionTimestamp(a));
  }
  return voided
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
  const voidedSales = filterVoidedSalesForPeriod(sales, period);

  const allExpenses = options.expenses ?? loadExpenses();
  const filteredExpenses = (
    period === 'all'
      ? allExpenses
      : allExpenses.filter((e) => isEpochInPHTPeriod(e.createdAt, period))
  ).sort((a, b) => b.createdAt - a.createdAt);
  const totalExpenses = roundMoney(filteredExpenses.reduce((acc, e) => acc + e.amount, 0));

  const storeName = (userProfile?.storeName?.trim() || getStoredStoreName()).trim() || 'My Store';
  const ownerName = userProfile?.ownerName?.trim() || '';
  const businessType = userProfile?.businessType?.trim() || '';
  const tinNumber = (userProfile?.tinNumber?.trim() || getStoredTIN()).trim();

  const totalRevenue = roundMoney(filteredSales.reduce((acc, s) => acc + (s.total || 0), 0));
  const transactionCount = filteredSales.length;

  const voidedCount = voidedSales.length;
  const voidedTotal = roundMoney(voidedSales.reduce((acc, s) => acc + (s.total || 0), 0));

  const grossIncomeData = calculateGrossIncome(filteredSales, products);
  const hasIncomeBasis = grossIncomeData.hasTrackedItems || totalExpenses > 0;
  const netIncome = roundMoney(grossIncomeData.grossIncome - totalExpenses);
  const grossMarginPct =
    grossIncomeData.trackedRevenue > 0
      ? (grossIncomeData.grossIncome / grossIncomeData.trackedRevenue) * 100
      : 0;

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

  // Cost lookup for per-product estimated profit
  const productCostById = new Map<string, number>();
  let productsWithCostCount = 0;
  let inventoryCostValue = 0;
  for (const product of products) {
    if (
      typeof product.originalPrice === 'number' &&
      !isNaN(product.originalPrice) &&
      product.originalPrice >= 0
    ) {
      productCostById.set(product.id, product.originalPrice);
      productsWithCostCount += 1;
      inventoryCostValue += product.originalPrice * product.stock;
    }
  }
  inventoryCostValue = roundMoney(inventoryCostValue);

  // Top products aggregation
  const productMap: Record<
    string,
    {
      id: string;
      name: string;
      category: string;
      quantity: number;
      revenue: number;
      profit: number;
      trackedUnits: number;
    }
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
            profit: 0,
            trackedUnits: 0,
          };
        }
        const qty = item.quantity || 1;
        const unitPrice = item.unitPrice || 0;
        productMap[key].quantity += qty;
        productMap[key].revenue += unitPrice * qty;

        const snapshotCost =
          typeof item.originalPrice === 'number' &&
          !isNaN(item.originalPrice) &&
          item.originalPrice >= 0
            ? item.originalPrice
            : undefined;
        const effectiveCost = snapshotCost ?? productCostById.get(item.productId);
        if (effectiveCost !== undefined) {
          productMap[key].profit += (unitPrice - effectiveCost) * qty;
          productMap[key].trackedUnits += qty;
        }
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
          profit: 0,
          trackedUnits: 0,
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
      revenue: roundMoney(p.revenue),
      profit: roundMoney(p.profit),
      hasTrackedProfit: p.trackedUnits > 0,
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

  // Inventory health & restock list
  const totalProductsCount = products.length;
  const inStockCount = products.filter((p) => p.stock > p.lowStockThreshold).length;
  const lowStockCount = products.filter((p) => p.stock > 0 && p.stock <= p.lowStockThreshold).length;
  const outOfStockCount = products.filter((p) => p.stock === 0).length;
  const inventoryValuation = roundMoney(products.reduce((acc, p) => acc + p.price * p.stock, 0));

  const lowOrOutProducts = [...products]
    .filter((p) => p.stock <= p.lowStockThreshold)
    .sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name));

  // Loans snapshot (all-time balance)
  const loans = options.loans ?? safeLoadLoans();
  const totalUnpaid = roundMoney(loans.reduce((sum, l) => sum + getLoanRemainingAmount(l), 0));
  const totalCollected = roundMoney(loans.reduce((sum, l) => sum + getLoanPaidAmount(l), 0));
  const unpaidLoans = loans
    .map((loan) => ({
      ...loan,
      paidAmount: getLoanPaidAmount(loan),
      remainingAmount: getLoanRemainingAmount(loan),
      fullyPaid: isLoanFullyPaid(loan),
    }))
    .filter((l) => !l.fullyPaid)
    .sort((a, b) => b.remainingAmount - a.remainingAmount);
  const unpaidBorrowerCount = new Set(
    unpaidLoans.map((l) => l.customerName.trim().toLowerCase()).filter(Boolean)
  ).size;

  // Sales goals progress (current day & month in PHT)
  const goals = options.goals ?? safeLoadGoals();
  const customGoals = options.customGoals ?? safeLoadCustomGoals();
  const completedAllSales = sales.filter(isCompletedSale);
  const todaySalesTotal = roundMoney(
    completedAllSales
      .filter((s) => isTransactionInPHTPeriod(s, 'day'))
      .reduce((acc, s) => acc + (s.total || 0), 0)
  );
  const monthSalesTotal = roundMoney(
    completedAllSales
      .filter((s) => isTransactionInPHTPeriod(s, 'month'))
      .reduce((acc, s) => acc + (s.total || 0), 0)
  );
  const customGoalsCompleted = customGoals.filter((g) => g.completed).length;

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
    voidedSales,
    voidedCount,
    voidedTotal,
    filteredExpenses,
    totalExpenses,
    grossIncomeData,
    grossMarginPct,
    hasIncomeBasis,
    netIncome,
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
    inventoryCostValue,
    productsWithCostCount,
    lowOrOutProducts,
    loansSummary: {
      totalLoansCount: loans.length,
      totalUnpaid,
      totalCollected,
      unpaidCount: unpaidLoans.length,
      unpaidBorrowerCount,
      unpaidLoans,
    },
    goalsSummary: {
      dailyTarget: goals.dailyTarget,
      dailyActual: todaySalesTotal,
      monthlyTarget: goals.monthlyTarget,
      monthlyActual: monthSalesTotal,
      customTotal: customGoals.length,
      customCompleted: customGoalsCompleted,
    },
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
    grossIncome: data.grossIncomeData.grossIncome,
    grossMarginPct: Math.round(data.grossMarginPct),
    hasTrackedIncome: data.grossIncomeData.hasTrackedItems,
    trackedUnits: data.grossIncomeData.trackedUnits,
    totalIncomeUnits: data.grossIncomeData.totalUnits,
    totalExpenses: data.totalExpenses,
    expensesCount: data.filteredExpenses.length,
    netIncome: data.netIncome,
    hasIncomeBasis: data.hasIncomeBasis,
    transactionCount: data.transactionCount,
    itemsSold: data.itemsSold,
    averageOrderValue: data.averageOrderValue,
    voidedCount: data.voidedCount,
    voidedTotal: data.voidedTotal,
    topProductName: top ? top.name : null,
    topProductRevenue: top ? top.revenue : 0,
    inStockCount: data.inStockCount,
    lowStockCount: data.lowStockCount,
    outOfStockCount: data.outOfStockCount,
    unpaidLoansTotal: data.loansSummary.totalUnpaid,
    unpaidLoansCount: data.loansSummary.unpaidCount,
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
    // HELPER: PAGE BREAK CHECK
    // =========================================================================
    const ensureSpace = (neededMm: number, repeatHeader?: () => void) => {
      if (y + neededMm > pageH - 18) {
        doc.addPage();
        doc.setFillColor(0, 166, 82);
        doc.rect(0, 0, pageW, 2.2, 'F');
        y = 14;
        if (repeatHeader) repeatHeader();
      }
    };

    // =========================================================================
    // 1. TOP ACCENT BAR & REPORT HEADER
    // =========================================================================
    doc.setFillColor(0, 166, 82); // #00A652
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
    doc.setFontSize(12);
    doc.setTextColor(0, 166, 82);
    doc.text('SALES & FINANCIAL REPORT', pageW - margin, y, { align: 'right' });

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
    y += 5;

    // =========================================================================
    // 2. EXECUTIVE FINANCIAL KPI CARDS (4 Fixed Columns)
    // =========================================================================
    const kpiGap = 3.5;
    const kpiW = (contentW - kpiGap * 3) / 4; // 42.875mm
    const kpiH = 21;

    const grossSub = !data.grossIncomeData.hasTrackedItems
      ? 'Add original price to track'
      : data.grossIncomeData.trackedUnits < data.grossIncomeData.totalUnits
      ? `${data.grossIncomeData.trackedUnits} of ${data.grossIncomeData.totalUnits} units tracked`
      : `${Math.round(data.grossMarginPct)}% gross margin`;

    const netIsNegative = data.hasIncomeBasis && data.netIncome < 0;
    const netIsPositive = data.hasIncomeBasis && data.netIncome >= 0;

    const kpis: {
      label: string;
      value: string;
      sub: string;
      tone: 'neutral' | 'green' | 'red';
    }[] = [
      {
        label: 'TOTAL REVENUE',
        value: formatPhpPdf(data.totalRevenue, currencyCode),
        sub: `${data.activeDays} active ${data.activeDays === 1 ? 'day' : 'days'}`,
        tone: 'neutral',
      },
      {
        label: 'GROSS INCOME',
        value: data.grossIncomeData.hasTrackedItems
          ? formatPhpPdf(data.grossIncomeData.grossIncome, currencyCode)
          : '—',
        sub: grossSub,
        tone:
          data.grossIncomeData.hasTrackedItems && data.grossIncomeData.grossIncome < 0
            ? 'red'
            : 'neutral',
      },
      {
        label: 'EXPENSES',
        value: formatPhpPdf(data.totalExpenses, currencyCode),
        sub: `${data.filteredExpenses.length} ${data.filteredExpenses.length === 1 ? 'entry' : 'entries'} in period`,
        tone: 'neutral',
      },
      {
        label: 'NET INCOME',
        value: data.hasIncomeBasis ? formatPhpPdf(data.netIncome, currencyCode) : '—',
        sub: data.hasIncomeBasis ? 'Gross minus expenses' : 'No cost or expense data',
        tone: netIsNegative ? 'red' : netIsPositive ? 'green' : 'neutral',
      },
    ];

    kpis.forEach((kpi, idx) => {
      const kx = margin + idx * (kpiW + kpiGap);
      if (kpi.tone === 'green') {
        doc.setFillColor(232, 243, 232); // #E6F6EE
        doc.setDrawColor(183, 221, 179);
      } else if (kpi.tone === 'red') {
        doc.setFillColor(253, 238, 236);
        doc.setDrawColor(235, 189, 185);
      } else {
        doc.setFillColor(250, 251, 250);
        doc.setDrawColor(225, 230, 226);
      }
      doc.roundedRect(kx, y, kpiW, kpiH, 3, 3, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      if (kpi.tone === 'green') {
        doc.setTextColor(0, 166, 82);
      } else if (kpi.tone === 'red') {
        doc.setTextColor(217, 72, 65);
      } else {
        doc.setTextColor(104, 113, 108);
      }
      doc.text(kpi.label, kx + 3.5, y + 5.4);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.6);
      if (kpi.tone === 'red') {
        doc.setTextColor(217, 72, 65);
      } else if (kpi.tone === 'green') {
        doc.setTextColor(32, 37, 34);
      } else {
        doc.setTextColor(32, 37, 34);
      }
      doc.text(truncateToFit(kpi.value, 17), kx + 3.5, y + 12.1);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.1);
      doc.setTextColor(120, 128, 123);
      doc.text(truncateToFit(kpi.sub, 24), kx + 3.5, y + 17.4);
    });

    y += kpiH + 3.2;

    // Compact Secondary Operational Metrics Strip
    const stripH = 8.4;
    doc.setFillColor(246, 248, 246);
    doc.setDrawColor(230, 234, 231);
    doc.roundedRect(margin, y, contentW, stripH, 2.2, 2.2, 'FD');

    const stripItems = [
      `Transactions: ${data.transactionCount}`,
      `Avg Order: ${formatPhpCompactPdf(data.averageOrderValue, currencyCode)}`,
      `Units Sold: ${data.itemsSold}`,
      `Catalog Value: ${formatPhpCompactPdf(data.inventoryValuation, currencyCode)}`,
      ...(data.voidedCount > 0
        ? [`Voided: ${data.voidedCount} (${formatPhpCompactPdf(data.voidedTotal, currencyCode)})`]
        : [`Items Tracked: ${data.totalProductsCount}`]),
    ];

    const colW = contentW / stripItems.length;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    stripItems.forEach((text, i) => {
      const isVoidItem = data.voidedCount > 0 && i === stripItems.length - 1;
      doc.setTextColor(isVoidItem ? 217 : 75, isVoidItem ? 72 : 84, isVoidItem ? 65 : 79);
      doc.text(truncateToFit(text, 26), margin + colW * i + colW / 2, y + 5.3, {
        align: 'center',
      });
      if (i > 0) {
        doc.setDrawColor(225, 230, 226);
        doc.setLineWidth(0.25);
        doc.line(margin + colW * i, y + 2, margin + colW * i, y + stripH - 2);
      }
    });

    y += stripH + 4.8;

    // =========================================================================
    // 3. CHARTS ROW: REVENUE TREND (LEFT) + TOP 5 PRODUCT DONUT (RIGHT)
    // =========================================================================
    const chartH = 55;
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
    doc.text('Revenue Trend', leftX + 4.5, y + 6.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 128, 123);
    doc.text(data.periodLabel, leftX + leftChartW - 4.5, y + 6.5, { align: 'right' });

    const plotX = leftX + 16;
    const plotY = y + 11.5;
    const plotW = leftChartW - 21;
    const plotH = chartH - 20.5;

    const pts = data.trendPoints;
    const maxTrendVal = Math.max(...pts.map((p) => p.value), 10);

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

      const baseLineY = plotY + plotH;
      doc.setFillColor(235, 245, 233);
      for (let i = 0; i < coords.length - 1; i++) {
        const c1 = coords[i];
        const c2 = coords[i + 1];
        doc.triangle(c1.x, c1.y, c2.x, c2.y, c2.x, baseLineY, 'F');
        doc.triangle(c1.x, c1.y, c2.x, baseLineY, c1.x, baseLineY, 'F');
      }

      for (const t of [0.5, 1]) {
        const gy = plotY + plotH - t * plotH;
        doc.setDrawColor(232, 236, 233);
        doc.setLineWidth(0.2);
        doc.line(plotX, gy, plotX + plotW, gy);
      }

      doc.setDrawColor(0, 166, 82);
      doc.setLineWidth(0.65);
      for (let i = 0; i < coords.length - 1; i++) {
        doc.line(coords[i].x, coords[i].y, coords[i + 1].x, coords[i + 1].y);
      }

      const showAllDots = coords.length <= 13;
      coords.forEach((c) => {
        if (showAllDots || c.val > 0) {
          doc.setFillColor(0, 166, 82);
          doc.circle(c.x, c.y, coords.length > 15 ? 0.65 : 0.9, 'F');
        }
        if (c.label) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.5);
          doc.setTextColor(120, 128, 123);
          doc.text(c.label, c.x, plotY + plotH + 4.1, { align: 'center' });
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
    doc.text('Top 5 Product Sales', rightX + 4.5, y + 6.5);

    const top5 = data.rankedProducts.slice(0, 5);
    const donutCx = rightX + 18.5;
    const donutCy = y + 32;
    const donutR = 13;
    const donutInnerR = 7.5;

    if (top5.length === 0 || data.totalRevenue <= 0) {
      doc.setDrawColor(225, 230, 226);
      doc.setLineWidth(3.5);
      doc.circle(donutCx, donutCy, (donutR + donutInnerR) / 2, 'S');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(140, 148, 143);
      doc.text('No sales recorded', rightX + 36, y + 30.5);
      doc.text('in this period.', rightX + 36, y + 34.7);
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
          const a2 = startAng + (s + 1) * stepAng + 0.015;
          const x1 = donutCx + donutR * Math.cos(a1);
          const y1 = donutCy + donutR * Math.sin(a1);
          const x2 = donutCx + donutR * Math.cos(a2);
          const y2 = donutCy + donutR * Math.sin(a2);
          doc.triangle(donutCx, donutCy, x1, y1, x2, y2, 'F');
        }
        startAng = endAng;
      }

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

      let legY = y + 15.2;
      const legX = rightX + 35.5;
      for (const item of top5) {
        const [cr, cg, cb] = hexToRgb(item.color);
        doc.setFillColor(cr, cg, cb);
        doc.circle(legX + 1.2, legY - 1, 1.3, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.1);
        doc.setTextColor(32, 37, 34);
        doc.text(truncateToFit(item.name, 14), legX + 4, legY);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(104, 113, 108);
        doc.text(`${Math.round(item.sharePct)}%`, rightX + rightChartW - 3.5, legY, {
          align: 'right',
        });

        doc.setFontSize(6.3);
        doc.setTextColor(135, 143, 138);
        doc.text(formatPhpPdf(item.revenue, currencyCode), legX + 4, legY + 3);

        legY += 7.9;
      }
    }

    y += chartH + 4.8;

    // =========================================================================
    // 4. INVENTORY HEALTH & PAYMENT BREAKDOWN ROW
    // =========================================================================
    const midH = 35;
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
    doc.text('Inventory Health', margin + 4.5, y + 6.3);

    const totalInv = Math.max(1, data.totalProductsCount);
    const healthBars: { label: string; count: number; color: [number, number, number] }[] = [
      { label: 'In Stock', count: data.inStockCount, color: [0, 166, 82] },
      { label: 'Low Stock', count: data.lowStockCount, color: [229, 160, 32] },
      { label: 'Out of Stock', count: data.outOfStockCount, color: [217, 72, 65] },
    ];

    let hBarY = y + 12;
    healthBars.forEach((hb) => {
      const pct = data.totalProductsCount > 0 ? Math.round((hb.count / totalInv) * 100) : 0;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(85, 92, 88);
      doc.text(hb.label, margin + 4.5, hBarY);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(32, 37, 34);
      doc.text(`${hb.count} (${pct}%)`, margin + invW - 4.5, hBarY, { align: 'right' });

      const trackX = margin + 26.5;
      const trackW = invW - 45.5;
      doc.setFillColor(241, 243, 241);
      doc.roundedRect(trackX, hBarY - 2.5, trackW, 2.7, 1.35, 1.35, 'F');
      if (pct > 0) {
        doc.setFillColor(...hb.color);
        doc.roundedRect(trackX, hBarY - 2.5, Math.max(2.7, (pct / 100) * trackW), 2.7, 1.35, 1.35, 'F');
      }
      hBarY += 6.1;
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(120, 128, 123);
    const valNote =
      data.productsWithCostCount > 0
        ? `Retail: ${formatPhpCompactPdf(data.inventoryValuation, currencyCode)}  •  Cost basis: ${formatPhpCompactPdf(data.inventoryCostValue, currencyCode)}`
        : `Retail value: ${formatPhpCompactPdf(data.inventoryValuation, currencyCode)} (${data.totalProductsCount} items)`;
    doc.text(truncateToFit(valNote, 48), margin + 4.5, y + midH - 3.3);

    // --- Right: Payment Methods ---
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(225, 230, 226);
    doc.roundedRect(payX, y, payW, midH, 3.5, 3.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(32, 37, 34);
    doc.text('Payment Breakdown', payX + 4.5, y + 6.3);

    let pRowY = y + 12.6;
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

      pRowY += 6.7;
    });

    y += midH + 4.8;

    // =========================================================================
    // 5. SALES GOALS & CUSTOMER LOANS SNAPSHOT ROW
    // =========================================================================
    const snapH = 34;
    ensureSpace(snapH + 4);

    // --- Left: Sales Goals ---
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(225, 230, 226);
    doc.roundedRect(margin, y, invW, snapH, 3.5, 3.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(32, 37, 34);
    doc.text('Sales Goals', margin + 4.5, y + 6.3);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(120, 128, 123);
    doc.text('Current PHT', margin + invW - 4.5, y + 6.3, { align: 'right' });

    const goalRows = [
      {
        label: 'Daily Goal',
        actual: data.goalsSummary.dailyActual,
        target: data.goalsSummary.dailyTarget,
      },
      {
        label: 'Monthly Goal',
        actual: data.goalsSummary.monthlyActual,
        target: data.goalsSummary.monthlyTarget,
      },
    ];

    let gY = y + 12.2;
    goalRows.forEach((gr) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(75, 84, 79);
      doc.text(gr.label, margin + 4.5, gY);

      if (gr.target && gr.target > 0) {
        const pct = Math.min(100, Math.round((gr.actual / gr.target) * 100));
        const pctText = `${Math.round((gr.actual / gr.target) * 100)}%`;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.9);
        doc.setTextColor(gr.actual >= gr.target ? 47 : 104, gr.actual >= gr.target ? 125 : 113, gr.actual >= gr.target ? 50 : 108);
        doc.text(
          `${formatPhpCompactPdf(gr.actual, currencyCode)} / ${formatPhpCompactPdf(gr.target, currencyCode)} (${pctText})`,
          margin + invW - 4.5,
          gY,
          { align: 'right' }
        );

        const barW = invW - 9;
        doc.setFillColor(241, 243, 241);
        doc.roundedRect(margin + 4.5, gY + 1.8, barW, 2.5, 1.25, 1.25, 'F');
        if (pct > 0) {
          doc.setFillColor(0, 166, 82);
          doc.roundedRect(margin + 4.5, gY + 1.8, Math.max(2.5, (pct / 100) * barW), 2.5, 1.25, 1.25, 'F');
        }
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.9);
        doc.setTextColor(135, 143, 138);
        doc.text('No target set', margin + invW - 4.5, gY, { align: 'right' });

        const barW = invW - 9;
        doc.setFillColor(241, 243, 241);
        doc.roundedRect(margin + 4.5, gY + 1.8, barW, 2.5, 1.25, 1.25, 'F');
      }
      gY += 8.6;
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(120, 128, 123);
    const milestoneText =
      data.goalsSummary.customTotal > 0
        ? `Milestones: ${data.goalsSummary.customCompleted} of ${data.goalsSummary.customTotal} completed`
        : 'No custom milestones added yet';
    doc.text(milestoneText, margin + 4.5, y + snapH - 3.3);

    // --- Right: Customer Loans ---
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(225, 230, 226);
    doc.roundedRect(payX, y, payW, snapH, 3.5, 3.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(32, 37, 34);
    doc.text('Customer Loans', payX + 4.5, y + 6.3);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(120, 128, 123);
    doc.text('All Time', payX + payW - 4.5, y + 6.3, { align: 'right' });

    const loanRows: { label: string; value: string; tone?: 'amber' | 'green' }[] = [
      {
        label: 'Unpaid Balance',
        value: formatPhpPdf(data.loansSummary.totalUnpaid, currencyCode),
        tone: data.loansSummary.totalUnpaid > 0 ? 'amber' : undefined,
      },
      {
        label: 'Total Collected',
        value: formatPhpPdf(data.loansSummary.totalCollected, currencyCode),
        tone: data.loansSummary.totalCollected > 0 ? 'green' : undefined,
      },
      {
        label: 'Active Borrowers',
        value:
          data.loansSummary.unpaidCount > 0
            ? `${data.loansSummary.unpaidBorrowerCount} (${data.loansSummary.unpaidCount} unpaid)`
            : 'None',
      },
    ];

    let lRowY = y + 13;
    loanRows.forEach((lr) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(85, 92, 88);
      doc.text(lr.label, payX + 4.5, lRowY);

      doc.setFont('helvetica', 'bold');
      if (lr.tone === 'amber') {
        doc.setTextColor(194, 120, 12);
      } else if (lr.tone === 'green') {
        doc.setTextColor(0, 166, 82);
      } else {
        doc.setTextColor(32, 37, 34);
      }
      doc.text(truncateToFit(lr.value, 22), payX + payW - 4.5, lRowY, { align: 'right' });
      lRowY += 6.7;
    });

    y += snapH + 5.8;

    // =========================================================================
    // 6. TOP SELLING PRODUCTS TABLE
    // =========================================================================
    ensureSpace(22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(32, 37, 34);
    doc.text('Top Selling Products', margin, y);
    y += 3;

    const drawProductsTableHeader = () => {
      doc.setFillColor(242, 245, 243);
      doc.roundedRect(margin, y, contentW, 7, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(85, 92, 88);
      doc.text('#', margin + 3, y + 4.7);
      doc.text('PRODUCT NAME', margin + 10, y + 4.7);
      doc.text('CATEGORY', margin + 69, y + 4.7);
      doc.text('QTY', margin + 106, y + 4.7, { align: 'right' });
      doc.text('REVENUE', margin + 134, y + 4.7, { align: 'right' });
      doc.text('EST. PROFIT', margin + 163, y + 4.7, { align: 'right' });
      doc.text('SHARE', margin + contentW - 3, y + 4.7, { align: 'right' });
      y += 8.2;
    };

    drawProductsTableHeader();

    const topTableRows = data.rankedProducts.slice(0, 12);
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
        doc.setFontSize(7.8);
        doc.setTextColor(104, 113, 108);
        doc.text(String(idx + 1), margin + 3, y + 3.5);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(32, 37, 34);
        doc.text(truncateToFit(prod.name, 29), margin + 10, y + 3.5);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(104, 113, 108);
        doc.text(truncateToFit(prod.category || 'General', 16), margin + 69, y + 3.5);

        doc.setTextColor(32, 37, 34);
        doc.text(String(prod.quantity), margin + 106, y + 3.5, { align: 'right' });

        doc.setFont('helvetica', 'bold');
        doc.text(formatPhpPdf(prod.revenue, currencyCode), margin + 134, y + 3.5, { align: 'right' });

        if (prod.hasTrackedProfit) {
          doc.setFont('helvetica', 'normal');
          if (prod.profit < 0) {
            doc.setTextColor(217, 72, 65);
          } else {
            doc.setTextColor(0, 166, 82);
          }
          doc.text(formatPhpPdf(prod.profit, currencyCode), margin + 163, y + 3.5, {
            align: 'right',
          });
        } else {
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(150, 158, 153);
          doc.text('—', margin + 163, y + 3.5, { align: 'right' });
        }

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(104, 113, 108);
        doc.text(`${prod.sharePct.toFixed(0)}%`, margin + contentW - 3, y + 3.5, {
          align: 'right',
        });

        y += 6.5;
      });
    }

    y += 5;

    // =========================================================================
    // 7. EXPENSES BREAKDOWN TABLE
    // =========================================================================
    ensureSpace(22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(32, 37, 34);
    doc.text(`Expenses Breakdown (${data.filteredExpenses.length})`, margin, y);
    y += 3;

    const drawExpensesTableHeader = () => {
      doc.setFillColor(242, 245, 243);
      doc.roundedRect(margin, y, contentW, 7, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(85, 92, 88);
      doc.text('DATE', margin + 3, y + 4.7);
      doc.text('EXPENSE DESCRIPTION', margin + 34, y + 4.7);
      doc.text('AMOUNT', margin + contentW - 3, y + 4.7, { align: 'right' });
      y += 8.2;
    };

    drawExpensesTableHeader();

    const expenseRows = data.filteredExpenses.slice(0, 50);
    if (expenseRows.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.3);
      doc.setTextColor(130, 138, 133);
      doc.text('No expenses recorded in this period.', margin + 3, y + 4.8);
      y += 10;
    } else {
      expenseRows.forEach((exp, idx) => {
        ensureSpace(7, drawExpensesTableHeader);
        if (idx % 2 === 1) {
          doc.setFillColor(250, 251, 250);
          doc.rect(margin, y - 1, contentW, 6.5, 'F');
        }
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(104, 113, 108);
        doc.text(truncateToFit(formatDateShortPHT(exp.createdAt), 16), margin + 3, y + 3.5);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(32, 37, 34);
        doc.text(truncateToFit(exp.label, 64), margin + 34, y + 3.5);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(32, 37, 34);
        doc.text(formatPhpPdf(exp.amount, currencyCode), margin + contentW - 3, y + 3.5, {
          align: 'right',
        });

        y += 6.5;
      });

      // Total expenses row
      ensureSpace(8);
      doc.setDrawColor(218, 224, 220);
      doc.setLineWidth(0.3);
      doc.line(margin, y - 0.5, margin + contentW, y - 0.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(32, 37, 34);
      doc.text('Total Expenses', margin + 34, y + 4);
      doc.text(formatPhpPdf(data.totalExpenses, currencyCode), margin + contentW - 3, y + 4, {
        align: 'right',
      });
      y += 7;

      if (data.filteredExpenses.length > expenseRows.length) {
        ensureSpace(6);
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7.3);
        doc.setTextColor(120, 128, 123);
        doc.text(
          `Showing most recent ${expenseRows.length} of ${data.filteredExpenses.length} expenses in period.`,
          margin + 3,
          y + 3
        );
        y += 6;
      }
    }

    y += 4;

    // =========================================================================
    // 8. ITEMS TO RESTOCK TABLE (ONLY WHEN LOW/OUT ITEMS EXIST)
    // =========================================================================
    if (data.lowOrOutProducts.length > 0) {
      ensureSpace(22);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(32, 37, 34);
      doc.text(`Items to Restock (${data.lowOrOutProducts.length})`, margin, y);
      y += 3;

      const drawRestockHeader = () => {
        doc.setFillColor(242, 245, 243);
        doc.roundedRect(margin, y, contentW, 7, 1.5, 1.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(85, 92, 88);
        doc.text('PRODUCT NAME', margin + 3, y + 4.7);
        doc.text('BOX / CATEGORY', margin + 78, y + 4.7);
        doc.text('STOCK', margin + 132, y + 4.7, { align: 'right' });
        doc.text('MIN', margin + 150, y + 4.7, { align: 'right' });
        doc.text('STATUS', margin + contentW - 3, y + 4.7, { align: 'right' });
        y += 8.2;
      };

      drawRestockHeader();

      const restockRows = data.lowOrOutProducts.slice(0, 35);
      restockRows.forEach((prod, idx) => {
        ensureSpace(7, drawRestockHeader);
        if (idx % 2 === 1) {
          doc.setFillColor(250, 251, 250);
          doc.rect(margin, y - 1, contentW, 6.5, 'F');
        }
        const isOut = prod.stock === 0;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(32, 37, 34);
        doc.text(truncateToFit(prod.name, 34), margin + 3, y + 3.5);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(104, 113, 108);
        doc.text(truncateToFit(prod.category || 'General', 22), margin + 78, y + 3.5);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(isOut ? 217 : 194, isOut ? 72 : 120, isOut ? 65 : 12);
        doc.text(String(prod.stock), margin + 132, y + 3.5, { align: 'right' });

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(104, 113, 108);
        doc.text(String(prod.lowStockThreshold), margin + 150, y + 3.5, { align: 'right' });

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(isOut ? 217 : 194, isOut ? 72 : 120, isOut ? 65 : 12);
        doc.text(isOut ? 'Out of stock' : 'Low stock', margin + contentW - 3, y + 3.5, {
          align: 'right',
        });

        y += 6.5;
      });

      if (data.lowOrOutProducts.length > restockRows.length) {
        ensureSpace(6);
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7.3);
        doc.setTextColor(120, 128, 123);
        doc.text(
          `Showing ${restockRows.length} of ${data.lowOrOutProducts.length} products needing restock.`,
          margin + 3,
          y + 3.5
        );
        y += 6;
      }

      y += 4;
    }

    // =========================================================================
    // 9. ACTIVE UNPAID LOANS TABLE (ONLY WHEN UNPAID LOANS EXIST)
    // =========================================================================
    if (data.loansSummary.unpaidLoans.length > 0) {
      ensureSpace(22);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(32, 37, 34);
      doc.text(`Active Unpaid Loans (${data.loansSummary.unpaidLoans.length})`, margin, y);
      y += 3;

      const drawLoansHeader = () => {
        doc.setFillColor(242, 245, 243);
        doc.roundedRect(margin, y, contentW, 7, 1.5, 1.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(85, 92, 88);
        doc.text('CUSTOMER', margin + 3, y + 4.7);
        doc.text('NOTE', margin + 56, y + 4.7);
        doc.text('PAID', margin + 144, y + 4.7, { align: 'right' });
        doc.text('REMAINING', margin + contentW - 3, y + 4.7, { align: 'right' });
        y += 8.2;
      };

      drawLoansHeader();

      const unpaidRows = data.loansSummary.unpaidLoans.slice(0, 35);
      unpaidRows.forEach((loan, idx) => {
        ensureSpace(7, drawLoansHeader);
        if (idx % 2 === 1) {
          doc.setFillColor(250, 251, 250);
          doc.rect(margin, y - 1, contentW, 6.5, 'F');
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(32, 37, 34);
        doc.text(truncateToFit(loan.customerName, 24), margin + 3, y + 3.5);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(104, 113, 108);
        doc.text(truncateToFit(loan.note || '—', 38), margin + 56, y + 3.5);

        doc.setTextColor(104, 113, 108);
        doc.text(formatPhpPdf(loan.paidAmount, currencyCode), margin + 144, y + 3.5, {
          align: 'right',
        });

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(194, 120, 12);
        doc.text(formatPhpPdf(loan.remainingAmount, currencyCode), margin + contentW - 3, y + 3.5, {
          align: 'right',
        });

        y += 6.5;
      });

      if (data.loansSummary.unpaidLoans.length > unpaidRows.length) {
        ensureSpace(6);
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7.3);
        doc.setTextColor(120, 128, 123);
        doc.text(
          `Showing top ${unpaidRows.length} of ${data.loansSummary.unpaidLoans.length} unpaid loans.`,
          margin + 3,
          y + 3.5
        );
        y += 6;
      }

      y += 4;
    }

    // =========================================================================
    // 10. TRANSACTIONS LEDGER TABLE
    // =========================================================================
    ensureSpace(22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(32, 37, 34);
    doc.text(`Sales Transactions (${data.filteredSales.length})`, margin, y);
    y += 3;

    const drawTxTableHeader = () => {
      doc.setFillColor(242, 245, 243);
      doc.roundedRect(margin, y, contentW, 7, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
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
        y += 7;
      }
    }

    // =========================================================================
    // 11. VOIDED SALES TABLE (ONLY WHEN VOIDED SALES EXIST IN PERIOD)
    // =========================================================================
    if (data.voidedSales.length > 0) {
      y += 4;
      ensureSpace(22);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(217, 72, 65);
      doc.text(
        `Voided Sales (${data.voidedSales.length} • ${formatPhpPdf(data.voidedTotal, currencyCode)})`,
        margin,
        y
      );
      y += 3;

      const drawVoidedHeader = () => {
        doc.setFillColor(253, 238, 236);
        doc.roundedRect(margin, y, contentW, 7, 1.5, 1.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(168, 56, 51);
        doc.text('RECEIPT #', margin + 3, y + 4.7);
        doc.text('DATE & TIME (PHT)', margin + 30, y + 4.7);
        doc.text('REASON', margin + 78, y + 4.7);
        doc.text('AMOUNT', margin + contentW - 3, y + 4.7, { align: 'right' });
        y += 8.2;
      };

      drawVoidedHeader();

      const voidRows = data.voidedSales.slice(0, 25);
      voidRows.forEach((tx, idx) => {
        ensureSpace(7, drawVoidedHeader);
        if (idx % 2 === 1) {
          doc.setFillColor(254, 248, 247);
          doc.rect(margin, y - 1, contentW, 6.5, 'F');
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(32, 37, 34);
        doc.text(truncateToFit(tx.transactionNumber || '-', 14), margin + 3, y + 3.5);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(104, 113, 108);
        doc.text(
          truncateToFit(formatDateTimePHT(tx.voidedAt || getTransactionTimestamp(tx)), 25),
          margin + 30,
          y + 3.5
        );

        doc.setTextColor(104, 113, 108);
        doc.text(truncateToFit(tx.voidReason || 'Voided', 40), margin + 78, y + 3.5);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(217, 72, 65);
        doc.text(formatPhpPdf(tx.total, currencyCode), margin + contentW - 3, y + 3.5, {
          align: 'right',
        });

        y += 6.5;
      });
    }

    // =========================================================================
    // 12. FOOTER ON ALL PAGES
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
        `${truncateToFit(data.storeName, 30)}  •  Sales & Financial Report  •  Offline Export`,
        margin,
        pageH - 8.5
      );
      doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 8.5, {
        align: 'right',
      });
    }

    // =========================================================================
    // 13. SAVE / DOWNLOAD PDF (CAPACITOR NATIVE + WEB BROWSER)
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
