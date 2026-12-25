import { DraftSaleTransaction, Product, SaleTransaction } from '../types';
import type { SaleExecutionResult } from '../db/indexedDbRepository';

/**
 * Merges post-commit product records returned by completeSaleTransaction into UI state,
 * preserving existing imageUrl references that live outside the products metadata store.
 */
export function mergeCommittedProducts(
  prevProducts: Product[],
  committedProducts: Product[] = []
): Product[] {
  if (!committedProducts || committedProducts.length === 0) {
    return prevProducts;
  }
  const committedById = new Map(committedProducts.map((p) => [p.id, p]));
  return prevProducts.map((prod) => {
    const committed = committedById.get(prod.id);
    if (!committed) return prod;
    return prod.imageUrl ? { ...committed, imageUrl: prod.imageUrl } : committed;
  });
}

export interface CompleteSaleHandlerDeps {
  completeSale: (draft: DraftSaleTransaction) => Promise<SaleExecutionResult>;
  setSales: (updater: (prev: SaleTransaction[]) => SaleTransaction[]) => void;
  setProducts: (updater: (prev: Product[]) => Product[]) => void;
  onSuccess?: (message: string) => void;
  onError?: (message: string, duration?: number) => void;
}

/**
 * App-level sale completion handler: updates sales and products strictly from
 * the committed IndexedDB result rather than precomputed client drafts.
 */
export function createCompleteSaleHandler(deps: CompleteSaleHandlerDeps) {
  return async (draftTransaction: DraftSaleTransaction): Promise<SaleExecutionResult> => {
    const result = await deps.completeSale(draftTransaction);

    if (!result.success || !result.transaction) {
      if (result.isQuotaError) {
        deps.onError?.(
          'Storage Quota Exceeded! Neither inventory nor sale was saved. Please export a backup from Settings to protect your records.',
          10000
        );
      } else {
        deps.onError?.(result.error || 'Failed to complete sale.');
      }
      return result;
    }

    const committedTx = result.transaction;
    const committedProducts = result.updatedProducts || [];

    deps.setSales((prev) => [committedTx, ...prev]);
    deps.setProducts((prev) => mergeCommittedProducts(prev, committedProducts));
    deps.onSuccess?.('Sale completed');
    return result;
  };
}
