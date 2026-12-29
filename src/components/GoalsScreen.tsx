import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { CustomGoal, SaleTransaction, StoreGoals } from '../types';
import { isCompletedSale, isTransactionInPHTPeriod } from '../utils/philippineDate';
import { GOALS_STORAGE_KEY, CUSTOM_GOALS_STORAGE_KEY } from '../utils/storageKeys';
import { parseStrictCashAmount } from '../utils/currency';

function loadGoals(): StoreGoals {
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

function loadCustomGoals(): CustomGoal[] {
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

interface GoalsScreenProps {
  sales: SaleTransaction[];
  currencySymbol: string;
}

export const GoalsScreen: React.FC<GoalsScreenProps> = ({
  sales,
  currencySymbol,
}) => {
  const [goals, setGoals] = useState<StoreGoals>(loadGoals);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [dailyInput, setDailyInput] = useState<string>(() =>
    goals.dailyTarget !== null ? String(goals.dailyTarget) : ''
  );
  const [monthlyInput, setMonthlyInput] = useState<string>(() =>
    goals.monthlyTarget !== null ? String(goals.monthlyTarget) : ''
  );
  const [customGoals, setCustomGoals] = useState<CustomGoal[]>(loadCustomGoals);
  const [newGoalTitle, setNewGoalTitle] = useState('');

  useEffect(() => {
    if (!isEditModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsEditModalOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isEditModalOpen]);

  const openEditModal = () => {
    setDailyInput(goals.dailyTarget !== null ? String(goals.dailyTarget) : '');
    setMonthlyInput(goals.monthlyTarget !== null ? String(goals.monthlyTarget) : '');
    setIsEditModalOpen(true);
  };

  const todayTotal = useMemo(
    () =>
      sales
        .filter((s) => isCompletedSale(s) && isTransactionInPHTPeriod(s, 'day'))
        .reduce((sum, s) => sum + (s.total || 0), 0),
    [sales]
  );

  const monthTotal = useMemo(
    () =>
      sales
        .filter((s) => isCompletedSale(s) && isTransactionInPHTPeriod(s, 'month'))
        .reduce((sum, s) => sum + (s.total || 0), 0),
    [sales]
  );

  const dailyPct =
    goals.dailyTarget && goals.dailyTarget > 0
      ? Math.min(100, Math.round((todayTotal / goals.dailyTarget) * 100))
      : 0;
  const monthlyPct =
    goals.monthlyTarget && goals.monthlyTarget > 0
      ? Math.min(100, Math.round((monthTotal / goals.monthlyTarget) * 100))
      : 0;

  const dailyRemaining =
    goals.dailyTarget !== null ? Math.max(0, goals.dailyTarget - todayTotal) : 0;
  const monthlyRemaining =
    goals.monthlyTarget !== null ? Math.max(0, goals.monthlyTarget - monthTotal) : 0;

  const completedMilestonesCount = useMemo(
    () => customGoals.filter((g) => g.completed).length,
    [customGoals]
  );

  const hasAnyTarget = goals.dailyTarget !== null || goals.monthlyTarget !== null;

  const formatMoney = (val: number) =>
    `${currencySymbol}${val.toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const persistGoals = (updated: StoreGoals) => {
    setGoals(updated);
    try {
      localStorage.setItem(GOALS_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore storage errors
    }
  };

  const handleClearTarget = (targetType: 'daily' | 'monthly') => {
    const updated: StoreGoals =
      targetType === 'daily'
        ? { ...goals, dailyTarget: null }
        : { ...goals, monthlyTarget: null };
    persistGoals(updated);
    if (targetType === 'daily') {
      setDailyInput('');
      toast.success('Daily target cleared');
    } else {
      setMonthlyInput('');
      toast.success('Monthly target cleared');
    }
  };

  const handleSaveTargets = (e: React.FormEvent) => {
    e.preventDefault();

    const trimmedDaily = dailyInput.trim();
    const trimmedMonthly = monthlyInput.trim();

    let nextDaily: number | null = null;
    if (trimmedDaily !== '') {
      const parsedDaily = parseStrictCashAmount(trimmedDaily);
      if (parsedDaily === null || parsedDaily <= 0) {
        toast.error('Enter a valid daily target');
        return;
      }
      nextDaily = parsedDaily;
    }

    let nextMonthly: number | null = null;
    if (trimmedMonthly !== '') {
      const parsedMonthly = parseStrictCashAmount(trimmedMonthly);
      if (parsedMonthly === null || parsedMonthly <= 0) {
        toast.error('Enter a valid monthly target');
        return;
      }
      nextMonthly = parsedMonthly;
    }

    const updated: StoreGoals = { dailyTarget: nextDaily, monthlyTarget: nextMonthly };
    persistGoals(updated);
    setDailyInput(nextDaily !== null ? String(nextDaily) : '');
    setMonthlyInput(nextMonthly !== null ? String(nextMonthly) : '');
    setIsEditModalOpen(false);
    toast.success('Sales targets updated');
  };

  const persistCustomGoals = (next: CustomGoal[]) => {
    setCustomGoals(next);
    try {
      localStorage.setItem(CUSTOM_GOALS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const handleAddCustomGoal = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newGoalTitle.trim();
    if (!trimmed) return;
    const item: CustomGoal = {
      id: `goal-${Date.now()}`,
      title: trimmed,
      completed: false,
      createdAt: new Date().toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }),
    };
    persistCustomGoals([item, ...customGoals]);
    setNewGoalTitle('');
  };

  const toggleCustomGoal = (id: string) => {
    persistCustomGoals(
      customGoals.map((g) => (g.id === id ? { ...g, completed: !g.completed } : g))
    );
  };

  const deleteCustomGoal = (id: string) => {
    persistCustomGoals(customGoals.filter((g) => g.id !== id));
    toast.success('Milestone removed');
  };

  const targetRows = [
    goals.dailyTarget !== null
      ? {
          id: 'daily' as const,
          label: 'Today',
          current: todayTotal,
          target: goals.dailyTarget,
          pct: dailyPct,
          remaining: dailyRemaining,
        }
      : null,
    goals.monthlyTarget !== null
      ? {
          id: 'monthly' as const,
          label: 'This month',
          current: monthTotal,
          target: goals.monthlyTarget,
          pct: monthlyPct,
          remaining: monthlyRemaining,
        }
      : null,
  ].filter(Boolean) as Array<{
    id: 'daily' | 'monthly';
    label: string;
    current: number;
    target: number;
    pct: number;
    remaining: number;
  }>;

  return (
    <motion.div
      id="goals-screen-view"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="w-full max-w-[430px] mx-auto px-5 pt-3 flex flex-col gap-6"
      style={{
        paddingBottom: 'calc(7rem + env(safe-area-inset-bottom, 8px))',
      }}
    >
      {/* 1. Single Calm Sales Targets Container */}
      <section
        id="goals-targets-card"
        aria-label="Sales targets"
        className="bg-white border border-[#E1E6E2] rounded-[22px] p-5 shadow-[0_2px_8px_rgba(32,37,34,0.02)]"
      >
        <div className="flex items-center justify-between gap-2 mb-4">
          <h2 className="text-[16px] font-bold text-[#202522]">Sales targets</h2>
          <button
            id="btn-edit-sales-targets"
            type="button"
            onClick={openEditModal}
            className="text-[13px] font-medium text-[#68716C] hover:text-[#202522] transition-colors cursor-pointer whitespace-nowrap min-h-[36px] flex items-center"
          >
            {hasAnyTarget ? 'Edit' : 'Set targets'}
          </button>
        </div>

        {targetRows.length === 0 ? (
          <div className="py-5 text-center">
            <p className="text-[14px] font-medium text-[#202522]">No active sales targets</p>
            <p className="text-[12.5px] text-[#68716C] mt-1">
              Set a daily or monthly target to track your pace.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#EEF2EF]">
            {targetRows.map((row, index) => {
              const reached = row.remaining === 0;
              return (
                <div
                  key={row.id}
                  id={`goal-progress-${row.id}`}
                  className={index === 0 ? (targetRows.length > 1 ? 'pb-5' : '') : 'pt-5'}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-medium text-[#68716C]">
                      {row.label}
                    </span>
                    <span
                      className={`text-[12.5px] font-semibold tabular-nums ${
                        reached ? 'text-[#2F7D32]' : 'text-[#68716C]'
                      }`}
                    >
                      {reached ? 'Goal reached' : `${row.pct}%`}
                    </span>
                  </div>

                  <div className="flex items-baseline gap-1.5 mt-1.5 min-w-0 flex-wrap">
                    <span className="text-[24px] sm:text-[26px] font-bold tracking-[-0.025em] text-[#202522] leading-tight tabular-nums">
                      {formatMoney(row.current)}
                    </span>
                    <span className="text-[13px] font-medium text-[#8E9791] tabular-nums">
                      / {formatMoney(row.target)}
                    </span>
                  </div>

                  <div className="mt-3 h-1.5 w-full rounded-full bg-[#EEF2EF] overflow-hidden">
                    <motion.div
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: Math.max(row.current > 0 ? 0.02 : 0, row.pct / 100) }}
                      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                      className="h-full w-full rounded-full bg-[#2F7D32] origin-left"
                    />
                  </div>

                  <p className="mt-2 text-[12px] text-[#8E9791] tabular-nums">
                    {reached ? `${formatMoney(row.current - row.target)} over target` : `${formatMoney(row.remaining)} left`}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Open Milestones Checklist (single hairline-divided list, no per-item cards) */}
      <section aria-label="Milestones" className="space-y-3">
        <div className="flex items-baseline justify-between gap-2 px-0.5">
          <h2 className="text-[16px] font-bold text-[#202522]">Milestones</h2>
          {customGoals.length > 0 && (
            <span className="text-[12.5px] font-medium text-[#8E9791] tabular-nums">
              {completedMilestonesCount} of {customGoals.length} done
            </span>
          )}
        </div>

        <form onSubmit={handleAddCustomGoal} className="relative flex items-center">
          <input
            id="milestone-title-input"
            type="text"
            placeholder="Add a store milestone..."
            value={newGoalTitle}
            onChange={(e) => setNewGoalTitle(e.target.value)}
            className="w-full h-12 pl-4 pr-12 bg-white border border-[#E1E6E2] rounded-full text-[14px] text-[#202522] placeholder:text-[#8E9791] focus:outline-none focus:border-[#2F7D32] focus:ring-2 focus:ring-inset focus:ring-[#2F7D32]/20 shadow-[0_2px_6px_rgba(32,37,34,0.02)] transition-all"
          />
          <button
            id="btn-add-milestone"
            type="submit"
            disabled={!newGoalTitle.trim()}
            aria-label="Add milestone"
            className="absolute right-1.5 w-9 h-9 rounded-full bg-[#2F7D32] hover:bg-[#256B29] disabled:bg-[#E8ECE9] disabled:text-[#9AA49E] text-white flex items-center justify-center cursor-pointer disabled:cursor-not-allowed active:scale-95 transition-all shrink-0"
          >
            <Plus size={18} strokeWidth={2.4} />
          </button>
        </form>

        {customGoals.length === 0 ? (
          <div className="py-10 px-4 text-center">
            <p className="text-[14px] font-semibold text-[#202522]">No milestones yet</p>
            <p className="text-[12.5px] text-[#68716C] mt-1">
              Keep track of quick store reminders or personal goals above.
            </p>
          </div>
        ) : (
          <div className="bg-white rounded-[22px] border border-[#E1E6E2] divide-y divide-[#EEF2EF] shadow-[0_2px_8px_rgba(32,37,34,0.02)]">
            {customGoals.map((goal) => (
              <div
                key={goal.id}
                className="flex items-center px-4 py-2.5 gap-2"
              >
                <button
                  type="button"
                  onClick={() => toggleCustomGoal(goal.id)}
                  className="flex items-center gap-3 text-left flex-1 min-w-0 min-h-[44px] -ml-1 pl-1 cursor-pointer"
                  aria-label={
                    goal.completed
                      ? `Mark "${goal.title}" as incomplete`
                      : `Mark "${goal.title}" as complete`
                  }
                >
                  <span
                    className={`w-[22px] h-[22px] rounded-full border-[1.5px] flex items-center justify-center shrink-0 transition-colors ${
                      goal.completed
                        ? 'bg-[#2F7D32] border-[#2F7D32] text-white'
                        : 'border-[#C6D0C8] bg-white text-transparent'
                    }`}
                  >
                    <Check size={12.5} strokeWidth={2.75} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-[14px] font-semibold truncate transition-colors ${
                        goal.completed ? 'line-through text-[#8E9791]' : 'text-[#202522]'
                      }`}
                    >
                      {goal.title}
                    </p>
                    <p className="text-[12px] text-[#8E9791] mt-0.5">{goal.createdAt}</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => deleteCustomGoal(goal.id)}
                  className="w-9 h-10 -mr-1.5 rounded-xl hover:bg-red-50 text-[#9AA49E] hover:text-[#D94841] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                  aria-label={`Delete goal ${goal.title}`}
                >
                  <Trash2 size={15.5} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Edit Sales Targets Bottom Sheet */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isEditModalOpen && (
              <div
                id="edit-targets-modal-backdrop"
                className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#252825]/40 backdrop-blur-xs p-0 sm:p-4"
                role="dialog"
                aria-modal="true"
                aria-labelledby="edit-targets-modal-title"
              >
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="absolute inset-0"
                  onClick={() => setIsEditModalOpen(false)}
                  aria-hidden="true"
                />

                <motion.div
                  id="edit-targets-modal-sheet"
                  initial={{ opacity: 0, y: 40 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 40 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className="relative w-full max-w-[430px] bg-white rounded-t-[28px] sm:rounded-[28px] shadow-2xl px-5 pt-3"
                  style={{
                    paddingBottom:
                      'calc(1.5rem + var(--safe-area-bottom, env(safe-area-inset-bottom, 0px)))',
                  }}
                >
                  <div className="w-10 h-1 rounded-full bg-[#DCE2DE] mx-auto mb-3 sm:hidden" />

                  <div className="flex items-center justify-between mb-5">
                    <h2
                      id="edit-targets-modal-title"
                      className="text-[17px] font-bold text-[#202522]"
                    >
                      Sales targets
                    </h2>
                    <button
                      type="button"
                      onClick={() => setIsEditModalOpen(false)}
                      className="w-9 h-9 -mr-1.5 rounded-full hover:bg-[#F1F4F2] text-[#68716C] hover:text-[#202522] flex items-center justify-center cursor-pointer transition-colors"
                      aria-label="Close"
                    >
                      <X size={18} />
                    </button>
                  </div>

                  <form onSubmit={handleSaveTargets} className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="daily-goal-input"
                          className="text-[12.5px] font-medium text-[#68716C]"
                        >
                          Daily target ({currencySymbol})
                        </label>
                        {goals.dailyTarget !== null && (
                          <button
                            id="btn-delete-daily-goal"
                            type="button"
                            onClick={() => handleClearTarget('daily')}
                            className="text-[12px] font-medium text-[#D94841] hover:underline cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      <input
                        id="daily-goal-input"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="Not set"
                        value={dailyInput}
                        onChange={(e) => setDailyInput(e.target.value)}
                        className="w-full h-12 px-4 rounded-xl bg-[#F4F6F5] text-[15px] font-semibold text-[#202522] placeholder:font-normal placeholder:text-[#8E9791] tabular-nums transition-colors focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#2F7D32]/25"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="monthly-goal-input"
                          className="text-[12.5px] font-medium text-[#68716C]"
                        >
                          Monthly target ({currencySymbol})
                        </label>
                        {goals.monthlyTarget !== null && (
                          <button
                            id="btn-delete-monthly-goal"
                            type="button"
                            onClick={() => handleClearTarget('monthly')}
                            className="text-[12px] font-medium text-[#D94841] hover:underline cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      <input
                        id="monthly-goal-input"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="Not set"
                        value={monthlyInput}
                        onChange={(e) => setMonthlyInput(e.target.value)}
                        className="w-full h-12 px-4 rounded-xl bg-[#F4F6F5] text-[15px] font-semibold text-[#202522] placeholder:font-normal placeholder:text-[#8E9791] tabular-nums transition-colors focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#2F7D32]/25"
                      />
                    </div>

                    <button
                      type="submit"
                      className="w-full h-12 mt-2 rounded-2xl bg-[#2F7D32] hover:bg-[#256B29] active:scale-[0.99] text-white text-[14.5px] font-semibold cursor-pointer transition-all"
                    >
                      Save targets
                    </button>
                  </form>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </motion.div>
  );
};
