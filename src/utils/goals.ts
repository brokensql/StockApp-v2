import { CustomGoal, GoalTrackingPeriod, SaleTransaction, StoreGoals } from '../types';
import { CUSTOM_GOALS_STORAGE_KEY, GOALS_STORAGE_KEY } from './storageKeys';
import {
  getTransactionTimestamp,
  isCompletedSale,
  isTransactionInPHTPeriod,
} from './philippineDate';
import {
  PastelCardColor,
  assignNonAdjacentPastelColors,
  getStablePastelColor,
} from '../constants/pastelPalette';
import { AppLanguage, translate } from '../i18n/translations';

export function loadGoals(): StoreGoals {
  try {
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

export function loadCustomGoals(): CustomGoal[] {
  try {
    const raw = localStorage.getItem(CUSTOM_GOALS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

export function formatGoalMoney(val: number, currencySymbol: string): string {
  const abs = Math.abs(val);
  const hasCents = Math.abs(abs - Math.round(abs)) >= 0.005;
  return `${val < 0 ? '-' : ''}${currencySymbol}${abs.toLocaleString('en-PH', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  })}`;
}

export function getDefaultGoalTitle(
  targetAmount: number,
  period: GoalTrackingPeriod,
  currencySymbol: string,
  language: AppLanguage = 'en'
): string {
  const amt = formatGoalMoney(targetAmount, currencySymbol);
  if (period === 'day') return translate(language, 'goals.defaultTitleToday', { amount: amt });
  if (period === 'month') return translate(language, 'goals.defaultTitleMonth', { amount: amt });
  return translate(language, 'goals.defaultTitleOngoing', { amount: amt });
}

export interface UnifiedGoalCard {
  id: string;
  source: 'daily' | 'monthly' | 'custom';
  title: string;
  eyebrow: string;
  current?: number;
  target?: number;
  remaining: number;
  ratio: number;
  pct: number;
  completed: boolean;
  period: GoalTrackingPeriod;
  bannerColor: PastelCardColor;
  customGoal?: CustomGoal;
}

export function calculateSalesForGoalPeriod(
  completedSales: SaleTransaction[],
  period: GoalTrackingPeriod,
  createdTimestamp?: number
): number {
  if (period === 'day') {
    return completedSales
      .filter((s) => isTransactionInPHTPeriod(s, 'day'))
      .reduce((sum, s) => sum + (s.total || 0), 0);
  }
  if (period === 'month') {
    return completedSales
      .filter((s) => isTransactionInPHTPeriod(s, 'month'))
      .reduce((sum, s) => sum + (s.total || 0), 0);
  }
  if (period === 'since_created' && typeof createdTimestamp === 'number') {
    return completedSales
      .filter((s) => getTransactionTimestamp(s) >= createdTimestamp)
      .reduce((sum, s) => sum + (s.total || 0), 0);
  }
  return completedSales.reduce((sum, s) => sum + (s.total || 0), 0);
}

export function buildUnifiedGoalCards(
  sales: SaleTransaction[],
  goals: StoreGoals,
  customGoals: CustomGoal[],
  currencySymbol: string,
  language: AppLanguage = 'en'
): UnifiedGoalCard[] {
  const completedSales = sales.filter((s) => isCompletedSale(s));
  const todayTotal = calculateSalesForGoalPeriod(completedSales, 'day');
  const monthTotal = calculateSalesForGoalPeriod(completedSales, 'month');

  const rawCards: Array<Omit<UnifiedGoalCard, 'bannerColor'>> = [];

  if (goals.dailyTarget !== null && goals.dailyTarget > 0) {
    const remaining = Math.max(0, goals.dailyTarget - todayTotal);
    const ratio = todayTotal / goals.dailyTarget;
    const pct = Math.min(100, Math.round(ratio * 100));
    rawCards.push({
      id: 'target-daily',
      source: 'daily',
      title: getDefaultGoalTitle(goals.dailyTarget, 'day', currencySymbol, language),
      eyebrow:
        remaining === 0
          ? translate(language, 'goals.reachedToday')
          : translate(language, 'goals.leftToGo', {
              amount: formatGoalMoney(remaining, currencySymbol),
            }),
      current: todayTotal,
      target: goals.dailyTarget,
      remaining,
      ratio,
      pct,
      completed: remaining === 0,
      period: 'day',
    });
  }

  if (goals.monthlyTarget !== null && goals.monthlyTarget > 0) {
    const remaining = Math.max(0, goals.monthlyTarget - monthTotal);
    const ratio = monthTotal / goals.monthlyTarget;
    const pct = Math.min(100, Math.round(ratio * 100));
    rawCards.push({
      id: 'target-monthly',
      source: 'monthly',
      title: getDefaultGoalTitle(goals.monthlyTarget, 'month', currencySymbol, language),
      eyebrow:
        remaining === 0
          ? translate(language, 'goals.reachedMonth')
          : translate(language, 'goals.leftToGo', {
              amount: formatGoalMoney(remaining, currencySymbol),
            }),
      current: monthTotal,
      target: goals.monthlyTarget,
      remaining,
      ratio,
      pct,
      completed: remaining === 0,
      period: 'month',
    });
  }

  for (const goal of customGoals) {
    const period: GoalTrackingPeriod = goal.period ?? 'month';
    if (typeof goal.targetAmount === 'number' && goal.targetAmount > 0) {
      const current = calculateSalesForGoalPeriod(
        completedSales,
        period,
        goal.createdTimestamp
      );
      const remaining = Math.max(0, goal.targetAmount - current);
      const ratio = current / goal.targetAmount;
      const pct = Math.min(100, Math.round(ratio * 100));
      rawCards.push({
        id: goal.id,
        source: 'custom',
        title: goal.title,
        eyebrow:
          remaining === 0
            ? translate(language, 'goals.reached')
            : translate(language, 'goals.leftToGo', {
                amount: formatGoalMoney(remaining, currencySymbol),
              }),
        current,
        target: goal.targetAmount,
        remaining,
        ratio,
        pct,
        completed: remaining === 0,
        period,
        customGoal: goal,
      });
    } else {
      // Backward compatibility for any legacy checklist goals without targetAmount
      const pct = goal.completed ? 100 : 0;
      rawCards.push({
        id: goal.id,
        source: 'custom',
        title: goal.title,
        eyebrow: goal.completed
          ? translate(language, 'goals.reachedWithDate', { date: goal.createdAt })
          : translate(language, 'goals.goalWithDate', { date: goal.createdAt }),
        remaining: goal.completed ? 0 : Number.POSITIVE_INFINITY,
        ratio: goal.completed ? 1 : 0,
        pct,
        completed: goal.completed,
        period,
        customGoal: goal,
      });
    }
  }

  const orderedIds = rawCards.map((c) => c.id);
  const preferred: Record<string, string | undefined> = {};
  for (const goal of customGoals) {
    preferred[goal.id] = goal.bannerColor;
  }
  const colorMap = assignNonAdjacentPastelColors(orderedIds, preferred);

  return rawCards.map((card) => ({
    ...card,
    bannerColor: colorMap[card.id] ?? getStablePastelColor(card.id),
  }));
}

export function pickClosestGoal(allCards: UnifiedGoalCard[]): UnifiedGoalCard | null {
  if (allCards.length === 0) return null;

  const unfinishedNumeric = allCards.filter(
    (c) => typeof c.target === 'number' && !c.completed
  );
  if (unfinishedNumeric.length > 0) {
    unfinishedNumeric.sort((a, b) => {
      if (Math.abs(b.ratio - a.ratio) > 0.0001) return b.ratio - a.ratio;
      return a.remaining - b.remaining;
    });
    return unfinishedNumeric[0];
  }

  const firstUnfinished = allCards.find((c) => !c.completed);
  if (firstUnfinished) return firstUnfinished;

  return allCards[0];
}

export function getClosestGoalToFinish(
  sales: SaleTransaction[],
  goals: StoreGoals,
  customGoals: CustomGoal[],
  currencySymbol: string,
  language: AppLanguage = 'en'
): UnifiedGoalCard | null {
  return pickClosestGoal(
    buildUnifiedGoalCards(sales, goals, customGoals, currencySymbol, language)
  );
}
