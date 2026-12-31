export type NavTab = 'home' | 'store' | 'statistics' | 'profile' | 'inventory' | 'sales' | 'goals' | 'loans' | 'notes';

export interface UserProfile {
  ownerName: string;
  storeName: string;
  tinNumber?: string;
  email: string;
  phone: string;
  address: string;
  businessType: string;
  currency: string;
  avatarUrl?: string;
}

export type InventoryFilter = 'all' | 'in_stock' | 'low_stock' | 'out_of_stock' | 'categories';

export interface Product {
  id: string;
  name: string;
  category: string;
  stock: number;
  price: number;
  originalPrice?: number;
  lowStockThreshold: number;
  sku?: string;
  unit?: string;
  imageUrl?: string;
}

export interface ExpenseEntry {
  id: string;
  label: string;
  amount: number;
  createdAt: number;
  dateLabel: string;
}

export interface LoanPayment {
  id: string;
  amount: number;
  paidAt: string;
}

export interface LoanEntry {
  id: string;
  customerName: string;
  amount: number;
  note?: string;
  createdAt: string;
  isPaid: boolean;
  payments?: LoanPayment[];
}

export interface StoreGoals {
  dailyTarget: number | null;
  monthlyTarget: number | null;
}

export type GoalTrackingPeriod = 'day' | 'month' | 'since_created' | 'all';

export interface CustomGoal {
  id: string;
  title: string;
  completed: boolean;
  createdAt: string;
  bannerColor?: string;
  targetAmount?: number;
  period?: GoalTrackingPeriod;
  createdTimestamp?: number;
}

export interface NoteChecklistItem {
  id: string;
  text: string;
  checked: boolean;
}

export interface NoteEntry {
  id: string;
  title: string;
  body: string;
  checklist: NoteChecklistItem[];
  pinned?: boolean;
  color?: string;
  createdAt: number;
  updatedAt: number;
}

export interface Shelf {
  id: string;
  name: string;
  createdAt: number;
}

export interface LowStockItem {
  id: string;
  name: string;
  category: string;
  unitsRemaining: number;
  threshold: number;
}

export interface SaleItem {
  productId: string;
  name: string;
  unitPrice: number;
  originalPrice?: number;
  quantity: number;
  category?: string;
}

export type PaymentMethod = 'cash' | 'gcash' | 'card';

export interface SaleTransaction {
  id: string;
  transactionNumber: string;
  timestamp: string;
  createdAt?: number;
  items: SaleItem[];
  subtotal: number;
  total: number;
  paymentMethod: PaymentMethod;
  itemCount: number;
  primaryItemName: string;
  storeName?: string;
  tinNumber?: string;
  cashTendered?: number;
  changeAmount?: number;
  status?: 'completed' | 'voided';
  voidedAt?: number;
  voidReason?: string;
}

export type DraftSaleTransaction = Omit<SaleTransaction, 'transactionNumber'> & {
  transactionNumber?: string;
};

export type StockMovementReason =
  | 'sale'
  | 'void'
  | 'restock'
  | 'adjustment'
  | 'initial'
  | 'product_deleted';

export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  delta: number;
  stockAfter: number;
  reason: StockMovementReason;
  refId?: string;
  note?: string;
  createdAt: number;
}

export interface BackupSummary {
  schemaVersion: number;
  exportedAt: string;
  storeName: string;
  productCount: number;
  salesCount: number;
  imageCount: number;
  movementCount?: number;
  shelfCount?: number;
  loanCount?: number;
  expenseCount?: number;
  customGoalCount?: number;
  noteCount?: number;
  backupData?: unknown;
}

export interface RecentSale {
  id: string;
  productName: string;
  itemCount: number;
  time: string;
  amount: number;
}

export interface BusinessOverviewData {
  todaySalesTotal: number;
  todayTransactionsCount: number;
  totalProductsCount: number;
  lowStockCount: number;
  lowStockItems: LowStockItem[];
  recentSales: RecentSale[];
}

