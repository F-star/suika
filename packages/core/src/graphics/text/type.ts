import { type IPoint } from '@suika/geo';
import { type GlyphGeometryResource } from '@suika/render';

export interface ITextMetrics {
  readonly width: number;
  readonly height: number;
}

export interface IPosition {
  column: number;
  lineNum: number;
}

export interface IGlyph {
  readonly width: number;
  readonly position: IPoint;
  readonly commands: string;
  readonly glyphId?: number;
  readonly glyphGeometry?: GlyphGeometryResource;
  // character index in content
  logicIndex: number;
}

export interface IFontStyle {
  fontSize: number;
  fontFamily: string;
  letterSpacing: ILetterSpacing;
  maxWidth: number;
  lineHeight: number;
}

export type INumberUnits = 'PIXELS' | 'PERCENT';

export interface ILetterSpacing {
  value: number;
  units: INumberUnits;
}

export interface ILineHeight {
  value: number;
  units: INumberUnits | 'RAW';
}

export type ITextAutoResize = 'NONE' | 'WIDTH_AND_HEIGHT' | 'HEIGHT';
