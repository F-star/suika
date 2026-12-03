interface IRGB {
  r: number;
  g: number;
  b: number;
}

interface IRGBA extends IRGB {
  a: number;
}

export const parseRGBAStr = ({ r, g, b, a }: IRGBA) => {
  return `rgba(${r},${g},${b},${a})`;
};

export const parseRGBStr = ({
  r,
  g,
  b,
}: {
  r: number;
  g: number;
  b: number;
}) => {
  return `rgb(${r},${g},${b})`;
};
/**
 * normalize hex to `RRGGBB` string format
 *
 * reference: https://mp.weixin.qq.com/s/RWlsT-5wPTD7-OpMiVhqiA
 */
export const normalizeHex = (hex: string) => {
  hex = hex.toUpperCase();
  const match = hex.match(/[0-9A-F]{1,6}/);
  if (!match) {
    return '';
  }
  hex = match[0];

  if (hex.length === 6) {
    return hex;
  }
  if (hex.length === 4 || hex.length === 5) {
    hex = hex.slice(0, 3);
  }
  // ABC -> AABBCC
  if (hex.length === 3) {
    return hex
      .split('')
      .map((c) => c + c)
      .join('');
  }
  // AB => ABABAB
  // A -> AAAAAA
  return hex.padEnd(6, hex);
};

export const parseRGBToHex = (rgb: { r: number; g: number; b: number }) => {
  const { r, g, b } = rgb;
  const hex = (r << 16) | (g << 8) | b;
  return hex.toString(16).toUpperCase().padStart(6, '0');
};
/**
 * parse hex to rgb
 * e.g. #FF0000 -> { r: 255, g: 0, b: 0 }
 */
export const parseHexToRGB = (hex: string): IRGB | null => {
  hex = normalizeHex(hex);
  if (!hex) {
    return null;
  }
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return { r, g, b };
};

/**
 * parse hex to rgba
 * e.g. #FF0000FF -> { r: 255, g: 0, b: 0, a: 1 }
 */
export const parseHexToRGBA = (hex: string): IRGBA | null => {
  const cleaned = hex.trim().replace(/^#/, '').toUpperCase();
  if (/^[0-9A-F]{8}$/.test(cleaned)) {
    return {
      r: parseInt(cleaned.slice(0, 2), 16),
      g: parseInt(cleaned.slice(2, 4), 16),
      b: parseInt(cleaned.slice(4, 6), 16),
      a: parseInt(cleaned.slice(6, 8), 16) / 255,
    };
  }
  if (/^[0-9A-F]{4}$/.test(cleaned)) {
    return {
      r: parseInt(cleaned[0] + cleaned[0], 16),
      g: parseInt(cleaned[1] + cleaned[1], 16),
      b: parseInt(cleaned[2] + cleaned[2], 16),
      a: parseInt(cleaned[3] + cleaned[3], 16) / 255,
    };
  }
  const normalized = normalizeHex(hex);
  if (!normalized) {
    return null;
  }
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  return { r, g, b, a: 1 };
};
