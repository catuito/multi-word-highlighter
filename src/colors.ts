import { NamedColor } from './models';

export const PRESET_COLORS: readonly NamedColor[] = [
  { label: 'Amber Yellow', hex: '#FFD54F' },
  { label: 'Sky Blue', hex: '#4FC3F7' },
  { label: 'Mint Green', hex: '#81C784' },
  { label: 'Coral Pink', hex: '#F06292' },
  { label: 'Lavender Purple', hex: '#BA68C8' },
  { label: 'Peach Orange', hex: '#FFB74D' },
  { label: 'Cyan Teal', hex: '#4DD0E1' },
  { label: 'Lime Green', hex: '#AED581' },
  { label: 'Soft Red', hex: '#E57373' },
  { label: 'Indigo Blue', hex: '#7986CB' },
];

export const DEFAULT_COLOR_PALETTE: readonly string[] = PRESET_COLORS.map((c) => c.hex);

const HEX_COLOR_RE = /^#([0-9a-fA-F]{6})$/;

export function isValidHexColor(color: string): boolean {
  return HEX_COLOR_RE.test(color.trim());
}

export function normalizeHexColor(color: string): string {
  return color.trim().toUpperCase();
}

export function hexToRgba(hex: string, alpha: number): string {
  const normalized = hex.trim();
  const match = HEX_COLOR_RE.exec(normalized);
  if (!match) {
    return `rgba(255, 213, 79, ${clampAlpha(alpha)})`;
  }
  const value = match[1];
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${clampAlpha(alpha)})`;
}

function clampAlpha(alpha: number): number {
  if (!Number.isFinite(alpha)) {
    return 0.35;
  }
  return Math.max(0.05, Math.min(1, alpha));
}

/**
 * Selects the least-used color from the given palette so multiple registered
 * strings receive visually distinct highlight colors.
 */
export function pickNextColor(existingColors: readonly string[], palette: readonly string[]): string {
  const validPalette = palette.filter(isValidHexColor).map(normalizeHexColor);
  const effectivePalette = validPalette.length > 0 ? validPalette : DEFAULT_COLOR_PALETTE;

  const usageCounts = new Map<string, number>();
  for (const hex of effectivePalette) {
    usageCounts.set(hex, 0);
  }

  for (const used of existingColors) {
    const normalized = normalizeHexColor(used);
    if (usageCounts.has(normalized)) {
      usageCounts.set(normalized, (usageCounts.get(normalized) ?? 0) + 1);
    }
  }

  let bestColor = effectivePalette[0];
  let minCount = Infinity;
  for (const hex of effectivePalette) {
    const count = usageCounts.get(hex) ?? 0;
    if (count < minCount) {
      minCount = count;
      bestColor = hex;
    }
  }

  return bestColor;
}

/**
 * Builds an inline SVG data URI representing the item's highlight color.
 * Enabled items render as a filled circle; disabled items render as an outline.
 */
export function createColorSwatchSvgDataUri(hex: string, enabled: boolean): string {
  const safeHex = isValidHexColor(hex) ? normalizeHexColor(hex) : '#FFD54F';
  const svg = enabled
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="${safeHex}" stroke="${safeHex}" stroke-width="1.5"/></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5" fill="none" stroke="${safeHex}" stroke-width="1.5" stroke-dasharray="2.5 2" opacity="0.55"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
