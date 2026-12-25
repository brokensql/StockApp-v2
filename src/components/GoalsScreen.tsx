import React, { useState, useMemo } from 'react';
import { motion } from 'motion/react';
import { Target, Check, Plus, Trash2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { CustomGoal, SaleTransaction, StoreGoals } from '../types';
import { isCompletedSale, isTransactionInPHTPeriod } from '../utils/philippineDate';
import { GOALS_STORAGE_KEY, CUSTOM_GOALS_STORAGE_KEY } from '../utils/storageKeys';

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
  const [dailyInput, setDailyInput] = useState<string>(() =>
    goals.dailyTarget !== null ? String(goals.dailyTarget) : ''
  );
  const [monthlyInput, setMonthlyInput] = useState<string>(() =>
    goals.monthlyTarget !== null ? String(goals.monthlyTarget) : ''
  );
  const [customGoals, setCustomGoals] = useState<CustomGoal[]>(loadCustomGoals);
  const [newGoalTitle, setNewGoalTitle] = useState('');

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

  const handleDeleteTarget = (targetType: 'daily' | 'monthly') => {
    const updated: StoreGoals =
      targetType === 'daily'
        ? { ...goals, dailyTarget: null }
        : { ...goals, monthlyTarget: null };
    persistGoals(updated);
    if (targetType === 'daily') {
      setDailyInput('');
      toast.success('Daily sales goal deleted');
    } else {
      setMonthlyInput('');
      toast.success('Monthly sales goal deleted');
    }
  };

  const handleSaveTargets = (e: React.FormEvent) => {
    e.preventDefault();

    const trimmedDaily = dailyInput.trim();
    const trimmedMonthly = monthlyInput.trim();

    let nextDaily: number | null = null;
    if (trimmedDaily !== '') {
      const parsedDaily = Number(trimmedDaily);
      if (!Number.isFinite(parsedDaily) || parsedDaily <= 0) {
        toast.error('Enter a valid daily target');
        return;
      }
      nextDaily = parsedDaily;
    }

    let nextMonthly: number | null = null;
    if (trimmedMonthly !== '') {
      const parsedMonthly = Number(trimmedMonthly);
      if (!Number.isFinite(parsedMonthly) || parsedMonthly <= 0) {
        toast.error('Enter a valid monthly target');
        return;
      }
      nextMonthly = parsedMonthly;
    }

    if (
      nextDaily === null &&
      nextMonthly === null &&
      goals.dailyTarget === null &&
      goals.monthlyTarget === null
    ) {
      toast.error('Enter at least one sales target');
      return;
    }

    const updated: StoreGoals = { dailyTarget: nextDaily, monthlyTarget: nextMonthly };
    persistGoals(updated);
    setDailyInput(nextDaily !== null ? String(nextDaily) : '');
    setMonthlyInput(nextMonthly !== null ? String(nextMonthly) : '');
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
    toast.success('Goal deleted');
  };

  return (
    <motion.div
      id="goals-screen-view"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="w-full px-5 pt-2 flex flex-col gap-4"
      style={{
        paddingBottom: 'calc(6rem + env(safe-area-inset-bottom, 8px))',
      }}
    >
      {/* Revenue Progress Cards */}
      <div className="space-y-3">
        {goals.dailyTarget === null && goals.monthlyTarget === null ? (
          <div className="bg-white rounded-[18px] border border-[#E5E8E5] py-6 px-4 text-center shadow-[0_1px_2px_rgba(32,37,34,0.03)]">
            <p className="text-[13.5px] font-medium text-[#202522]">No active sales targets</p>
            <p className="text-[12px] text-[#68716C] mt-0.5">
              Set a daily or monthly target below to track your progress.
            </p>
          </div>
        ) : (
          <>
            {goals.dailyTarget !== null && (
              <div className="bg-white rounded-[18px] border border-[#E5E8E5] p-4 shadow-[0_1px_2px_rgba(32,37,34,0.03)]">
                <div className="flex items-center justify-between mb-2 gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-[#E8F3E8] text-[#2F7D32] flex items-center justify-center shrink-0">
                      <Target size={16} strokeWidth={2.2} />
                    </div>
                    <span className="text-[14px] font-semibold text-[#202522] truncate">
                      Daily sales goal
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[14px] font-bold text-[#2F7D32] tabular-nums">
                      {dailyPct}%
                    </span>
                    <button
                      type="button"
                      id="btn-delete-daily-goal"
                      onClick={() => handleDeleteTarget('daily')}
                      className="w-8 h-8 rounded-lg hover:bg-red-50 text-[#68716C] hover:text-[#D94841] flex items-center justify-center transition-colors cursor-pointer"
                      aria-label="Delete daily sales goal"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="h-2.5 w-full rounded-full bg-[#ECEEEF] overflow-hidden mb-2.5">
                  <div
                    className="h-full rounded-full bg-[#2F7D32] transition-all duration-300"
                    style={{ width: `${dailyPct}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[12.5px]">
                  <span className="text-[#202522] font-semibold tabular-nums">
                    {formatMoney(todayTotal)}{' '}
                    <span className="font-normal text-[#68716C]">
                      / {formatMoney(goals.dailyTarget)}
                    </span>
                  </span>
                  <span className="text-[#68716C] tabular-nums">
                    {dailyRemaining === 0 ? 'Goal reached' : `${formatMoney(dailyRemaining)} to go`}
                  </span>
                </div>
              </div>
            )}

            {goals.monthlyTarget !== null && (
              <div className="bg-white rounded-[18px] border border-[#E5E8E5] p-4 shadow-[0_1px_2px_rgba(32,37,34,0.03)]">
                <div className="flex items-center justify-between mb-2 gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-[#E8F3E8] text-[#2F7D32] flex items-center justify-center shrink-0">
                      <Sparkles size={16} strokeWidth={2.2} />
                    </div>
                    <span className="text-[14px] font-semibold text-[#202522] truncate">
                      Monthly sales goal
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[14px] font-bold text-[#2F7D32] tabular-nums">
                      {monthlyPct}%
                    </span>
                    <button
                      type="button"
                      id="btn-delete-monthly-goal"
                      onClick={() => handleDeleteTarget('monthly')}
                      className="w-8 h-8 rounded-lg hover:bg-red-50 text-[#68716C] hover:text-[#D94841] flex items-center justify-center transition-colors cursor-pointer"
                      aria-label="Delete monthly sales goal"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="h-2.5 w-full rounded-full bg-[#ECEEEF] overflow-hidden mb-2.5">
                  <div
                    className="h-full rounded-full bg-[#2F7D32] transition-all duration-300"
                    style={{ width: `${monthlyPct}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[12.5px]">
                  <span className="text-[#202522] font-semibold tabular-nums">
                    {formatMoney(monthTotal)}{' '}
                    <span className="font-normal text-[#68716C]">
                      / {formatMoney(goals.monthlyTarget)}
                    </span>
                  </span>
                  <span className="text-[#68716C] tabular-nums">
                    {monthlyRemaining === 0
                      ? 'Goal reached'
                      : `${formatMoney(monthlyRemaining)} to go`}
                  </span>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Edit Targets Form */}
      <form
        onSubmit={handleSaveTargets}
        className="bg-white rounded-[18px] border border-[#E5E8E5] p-4 shadow-[0_1px_2px_rgba(32,37,34,0.03)] space-y-3"
      >
        <h2 className="text-[15px] font-bold text-[#202522]">Adjust sales targets</h2>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="daily-goal-input"
              className="block text-[12px] font-medium text-[#68716C] mb-1"
            >
              Daily target ({currencySymbol})
            </label>
            <input
              id="daily-goal-input"
              type="number"
              min="1"
              step="any"
              placeholder="Not set"
              value={dailyInput}
              onChange={(e) => setDailyInput(e.target.value)}
              onWheel={(e) => e.currentTarget.blur()}
              className="w-full h-11 px-3 rounded-xl bg-[#F7F9FB] border border-[#DCE2DE] text-[14px] font-semibold text-[#202522] placeholder:font-normal placeholder:text-[#929A95] focus:outline-none focus:border-[#2F7D32]"
            />
          </div>
          <div>
            <label
              htmlFor="monthly-goal-input"
              className="block text-[12px] font-medium text-[#68716C] mb-1"
            >
              Monthly target ({currencySymbol})
            </label>
            <input
              id="monthly-goal-input"
              type="number"
              min="1"
              step="any"
              placeholder="Not set"
              value={monthlyInput}
              onChange={(e) => setMonthlyInput(e.target.value)}
              onWheel={(e) => e.currentTarget.blur()}
              className="w-full h-11 px-3 rounded-xl bg-[#F7F9FB] border border-[#DCE2DE] text-[14px] font-semibold text-[#202522] placeholder:font-normal placeholder:text-[#929A95] focus:outline-none focus:border-[#2F7D32]"
            />
          </div>
        </div>
        <button
          type="submit"
          className="w-full h-11 rounded-xl bg-[#2F7D32] hover:bg-[#256B29] active:scale-[0.99] text-white text-[14px] font-semibold transition-all cursor-pointer"
        >
          Save targets
        </button>
      </form>

      {/* Store Milestone Checklist */}
      <section className="space-y-2.5">
        <h2 className="text-[15px] font-bold text-[#202522] px-0.5">Store milestones</h2>

        <form onSubmit={handleAddCustomGoal} className="flex gap-2">
          <input
            type="text"
            placeholder="Add a store goal (e.g., Restock beverages)"
            value={newGoalTitle}
            onChange={(e) => setNewGoalTitle(e.target.value)}
            className="flex-1 h-11 px-3.5 rounded-xl bg-white border border-[#E5E8E5] text-[13.5px] text-[#202522] focus:outline-none focus:border-[#2F7D32]"
          />
          <button
            type="submit"
            className="h-11 px-4 rounded-xl bg-[#2F7D32] hover:bg-[#256B29] active:scale-95 text-white text-[13.5px] font-semibold flex items-center gap-1 cursor-pointer shrink-0 transition-all"
          >
            <Plus size={16} />
            <span>Add</span>
          </button>
        </form>

        {customGoals.length === 0 ? (
          <div className="bg-white rounded-[18px] border border-[#E5E8E5] py-7 px-4 text-center">
            <p className="text-[13.5px] font-medium text-[#202522]">No custom milestones yet</p>
            <p className="text-[12px] text-[#68716C] mt-0.5">
              Add personal store goals above to track your progress.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {customGoals.map((goal) => (
              <div
                key={goal.id}
                className="flex items-center justify-between bg-white rounded-[18px] border border-[#E5E8E5] px-3.5 py-2.5 gap-2"
              >
                <button
                  type="button"
                  onClick={() => toggleCustomGoal(goal.id)}
                  className="flex items-center gap-3 text-left flex-1 min-w-0 min-h-[44px] cursor-pointer"
                >
                  <span
                    className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                      goal.completed
                        ? 'bg-[#2F7D32] border-[#2F7D32] text-white'
                        : 'border-[#CBD3CD] bg-white text-transparent'
                    }`}
                  >
                    <Check size={13} strokeWidth={2.6} />
                  </span>
                  <div className="min-w-0">
                    <p
                      className={`text-[13.5px] font-semibold truncate ${
                        goal.completed ? 'line-through text-[#68716C]' : 'text-[#202522]'
                      }`}
                    >
                      {goal.title}
                    </p>
                    <p className="text-[11.5px] text-[#68716C]">{goal.createdAt}</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => deleteCustomGoal(goal.id)}
                  className="w-10 h-10 rounded-xl hover:bg-red-50 text-[#68716C] hover:text-[#D94841] flex items-center justify-center cursor-pointer shrink-0"
                  aria-label={`Delete goal ${goal.title}`}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </motion.div>
  );
};
