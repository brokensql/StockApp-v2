import React from 'react';
import { DraftSaleTransaction, Product, SaleTransaction, Shelf } from '../types';
import type { SaleExecutionResult } from '../services/storageService';
import { InventoryScreen } from './InventoryScreen';

interface StoreScreenProps {
  products: Product[];
  shelves: Shelf[];
  sales?: SaleTransaction[];
  onAddProduct: (product: Product) => boolean | Promise<boolean> | void;
  onUpdateProduct: (product: Product) => boolean | Promise<boolean> | void;
  onDeleteProduct: (productId: string) => boolean | Promise<boolean> | void;
  onAddShelf: (name: string) => Promise<boolean> | boolean;
  onRenameShelf: (shelfId: string, newName: string) => Promise<boolean> | boolean;
  onDeleteShelf: (shelfId: string, moveProductsTo?: string) => Promise<boolean> | boolean;
  onCompleteSale?: (transaction: DraftSaleTransaction) => Promise<SaleExecutionResult>;
  initialSubTab?: 'inventory' | 'sales';
  initialAddModalOpen?: boolean;
  initialSku?: string;
  isStartingSaleImmediately?: boolean;
  currencySymbol?: string;
}

export const StoreScreen: React.FC<StoreScreenProps> = ({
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
  return (
    <div
      id="store-screen-container"
      className="w-full flex flex-col"
    >
      <InventoryScreen
        products={products}
        shelves={shelves}
        onAddProduct={onAddProduct}
        onUpdateProduct={onUpdateProduct}
        onDeleteProduct={onDeleteProduct}
        onAddShelf={onAddShelf}
        onRenameShelf={onRenameShelf}
        onDeleteShelf={onDeleteShelf}
        initialAddModalOpen={initialAddModalOpen}
        initialSku={initialSku}
        currencySymbol={currencySymbol}
      />
    </div>
  );
};
