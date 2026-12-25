import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { X, Trash2, AlertCircle, Camera, Check, ChevronDown, ScanLine, Loader2, Upload, Plus } from 'lucide-react';
import { Product, Shelf, StockMovement, StockMovementReason } from '../types';
import { toast } from 'sonner';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import {
  getProductImage,
  saveProductImage,
  deleteProductImage,
  compressImage,
} from '../utils/imageStorage';
import { generateEntityId } from '../utils/idGenerator';
import { getStockMovementsByProduct } from '../services/storageService';
import { formatPHTTimestamp } from '../utils/philippineDate';
import { parseStrictCashAmount, roundMoney } from '../utils/currency';

const MOVEMENT_REASON_LABELS: Record<StockMovementReason, string> = {
  initial: 'Initial stock',
  restock: 'Restock',
  adjustment: 'Adjustment',
  sale: 'Sale',
  void: 'Void restore',
  product_deleted: 'Deleted',
};

interface ProductDetailModalProps {
  isOpen: boolean;
  product: Product | null; // null means adding a new product
  initialSku?: string;
  defaultShelf?: string;
  shelves?: Shelf[];
  products?: Product[];
  currencySymbol?: string;
  onClose: () => void;
  onSave: (product: Product) => boolean | Promise<boolean> | void;
  onDelete?: (productId: string) => boolean | Promise<boolean> | void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  isOpen,
  product,
  initialSku,
  defaultShelf,
  shelves = [],
  products = [],
  currencySymbol = '₱',
  onClose,
  onSave,
  onDelete,
}) => {
  const isEditing = Boolean(product);

  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [price, setPrice] = useState('');
  const [originalPrice, setOriginalPrice] = useState('');
  const [stock, setStock] = useState('');
  const [threshold, setThreshold] = useState('5');
  const [sku, setSku] = useState('');
  const [isBarcodeScannerOpen, setIsBarcodeScannerOpen] = useState(false);
  const [isCategoryOpen, setIsCategoryOpen] = useState(false);
  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);
  const [error, setError] = useState('');

  // Offline Image State
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [hasImageChanged, setHasImageChanged] = useState<boolean>(false);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [isCompressingImage, setIsCompressingImage] = useState<boolean>(false);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [isLoadingMovements, setIsLoadingMovements] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const productRef = useRef<Product | null>(product);
  productRef.current = product;
  const productsRef = useRef<Product[]>(products);
  productsRef.current = products;

  // Live list of existing shelves (from shelves store + products + General fallback)
  const shelfNames = useMemo(() => {
    const byKey = new Map<string, string>();
    const addName = (raw?: string) => {
      const clean = (raw || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!byKey.has(key)) {
        byKey.set(key, clean);
      }
    };
    shelves.forEach((s) => addName(s.name));
    products.forEach((p) => addName(p.category || 'General'));
    if (defaultShelf) addName(defaultShelf);
    addName('General');
    return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
  }, [shelves, products, defaultShelf]);

  const trimmedCategory = category.trim();
  const hasExactShelfMatch = useMemo(() => {
    if (!trimmedCategory) return true;
    const lower = trimmedCategory.toLowerCase();
    return shelfNames.some((s) => s.toLowerCase() === lower);
  }, [shelfNames, trimmedCategory]);

  const filteredShelfNames = useMemo(() => {
    if (!trimmedCategory || hasExactShelfMatch) return shelfNames;
    const lower = trimmedCategory.toLowerCase();
    return shelfNames.filter((s) => s.toLowerCase().includes(lower));
  }, [shelfNames, trimmedCategory, hasExactShelfMatch]);

  const productId = product?.id ?? null;

  useEffect(() => {
    if (!isOpen) {
      setIsConfirmDeleteOpen(false);
      return;
    }
    const currentProduct = productRef.current;
    const currentProducts = productsRef.current;

    if (currentProduct) {
      setName(currentProduct.name);
      setCategory(currentProduct.category);
      setPrice(currentProduct.price.toString());
      setOriginalPrice(
        typeof currentProduct.originalPrice === 'number' && !isNaN(currentProduct.originalPrice)
          ? currentProduct.originalPrice.toString()
          : ''
      );
      setStock(currentProduct.stock.toString());
      setThreshold(currentProduct.lowStockThreshold.toString());
      setSku(currentProduct.sku || '');
      setError('');
      setIsCategoryOpen(false);
      setIsConfirmDeleteOpen(false);
      setHasImageChanged(false);

      if (currentProduct.imageUrl) {
        setImagePreview(currentProduct.imageUrl);
      } else {
        getProductImage(currentProduct.id).then((stored) => {
          setImagePreview(stored || null);
        });
      }
    } else {
      const cleanInitSku = initialSku ? initialSku.trim().toLowerCase() : '';
      const matched = cleanInitSku
        ? currentProducts.find(
            (p) =>
              (p.sku && p.sku.trim().toLowerCase() === cleanInitSku) ||
              p.id.toLowerCase() === cleanInitSku
          )
        : null;

      if (matched) {
        setName(matched.name);
        setCategory(matched.category);
        setPrice(matched.price.toString());
        setOriginalPrice(
          typeof matched.originalPrice === 'number' && !isNaN(matched.originalPrice)
            ? matched.originalPrice.toString()
            : ''
        );
        setStock(matched.stock.toString());
        setThreshold(matched.lowStockThreshold.toString());
        setSku(matched.sku || initialSku || '');
        if (matched.imageUrl) {
          setImagePreview(matched.imageUrl);
        } else {
          getProductImage(matched.id).then((stored) => {
            setImagePreview(stored || null);
          });
        }
      } else {
        setName('');
        setCategory(defaultShelf?.trim() || 'General');
        setPrice('');
        setOriginalPrice('');
        setStock('');
        setThreshold('5');
        setSku(initialSku || '');
        setImagePreview(null);
      }
      setError('');
      setIsCategoryOpen(false);
      setIsConfirmDeleteOpen(false);
      setHasImageChanged(false);
    }
  }, [isOpen, productId, initialSku, defaultShelf]);

  useEffect(() => {
    if (!isConfirmDeleteOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsConfirmDeleteOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isConfirmDeleteOpen]);

  // Load newest-first stock movement history when editing an existing product
  useEffect(() => {
    if (!isOpen || !product?.id) {
      setStockMovements([]);
      setIsLoadingMovements(false);
      return;
    }

    let cancelled = false;
    setIsLoadingMovements(true);
    getStockMovementsByProduct(product.id)
      .then((items) => {
        if (!cancelled) {
          setStockMovements(items);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStockMovements([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingMovements(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, product?.id]);

  // Open native camera outside the app
  const triggerCamera = () => {
    if (cameraInputRef.current) {
      cameraInputRef.current.value = '';
      cameraInputRef.current.click();
    }
  };

  // Called when a photo is taken using the device camera outside the app
  const handleCameraCaptureChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      handleProcessFile(file);
    }
  };

  const handleProcessFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setError('Please upload a valid image file (PNG, JPG, WebP)');
      return;
    }

    try {
      setIsCompressingImage(true);
      setError('');
      const compressedDataUrl = await compressImage(file, 400, 0.82);
      setImagePreview(compressedDataUrl);
      setHasImageChanged(true);
    } catch {
      setError('Failed to process image. Please try another photo.');
    } finally {
      setIsCompressingImage(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleProcessFile(e.dataTransfer.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
  };

  // Detect if an existing product matches the entered barcode or name when adding a new product
  const matchingExistingProduct = useMemo(() => {
    if (isEditing) return null;
    const cleanName = name.trim().toLowerCase();
    const cleanSku = sku.trim().toLowerCase();

    if (!cleanName && !cleanSku) return null;

    return (
      products.find((p) => {
        const matchesSku = Boolean(cleanSku && p.sku && p.sku.trim().toLowerCase() === cleanSku);
        const matchesName = Boolean(cleanName && p.name.trim().toLowerCase() === cleanName);
        return matchesSku || matchesName;
      }) || null
    );
  }, [products, isEditing, name, sku]);

  // Detect if user is editing a product and collides with another product's SKU or name
  const duplicateConflict = useMemo(() => {
    if (!isEditing || !product) return null;
    const cleanName = name.trim().toLowerCase();
    const cleanSku = sku.trim().toLowerCase();

    if (!cleanName && !cleanSku) return null;

    return (
      products.find((p) => {
        if (p.id === product.id) return false;
        const matchesSku = Boolean(cleanSku && p.sku && p.sku.trim().toLowerCase() === cleanSku);
        const matchesName = Boolean(cleanName && p.name.trim().toLowerCase() === cleanName);
        return matchesSku || matchesName;
      }) || null
    );
  }, [products, isEditing, product, name, sku]);

  const handleBarcodeScanned = (scannedCode: string) => {
    const clean = scannedCode.trim();
    setSku(clean);
    if (!product && products.length > 0) {
      const matched = products.find(
        (p) =>
          (p.sku && p.sku.trim().toLowerCase() === clean.toLowerCase()) ||
          p.id.toLowerCase() === clean.toLowerCase() ||
          p.name.trim().toLowerCase() === clean.toLowerCase()
      );
      if (matched) {
        setName(matched.name);
        setCategory(matched.category);
        setPrice(matched.price.toString());
        setOriginalPrice(
          typeof matched.originalPrice === 'number' && !isNaN(matched.originalPrice)
            ? matched.originalPrice.toString()
            : ''
        );
        setStock(matched.stock.toString());
        setThreshold(matched.lowStockThreshold.toString());
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Product name is required');
      return;
    }
    const numPrice = parseStrictCashAmount(price);
    if (numPrice === null) {
      setError('Please enter a valid sell price (up to 2 decimal places)');
      return;
    }
    const trimmedOriginalPrice = originalPrice.trim();
    let numOriginalPrice: number | undefined;
    if (trimmedOriginalPrice !== '') {
      const parsedOriginal = parseStrictCashAmount(trimmedOriginalPrice);
      if (parsedOriginal === null) {
        setError('Please enter a valid original price (up to 2 decimal places)');
        return;
      }
      numOriginalPrice = parsedOriginal;
    }
    const trimmedStock = stock.trim();
    if (!/^\d+$/.test(trimmedStock)) {
      setError('Please enter a valid whole-number stock quantity');
      return;
    }
    const numStock = parseInt(trimmedStock, 10);
    const trimmedThreshold = threshold.trim();
    let numThreshold = 5;
    if (trimmedThreshold !== '') {
      if (!/^\d+$/.test(trimmedThreshold)) {
        setError('Please enter a valid low stock alert threshold');
        return;
      }
      numThreshold = parseInt(trimmedThreshold, 10);
    }

    // If editing, prevent conflicting with another product's barcode or name
    if (isEditing && duplicateConflict) {
      const isSkuConflict = Boolean(
        duplicateConflict.sku &&
          duplicateConflict.sku.trim().toLowerCase() === sku.trim().toLowerCase()
      );
      setError(
        `Another product "${duplicateConflict.name}" already uses this ${
          isSkuConflict ? 'barcode' : 'name'
        }. Barcodes and product names must be unique.`
      );
      return;
    }

    // If adding a product that matches an existing product in inventory, update the old one's ID
    const targetId = product
      ? product.id
      : matchingExistingProduct
      ? matchingExistingProduct.id
      : generateEntityId('prod');

    const savedProduct: Product = {
      id: targetId,
      name: trimmedName,
      category: category.trim() || (matchingExistingProduct?.category || 'General'),
      price: numPrice,
      originalPrice: numOriginalPrice,
      stock: numStock,
      lowStockThreshold: isNaN(numThreshold) ? 5 : numThreshold,
      sku: sku.trim() || undefined,
      imageUrl: imagePreview || undefined,
    };

    const didSave = await onSave(savedProduct);
    if (didSave === false) {
      return;
    }

    // Persist or delete image in offline IndexedDB only after product record persists
    if (!imagePreview) {
      deleteProductImage(targetId).catch((err) =>
        console.error('Failed to delete product image from IDB:', err)
      );
    } else if (hasImageChanged) {
      saveProductImage(targetId, imagePreview).catch((err) => {
        console.error('Failed to save product image to IndexedDB:', err);
        toast.error('Could not save product photo to offline storage.');
      });
    }

    onClose();
  };

  const handleDelete = async () => {
    if (product && onDelete) {
      const didDelete = await onDelete(product.id);
      if (didDelete === false) {
        setIsConfirmDeleteOpen(false);
        return;
      }
      deleteProductImage(product.id).catch((err) =>
        console.error('Failed to delete image on product delete:', err)
      );
      setIsConfirmDeleteOpen(false);
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          id="product-modal-backdrop"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#252825]/40 backdrop-blur-xs p-0 sm:p-4"
        >
          {/* Backdrop Click Dismiss */}
          <div
            className="absolute inset-0"
            onClick={onClose}
            aria-hidden="true"
          />

          <motion.div
            id="product-modal-sheet"
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-[430px] bg-white rounded-t-[32px] sm:rounded-[28px] border border-[#E1E6E2] shadow-[0_12px_40px_rgba(32,37,34,0.12)] max-h-[90dvh] flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-6 pt-5 pb-4 border-b border-[#E1E6E2] flex items-center justify-between">
              <div>
                <h2
                  id="product-modal-title"
                  className="text-[20px] font-bold text-[#202522]"
                >
                  {isEditing ? 'Edit product' : 'Add product'}
                </h2>
                <p className="text-[13px] text-[#68716C] mt-0.5">
                  {isEditing ? 'Update stock levels or product details' : 'Enter product details to add to inventory'}
                </p>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-full bg-white border border-[#E1E6E2] flex items-center justify-center text-[#68716C] hover:text-[#202522] transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-4">
              {error && (
                <div className="p-3 bg-[#FDF0EE] border border-[#FADCDA] rounded-xl text-[13px] text-[#202522] flex items-center gap-2">
                  <AlertCircle size={16} className="text-[#D94841] flex-shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* Product Photo Upload / Drag & Drop with Instant Preview */}
              <div id="product-photo-upload-section">
                <label className="block text-[13px] font-medium text-[#202522] mb-1.5">
                  Product photo
                </label>

                {/* Direct native camera input (outside the app) */}
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleCameraCaptureChange}
                  className="hidden"
                  id="input-product-camera-capture"
                />

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      handleProcessFile(e.target.files[0]);
                    }
                  }}
                  className="hidden"
                  id="input-product-image"
                />

                {imagePreview ? (
                  <div className="relative w-48 h-48 aspect-square flex-shrink-0 mt-2">
                    <div className="w-full h-full rounded-2xl overflow-hidden border border-[#E1E6E2] bg-[#FAFBFB] shadow-2xs">
                      <img
                        src={imagePreview}
                        alt="Product preview"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = product?.id || matchingExistingProduct?.id;
                        if (targetId) {
                          deleteProductImage(targetId).catch((err) =>
                            console.error('Failed to delete image on recycle click:', err)
                          );
                        }
                        setImagePreview(null);
                        setHasImageChanged(true);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                        if (cameraInputRef.current) cameraInputRef.current.value = '';
                      }}
                      className="absolute top-0 right-0 -translate-y-1/2 translate-x-1/2 w-8 h-8 rounded-full bg-white hover:bg-[#D94841] text-[#D94841] hover:text-white border border-[#E1E6E2] hover:border-[#D94841] flex items-center justify-center transition-all cursor-pointer shadow-md z-10 active:scale-95"
                      title="Delete photo"
                      aria-label="Delete photo"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ) : (
                  <div
                    onDrop={handleDrop}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    className={`relative w-48 h-48 aspect-square border-2 border-dashed rounded-2xl p-3 flex flex-col items-center justify-center text-center transition-all ${
                      isDraggingOver
                        ? 'border-[#2F7D32] bg-[#E8F3E8]'
                        : 'border-[#E1E6E2] bg-[#FAFBFB]'
                    }`}
                  >
                    {isCompressingImage ? (
                      <div className="flex flex-col items-center gap-2 py-3 text-[#2F7D32]">
                        <Loader2 size={22} className="animate-spin" />
                        <span className="text-[12px] font-medium">Optimizing...</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-2.5 w-full">
                        <button
                          type="button"
                          onClick={triggerCamera}
                          className="w-36 h-9.5 px-3 rounded-xl bg-[#2F7D32] hover:bg-[#256B29] active:bg-[#1E5A22] text-white text-[12.5px] font-medium flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer shadow-2xs whitespace-nowrap"
                        >
                          <Camera size={15} strokeWidth={2.2} />
                          <span>Take picture</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="w-36 h-9.5 px-3 rounded-xl bg-white hover:bg-[#E8F3E8]/30 text-[#2F7D32] border border-[#2F7D32]/40 hover:border-[#2F7D32] text-[12.5px] font-medium flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer shadow-2xs whitespace-nowrap"
                        >
                          <Upload size={15} strokeWidth={2.2} />
                          <span>Upload image</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Product Name */}
              <div>
                <label
                  htmlFor="input-product-name"
                  className="block text-[13px] font-medium text-[#202522] mb-1.5"
                >
                  Product name
                </label>
                <input
                  id="input-product-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Canned Sardines 155g"
                  className="w-full h-12 px-3.5 bg-white border border-[#E1E6E2] rounded-xl text-[15px] text-[#202522] placeholder:text-[#68716C]/50 focus:outline-none focus:border-[#2F7D32] focus:ring-1 focus:ring-[#2F7D32]"
                  autoFocus
                />
              </div>

              {/* Shelf / Folder */}
              <div>
                <label
                  htmlFor="input-product-category"
                  className="block text-[13px] font-medium text-[#202522] mb-1.5"
                >
                  Box
                </label>
                <div id="product-category-container" className="relative">
                  <input
                    id="input-product-category"
                    type="text"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={isCategoryOpen}
                    aria-controls="product-shelf-listbox"
                    value={category}
                    onFocus={() => setIsCategoryOpen(true)}
                    onChange={(e) => {
                      setCategory(e.target.value);
                      setIsCategoryOpen(true);
                    }}
                    placeholder="Type a box or brand (e.g. Nestlé)"
                    autoComplete="off"
                    className="w-full h-12 pl-3.5 pr-16 bg-white border border-[#E1E6E2] rounded-xl text-[15px] text-[#202522] placeholder:text-[#68716C]/50 focus:outline-none focus:border-[#2F7D32] focus:ring-1 focus:ring-[#2F7D32] transition-colors"
                  />
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                    {category.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setCategory('');
                          setIsCategoryOpen(true);
                        }}
                        aria-label="Clear box"
                        className="w-7 h-7 rounded-full flex items-center justify-center text-[#68716C] hover:bg-[#F2F4F2] hover:text-[#202522] cursor-pointer transition-colors"
                      >
                        <X size={14} strokeWidth={2.2} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsCategoryOpen((v) => !v)}
                      aria-label={isCategoryOpen ? 'Close box list' : 'Open box list'}
                      className="w-7 h-7 rounded-full flex items-center justify-center text-[#68716C] hover:bg-[#F2F4F2] hover:text-[#202522] cursor-pointer transition-colors"
                    >
                      <ChevronDown
                        size={17}
                        strokeWidth={2.2}
                        className={`transition-transform duration-200 ${isCategoryOpen ? 'rotate-180' : ''}`}
                      />
                    </button>
                  </div>
                  <AnimatePresence>
                    {isCategoryOpen && (
                      <>
                        <div
                          className="fixed inset-0 z-10"
                          onClick={() => setIsCategoryOpen(false)}
                          aria-hidden="true"
                        />
                        <motion.ul
                          id="product-shelf-listbox"
                          role="listbox"
                          aria-label="Product box"
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.16, ease: 'easeOut' }}
                          className="absolute z-20 left-0 right-0 mt-2 bg-white border border-[#E1E6E2] rounded-xl shadow-[0_12px_32px_rgba(32,37,34,0.14)] py-1.5 max-h-64 overflow-y-auto"
                        >
                          {trimmedCategory && !hasExactShelfMatch && (
                            <li className="border-b border-[#F0F2F0] mb-1 pb-1">
                              <button
                                type="button"
                                role="option"
                                aria-selected={false}
                                onClick={() => {
                                  setCategory(trimmedCategory);
                                  setIsCategoryOpen(false);
                                }}
                                className="w-full flex items-center gap-2 px-3.5 py-2.5 text-[14.5px] font-medium text-[#2F7D32] hover:bg-[#E8F3E8] cursor-pointer transition-colors text-left"
                              >
                                <Plus size={16} strokeWidth={2.5} className="flex-shrink-0" />
                                <span className="truncate">
                                  Create box &ldquo;{trimmedCategory}&rdquo;
                                </span>
                              </button>
                            </li>
                          )}
                          {filteredShelfNames.map((shelfName) => {
                            const selected =
                              shelfName.toLowerCase() === trimmedCategory.toLowerCase();
                            return (
                              <li key={shelfName}>
                                <button
                                  type="button"
                                  role="option"
                                  aria-selected={selected}
                                  onClick={() => {
                                    setCategory(shelfName);
                                    setIsCategoryOpen(false);
                                  }}
                                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-[15px] cursor-pointer transition-colors ${
                                    selected
                                      ? 'bg-[#E8F3E8] text-[#202522] font-semibold'
                                      : 'text-[#202522] hover:bg-[#F4F6F4]'
                                  }`}
                                >
                                  <span className="truncate">{shelfName}</span>
                                  {selected && (
                                    <Check size={17} strokeWidth={2.5} className="text-[#2F7D32] flex-shrink-0" />
                                  )}
                                </button>
                              </li>
                            );
                          })}
                          {filteredShelfNames.length === 0 && (
                            <li className="px-3.5 py-2.5 text-[13px] text-[#68716C]">
                              No matching boxes. Tap above to create it.
                            </li>
                          )}
                        </motion.ul>
                      </>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              {/* Original Price & Sell Price */}
              <div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-baseline justify-between mb-1.5">
                      <label
                        htmlFor="input-product-original-price"
                        className="text-[12.5px] sm:text-[13px] font-medium text-[#202522] truncate"
                      >
                        Original price ({currencySymbol})
                      </label>
                      <span className="text-[10.5px] font-normal text-[#68716C] shrink-0 ml-1">
                        Optional
                      </span>
                    </div>
                    <input
                      id="input-product-original-price"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={originalPrice}
                      onChange={(e) => setOriginalPrice(e.target.value)}
                      placeholder="0.00"
                      className="w-full h-12 px-3.5 bg-white border border-[#E1E6E2] rounded-xl text-[15px] text-[#202522] placeholder:text-[#68716C]/50 focus:outline-none focus:border-[#2F7D32] focus:ring-1 focus:ring-[#2F7D32] tabular-nums"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="input-product-price"
                      className="block text-[13px] font-medium text-[#202522] mb-1.5"
                    >
                      Sell price ({currencySymbol})
                    </label>
                    <input
                      id="input-product-price"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      placeholder="0.00"
                      className="w-full h-12 px-3.5 bg-white border border-[#E1E6E2] rounded-xl text-[15px] text-[#202522] placeholder:text-[#68716C]/50 focus:outline-none focus:border-[#2F7D32] focus:ring-1 focus:ring-[#2F7D32] tabular-nums"
                    />
                  </div>
                </div>

                {(() => {
                  const origVal = parseStrictCashAmount(originalPrice);
                  const sellVal = parseStrictCashAmount(price);
                  if (origVal !== null && sellVal !== null) {
                    const diff = roundMoney(sellVal - origVal);
                    const pct = sellVal > 0 ? Math.round((diff / sellVal) * 100) : 0;
                    return (
                      <p
                        className={`text-[11.5px] mt-1.5 tabular-nums font-medium ${
                          diff >= 0 ? 'text-[#2F7D32]' : 'text-[#D94841]'
                        }`}
                      >
                        {diff >= 0 ? 'Profit' : 'Loss'}:{' '}
                        {diff < 0 ? '-' : ''}{currencySymbol}{Math.abs(diff).toLocaleString('en-PH', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        per item{sellVal > 0 ? ` (${pct}%)` : ''}
                      </p>
                    );
                  }
                  return null;
                })()}
              </div>

              {/* Stock & Low Stock Threshold */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="input-product-stock"
                    className="block text-[13px] font-medium text-[#202522] mb-1.5"
                  >
                    Stock (units)
                  </label>
                  <input
                    id="input-product-stock"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={stock}
                    onChange={(e) => setStock(e.target.value)}
                    placeholder="0"
                    className="w-full h-12 px-3.5 bg-white border border-[#E1E6E2] rounded-xl text-[15px] text-[#202522] placeholder:text-[#68716C]/50 focus:outline-none focus:border-[#2F7D32] focus:ring-1 focus:ring-[#2F7D32] tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="input-product-threshold"
                    className="block text-[13px] font-medium text-[#202522] mb-1.5"
                  >
                    Low stock alert at
                  </label>
                  <input
                    id="input-product-threshold"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={threshold}
                    onChange={(e) => setThreshold(e.target.value)}
                    placeholder="5"
                    className="w-full h-12 px-3.5 bg-white border border-[#E1E6E2] rounded-xl text-[15px] text-[#202522] placeholder:text-[#68716C]/50 focus:outline-none focus:border-[#2F7D32] focus:ring-1 focus:ring-[#2F7D32] tabular-nums"
                  />
                </div>
              </div>

              {/* SKU / Barcode */}
              <div>
                <div>
                  <div className="flex items-baseline justify-between mb-1.5">
                    <label
                      htmlFor="input-product-sku"
                      className="text-[12.5px] sm:text-[13px] font-medium text-[#202522] truncate"
                    >
                      SKU / Barcode
                    </label>
                    <span className="text-[10.5px] font-normal text-[#68716C] shrink-0 ml-1">
                      Optional
                    </span>
                  </div>
                  <div className="relative flex items-center">
                    <input
                      id="input-product-sku"
                      type="text"
                      value={sku}
                      readOnly
                      onClick={() => setIsBarcodeScannerOpen(true)}
                      placeholder="Scan to add"
                      className="w-full h-12 pl-3.5 pr-10 bg-[#FAFBFB] hover:bg-[#F4F6F4] border border-[#E1E6E2] rounded-xl text-[14px] text-[#202522] placeholder:text-[#68716C]/60 cursor-pointer focus:outline-none focus:border-[#2F7D32] focus:ring-1 focus:ring-[#2F7D32] select-none transition-colors font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setIsBarcodeScannerOpen(true)}
                      className="absolute right-2 text-[#2F7D32] hover:bg-[#2F7D32]/10 p-1.5 rounded-lg transition-colors cursor-pointer"
                      title="Scan barcode with camera or upload"
                    >
                      <ScanLine size={19} strokeWidth={2.3} />
                    </button>
                  </div>
                </div>
              </div>

              {/* Existing product detection notice */}
              {matchingExistingProduct && !isEditing && (
                <div className="p-3.5 bg-[#E8F3E8] border border-[#81B783] rounded-xl flex items-start gap-2.5 text-[13px] text-[#1E5A22]">
                  <AlertCircle size={18} className="shrink-0 mt-0.5 text-[#2F7D32]" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-[#1F3328]">Existing product detected</p>
                      <button
                        type="button"
                        onClick={() => {
                          setName(matchingExistingProduct.name);
                          setCategory(matchingExistingProduct.category);
                          setPrice(matchingExistingProduct.price.toString());
                          setOriginalPrice(
                            typeof matchingExistingProduct.originalPrice === 'number' &&
                              !isNaN(matchingExistingProduct.originalPrice)
                              ? matchingExistingProduct.originalPrice.toString()
                              : ''
                          );
                          setStock(matchingExistingProduct.stock.toString());
                          setThreshold(matchingExistingProduct.lowStockThreshold.toString());
                          if (matchingExistingProduct.sku) setSku(matchingExistingProduct.sku);
                        }}
                        className="text-[11px] font-semibold text-[#2F7D32] hover:text-[#256B29] underline cursor-pointer shrink-0"
                      >
                        Load current info
                      </button>
                    </div>
                    <p className="text-[12px] text-[#1E5A22] mt-1 leading-relaxed">
                      "<span className="font-medium text-[#1F3328]">{matchingExistingProduct.name}</span>"
                      {matchingExistingProduct.sku ? ` (${matchingExistingProduct.sku})` : ''} is already in your inventory.
                      Saving will update this product instead of creating a duplicate.
                    </p>
                  </div>
                </div>
              )}

              {/* Minimal Stock History list when editing an existing product */}
              {isEditing && product && (
                <div id="product-stock-history-section" className="pt-1">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[13px] font-medium text-[#202522]">
                      Stock history
                    </span>
                    {stockMovements.length > 0 && (
                      <span className="text-[11.5px] text-[#68716C] tabular-nums">
                        {stockMovements.length}{' '}
                        {stockMovements.length === 1 ? 'entry' : 'entries'}
                      </span>
                    )}
                  </div>

                  {isLoadingMovements ? (
                    <div className="px-3.5 py-3 bg-[#FAFBFB] border border-[#E1E6E2] rounded-xl text-[12.5px] text-[#68716C]">
                      Loading history...
                    </div>
                  ) : stockMovements.length === 0 ? (
                    <div className="px-3.5 py-3 bg-[#FAFBFB] border border-[#E1E6E2] rounded-xl text-[12.5px] text-[#68716C]">
                      No stock movements recorded yet.
                    </div>
                  ) : (
                    <ul
                      id="product-stock-history-list"
                      className="max-h-44 overflow-y-auto divide-y divide-[#E1E6E2]/70 bg-[#FAFBFB] border border-[#E1E6E2] rounded-xl"
                    >
                      {stockMovements.map((movement) => {
                        const isPositive = movement.delta > 0;
                        const isNegative = movement.delta < 0;
                        const deltaText = isPositive
                          ? `+${movement.delta}`
                          : String(movement.delta);
                        const reasonLabel =
                          MOVEMENT_REASON_LABELS[movement.reason] || movement.reason;
                        const subtitle = movement.note
                          ? `${formatPHTTimestamp(new Date(movement.createdAt))} · ${movement.note}`
                          : formatPHTTimestamp(new Date(movement.createdAt));

                        return (
                          <li
                            key={movement.id}
                            className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-[13px] font-medium text-[#202522] truncate">
                                {reasonLabel}
                              </p>
                              <p
                                className="text-[11.5px] text-[#68716C] truncate mt-0.5"
                                title={subtitle}
                              >
                                {subtitle}
                              </p>
                            </div>
                            <div className="text-right shrink-0 tabular-nums">
                              <p
                                className={`text-[13.5px] font-semibold ${
                                  isPositive
                                    ? 'text-[#2F7D32]'
                                    : isNegative
                                    ? 'text-[#D94841]'
                                    : 'text-[#68716C]'
                                }`}
                              >
                                {deltaText}
                              </p>
                              <p className="text-[11px] text-[#68716C]">
                                Bal: {movement.stockAfter}
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}

              {/* Action Buttons */}
              <div
                className="pt-3 space-y-2.5"
                style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}
              >
                <button
                  id="btn-save-product"
                  type="submit"
                  className="w-full h-13 bg-[#2F7D32] hover:bg-[#256B29] active:bg-[#1E5A22] text-white text-[15px] font-semibold rounded-xl flex items-center justify-center cursor-pointer transition-all shadow-[0_4px_14px_rgba(47,125,50,0.25)] active:scale-[0.99]"
                >
                  {isEditing
                    ? 'Save changes'
                    : matchingExistingProduct
                    ? 'Update existing product'
                    : 'Add product'}
                </button>

                {isEditing && (
                  <button
                    id="btn-delete-product"
                    type="button"
                    onClick={() => setIsConfirmDeleteOpen(true)}
                    className="w-full h-11 bg-transparent text-[#D94841] text-[14px] font-medium rounded-xl flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[#D94841]/10 active:bg-[#D94841]/20 transition-colors"
                  >
                    <Trash2 size={16} />
                    <span>Delete product</span>
                  </button>
                )}
              </div>
            </form>
          </motion.div>

          <BarcodeScannerModal
            isOpen={isBarcodeScannerOpen}
            onClose={() => setIsBarcodeScannerOpen(false)}
            onScanSuccess={handleBarcodeScanned}
            products={products}
            shelves={shelves}
            mode="inventory"
            currencySymbol={currencySymbol}
            title="Scan Product Barcode"
          />

          {/* Delete Product Confirmation Popup */}
          {typeof document !== 'undefined' &&
            createPortal(
              <AnimatePresence>
                {isConfirmDeleteOpen && product && (
                  <motion.div
                    id="confirm-delete-product-modal"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="confirm-delete-product-title"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px]"
                    onClick={() => setIsConfirmDeleteOpen(false)}
                  >
                    <motion.div
                      initial={{ opacity: 0, scale: 0.96, y: 8 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.96, y: 8 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="w-full max-w-sm bg-white rounded-2xl p-6 border border-[#E1E6E2] shadow-xl space-y-4"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="space-y-1.5">
                        <h3
                          id="confirm-delete-product-title"
                          className="text-[17px] font-bold text-[#202522]"
                        >
                          Delete product
                        </h3>
                        <p className="text-[13.5px] text-[#68716C] leading-relaxed">
                          Do you want to delete{' '}
                          <span className="font-semibold text-[#202522]">
                            {product.name}
                          </span>{' '}
                          from your inventory? This action cannot be undone.
                        </p>
                      </div>

                      <div className="flex items-center justify-end gap-2.5 pt-2">
                        <button
                          type="button"
                          id="btn-cancel-delete-product"
                          onClick={() => setIsConfirmDeleteOpen(false)}
                          className="h-10 px-4 rounded-xl border border-[#E1E6E2] text-[13.5px] font-semibold text-[#202522] hover:bg-gray-100 active:scale-95 transition-all cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          id="btn-confirm-delete-product"
                          onClick={handleDelete}
                          className="h-10 px-4 rounded-xl bg-[#D94841] hover:bg-[#B83832] active:bg-[#9B2F2A] text-white text-[13.5px] font-semibold active:scale-95 transition-all cursor-pointer shadow-xs"
                        >
                          Delete
                        </button>
                      </div>
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>,
              document.body
            )}
        </div>
      )}
    </AnimatePresence>
  );
};
