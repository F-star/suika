export const PaintType = {
  Solid: 'Solid',
  Image: 'Image',
} as const;

export type PaintType = (typeof PaintType)[keyof typeof PaintType];

export interface IRGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface PaintSolid {
  type: 'Solid';
  attrs: IRGBA;
  visible?: boolean;
}

export interface PaintImage {
  type: 'Image';
  attrs: {
    src?: string;
    opacity?: number;
  };
  visible?: boolean;
}

export type IPaint = PaintSolid | PaintImage;

export type LineCap = 'butt' | 'round' | 'square';
export type LineJoin = 'miter' | 'round' | 'bevel';

export interface PaintStroke {
  paints: readonly IPaint[];
  width: number;
  lineCap?: LineCap;
  lineJoin?: LineJoin;
  miterLimit?: number;
  dash?: readonly number[];
  dashOffset?: number;
}

export interface PaintStack {
  fills: readonly IPaint[];
  strokes?: readonly PaintStroke[];
}

export const DEFAULT_SOLID_PAINT: PaintSolid = {
  type: PaintType.Solid,
  attrs: { r: 217, g: 217, b: 217, a: 1 },
  visible: true,
};

export const DEFAULT_IMAGE_PAINT: PaintImage = {
  type: PaintType.Image,
  attrs: {},
  visible: true,
};

export const DEFAULT_PAINTS = {
  [PaintType.Solid]: DEFAULT_SOLID_PAINT,
  [PaintType.Image]: DEFAULT_IMAGE_PAINT,
};

/**
 * Pure data check for whether a paint list produces visible output.
 */
export const isPaintsShouldRender = (
  paints: readonly IPaint[] | undefined,
): boolean => {
  if (!paints || paints.length === 0) {
    return false;
  }

  for (const paint of paints) {
    if (paint.visible === false) {
      continue;
    }
    if (
      (paint.type === PaintType.Solid && paint.attrs.a !== 0) ||
      (paint.type === PaintType.Image && paint.attrs.opacity !== 0)
    ) {
      return true;
    }
  }
  return false;
};

export const rgbaToCss = (rgba: IRGBA): string => {
  return `rgba(${rgba.r},${rgba.g},${rgba.b},${rgba.a})`;
};

export const createPaintStack = (params: {
  fill?: readonly IPaint[];
  stroke?: readonly IPaint[];
  strokeWidth?: number;
  lineCap?: LineCap;
  lineJoin?: LineJoin;
  miterLimit?: number;
  dash?: readonly number[];
  dashOffset?: number;
}): PaintStack => {
  const fills = params.fill ? [...params.fill] : [];
  const strokes: PaintStroke[] = [];
  if (
    params.stroke &&
    params.stroke.length > 0 &&
    params.strokeWidth &&
    params.strokeWidth > 0
  ) {
    strokes.push({
      paints: [...params.stroke],
      width: params.strokeWidth,
      lineCap: params.lineCap,
      lineJoin: params.lineJoin,
      miterLimit: params.miterLimit,
      dash: params.dash ? [...params.dash] : undefined,
      dashOffset: params.dashOffset,
    });
  }
  return { fills, strokes };
};
