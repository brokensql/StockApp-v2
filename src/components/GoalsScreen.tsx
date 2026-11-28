import React, { useState, useMemo } from 'react';
import { motion } from 'motion/react';
import { Target, Check, Plus, Trash2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { SaleTransaction } from '../types';
import { isTransactionInPHTPeriod } from '../utils/philippineDate';

const GOALS_STORAGE_KEY = 'sage_store_goals_v1';
const CUSTOM_GOALS_STORAGE_KEY = 'sage_custom_goals_v1';

interface StoreGoals {
  dailyTarget: number;
  monthlyTarget: number;
}

interface CustomGoal {
  id: string;
  title: string;
  completed: boolean;
  createdAt: string;
}

function loadGoals(): StoreGoals {
  try {
    const raw = localStorage.getItem(GOALS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        dailyTarget: Number(parsed.dailyTarget) > 0 ? Number(parsed.dailyTarget) : 1500,
        monthlyTarget: Number(parsed.monthlyTarget) > 0 ? Number(parsed.monthlyTarget) : 35000,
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
  const [dailyInput, setDailyInput] = useState<string>(() => String(loadGoals().dailyTarget));
  const [monthlyInput, setMonthlyInput] = useState<string>(() => String(loadGoals().monthlyTarget));
  const [customGoals, setCustomGoals] = useState<CustomGoal[]>(loadCustomGoals);
  const [newGoalTitle, setNewGoalTitle] = useState('');

  const todayTotal = useMemo(
    () =>
      sales
        .filter((s) => isTransactionInPHTPeriod(s, 'day'))
        .reduce((sum, s) => sum + (s.total || 0), 0),
    [sales]
  );

  const monthTotal = useMemo(
    () =>
      sales
        .filter((s) => isTransactionInPHTPeriod(s, 'month'))
        .reduce((sum, s) => sum + (s.total || 0), 0),
    [sales]
  );

  const dailyPct =
    goals.dailyTarget > 0 ? Math.min(100, Math.round((todayTotal / goals.dailyTarget) * 100)) : 0;
  const monthlyPct =
    goals.monthlyTarget > 0
      ? Math.min(100, Math.round((monthTotal / goals.monthlyTarget) * 100))
      : 0;

  const dailyRemaining = Math.max(0, goals.dailyTarget - todayTotal);
  const monthlyRemaining = Math.max(0, goals.monthlyTarget - monthTotal);

  const formatMoney = (val: number) =>
    `${currencySymbol}${val.toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const handleSaveTargets = (e: React.FormEvent) => {
    e.preventDefault();
    const nextDaily = Math.max(1, Number(dailyInput) || goals.dailyTarget);
    const nextMonthly = Math.max(1, Number(monthlyInput) || goals.monthlyTarget);
    const updated = { dailyTarget: nextDaily, monthlyTarget: nextMonthly };
    setGoals(updated);
    setDailyInput(String(nextDaily));
    setMonthlyInput(String(nextMonthly));
    try {
      localStorage.setItem(GOALS_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore storage errors
    }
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
        <div className="bg-white rounded-[18px] border border-[#E5E8E5] p-4 shadow-[0_1px_2px_rgba(32,37,34,0.03)]">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-[#E8F3E8] text-[#2F7D32] flex items-center justify-center">
                <Target size={16} strokeWidth={2.2} />
              </div>
              <span className="text-[14px] font-semibold text-[#202522]">Daily sales goal</span>
            </div>
            <span className="text-[14px] font-bold text-[#2F7D32] tabular-nums">{dailyPct}%</span>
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
              <span className="font-normal text-[#68716C]">/ {formatMoney(goals.dailyTarget)}</span>
            </span>
            <span className="text-[#68716C] tabular-nums">
              {dailyRemaining === 0 ? 'Goal reached' : `${formatMoney(dailyRemaining)} to go`}
            </span>
          </div>
        </div>

        <div className="bg-white rounded-[18px] border border-[#E5E8E5] p-4 shadow-[0_1px_2px_rgba(32,37,34,0.03)]">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-[#E8F3E8] text-[#2F7D32] flex items-center justify-center">
                <Sparkles size={16} strokeWidth={2.2} />
              </div>
              <span className="text-[14px] font-semibold text-[#202522]">Monthly sales goal</span>
            </div>
            <span className="text-[14px] font-bold text-[#2F7D32] tabular-nums">{monthlyPct}%</span>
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
              {monthlyRemaining === 0 ? 'Goal reached' : `${formatMoney(monthlyRemaining)} to go`}
            </span>
          </div>
        </div>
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
              value={dailyInput}
              onChange={(e) => setDailyInput(e.target.value)}
              className="w-full h-11 px-3 rounded-xl bg-[#F7F9FB] border border-[#DCE2DE] text-[14px] font-semibold text-[#202522] focus:outline-none focus:border-[#2F7D32]"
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
              value={monthlyInput}
              onChange={(e) => setMonthlyInput(e.target.value)}
              className="w-full h-11 px-3 rounded-xl bg-[#F7F9FB] border border-[#DCE2DE] text-[14px] font-semibold text-[#202522] focus:outline-none focus:border-[#2F7D32]"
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
