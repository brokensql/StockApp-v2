import React, { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { X, AlertTriangle, ArrowRight, Package } from 'lucide-react';
import { Product } from '../types';

interface LowStockModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  onManageInventory: () => void;
}

export const LowStockAlertsModal: React.FC<LowStockModalProps> = ({
  isOpen,
  onClose,
  products,
  onManageInventory,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const alertItems = useMemo(
    () =>
      products
        .filter((p) => p.stock <= (p.lowStockThreshold ?? 5))
        .sort((a, b) => a.stock - b.stock),
    [products]
  );

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45 backdrop-blur-xs"
          />
          <motion.div
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 28 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="relative z-10 w-full max-w-[430px] bg-white rounded-t-[26px] sm:rounded-[26px] p-5 pb-7 shadow-2xl border border-[#E5E8E5] max-h-[85vh] flex flex-col"
          >
            <div className="w-10 h-1 rounded-full bg-[#DCE2DE] mx-auto mb-4 sm:hidden" />
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                  <AlertTriangle size={18} strokeWidth={2.2} />
                </div>
                <div>
                  <h3 className="text-[16px] font-bold text-[#202522]">Low Stock Alerts</h3>
                  <p className="text-[12px] text-[#68716C]">
                    {alertItems.length === 0
                      ? 'All products are well stocked'
                      : `${alertItems.length} ${alertItems.length === 1 ? 'item needs' : 'items need'} restocking`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-10 h-10 rounded-full hover:bg-gray-100 flex items-center justify-center text-[#68716C] cursor-pointer"
                aria-label="Close low stock alerts"
              >
                <X size={20} />
              </button>
            </div>

            <div className="overflow-y-auto space-y-2 flex-1 mb-4">
              {alertItems.length === 0 ? (
                <div className="py-8 text-center flex flex-col items-center">
                  <Package size={28} strokeWidth={1.6} className="text-[#2F7D32]/70 mb-2" />
                  <p className="text-[13.5px] font-medium text-[#202522]">Inventory looks healthy</p>
                  <p className="text-[12px] text-[#68716C] mt-0.5">
                    No items are currently below their alert threshold.
                  </p>
                </div>
              ) : (
                alertItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between p-3 rounded-2xl border border-[#E5E8E5] bg-[#F7F9FB]"
                  >
                    <div className="min-w-0 pr-3">
                      <p className="text-[13.5px] font-semibold text-[#202522] truncate">
                        {item.name}
                      </p>
                      <p className="text-[11.5px] text-[#68716C] truncate">
                        {item.category} · Alert at {item.lowStockThreshold ?? 5}
                      </p>
                    </div>
                    <span
                      className={`text-[12.5px] font-bold tabular-nums shrink-0 ${
                        item.stock <= 0 ? 'text-[#D94841]' : 'text-amber-700'
                      }`}
                    >
                      {item.stock <= 0 ? 'Out of stock' : `${item.stock} left`}
                    </span>
                  </div>
                ))
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onManageInventory();
              }}
              className="w-full h-11 rounded-xl bg-[#2F7D32] hover:bg-[#256B29] text-white text-[14px] font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
            >
              <span>Open Inventory</span>
              <ArrowRight size={16} />
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
