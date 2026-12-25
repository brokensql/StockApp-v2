import { ExpenseEntry, Product, SaleTransaction } from '../types';
import { getPHTParts } from './philippineDate';

export const EXPENSES_STORAGE_KEY = 'sage_store_expenses_v1';

export type IncomeTimeframe = 'day' | 'week' | 'month' | 'year';

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function loadExpenses(): ExpenseEntry[] {
  try {
    const raw = localStorage.getItem(EXPENSES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is ExpenseEntry =>
        Boolean(entry) &&
        typeof entry.id === 'string' &&
        typeof entry.label === 'string' &&
        typeof entry.amount === 'number' &&
        !isNaN(entry.amount) &&
        entry.amount > 0 &&
        typeof entry.createdAt === 'number'
    );
  } catch {
    return [];
  }
}

export function saveExpenses(expenses: ExpenseEntry[]): void {
  try {
    localStorage.setItem(EXPENSES_STORAGE_KEY, JSON.stringify(expenses));
  } catch {
    // ignore storage quota errors
  }
}

export function clearExpenses(): void {
  try {
    localStorage.removeItem(EXPENSES_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Matches Philippine Time (Asia/Manila) period boundaries identically to isTransactionInPHTPeriod.
 */
export function isEpochInPHTPeriod(
  epoch: number,
  timeframe: IncomeTimeframe,
  referenceDate: Date | number = new Date()
): boolean {
  const refParts = getPHTParts(referenceDate);
  const itemParts = getPHTParts(epoch);

  if (timeframe === 'day') {
    return itemParts.dateKey === refParts.dateKey;
  }

  if (timeframe === 'week') {
    // Last 7 PHT calendar days inclusive of today (matches RevenueStatisticsChart)
    const refDayStart = Date.UTC(refParts.year, refParts.month - 1, refParts.day);
    const itemDayStart = Date.UTC(itemParts.year, itemParts.month - 1, itemParts.day);
    const diffDays = Math.round((refDayStart - itemDayStart) / (24 * 60 * 60 * 1000));
    return diffDays >= 0 && diffDays < 7;
  }

  if (timeframe === 'month') {
    return itemParts.year === refParts.year && itemParts.month === refParts.month;
  }

  return itemParts.year === refParts.year;
}

export interface GrossIncomeSummary {
  grossIncome: number;
  trackedRevenue: number;
  trackedUnits: number;
  totalUnits: number;
  hasTrackedItems: boolean;
  productsMissingCost: number;
}

/**
 * Calculates gross income (sell price - original price) across completed sales.
 * Prefers the snapshotted item.originalPrice saved at checkout time, and falls back
 * to the product's current originalPrice for older sales created before this feature.
 */
export function calculateGrossIncome(
  filteredSales: SaleTransaction[],
  products: Product[]
): GrossIncomeSummary {
  const productCostById = new Map<string, number>();
  let productsMissingCost = 0;

  for (const product of products) {
    if (typeof product.originalPrice === 'number' && !isNaN(product.originalPrice) && product.originalPrice >= 0) {
      productCostById.set(product.id, product.originalPrice);
    } else {
      productsMissingCost += 1;
    }
  }

  let grossIncome = 0;
  let trackedRevenue = 0;
  let trackedUnits = 0;
  let totalUnits = 0;

  for (const sale of filteredSales) {
    if (!sale.items || sale.items.length === 0) continue;
    for (const item of sale.items) {
      const qty = item.quantity || 1;
      totalUnits += qty;

      const snapshotCost =
        typeof item.originalPrice === 'number' && !isNaN(item.originalPrice) && item.originalPrice >= 0
          ? item.originalPrice
          : undefined;
      const effectiveCost = snapshotCost ?? productCostById.get(item.productId);

      if (effectiveCost !== undefined) {
        const sellTotal = item.unitPrice * qty;
        const costTotal = effectiveCost * qty;
        grossIncome += sellTotal - costTotal;
        trackedRevenue += sellTotal;
        trackedUnits += qty;
      }
    }
  }

  return {
    grossIncome: roundMoney(grossIncome),
    trackedRevenue: roundMoney(trackedRevenue),
    trackedUnits,
    totalUnits,
    hasTrackedItems: trackedUnits > 0,
    productsMissingCost,
  };
}
