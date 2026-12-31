/**
 * Parse a CSS color string (#rgb, #rrggbb, #rgba, #rrggbbaa, rgb(), rgba())
 * into an { r, g, b, a } object, or null if invalid/transparent.
 *
 * @param {string | null | undefined} cssColor
 * @returns {{ r: number, g: number, b: number, a: number } | null}
 */
export function parseCssColor(cssColor) {
  if (typeof cssColor !== 'string') {
    return null;
  }

  const trimmed = cssColor.trim().toLowerCase();
  if (!trimmed || trimmed === 'transparent' || trimmed === 'none' || trimmed === 'initial' || trimmed === 'inherit') {
    return null;
  }

  // Hex formats: #rgb, #rgba, #rrggbb, #rrggbbaa
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      if ([r, g, b, a].some((v) => Number.isNaN(v)) || a === 0) {
        return null;
      }
      return { r, g, b, a };
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if ([r, g, b, a].some((v) => Number.isNaN(v)) || a === 0) {
        return null;
      }
      return { r, g, b, a };
    }
    return null;
  }

  // rgb() and rgba() formats (comma-separated or space-separated)
  const rgbMatch = trimmed.match(
    /^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/
  );
  if (rgbMatch) {
    const r = Math.min(255, Math.max(0, Math.round(Number(rgbMatch[1]))));
    const g = Math.min(255, Math.max(0, Math.round(Number(rgbMatch[2]))));
    const b = Math.min(255, Math.max(0, Math.round(Number(rgbMatch[3]))));
    let a = 1;
    if (rgbMatch[4] !== undefined) {
      a = rgbMatch[4].endsWith('%')
        ? Number(rgbMatch[4].slice(0, -1)) / 100
        : Number(rgbMatch[4]);
    }
    if ([r, g, b, a].some((v) => Number.isNaN(v)) || a === 0) {
      return null;
    }
    return { r, g, b, a };
  }

  return null;
}

/**
 * Convert RGB (0..255) to HSL ({ h: 0..360, s: 0..1, l: 0..1 }).
 *
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {{ h: number, s: number, l: number }}
 */
export function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;

  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;

  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1));
    switch (max) {
      case rn:
        h = ((gn - bn) / delta) % 6;
        break;
      case gn:
        h = (bn - rn) / delta + 2;
        break;
      case bn:
        h = (rn - gn) / delta + 4;
        break;
    }
    h *= 60;
    if (h < 0) {
      h += 360;
    }
  }

  return { h, s, l };
}

/**
 * Classify a CSS background color into 'red' (Tidak Aktif),
 * 'pink' (Pindah jadwal / light red 3), or 'none'.
 *
 * @param {string | null | undefined} cssColor
 * @returns {'red' | 'pink' | 'none'}
 */
export function classifyRowColor(cssColor) {
  const rgb = parseCssColor(cssColor);
  if (!rgb) {
    return 'none';
  }

  const { r, g, b } = rgb;

  // Exact matches from Google Sheets (.XLSX)
  if (r === 255 && g === 0 && b === 0) {
    return 'red';
  }
  if (r === 244 && g === 204 && b === 204) {
    return 'pink';
  }

  const { h, s, l } = rgbToHsl(r, g, b);

  // Red (Tidak Aktif): red hue, high saturation, medium lightness
  const isRedHue = h <= 15 || h >= 345;
  if (isRedHue && s >= 0.65 && l >= 0.30 && l <= 0.65) {
    return 'red';
  }

  // Pink (Pindah jadwal): reddish-pink hue, soft saturation, high lightness
  const isPinkHue = h <= 20 || h >= 340;
  if (isPinkHue && s >= 0.25 && s <= 0.85 && l >= 0.78 && l <= 0.94) {
    return 'pink';
  }

  return 'none';
}
