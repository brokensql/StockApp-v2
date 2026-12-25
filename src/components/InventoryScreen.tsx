import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  Search,
  Plus,
  X,
  Package,
  PackageOpen,
  SearchX,
  SlidersHorizontal,
  Check,
  Folder,
  FolderPlus,
  ArrowLeft,
  MoreVertical,
  Pencil,
  Trash2,
} from 'lucide-react';
import { Product, InventoryFilter, Shelf } from '../types';
import { ProductDetailModal } from './ProductDetailModal';
import { ShelfFormModal, DeleteShelfModal } from './ShelfModals';
import { useProductImages } from '../hooks/useProductImages';
import { KraftBoxCard, kraftBoxBack } from './KraftBoxCard';

const InventoryCardImage: React.FC<{ src?: string | null; alt: string }> = ({ src, alt }) => {
  const [error, setError] = useState(false);

  if (!src || error) {
    return (
      <div className="absolute inset-0 w-full h-full bg-[#FAFBFB] flex items-center justify-center text-[#8E948F]">
        <Package size={26} strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setError(true)}
      className="absolute inset-0 w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
    />
  );
};

type InventoryViewMode = 'shelves' | 'all';

interface InventoryScreenProps {
  products: Product[];
  shelves: Shelf[];
  onAddProduct: (product: Product) => boolean | Promise<boolean> | void;
  onUpdateProduct: (product: Product) => boolean | Promise<boolean> | void;
  onDeleteProduct: (productId: string) => boolean | Promise<boolean> | void;
  onAddShelf: (name: string) => Promise<boolean> | boolean;
  onRenameShelf: (shelfId: string, newName: string) => Promise<boolean> | boolean;
  onDeleteShelf: (shelfId: string, moveProductsTo?: string) => Promise<boolean> | boolean;
  initialAddModalOpen?: boolean;
  initialSku?: string;
  currencySymbol?: string;
}

