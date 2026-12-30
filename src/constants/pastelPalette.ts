/**
 * Reusable pastel card background palette (Maya "Get Rewards" inspired).
 * Use only these colors for pastel card surfaces.
 */
export const PASTEL_CARD_PALETTE = [
  '#F2EAFF', // Lavender
  '#DDFAE6', // Mint
  '#E0F0FF', // Sky
  '#FFEBDD', // Peach
  '#FFE6F0', // Pink
  '#FFF6D6', // Butter
  '#DDF7F5', // Aqua
] as const;

export type PastelCardColor = (typeof PASTEL_CARD_PALETTE)[number];

export const PASTEL_CARD_TEXT = {
  title: '#111111',
  subtitle: '#555555',
} as const;

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

/**
 * Checks whether a hex color belongs to the approved pastel palette.
 */
export function isPastelPaletteColor(color?: string): color is PastelCardColor {
  return (
    typeof color === 'string' &&
    (PASTEL_CARD_PALETTE as readonly string[]).includes(color)
  );
}

/**
 * Deterministically picks a pastel color from the item ID so it stays stable across re-renders.
 */
export function getStablePastelColor(id: string): PastelCardColor {
  return PASTEL_CARD_PALETTE[hashString(id) % PASTEL_CARD_PALETTE.length];
}

/**
 * Picks a random pastel color, optionally avoiding a specific previous/adjacent color.
 */
export function getRandomPastelColor(excludeColor?: string): PastelCardColor {
  const candidates = excludeColor
    ? PASTEL_CARD_PALETTE.filter((c) => c !== excludeColor)
    : PASTEL_CARD_PALETTE;
  const pool = candidates.length > 0 ? candidates : PASTEL_CARD_PALETTE;
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Assigns a stable pastel color to each ordered ID while guaranteeing that
 * no two adjacent items share the same color.
 */
export function assignNonAdjacentPastelColors(
  orderedIds: string[],
  preferredById?: Record<string, string | undefined>
): Record<string, PastelCardColor> {
  const result: Record<string, PastelCardColor> = {};
  let prevColor: PastelCardColor | null = null;

  for (const id of orderedIds) {
    const preferred = preferredById?.[id];
    const baseColor = isPastelPaletteColor(preferred)
      ? preferred
      : getStablePastelColor(id);

    let chosenIndex = PASTEL_CARD_PALETTE.indexOf(baseColor);
    if (PASTEL_CARD_PALETTE[chosenIndex] === prevColor) {
      const step = (hashString(id) % (PASTEL_CARD_PALETTE.length - 1)) + 1;
      chosenIndex = (chosenIndex + step) % PASTEL_CARD_PALETTE.length;
    }

    const chosen = PASTEL_CARD_PALETTE[chosenIndex];
    result[id] = chosen;
    prevColor = chosen;
  }

  return result;
}
