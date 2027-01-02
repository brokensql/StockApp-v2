import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Plus, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { CustomGoal, GoalTrackingPeriod, SaleTransaction, StoreGoals } from '../types';
import { GOALS_STORAGE_KEY, CUSTOM_GOALS_STORAGE_KEY } from '../utils/storageKeys';
import { parseStrictCashAmount } from '../utils/currency';
import {
  UnifiedGoalCard,
  buildUnifiedGoalCards,
  formatGoalMoney,
  getDefaultGoalTitle,
  loadCustomGoals,
  loadGoals,
} from '../utils/goals';
import {
  PASTEL_CARD_TEXT,
  getRandomPastelColor,
} from '../constants/pastelPalette';
import quickGoalsIcon from '../assets/images/quick-goals.webp';
import { useLanguage } from '../i18n/LanguageContext';
import type { TranslationKey } from '../i18n/translations';

type GoalModalMode =
  | { type: 'add' }
  | { type: 'edit-daily' }
  | { type: 'edit-monthly' }
  | { type: 'edit-custom'; goalId: string };

const PERIOD_OPTIONS: Array<{ id: GoalTrackingPeriod; labelKey: TranslationKey }> = [
  { id: 'day', labelKey: 'goals.periodToday' },
  { id: 'month', labelKey: 'goals.periodMonth' },
  { id: 'since_created', labelKey: 'goals.periodOngoing' },
];

interface GoalsScreenProps {
  sales: SaleTransaction[];
  currencySymbol: string;
}

