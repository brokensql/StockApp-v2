import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, FolderPlus, Pencil, Trash2, AlertTriangle } from 'lucide-react';
import { Shelf } from '../types';
import { STARTER_SHELF_SUGGESTIONS } from '../data/categories';
import { useLanguage } from '../i18n/LanguageContext';

interface ShelfFormModalProps {
  isOpen: boolean;
  mode: 'create' | 'rename';
  initialName?: string;
  existingShelves: Shelf[];
  editingShelfId?: string;
  onClose: () => void;
  onSubmit: (name: string) => Promise<boolean> | boolean;
}

export const ShelfFormModal: React.FC<ShelfFormModalProps> = ({
  isOpen,
  mode,
  initialName = '',
  existingShelves,
  editingShelfId,
  onClose,
  onSubmit,
}) => {
  const { language, t } = useLanguage();
  const [name, setName] = useState(initialName);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setName(initialName);
      setError('');
      setSubmitting(false);
    }
  }, [isOpen, initialName]);

  const availableSuggestions = useMemo(() => {
    if (mode !== 'create') return [];
    const existingKeys = new Set(existingShelves.map((s) => s.name.trim().toLowerCase()));
    return STARTER_SHELF_SUGGESTIONS.filter((s) => !existingKeys.has(s.toLowerCase()));
  }, [mode, existingShelves]);

  const validateName = (raw: string): string | null => {
    const trimmed = raw.trim();
    if (!trimmed) return t('shelf.nameRequired');
    const lower = trimmed.toLowerCase();
    const conflict = existingShelves.some(
      (s) => s.id !== editingShelfId && s.name.trim().toLowerCase() === lower
    );
    if (conflict) return t('shelf.nameExists');
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = validateName(name);
    if (validationError) {
      setError(validationError);
      return;
    }
    setSubmitting(true);
    try {
      const ok = await onSubmit(name.trim());
      if (ok) {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickSuggestion = async (suggestion: string) => {
    setName(suggestion);
    setError('');
    setSubmitting(true);
    try {
      const ok = await onSubmit(suggestion);
      if (ok) {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          id="shelf-form-modal-overlay"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs select-none"
          onClick={() => !submitting && onClose()}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl border border-[#E1E6E2]"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#E6F6EE] text-[#00A652] flex items-center justify-center shrink-0">
                  {mode === 'create' ? <FolderPlus size={18} strokeWidth={2.1} /> : <Pencil size={17} strokeWidth={2.1} />}
                </div>
                <div className="min-w-0">
                  <h3 className="text-[16px] font-bold text-[#202522] leading-tight">
                    {mode === 'create' ? t('shelf.newTitle') : t('shelf.renameTitle')}
                  </h3>
                  <p className="text-[12px] text-[#68716C] mt-0.5 truncate">
                    {mode === 'create'
                      ? language === 'fil'
                        ? 'Pagsamahin ang mga produkto ayon sa brand o uri'
                        : 'Group products by brand, aisle, or type'
                      : language === 'fil'
                      ? 'Ia-update nito ang lahat ng produkto sa kahong ito'
                      : 'Updates all products inside this box'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="w-9 h-9 rounded-full bg-[#F2F4F2] hover:bg-[#E5E9E5] text-[#202522] flex items-center justify-center cursor-pointer transition-colors shrink-0"
                aria-label={t('common.close')}
              >
                <X size={17} strokeWidth={2.2} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="input-shelf-name"
                  className="block text-[13px] font-medium text-[#202522] mb-1.5"
                >
                  {t('shelf.nameLabel')}
                </label>
                <input
                  id="input-shelf-name"
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder={t('shelf.namePlaceholder')}
                  maxLength={50}
                  autoFocus
                  className={`w-full h-12 px-3.5 bg-white border rounded-xl text-[15px] text-[#202522] placeholder:text-[#68716C]/55 focus:outline-none focus:ring-2 transition-colors ${
                    error
                      ? 'border-[#D94841] focus:border-[#D94841] focus:ring-[#D94841]/20'
                      : 'border-[#E1E6E2] focus:border-[#00A652] focus:ring-[#00A652]/20'
                  }`}
                />
                {error && (
                  <p className="text-[12px] text-[#D94841] mt-1.5 font-medium" role="alert">
                    {error}
                  </p>
                )}
              </div>

              {mode === 'create' && availableSuggestions.length > 0 && (
                <div>
                  <p className="text-[12px] text-[#68716C] mb-2">
                    {t('shelf.quickIdeas')}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {availableSuggestions.slice(0, 6).map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        disabled={submitting}
                        onClick={() => handleQuickSuggestion(suggestion)}
                        className="h-9 px-3 rounded-xl bg-[#F7F9FB] hover:bg-[#E6F6EE] hover:text-[#00A652] border border-[#E1E6E2] text-[12.5px] font-medium text-[#202522] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  className="flex-1 h-11 rounded-xl bg-[#F2F4F2] hover:bg-[#E5E9E5] text-[#202522] text-[14px] font-semibold cursor-pointer transition-colors"
                >
                  {t('common.cancel')}
                </button>
                <button
                  id="btn-submit-shelf-form"
                  type="submit"
                  disabled={submitting}
                  className="flex-1 h-11 rounded-xl bg-[#00A652] hover:bg-[#008E46] active:bg-[#00773B] disabled:opacity-60 text-white text-[14px] font-semibold cursor-pointer transition-colors"
                >
                  {mode === 'create' ? t('shelf.createButton') : t('shelf.saveNameButton')}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

interface DeleteShelfModalProps {
  isOpen: boolean;
  shelf: Shelf | null;
  productCount: number;
  otherShelves?: Shelf[];
  onClose: () => void;
  onConfirmDelete: (shelfId: string, moveProductsTo?: string) => Promise<boolean> | boolean;
}

export const DeleteShelfModal: React.FC<DeleteShelfModalProps> = ({
  isOpen,
  shelf,
  productCount,
  onClose,
  onConfirmDelete,
}) => {
  const { language, t } = useLanguage();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSubmitting(false);
    }
  }, [isOpen]);

  const handleConfirm = async () => {
    if (!shelf) return;
    setSubmitting(true);
    try {
      const ok = await onConfirmDelete(shelf.id);
      if (ok) {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && shelf && (
        <div
          id="delete-shelf-modal-overlay"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs select-none"
          onClick={() => !submitting && onClose()}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl border border-[#E1E6E2]"
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#FDF0EE] text-[#D94841] flex items-center justify-center shrink-0">
                  {productCount > 0 ? <AlertTriangle size={18} strokeWidth={2.2} /> : <Trash2 size={17} strokeWidth={2.1} />}
                </div>
                <div className="min-w-0">
                  <h3 className="text-[16px] font-bold text-[#202522] leading-tight truncate">
                    {t('shelf.deleteTitle', { name: shelf.name })}
                  </h3>
                  <p className="text-[12px] text-[#68716C] mt-0.5">
                    {productCount === 0
                      ? language === 'fil'
                        ? 'Walang laman ang kahong ito.'
                        : 'This box is empty.'
                      : language === 'fil'
                      ? `Permanenteng mabubura ang ${productCount} produkto.`
                      : `${productCount} ${productCount === 1 ? 'product' : 'products'} will be deleted permanently.`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="w-9 h-9 rounded-full bg-[#F2F4F2] hover:bg-[#E5E9E5] text-[#202522] flex items-center justify-center cursor-pointer transition-colors shrink-0"
                aria-label={t('common.close')}
              >
                <X size={17} strokeWidth={2.2} />
              </button>
            </div>

            {productCount > 0 ? (
              <div className="mb-5 rounded-2xl bg-[#FDF0EE] border border-[#F5C6C3] p-3.5 flex items-start gap-2.5">
                <AlertTriangle size={17} strokeWidth={2.2} className="text-[#D94841] shrink-0 mt-0.5" />
                <p className="text-[13px] leading-relaxed text-[#7F231E]">
                  {t('shelf.deleteBodyWithItems', { count: productCount })}
                </p>
              </div>
            ) : (
              <p className="text-[13.5px] leading-relaxed text-[#68716C] mb-5">
                {t('shelf.deleteBodyEmpty')}
              </p>
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="flex-1 h-11 rounded-xl bg-[#F2F4F2] hover:bg-[#E5E9E5] text-[#202522] text-[14px] font-semibold cursor-pointer transition-colors"
              >
                {t('common.cancel')}
              </button>
              <button
                id="btn-confirm-delete-shelf"
                type="button"
                disabled={submitting}
                onClick={handleConfirm}
                className="flex-1 h-11 rounded-xl bg-[#D94841] hover:bg-[#B83832] disabled:opacity-60 text-white text-[14px] font-semibold cursor-pointer transition-colors"
              >
                {productCount > 0 ? t('shelf.deletePermanently') : t('shelf.deleteBox')}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
