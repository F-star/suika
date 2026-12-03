import { type IBox, type IPathCommand } from '@suika/geo';

import { type IRGBA } from './paint';

/**
 * Single glyph outline pre-scaled to logical pixel space (Y-axis down).
 * Shared across text instances via `(fontFamily, glyphId, fontSize)` key.
 */
export interface GlyphGeometryResource {
  readonly key: string;
  readonly fontFamily: string;
  readonly glyphId: number;
  readonly fontSize: number;
  readonly version: number;
  readonly commands: readonly IPathCommand[];
  readonly bounds?: Readonly<IBox>;
}

export interface GlyphRunItem {
  readonly glyph: GlyphGeometryResource;
  /** Logical pixel offset inside the text box */
  readonly x: number;
  readonly y: number;
}

export interface GlyphRunResource {
  readonly id: string;
  readonly version: number;
  readonly items: readonly GlyphRunItem[];
  readonly bounds?: Readonly<IBox>;
}

export type TextLabelAlign = 'left' | 'center' | 'right';
export type TextLabelBaseline = 'top' | 'middle' | 'bottom' | 'alphabetic';

export interface TextLabelResource {
  readonly text: string;
  readonly fontSize: number;
  readonly fontFamily?: string;
  readonly fontWeight?: string | number;
  readonly color: IRGBA;
  readonly align?: TextLabelAlign;
  readonly baseline?: TextLabelBaseline;
  readonly backgroundColor?: IRGBA;
  readonly paddingX?: number;
  readonly paddingY?: number;
  readonly borderRadius?: number;
  readonly maxWidth?: number;
  /** Hint for backends such as PixiJS to choose static vs dynamic glyph atlas */
  readonly charset?: 'ascii' | 'unicode';
}