export const GoalsScreen: React.FC<GoalsScreenProps> = ({
  sales,
  currencySymbol,
}) => {
  const { t, language } = useLanguage();
  const [goals, setGoals] = useState<StoreGoals>(loadGoals);
  const [customGoals, setCustomGoals] = useState<CustomGoal[]>(loadCustomGoals);
  const [searchQuery, setSearchQuery] = useState('');

  // Unified Add / Edit Goal modal state
  const [modalMode, setModalMode] = useState<GoalModalMode | null>(null);
  const [titleInput, setTitleInput] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [periodInput, setPeriodInput] = useState<GoalTrackingPeriod>('day');

  useEffect(() => {
    if (!modalMode) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalMode(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modalMode]);

  const formatMoney = (val: number) => formatGoalMoney(val, currencySymbol);

  const persistGoals = (updated: StoreGoals) => {
    setGoals(updated);
    try {
      localStorage.setItem(GOALS_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore storage errors
    }
  };

  const persistCustomGoals = (next: CustomGoal[]) => {
    setCustomGoals(next);
    try {
      localStorage.setItem(CUSTOM_GOALS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const openAddGoalModal = () => {
    setTitleInput('');
    setAmountInput('');
    setPeriodInput(goals.dailyTarget === null ? 'day' : 'month');
    setModalMode({ type: 'add' });
  };

  const openEditGoalModal = (card: UnifiedGoalCard) => {
    if (card.source === 'daily') {
      setTitleInput('');
      setAmountInput(goals.dailyTarget !== null ? String(goals.dailyTarget) : '');
      setPeriodInput('day');
      setModalMode({ type: 'edit-daily' });
      return;
    }

    if (card.source === 'monthly') {
      setTitleInput('');
      setAmountInput(goals.monthlyTarget !== null ? String(goals.monthlyTarget) : '');
      setPeriodInput('month');
      setModalMode({ type: 'edit-monthly' });
      return;
    }

    const custom = card.customGoal;
    setTitleInput(custom?.title ?? card.title);
    setAmountInput(
      typeof custom?.targetAmount === 'number' && custom.targetAmount > 0
        ? String(custom.targetAmount)
        : ''
    );
    setPeriodInput(custom?.period ?? 'month');
    setModalMode({ type: 'edit-custom', goalId: card.id });
  };

  const closeModal = () => {
    setModalMode(null);
  };

  const handleSaveGoal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalMode) return;

    const parsedAmount = parseStrictCashAmount(amountInput.trim());
    if (parsedAmount === null || parsedAmount <= 0) {
      toast.error(t('goals.targetInvalid'));
      return;
    }

    if (modalMode.type === 'edit-daily') {
      persistGoals({ ...goals, dailyTarget: parsedAmount });
      closeModal();
      toast.success(t('goals.updated'));
      return;
    }

    if (modalMode.type === 'edit-monthly') {
      persistGoals({ ...goals, monthlyTarget: parsedAmount });
      closeModal();
      toast.success(t('goals.updated'));
      return;
    }

    const trimmedTitle = titleInput.trim();
    const resolvedTitle =
      trimmedTitle || getDefaultGoalTitle(parsedAmount, periodInput, currencySymbol, language);

    if (modalMode.type === 'edit-custom') {
      persistCustomGoals(
        customGoals.map((g) =>
          g.id === modalMode.goalId
            ? {
                ...g,
                title: resolvedTitle,
                targetAmount: parsedAmount,
                period: periodInput,
                createdTimestamp: g.createdTimestamp ?? Date.now(),
              }
            : g
        )
      );
      closeModal();
      toast.success(t('goals.updated'));
      return;
    }

    // Add mode: if setting a standard daily/monthly goal with no active one yet and no custom title,
    // populate StoreGoals so Home, PDF reports, and backups stay seamlessly aligned.
    if (!trimmedTitle && periodInput === 'day' && goals.dailyTarget === null) {
      persistGoals({ ...goals, dailyTarget: parsedAmount });
      closeModal();
      toast.success(t('goals.created'));
      return;
    }

    if (!trimmedTitle && periodInput === 'month' && goals.monthlyTarget === null) {
      persistGoals({ ...goals, monthlyTarget: parsedAmount });
      closeModal();
      toast.success(t('goals.created'));
      return;
    }

    const lastCardColor = allGoalCards[allGoalCards.length - 1]?.bannerColor;
    const now = Date.now();
    const newGoal: CustomGoal = {
      id: `goal-${now}`,
      title: resolvedTitle,
      completed: false,
      createdAt: new Date(now).toLocaleDateString('en-PH', {
        month: 'short',
        day: 'numeric',
      }),
      bannerColor: getRandomPastelColor(lastCardColor),
      targetAmount: parsedAmount,
      period: periodInput,
      createdTimestamp: now,
    };
    persistCustomGoals([...customGoals, newGoal]);
    closeModal();
    toast.success(t('goals.created'));
  };

  const handleDeleteCurrentGoal = () => {
    if (!modalMode || modalMode.type === 'add') return;

    if (modalMode.type === 'edit-daily') {
      persistGoals({ ...goals, dailyTarget: null });
    } else if (modalMode.type === 'edit-monthly') {
      persistGoals({ ...goals, monthlyTarget: null });
    } else if (modalMode.type === 'edit-custom') {
      persistCustomGoals(customGoals.filter((g) => g.id !== modalMode.goalId));
    }

    closeModal();
    toast.success(t('goals.removed'));
  };

  const allGoalCards = useMemo(
    () => buildUnifiedGoalCards(sales, goals, customGoals, currencySymbol, language),
    [sales, goals, customGoals, currencySymbol, language]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const visibleGoalCards = useMemo(() => {
    if (!normalizedQuery) return allGoalCards;
    return allGoalCards.filter(
      (card) =>
        card.title.toLowerCase().includes(normalizedQuery) ||
        card.eyebrow.toLowerCase().includes(normalizedQuery)
    );
  }, [allGoalCards, normalizedQuery]);

  const isBuiltinTargetEdit =
    modalMode?.type === 'edit-daily' || modalMode?.type === 'edit-monthly';

  const parsedInputAmount = parseStrictCashAmount(amountInput.trim());

  return (
    <motion.div
      id="goals-screen-view"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="w-full max-w-[430px] mx-auto px-5 pt-0 flex flex-col gap-4"
      style={{
        paddingBottom: 'calc(5.75rem + var(--safe-area-bottom, env(safe-area-inset-bottom, 0px)))',
      }}
    >
      {/* Top Row: Search Bar + Add Goal Plus Button (pinned beneath header while scrolling) */}
      <div
        className="sticky top-[calc(4rem+var(--safe-area-top,env(safe-area-inset-top,0px)))] sm:top-[calc(68px+var(--safe-area-top,env(safe-area-inset-top,0px)))] z-20 -mx-5 px-5 pt-3 pb-2 -mb-2 bg-[#F7F9FB]/85 backdrop-blur-md flex items-center gap-2.5"
        style={{ WebkitBackdropFilter: 'blur(12px)' }}
      >
        <div className="relative flex-1 min-w-0">
          <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-[#68716C]">
            <Search size={19} strokeWidth={2} />
          </div>
          <input
            id="goals-search-input"
            type="text"
            placeholder={t('goals.searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-12 sm:h-12.5 pl-11.5 pr-11 bg-white border border-[#E1E6E2] rounded-full text-[14.5px] text-[#202522] placeholder:text-[#68716C]/60 focus:outline-none focus:border-[#00A652] focus:ring-2 focus:ring-inset focus:ring-[#00A652]/25 shadow-[0_2px_6px_rgba(32,37,34,0.02)] transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 flex items-center justify-center cursor-pointer transition-colors"
              aria-label={language === 'fil' ? 'Burahin ang paghahanap' : 'Clear search'}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <button
          id="btn-add-goal"
          type="button"
          onClick={openAddGoalModal}
          aria-label={t('goals.addGoal')}
          title={t('goals.addGoal')}
          className="h-12 sm:h-12.5 px-3.5 rounded-full bg-white/95 hover:bg-white active:scale-95 border border-[#E1E6E2] shadow-[0_2px_8px_rgba(32,37,34,0.06),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-sm text-[#202522] inline-flex items-center gap-1.5 cursor-pointer transition-all shrink-0"
        >
          <Plus size={16} strokeWidth={2.4} className="shrink-0" />
          <img
            src={quickGoalsIcon}
            alt=""
            aria-hidden="true"
            draggable={false}
            decoding="async"
            className="w-[24px] h-[24px] object-contain pointer-events-none select-none shrink-0"
          />
        </button>
      </div>

      {/* Empty State */}
      {visibleGoalCards.length === 0 ? (
        <div className="py-16 px-4 text-center flex flex-col items-center">
          <p className="text-[14.5px] font-semibold text-[#202522]">
            {allGoalCards.length > 0 ? t('goals.noMatchTitle') : t('goals.emptyTitle')}
          </p>
          <p className="text-[12.5px] text-[#68716C] mt-1 max-w-[260px] leading-relaxed">
            {allGoalCards.length > 0
              ? t('goals.noMatchBody')
              : t('goals.emptyBody')}
          </p>
          {!normalizedQuery && (
            <button
              type="button"
              onClick={openAddGoalModal}
              className="mt-4 h-9 px-4 rounded-[14px] bg-[#00A652] hover:bg-[#008E46] text-white text-[12.5px] font-semibold cursor-pointer transition-colors"
            >
              {t('goals.addGoal')}
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3.5">
          {visibleGoalCards.map((card) => (
            <article
              key={card.id}
              id={`goal-progress-${card.id}`}
              className="w-full rounded-[20px] overflow-hidden bg-[#EEF2F5]"
            >
              <button
                id={card.source === 'daily' ? 'btn-edit-sales-targets' : `btn-edit-${card.id}`}
                type="button"
                onClick={() => openEditGoalModal(card)}
                aria-label={`${t('common.edit')} ${card.title}`}
                className="w-full text-left block cursor-pointer active:scale-[0.99] transition-transform focus-visible:outline-none"
              >
                {/* Pastel Top Banner with Goal Title */}
                <div
                  className="relative overflow-hidden min-h-[82px] sm:min-h-[88px] px-5 py-4 flex items-center"
                  style={{ backgroundColor: card.bannerColor }}
                >
                  <h3
                    className="relative z-10 text-[20px] sm:text-[22px] font-bold tracking-[-0.02em] leading-snug min-w-0 line-clamp-2 break-words"
                    style={{ color: PASTEL_CARD_TEXT.title }}
                  >
                    {card.title}
                  </h3>
                </div>

                {/* Flat Lower Body: remaining status + current / target + progress bar */}
                <div className="px-5 pt-4 pb-5">
                  <p className="text-[13px] font-semibold text-[#00A652] leading-snug">
                    {card.eyebrow}
                  </p>

                  {typeof card.current === 'number' && typeof card.target === 'number' && (
                    <div className="mt-2 flex items-baseline gap-1.5 min-w-0 flex-wrap">
                      <span
                        className="text-[22px] sm:text-[24px] font-bold tracking-[-0.025em] tabular-nums leading-tight"
                        style={{ color: PASTEL_CARD_TEXT.title }}
                      >
                        {formatMoney(card.current)}
                      </span>
                      <span
                        className="text-[13px] sm:text-[14px] font-medium tabular-nums leading-tight"
                        style={{ color: PASTEL_CARD_TEXT.subtitle }}
                      >
                        / {formatMoney(card.target)}
                      </span>
                    </div>
                  )}

                  <div className="mt-3 flex items-center gap-3">
                    <div
                      role="progressbar"
                      aria-valuenow={card.pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="flex-1 flex items-center gap-1.5"
                    >
                      {Array.from({ length: 10 }).map((_, idx) => {
                        const filled =
                          card.pct <= 0
                            ? 0
                            : card.pct >= 100
                            ? 10
                            : Math.max(1, Math.min(10, Math.round((card.pct / 100) * 10)));
                        return (
                          <span
                            key={idx}
                            className={`flex-1 h-2 rounded-full transition-colors duration-300 ${
                              idx < filled ? 'bg-[#00A652]' : 'bg-white'
                            }`}
                          />
                        );
                      })}
                    </div>
                    <span
                      className="text-[13px] font-semibold tabular-nums shrink-0"
                      style={{ color: PASTEL_CARD_TEXT.subtitle }}
                    >
                      {card.pct}%
                    </span>
                  </div>
                </div>
              </button>
            </article>
          ))}
        </div>
      )}

      {/* Unified Add / Edit Goal Bottom Sheet */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {modalMode && (
              <div
                id="goal-modal-backdrop"
                className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#252825]/40 backdrop-blur-xs p-0 sm:p-4"
                role="dialog"
                aria-modal="true"
                aria-labelledby="goal-modal-title"
              >
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="absolute inset-0"
                  onClick={closeModal}
                  aria-hidden="true"
                />

                <motion.div
                  id="goal-modal-sheet"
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
                      id="goal-modal-title"
                      className="text-[17px] font-bold text-[#202522]"
                    >
                      {modalMode.type === 'add' ? t('goals.newGoal') : t('goals.editGoal')}
                    </h2>
                    <div className="flex items-center gap-2">
                      {modalMode.type !== 'add' && (
                        <button
                          id="btn-delete-goal"
                          type="button"
                          onClick={handleDeleteCurrentGoal}
                          className="text-[12.5px] font-medium text-[#D94841] hover:underline px-1.5 py-1 cursor-pointer"
                        >
                          {t('common.remove')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={closeModal}
                        className="w-9 h-9 -mr-1.5 rounded-full hover:bg-[#F1F4F2] text-[#68716C] hover:text-[#202522] flex items-center justify-center cursor-pointer transition-colors"
                        aria-label={t('common.close')}
                      >
                        <X size={18} />
                      </button>
                    </div>
                  </div>

                  <form onSubmit={handleSaveGoal} className="space-y-4">
                    <div>
                      <label
                        htmlFor="goal-amount-input"
                        className="block text-[12.5px] font-medium text-[#68716C] mb-1.5"
                      >
                        {t('goals.targetSales')} ({currencySymbol})
                      </label>
                      <input
                        id="goal-amount-input"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        autoFocus
                        placeholder={language === 'fil' ? 'hal. 5000' : 'e.g. 5000'}
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        className="w-full h-12 px-4 rounded-xl bg-[#F4F6F5] text-[15px] font-semibold text-[#202522] placeholder:font-normal placeholder:text-[#8E9791] tabular-nums transition-colors focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#00A652]/25"
                      />
                    </div>

                    {!isBuiltinTargetEdit && (
                      <>
                        <div>
                          <span className="block text-[12.5px] font-medium text-[#68716C] mb-1.5">
                            {t('goals.period')}
                          </span>
                          <div className="grid grid-cols-3 gap-2">
                            {PERIOD_OPTIONS.map((option) => {
                              const isSelected = periodInput === option.id;
                              return (
                                <button
                                  key={option.id}
                                  type="button"
                                  onClick={() => setPeriodInput(option.id)}
                                  className={`h-10 rounded-xl text-[13px] font-semibold transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'bg-[#00A652] text-white'
                                      : 'bg-[#F4F6F5] text-[#68716C] hover:text-[#202522]'
                                  }`}
                                >
                                  {t(option.labelKey)}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="goal-title-input"
                            className="block text-[12.5px] font-medium text-[#68716C] mb-1.5"
                          >
                            {t('goals.goalNameOptional')}
                          </label>
                          <input
                            id="goal-title-input"
                            type="text"
                            placeholder={
                              parsedInputAmount
                                ? getDefaultGoalTitle(
                                    parsedInputAmount,
                                    periodInput,
                                    currencySymbol,
                                    language
                                  )
                                : t('goals.goalNamePlaceholder')
                            }
                            value={titleInput}
                            onChange={(e) => setTitleInput(e.target.value)}
                            className="w-full h-12 px-4 rounded-xl bg-[#F4F6F5] text-[15px] font-medium text-[#202522] placeholder:font-normal placeholder:text-[#8E9791] transition-colors focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#00A652]/25"
                          />
                        </div>
                      </>
                    )}

                    <button
                      id="btn-save-goal"
                      type="submit"
                      className="w-full h-12 mt-2 rounded-2xl bg-[#00A652] hover:bg-[#008E46] active:scale-[0.99] text-white text-[14.5px] font-semibold cursor-pointer transition-all"
                    >
                      {modalMode.type === 'add' ? t('goals.addGoal') : t('goals.saveGoal')}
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
