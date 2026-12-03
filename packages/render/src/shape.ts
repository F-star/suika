import { identityMatrix, type IMatrixArr } from '@suika/geo';

import { type GeometryResource } from './geometry';
import { type GlyphRunResource, type TextLabelResource } from './glyph';
import { type PaintStack } from './paint';

export type ShapeType = 'group' | 'path' | 'glyphRun' | 'textLabel';

export interface ShapeState {
  transform: IMatrixArr;
  visible: boolean;
  opacity: number;
}

export const createDefaultShapeState = (): ShapeState => ({
  transform: identityMatrix(),
  visible: true,
  opacity: 1,
});

export interface Shape {
  readonly type: ShapeType;

  setState(patch: Partial<ShapeState>): void;
  destroy(): void;
}

export interface GroupShape extends Shape {
  readonly type: 'group';

  insert(child: Shape, before?: Shape): void;
  remove(child: Shape): void;

  setClip(geometry: GeometryResource | null): void;
  /**
   * Whether the group composites its children as an isolated layer
   * before applying group opacity, rather than inheriting opacity per child.
   */
  setIsolated(isolated: boolean): void;
}

export interface PathShape extends Shape {
  readonly type: 'path';

  setGeometry(geometry: GeometryResource): void;
  setPaints(paints: PaintStack): void;
}

export interface GlyphRunShape extends Shape {
  readonly type: 'glyphRun';

  setGlyphs(glyphs: GlyphRunResource): void;
  setPaints(paints: PaintStack): void;
}

export interface TextLabelShape extends Shape {
  readonly type: 'textLabel';

  setLabel(label: TextLabelResource): void;
}