export const InventoryScreen: React.FC<InventoryScreenProps> = ({
  products,
  shelves,
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  onAddShelf,
  onRenameShelf,
  onDeleteShelf,
  initialAddModalOpen = false,
  initialSku,
  currencySymbol = '₱',
}) => {
  const [viewMode, setViewMode] = useState<InventoryViewMode>('shelves');
  const [activeShelfId, setActiveShelfId] = useState<string | null>(null);
  const [openMenuShelfId, setOpenMenuShelfId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<InventoryFilter>('all');
  const [isShelfFilterOpen, setIsShelfFilterOpen] = useState(false);
  const [selectedShelves, setSelectedShelves] = useState<string[]>([]);

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(initialAddModalOpen);
  const [dynamicInitialSku, setDynamicInitialSku] = useState(initialSku || '');

  // Shelf modals state
  const [isCreateShelfOpen, setIsCreateShelfOpen] = useState(false);
  const [renamingShelf, setRenamingShelf] = useState<Shelf | null>(null);
  const [deletingShelf, setDeletingShelf] = useState<Shelf | null>(null);

  const { images } = useProductImages();

  useEffect(() => {
    if (initialAddModalOpen) {
      setSelectedProduct(null);
      setIsModalOpen(true);
    }
  }, [initialAddModalOpen]);

  useEffect(() => {
    if (initialSku) {
      setDynamicInitialSku(initialSku);
    }
  }, [initialSku]);

  // Combined live shelf list: persisted shelves + any shelf names present on products (defensive fallback)
  const mergedShelves = useMemo<Shelf[]>(() => {
    const byKey = new Map<string, Shelf>();
    for (const s of shelves) {
      const name = (s.name || '').trim();
      if (!name) continue;
      byKey.set(name.toLowerCase(), { ...s, name });
    }
    for (const p of products) {
      const name = (p.category || 'General').trim() || 'General';
      const key = name.toLowerCase();
      if (!byKey.has(key)) {
        byKey.set(key, {
          id: `virtual_${key}`,
          name,
          createdAt: 0,
        });
      }
    }
    return Array.from(byKey.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [shelves, products]);

  // Active shelf object (if drilled inside a folder)
  const activeShelf = useMemo(
    () => (activeShelfId ? mergedShelves.find((s) => s.id === activeShelfId) || null : null),
    [activeShelfId, mergedShelves]
  );

  // If active shelf disappears (e.g., deleted), return smoothly to Shelves grid
  useEffect(() => {
    if (activeShelfId && !activeShelf) {
      setActiveShelfId(null);
    }
  }, [activeShelfId, activeShelf]);

  // Close shelf overflow menu when clicking anywhere outside
  useEffect(() => {
    if (!openMenuShelfId) return;
    const close = () => setOpenMenuShelfId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openMenuShelfId]);

  // Per-shelf stats (product count, total units, and up to 3 preview products with images first)
  const shelfStats = useMemo(() => {
    const map = new Map<
      string,
      {
        productCount: number;
        totalUnits: number;
        previewProducts: Product[];
      }
    >();
    for (const s of mergedShelves) {
      map.set(s.name.toLowerCase(), {
        productCount: 0,
        totalUnits: 0,
        previewProducts: [],
      });
    }
    for (const p of products) {
      const key = ((p.category || 'General').trim() || 'General').toLowerCase();
      const entry = map.get(key) || {
        productCount: 0,
        totalUnits: 0,
        previewProducts: [],
      };
      entry.productCount += 1;
      entry.totalUnits += Number(p.stock) || 0;
      entry.previewProducts.push(p);
      map.set(key, entry);
    }
    for (const entry of map.values()) {
      entry.previewProducts.sort((a, b) => {
        const aHasImg = Boolean(images[a.id]);
        const bHasImg = Boolean(images[b.id]);
        if (aHasImg === bHasImg) return 0;
        return aHasImg ? -1 : 1;
      });
      entry.previewProducts = entry.previewProducts.slice(0, 3);
    }
    return map;
  }, [mergedShelves, products, images]);

  // Products scoped to active shelf when inside a shelf, otherwise all products
  const scopedProducts = useMemo(() => {
    if (viewMode === 'shelves' && activeShelf) {
      const key = activeShelf.name.trim().toLowerCase();
      return products.filter(
        (p) => ((p.category || 'General').trim() || 'General').toLowerCase() === key
      );
    }
    return products;
  }, [products, viewMode, activeShelf]);

  // Stock filter counts based on scoped products
  const filterCounts = useMemo(() => {
    const total = scopedProducts.length;
    const inStock = scopedProducts.filter((p) => p.stock > p.lowStockThreshold).length;
    const lowStock = scopedProducts.filter((p) => p.stock > 0 && p.stock <= p.lowStockThreshold).length;
    const outOfStock = scopedProducts.filter((p) => p.stock === 0).length;
    return { all: total, in_stock: inStock, low_stock: lowStock, out_of_stock: outOfStock };
  }, [scopedProducts]);

  function queryMatch(product: Product, q: string) {
    if (!q) return true;
    return (
      product.name.toLowerCase().includes(q) ||
      (product.category || '').toLowerCase().includes(q) ||
      (product.sku && product.sku.toLowerCase().includes(q))
    );
  }

  // Filtered products for either "All" view or "Inside a Shelf" view
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const applyShelfFilter = viewMode === 'all' && selectedShelves.length > 0;

    return scopedProducts.filter((product) => {
      if (applyShelfFilter) {
        const prodShelf = ((product.category || 'General').trim() || 'General').toLowerCase();
        const matchesShelf = selectedShelves.some(
          (name) => name.trim().toLowerCase() === prodShelf
        );
        if (!matchesShelf) return false;
      }

      if (!queryMatch(product, q)) return false;

      if (activeFilter === 'in_stock') {
        return product.stock > product.lowStockThreshold;
      }
      if (activeFilter === 'low_stock') {
        return product.stock > 0 && product.stock <= product.lowStockThreshold;
      }
      if (activeFilter === 'out_of_stock') {
        return product.stock === 0;
      }
      return true;
    });
  }, [scopedProducts, searchQuery, activeFilter, selectedShelves, viewMode]);

  // Filtered shelves for the Shelves grid search
  const filteredShelves = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return mergedShelves;
    return mergedShelves.filter((s) => s.name.toLowerCase().includes(q));
  }, [mergedShelves, searchQuery]);

  const handleToggleShelfFilter = useCallback((shelfName: string) => {
    setSelectedShelves((prev) => {
      const exists = prev.some((c) => c.toLowerCase() === shelfName.toLowerCase());
      if (exists) {
        return prev.filter((c) => c.toLowerCase() !== shelfName.toLowerCase());
      }
      return [...prev, shelfName];
    });
  }, []);

  const handleOpenAddModal = () => {
    setSelectedProduct(null);
    setDynamicInitialSku('');
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (product: Product) => {
    setSelectedProduct(product);
    setDynamicInitialSku('');
    setIsModalOpen(true);
  };

  const handleSaveProduct = (product: Product) => {
    const cleanSku = product.sku?.trim().toLowerCase();
    const cleanName = product.name.trim().toLowerCase();

    const existing = products.find((p) => {
      if (selectedProduct && p.id === selectedProduct.id) return true;
      if (p.id === product.id) return true;
      const matchesSku = Boolean(cleanSku && p.sku && p.sku.trim().toLowerCase() === cleanSku);
      const matchesName = Boolean(cleanName && p.name.trim().toLowerCase() === cleanName);
      return matchesSku || matchesName;
    });

    if (existing) {
      return onUpdateProduct({
        ...existing,
        ...product,
        id: existing.id,
      });
    }
    return onAddProduct(product);
  };

  const handleSwitchMode = (mode: InventoryViewMode) => {
    setViewMode(mode);
    setActiveShelfId(null);
    setSearchQuery('');
    setActiveFilter('all');
    setOpenMenuShelfId(null);
  };

  const handleOpenShelf = (shelf: Shelf) => {
    setOpenMenuShelfId(null);
    setActiveShelfId(shelf.id);
    setSearchQuery('');
    setActiveFilter('all');
  };

  const handleBackToShelves = () => {
    setActiveShelfId(null);
    setSearchQuery('');
    setActiveFilter('all');
    setOpenMenuShelfId(null);
  };

  const formatCurrency = (val?: number | null) => {
    const num = typeof val === 'number' && !isNaN(val) ? val : 0;
    return `${currencySymbol}${num.toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  const filters: { id: InventoryFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: filterCounts.all },
    { id: 'in_stock', label: 'In stock', count: filterCounts.in_stock },
    { id: 'low_stock', label: 'Low stock', count: filterCounts.low_stock },
    { id: 'out_of_stock', label: 'Out of stock', count: filterCounts.out_of_stock },
  ];

  const isInsideShelf = viewMode === 'shelves' && activeShelf !== null;
  const isShelvesGrid = viewMode === 'shelves' && activeShelf === null;

  const isPersistedShelf = (shelf: Shelf) => shelves.some((s) => s.id === shelf.id);

  const deleteShelfProductCount = deletingShelf
    ? shelfStats.get(deletingShelf.name.toLowerCase())?.productCount || 0
    : 0;

  return (
    <motion.div
      id="inventory-screen-view"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      className="w-full max-w-[430px] mx-auto flex flex-col"
      style={{
        paddingBottom: 'calc(5.75rem + var(--safe-area-bottom, env(safe-area-inset-bottom, 0px)))',
      }}
    >
      {/* Sticky Header */}
      <header
        id="page-header"
        className="sticky top-0 z-30 w-full bg-[#F7F9FB]/90 backdrop-blur-md border-b border-transparent select-none"
        style={{
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          paddingTop: 'var(--safe-area-top, env(safe-area-inset-top, 0px))',
        }}
      >
        <div className="px-5 pt-3 pb-3 space-y-3">
          {/* Top Row: Title (or Back + Shelf Name) & Segmented View Toggle */}
          {isInsideShelf && activeShelf ? (
            <div className="h-10 sm:h-11 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  id="btn-back-to-shelves"
                  type="button"
                  onClick={handleBackToShelves}
                  className="p-1.5 -ml-1.5 text-[#202522] hover:text-[#68716C] active:scale-95 transition-all cursor-pointer flex items-center justify-center rounded-full hover:bg-black/5 shrink-0 min-h-[40px] min-w-[40px]"
                  aria-label="Back to boxes"
                >
                  <ArrowLeft size={22} strokeWidth={2.2} />
                </button>
                <div className="min-w-0">
                  <h1
                    id="page-header-title"
                    className="text-[22px] sm:text-[24px] font-bold text-[#202522] tracking-[-0.02em] leading-tight truncate"
                  >
                    {activeShelf.name}
                  </h1>
                </div>
              </div>

              {isPersistedShelf(activeShelf) && (
                <div className="relative shrink-0">
                  <button
                    id="btn-active-shelf-menu"
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenMenuShelfId((prev) =>
                        prev === activeShelf.id ? null : activeShelf.id
                      );
                    }}
                    className="w-10 h-10 rounded-full hover:bg-black/5 text-[#202522] flex items-center justify-center cursor-pointer transition-colors"
                    aria-label="Box options"
                  >
                    <MoreVertical size={20} strokeWidth={2} />
                  </button>
                  <AnimatePresence>
                    {openMenuShelfId === activeShelf.id && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.95, y: -4 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95, y: -4 }}
                        transition={{ duration: 0.14 }}
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-0 mt-1 w-44 bg-white rounded-2xl border border-[#E1E6E2] shadow-[0_12px_28px_rgba(32,37,34,0.14)] py-1.5 z-40"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuShelfId(null);
                            setRenamingShelf(activeShelf);
                          }}
                          className="w-full px-3.5 py-2.5 text-[13.5px] font-medium text-[#202522] hover:bg-[#F4F6F4] flex items-center gap-2.5 cursor-pointer"
                        >
                          <Pencil size={15} className="text-[#68716C]" />
                          <span>Rename box</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuShelfId(null);
                            setDeletingShelf(activeShelf);
                          }}
                          className="w-full px-3.5 py-2.5 text-[13.5px] font-medium text-[#D94841] hover:bg-[#FDF0EE] flex items-center gap-2.5 cursor-pointer"
                        >
                          <Trash2 size={15} />
                          <span>Delete box</span>
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}
            </div>
          ) : (
            <div className="h-10 sm:h-11 flex items-center justify-between gap-3">
              <h1
                id="page-header-title"
                className="text-[26px] sm:text-[28px] font-bold text-[#202522] tracking-[-0.02em] text-left whitespace-nowrap shrink-0"
              >
                Inventory
              </h1>

              {/* Segmented View Toggle: Shelves | All */}
              <div
                role="tablist"
                aria-label="Inventory view"
                className="inline-flex items-center p-1 bg-white border border-[#E1E6E2] rounded-full shadow-2xs shrink-0"
              >
                {(['shelves', 'all'] as const).map((mode) => {
                  const isActive = viewMode === mode;
                  return (
                    <button
                      key={mode}
                      id={`inventory-view-${mode}`}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => handleSwitchMode(mode)}
                      className={`relative px-3.5 h-8 rounded-full text-[12.5px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        isActive ? 'text-white' : 'text-[#68716C] hover:text-[#202522]'
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="inventory-view-active-bg"
                          className="absolute inset-0 bg-[#2F7D32] rounded-full shadow-2xs"
                          transition={{ type: 'tween', ease: [0.25, 0.1, 0.25, 1], duration: 0.18 }}
                        />
                      )}
                      <span className="relative z-10">
                        {mode === 'shelves' ? 'Boxes' : 'All'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Search Bar (+ New Box button when viewing Boxes) */}
          <div className="flex items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-[#68716C]">
                <Search size={19} strokeWidth={2} />
              </div>
              <input
                id="inventory-search-input"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isShelvesGrid
                    ? 'Search boxes...'
                    : isInsideShelf && activeShelf
                    ? `Search in ${activeShelf.name}...`
                    : 'Search products...'
                }
                className={`w-full h-12 sm:h-12.5 pl-11.5 bg-white border border-[#E1E6E2] rounded-full text-[14.5px] text-[#202522] placeholder:text-[#68716C]/60 focus:outline-none focus:border-[#2F7D32] focus:ring-2 focus:ring-[#2F7D32]/25 shadow-[0_2px_6px_rgba(32,37,34,0.02)] transition-all ${
                  viewMode === 'all' ? 'pr-22' : 'pr-11'
                }`}
              />
              <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="w-7 h-7 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 flex items-center justify-center cursor-pointer transition-colors"
                    aria-label="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
                {viewMode === 'all' && (
                  <button
                    type="button"
                    id="inventory-search-category-filter-button"
                    onClick={() => setIsShelfFilterOpen(true)}
                    className={`w-9 h-9 rounded-full flex items-center justify-center transition-all cursor-pointer relative ${
                      selectedShelves.length > 0 || isShelfFilterOpen
                        ? 'bg-[#2F7D32] text-white shadow-xs'
                        : 'text-[#68716C] hover:text-[#202522] hover:bg-[#F2F4F2]'
                    }`}
                    aria-label="Filter by boxes"
                    title="Filter by boxes"
                  >
                    <SlidersHorizontal size={18} strokeWidth={2.3} />
                  </button>
                )}
              </div>
            </div>

            {isShelvesGrid && (
              <button
                id="btn-new-shelf"
                type="button"
                onClick={() => setIsCreateShelfOpen(true)}
                aria-label="New box"
                title="New box"
                className="h-12 sm:h-12.5 px-3.5 rounded-full bg-white/95 hover:bg-white active:scale-95 border border-[#E1E6E2] shadow-[0_2px_8px_rgba(32,37,34,0.06),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-sm text-[#202522] inline-flex items-center gap-1.5 cursor-pointer transition-all shrink-0"
              >
                <Plus size={16} strokeWidth={2.4} className="shrink-0" />
                <img
                  src={kraftBoxBack}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  decoding="sync"
                  className="w-[26px] h-[20px] object-contain pointer-events-none select-none shrink-0"
                />
              </button>
            )}
          </div>

          {/* Stock Status Filter Buttons (shown in All view & Inside-Shelf view) */}
          {!isShelvesGrid && (
            <nav
              aria-label="Stock status filters"
              className="grid grid-cols-[0.85fr_1.05fr_1.05fr_1.25fr] gap-1.5 sm:gap-2 w-full pt-0.5 pb-0.5 select-none"
            >
              {filters.map((filter) => {
                const isSelected = activeFilter === filter.id;
                return (
                  <button
                    key={filter.id}
                    id={`filter-${filter.id}`}
                    type="button"
                    onClick={() => setActiveFilter(filter.id)}
                    className="relative h-9.5 sm:h-10 px-1 sm:px-2 rounded-full text-[12px] min-[390px]:text-[12.5px] sm:text-[13px] font-medium whitespace-nowrap cursor-pointer flex items-center justify-center border border-[#E1E6E2] bg-white focus:outline-none"
                  >
                    {isSelected && (
                      <motion.div
                        layoutId="inventory-filter-active-pill"
                        className="absolute -inset-px bg-[#2F7D32] rounded-full shadow-xs"
                        transition={{
                          type: 'tween',
                          ease: [0.25, 0.1, 0.25, 1],
                          duration: 0.2,
                        }}
                      />
                    )}
                    <span
                      className={`relative z-10 transition-colors duration-150 text-center ${
                        isSelected
                          ? 'text-white font-semibold'
                          : 'text-[#68716C] hover:text-[#202522]'
                      }`}
                    >
                      {filter.label}
                    </span>
                  </button>
                );
              })}
            </nav>
          )}
        </div>
      </header>

      {/* Main Content */}
      {isShelvesGrid ? (
        /* ============ SHELVES FOLDER GRID VIEW ============ */
        <section aria-label="Boxes" className="px-5 pt-3.5">
          <div className="flex items-center justify-between gap-3 mb-2.5 px-0.5">
            <span className="text-[13.5px] font-bold text-[#202522] tabular-nums">
              {mergedShelves.length} {mergedShelves.length === 1 ? 'box' : 'boxes'}
            </span>
          </div>

          {mergedShelves.length === 0 ? (
            <div
              id="empty-shelves-state"
              className="py-10 sm:py-12 text-center my-2 flex flex-col items-center"
            >
              <Folder size={36} strokeWidth={1.5} className="text-[#68716C]/60 mb-2.5" />
              <h2 className="text-[14.5px] font-semibold text-[#202522] mb-1.5">
                No boxes yet
              </h2>
              <p className="text-[13.5px] leading-relaxed text-[#68716C] max-w-[260px] mx-auto mb-4">
                Create your first box to group your products.
              </p>
              <button
                type="button"
                onClick={() => setIsCreateShelfOpen(true)}
                className="h-10 px-4 bg-[#2F7D32] hover:bg-[#256B29] text-white text-[13.5px] font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Plus size={16} strokeWidth={2.4} />
                <span>Create box</span>
              </button>
            </div>
          ) : filteredShelves.length === 0 ? (
            <div className="py-10 text-center flex flex-col items-center">
              <SearchX size={34} strokeWidth={1.5} className="text-[#68716C]/60 mb-2.5" />
              <h2 className="text-[14px] font-semibold text-[#202522] mb-1">
                No matching boxes
              </h2>
              <p className="text-[13.5px] text-[#68716C] mb-4">
                No boxes matching &ldquo;{searchQuery}&rdquo;.
              </p>
              <button
                type="button"
                onClick={async () => {
                  const trimmed = searchQuery.trim();
                  if (!trimmed) return;
                  const ok = await onAddShelf(trimmed);
                  if (ok) setSearchQuery('');
                }}
                className="h-10 px-4 rounded-xl bg-[#2F7D32] text-white text-[13.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#256B29] transition-colors"
              >
                <FolderPlus size={15} />
                <span>Create &ldquo;{searchQuery.trim()}&rdquo;</span>
              </button>
            </div>
          ) : (
            <div id="shelves-grid-container" className="grid grid-cols-2 gap-x-3 gap-y-4 pt-1">
              {filteredShelves.map((shelf) => {
                const stats = shelfStats.get(shelf.name.toLowerCase()) || {
                  productCount: 0,
                  totalUnits: 0,
                  previewProducts: [] as Product[],
                };
                const menuOpen = openMenuShelfId === shelf.id;
                const persisted = isPersistedShelf(shelf);

                return (
                  <KraftBoxCard
                    key={shelf.id}
                    id={`shelf-card-${shelf.id}`}
                    name={shelf.name}
                    productCount={stats.productCount}
                    totalUnits={stats.totalUnits}
                    previewProducts={stats.previewProducts}
                    images={images}
                    onClick={() => handleOpenShelf(shelf)}
                    ariaLabel={`Open box ${shelf.name}`}
                    isElevated={menuOpen}
                    menuSlot={
                      persisted ? (
                        <div className="absolute top-0 right-0 z-30">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuShelfId((prev) =>
                                prev === shelf.id ? null : shelf.id
                              );
                            }}
                            className="w-8 h-8 rounded-full hover:bg-black/[0.06] text-[#68716C] hover:text-[#202522] flex items-center justify-center cursor-pointer transition-colors"
                            aria-label={`Options for ${shelf.name}`}
                          >
                            <MoreVertical size={16} strokeWidth={2} />
                          </button>

                          <AnimatePresence>
                            {menuOpen && (
                              <motion.div
                                initial={{ opacity: 0, scale: 0.94, y: -4 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.94, y: -4 }}
                                transition={{ duration: 0.14 }}
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 mt-1 w-36 bg-white rounded-2xl border border-[#E1E6E2] shadow-[0_12px_28px_rgba(32,37,34,0.14)] py-1.5 z-40"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuShelfId(null);
                                    setRenamingShelf(shelf);
                                  }}
                                  className="w-full px-3 py-2 text-[13px] font-medium text-[#202522] hover:bg-[#F4F6F4] flex items-center gap-2 cursor-pointer"
                                >
                                  <Pencil size={14} className="text-[#68716C]" />
                                  <span>Rename</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuShelfId(null);
                                    setDeletingShelf(shelf);
                                  }}
                                  className="w-full px-3 py-2 text-[13px] font-medium text-[#D94841] hover:bg-[#FDF0EE] flex items-center gap-2 cursor-pointer"
                                >
                                  <Trash2 size={14} />
                                  <span>Delete</span>
                                </button>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      ) : null
                    }
                  />
                );
              })}
            </div>
          )}
        </section>
      ) : (
        /* ============ PRODUCT LIST VIEW (ALL OR INSIDE A SHELF) ============ */
        <section aria-label="Product list" className="px-5 pt-3.5">
          {scopedProducts.length === 0 ? (
            <div
              id="empty-inventory-state"
              className="py-10 sm:py-12 text-center my-2 flex flex-col items-center"
            >
              <PackageOpen size={36} strokeWidth={1.5} className="text-[#68716C]/60 mb-2.5" />
              <h2 className="text-[14.5px] font-semibold text-[#202522] mb-1.5">
                {isInsideShelf && activeShelf
                  ? `No products in ${activeShelf.name} yet`
                  : 'No products yet'}
              </h2>
              <p className="text-[13.5px] leading-relaxed text-[#68716C] max-w-[260px] mx-auto mb-4">
                {isInsideShelf && activeShelf
                  ? 'Tap + below to add your first product directly into this box.'
                  : 'Add your first product to start managing your inventory.'}
              </p>
              <button
                type="button"
                onClick={handleOpenAddModal}
                className="h-10 px-4 bg-[#2F7D32] hover:bg-[#256B29] text-white text-[13.5px] font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Plus size={16} strokeWidth={2.4} />
                <span>
                  {isInsideShelf && activeShelf ? `Add to ${activeShelf.name}` : 'Add product'}
                </span>
              </button>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div
              id="empty-search-state"
              className="py-10 sm:py-12 text-center my-2 flex flex-col items-center"
            >
              <SearchX size={36} strokeWidth={1.5} className="text-[#68716C]/60 mb-2.5" />
              <h2 className="text-[14px] font-semibold text-[#202522] mb-1.5">
                No products found
              </h2>
              <p className="text-[14px] text-[#68716C] mb-5 max-w-[260px] mx-auto">
                {searchQuery
                  ? `No products matching "${searchQuery}" in this filter.`
                  : 'No products currently match this filter.'}
              </p>
              {(searchQuery || activeFilter !== 'all' || selectedShelves.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveFilter('all');
                    setSelectedShelves([]);
                  }}
                  className="h-10 px-4 bg-white border border-[#E1E6E2] text-[#202522] text-[14px] font-medium rounded-xl inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#F4F6F4] transition-colors"
                >
                  <span>Reset filters</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div
                id="inventory-total-count"
                className="flex items-center justify-between px-1 pt-0.5 pb-0.5"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[13.5px] font-bold text-[#202522] tabular-nums">
                    {filteredProducts.length}{' '}
                    {filteredProducts.length === 1 ? 'product' : 'products'}
                  </span>
                  {viewMode === 'all' && selectedShelves.length > 0 && (
                    <span className="text-[12px] text-[#68716C] truncate">
                      · {selectedShelves.join(', ')}
                    </span>
                  )}
                  {searchQuery && (
                    <span className="text-[12px] text-[#929A95] truncate">
                      matching &ldquo;{searchQuery}&rdquo;
                    </span>
                  )}
                </div>
              </div>

              <div id="products-list-container" className="space-y-3">
                {filteredProducts.map((product) => {
                  const isLowStock =
                    product.stock > 0 && product.stock <= product.lowStockThreshold;
                  const isOutOfStock = product.stock === 0;

                  return (
                    <div
                      key={product.id}
                      id={`product-card-${product.id}`}
                      onClick={() => handleOpenEditModal(product)}
                      className="group bg-white rounded-2xl border border-[#E1E6E2] hover:border-[#2F7D32]/50 shadow-2xs hover:shadow-xs transition-all cursor-pointer overflow-hidden flex items-stretch h-[104px] sm:h-[112px] active:scale-[0.995]"
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          handleOpenEditModal(product);
                        }
                      }}
                      aria-label={`View or edit ${product.name}`}
                    >
                      <div className="w-24 sm:w-28 h-full min-w-[96px] sm:min-w-[112px] max-w-[96px] sm:max-w-[112px] bg-[#FAFBFB] relative overflow-hidden flex-shrink-0 flex items-center justify-center border-r border-[#E1E6E2]/70">
                        <InventoryCardImage
                          src={product.imageUrl || images[product.id]}
                          alt={product.name}
                        />
                      </div>

                      <div className="p-3 sm:p-3.5 flex flex-col justify-between flex-1 min-w-0 h-full overflow-hidden">
                        <div className="min-w-0">
                          <h3
                            className="text-[14.5px] sm:text-[15.5px] font-semibold text-[#202522] leading-snug truncate"
                            title={product.name}
                          >
                            {product.name}
                          </h3>
                          {product.category ? (
                            <p className="text-[12px] text-[#68716C] truncate mt-0.5">
                              {product.category}
                            </p>
                          ) : (
                            <p
                              className="text-[12px] text-transparent select-none mt-0.5"
                              aria-hidden="true"
                            >
                              &nbsp;
                            </p>
                          )}
                        </div>

                        <div className="flex items-baseline justify-between gap-x-2 pt-1 mt-auto">
                          <span className="text-[15.5px] sm:text-[17px] font-bold text-[#202522] tabular-nums shrink-0">
                            {formatCurrency(product.price)}
                          </span>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[11.5px] sm:text-[12px] text-[#68716C] tabular-nums font-medium">
                              {product.stock} {product.stock === 1 ? 'unit' : 'units'}
                            </span>

                            {isOutOfStock ? (
                              <span className="text-[10.5px] font-semibold text-[#D94841]">
                                · Out
                              </span>
                            ) : isLowStock ? (
                              <span className="text-[10.5px] font-semibold text-[#B87A1B]">
                                · Low
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Floating Add Action Button (always adds a product; pre-fills active shelf when inside one) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            id="inventory-fab-portal-container"
            className="fixed left-0 right-0 z-40 flex justify-center pointer-events-none"
            style={{
              bottom: 'calc(5.75rem + var(--safe-area-bottom, env(safe-area-inset-bottom, 0px)))',
            }}
          >
            <div className="w-full max-w-[430px] px-5 flex justify-end pointer-events-auto">
              <motion.button
                id="btn-add-product-fab"
                type="button"
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.85 }}
                transition={{ duration: 0.15, ease: 'easeOut' }}
                whileTap={{ scale: 0.92 }}
                whileHover={{ scale: 1.05 }}
                onClick={handleOpenAddModal}
                className="w-13 h-13 sm:w-14 sm:h-14 rounded-full bg-[#2F7D32] hover:bg-[#256B29] active:bg-[#1E5A22] text-white flex items-center justify-center shadow-[0_6px_22px_rgba(47,125,50,0.4)] transition-colors cursor-pointer border border-white/20 focus-visible:outline-none focus:ring-2 focus:ring-[#2F7D32] focus:ring-offset-2"
                aria-label={
                  isInsideShelf && activeShelf
                    ? `Add product to ${activeShelf.name}`
                    : 'Add product'
                }
                title={
                  isInsideShelf && activeShelf
                    ? `Add product to ${activeShelf.name}`
                    : 'Add product'
                }
              >
                <Plus size={26} strokeWidth={2.4} />
              </motion.button>
            </div>
          </div>,
          document.body
        )}

      {/* Shelf Multi-Select Filter Modal (All view) */}
      <AnimatePresence>
        {isShelfFilterOpen && (
          <div
            id="inventory-category-modal-overlay"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs select-none"
            onClick={() => setIsShelfFilterOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 12 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl border border-[#DEE3DE] flex flex-col max-h-[80vh]"
            >
              <div className="flex items-center justify-between pb-3.5 border-b border-[#F0F2F0]">
                <div>
                  <h3 className="text-[17px] font-bold text-[#202522]">Filter by box</h3>
                  <p className="text-[12px] text-[#68716C] mt-0.5">
                    Select one or more boxes
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsShelfFilterOpen(false)}
                  className="w-9 h-9 rounded-full bg-[#F2F4F2] hover:bg-[#E5E9E5] text-[#202522] flex items-center justify-center transition-colors cursor-pointer"
                  aria-label="Close box filter"
                >
                  <X size={17} strokeWidth={2.2} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto py-3 space-y-1.5 pr-1 max-h-[55vh]">
                <button
                  type="button"
                  onClick={() => setSelectedShelves([])}
                  className={`w-full px-3.5 py-2.5 rounded-2xl text-[13.5px] font-medium transition-all cursor-pointer flex items-center justify-between ${
                    selectedShelves.length === 0
                      ? 'bg-[#2F7D32] text-white font-semibold shadow-xs'
                      : 'bg-[#F7F9FB] hover:bg-[#F2F4F2] text-[#202522] border border-[#DEE3DE]/60'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                        selectedShelves.length === 0
                          ? 'bg-white text-[#2F7D32]'
                          : 'border border-[#DEE3DE] bg-white'
                      }`}
                    >
                      {selectedShelves.length === 0 && <Check size={13} strokeWidth={3} />}
                    </div>
                    <span>All boxes</span>
                  </div>
                  <span
                    className={`text-[12px] tabular-nums font-semibold ${
                      selectedShelves.length === 0 ? 'text-white/90' : 'text-[#68716C]'
                    }`}
                  >
                    {products.length}
                  </span>
                </button>

                {mergedShelves.map((shelf) => {
                  const count = shelfStats.get(shelf.name.toLowerCase())?.productCount || 0;
                  const isSelected = selectedShelves.some(
                    (c) => c.toLowerCase() === shelf.name.toLowerCase()
                  );
                  return (
                    <button
                      key={shelf.id}
                      type="button"
                      onClick={() => handleToggleShelfFilter(shelf.name)}
                      className={`w-full px-3.5 py-2.5 rounded-2xl text-[13.5px] font-medium transition-all cursor-pointer flex items-center justify-between ${
                        isSelected
                          ? 'bg-[#2F7D32] text-white font-semibold shadow-xs'
                          : 'bg-[#F7F9FB] hover:bg-[#F2F4F2] text-[#202522] border border-[#DEE3DE]/60'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'bg-white text-[#2F7D32]'
                              : 'border border-[#DEE3DE] bg-white'
                          }`}
                        >
                          {isSelected && <Check size={13} strokeWidth={3} />}
                        </div>
                        <span className="truncate">{shelf.name}</span>
                      </div>
                      <span
                        className={`text-[12px] tabular-nums font-semibold shrink-0 ml-2 ${
                          isSelected ? 'text-white/90' : 'text-[#68716C]'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-[#F0F2F0] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[12px] text-[#68716C] truncate">
                    {selectedShelves.length === 0
                      ? 'Showing all boxes'
                      : `${selectedShelves.length} selected`}
                  </span>
                  {selectedShelves.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedShelves([])}
                      className="text-[12px] font-medium text-[#68716C] hover:text-[#202522] hover:underline cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setIsShelfFilterOpen(false)}
                  className="px-5 py-2 rounded-full bg-[#2F7D32] hover:bg-[#256B29] active:bg-[#1E5A22] text-white text-[13px] font-bold shadow-[0_4px_14px_rgba(47,125,50,0.2)] transition-all cursor-pointer shrink-0"
                >
                  Done
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Create Shelf Modal */}
      <ShelfFormModal
        isOpen={isCreateShelfOpen}
        mode="create"
        existingShelves={mergedShelves}
        onClose={() => setIsCreateShelfOpen(false)}
        onSubmit={onAddShelf}
      />

      {/* Rename Shelf Modal */}
      <ShelfFormModal
        isOpen={Boolean(renamingShelf)}
        mode="rename"
        initialName={renamingShelf?.name || ''}
        editingShelfId={renamingShelf?.id}
        existingShelves={mergedShelves}
        onClose={() => setRenamingShelf(null)}
        onSubmit={(newName) =>
          renamingShelf ? onRenameShelf(renamingShelf.id, newName) : false
        }
      />

      {/* Delete Shelf Modal */}
      <DeleteShelfModal
        isOpen={Boolean(deletingShelf)}
        shelf={deletingShelf}
        productCount={deleteShelfProductCount}
        otherShelves={mergedShelves.filter((s) => s.id !== deletingShelf?.id)}
        onClose={() => setDeletingShelf(null)}
        onConfirmDelete={onDeleteShelf}
      />

      {/* Product Detail / Edit Modal */}
      <ProductDetailModal
        isOpen={isModalOpen}
        product={selectedProduct}
        initialSku={dynamicInitialSku || initialSku}
        defaultShelf={activeShelf?.name}
        shelves={mergedShelves}
        products={products}
        currencySymbol={currencySymbol}
        onClose={() => {
          setIsModalOpen(false);
          setDynamicInitialSku('');
        }}
        onSave={handleSaveProduct}
        onDelete={onDeleteProduct}
      />
    </motion.div>
  );
};
