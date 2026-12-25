export const STANDARD_CATEGORIES = [
  'General',
  'Snacks',
  'Beverages',
  'Canned Goods',
  'Instant Food',
  'Cooking Essentials',
  'Dairy',
  'Bakery',
  'Household',
  'Toiletries',
  'Skincare',
  'Body Care',
  'Hair Care',
  'Frozen Goods',
  'Medicine',
  'Condiments',
  'Cigarettes',
  'Ice Cream & Desserts',
  'Biscuits',
] as const;

export const STARTER_SHELF_SUGGESTIONS = [
  'Beverages',
  'Snacks',
  'Canned Goods',
  'Instant Food',
  'Household',
  'Toiletries',
  'Dairy',
  'Frozen Goods',
] as const;

export type StandardCategory = (typeof STANDARD_CATEGORIES)[number];
