/**
 * Financial rounding utility for POS calculations.
 * Avoids floating-point drift (e.g. 46.49999999999994) in stored records and displays.
 */
export const roundMoney = (n: number): number => {
  return Math.round((n + Number.EPSILON) * 100) / 100;
};

const STRICT_CASH_REGEX = /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/;

/**
 * Strictly parses a cash input string into a valid non-negative number with at most 2 decimals.
 * Rejects partial junk like "12abc", trailing dots, negatives, scientific notation, and >2 decimals.
 * Returns null if the input is empty or invalid.
 */
export const parseStrictCashAmount = (raw: string): number | null => {
  const trimmed = raw.trim();
  if (!trimmed || !STRICT_CASH_REGEX.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return roundMoney(parsed);
};

export const getCurrencySymbol = (currency?: string): '₱' | '$' => {
  return currency?.includes('$') ? '$' : '₱';
};

export const getCurrencyCode = (currency?: string): 'PHP' | 'USD' => {
  return currency?.includes('$') ? 'USD' : 'PHP';
};
