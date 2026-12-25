/**
 * Helper to safely extract a sequence number from an SA-XX formatted string.
 */
export function parseReceiptNumber(value?: string | null): number | null {
  if (!value) return null;
  const match = value.trim().match(/^SA-(\d+)$/i);
  if (!match) return null;
  const num = parseInt(match[1], 10);
  return isNaN(num) ? null : num;
}
