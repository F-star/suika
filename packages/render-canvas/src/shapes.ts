import {
  createDefaultShapeState,
  type GeometryResource,
  type GlyphRunResource,
  type GlyphRunShape,
  type GroupShape,
  type PaintStack,
  type PathShape,
  type Shape,
  type ShapeState,
  type ShapeType,
  type TextLabelResource,
  type TextLabelShape,
} from '@suika/render';

import { type CachedPathEntry, type CanvasPathCache } from './path_builder';

export type CanvasShapeMutateCallback = (shape: CanvasShapeBase) => void;

export abstract class CanvasShapeBase implements Shape {
  abstract readonly type: ShapeType;
  readonly ownerId: string;
  state: ShapeState = createDefaultShapeState();
  parent: CanvasGroupShape | null = null;
  destroyed = false;

  constructor(
    ownerId: string,
    protected readonly onMutate?: CanvasShapeMutateCallback,
  ) {
    this.ownerId = ownerId;
  }

  protected notifyMutated(): void {
    this.onMutate?.(this);
  }

  setState(patch: Partial<ShapeState>): void {
    if (this.destroyed) {
      return;
    }
    let changed = false;
    if (patch.transform !== undefined) {
      this.state.transform = [...patch.transform];
      changed = true;
    }
    if (patch.visible !== undefined && patch.visible !== this.state.visible) {
      this.state.visible = patch.visible;
      changed = true;
    }
    if (patch.opacity !== undefined && patch.opacity !== this.state.opacity) {
      this.state.opacity = patch.opacity;
      changed = true;
    }
    if (changed) {
      this.notifyMutated();
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.notifyMutated();
    this.destroyed = true;
    if (this.parent) {
      this.parent.remove(this);
    }
  }
}

export class CanvasGroupShape extends CanvasShapeBase implements GroupShape {
  readonly type = 'group' as const;
  readonly children: CanvasShapeBase[] = [];
  clipGeometry: GeometryResource | null = null;
  clipCacheKey: string | null = null;
  clipPathEntry: CachedPathEntry | null = null;
  isolated = false;

  constructor(
    ownerId: string,
    private readonly pathCache: CanvasPathCache,
    onMutate?: CanvasShapeMutateCallback,
  ) {
    super(ownerId, onMutate);
  }

  insert(child: Shape, before?: Shape): void {
    if (this.destroyed) {
      throw new Error('Cannot insert into a destroyed GroupShape');
    }
    if (!(child instanceof CanvasShapeBase) || child.ownerId !== this.ownerId) {
      throw new Error(
        'Cannot insert a Shape created by a different Renderer instance',
      );
    }
    if (child.destroyed) {
      throw new Error('Cannot insert a destroyed Shape');
    }
    if (child === this) {
      throw new Error('Cannot insert a GroupShape into itself');
    }

    if (child.parent) {
      child.parent.remove(child);
    }

    if (before !== undefined) {
      const idx = this.children.indexOf(before as CanvasShapeBase);
      if (idx !== -1) {
        this.children.splice(idx, 0, child);
        child.parent = this;
        this.notifyMutated();
        return;
      }
    }

    this.children.push(child);
    child.parent = this;
    this.notifyMutated();
  }

  remove(child: Shape): void {
    const idx = this.children.indexOf(child as CanvasShapeBase);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      (child as CanvasShapeBase).parent = null;
      this.notifyMutated();
    }
  }

  setClip(geometry: GeometryResource | null): void {
    if (this.destroyed) {
      return;
    }
    if (this.clipCacheKey) {
      this.pathCache.releaseGeometry(this.clipCacheKey);
      this.clipCacheKey = null;
      this.clipPathEntry = null;
    }
    this.clipGeometry = geometry;
    if (geometry) {
      const { key, entry } = this.pathCache.acquireGeometry(geometry);
      this.clipCacheKey = key;
      this.clipPathEntry = entry;
    }
    this.notifyMutated();
  }

  setIsolated(isolated: boolean): void {
    if (this.destroyed) {
      return;
    }
    if (this.isolated !== isolated) {
      this.isolated = isolated;
      this.notifyMutated();
    }
  }

  override destroy(): void {
    if (this.destroyed) {
      return;
    }
    if (this.clipCacheKey) {
      this.pathCache.releaseGeometry(this.clipCacheKey);
      this.clipCacheKey = null;
      this.clipPathEntry = null;
    }
    this.clipGeometry = null;
    // Detach remaining children without destroying them (caller owns child lifecycles)
    for (const child of this.children) {
      child.parent = null;
    }
    this.children.length = 0;
    super.destroy();
  }
}

export class CanvasPathShape extends CanvasShapeBase implements PathShape {
  readonly type = 'path' as const;
  geometry: GeometryResource | null = null;
  geometryCacheKey: string | null = null;
  pathEntry: CachedPathEntry | null = null;
  paints: PaintStack = { fills: [], strokes: [] };

  constructor(
    ownerId: string,
    private readonly pathCache: CanvasPathCache,
    onMutate?: CanvasShapeMutateCallback,
  ) {
    super(ownerId, onMutate);
  }

  setGeometry(geometry: GeometryResource): void {
    if (this.destroyed) {
      return;
    }
    const nextKey = `${geometry.id}@${geometry.version}`;
    if (this.geometryCacheKey === nextKey && this.geometry) {
      this.geometry = geometry;
      return;
    }
    if (this.geometryCacheKey) {
      this.pathCache.releaseGeometry(this.geometryCacheKey);
    }
    const { key, entry } = this.pathCache.acquireGeometry(geometry);
    this.geometry = geometry;
    this.geometryCacheKey = key;
    this.pathEntry = entry;
    this.notifyMutated();
  }

  setPaints(paints: PaintStack): void {
    if (this.destroyed) {
      return;
    }
    this.paints = paints;
    this.notifyMutated();
  }

  override destroy(): void {
    if (this.destroyed) {
      return;
    }
    if (this.geometryCacheKey) {
      this.pathCache.releaseGeometry(this.geometryCacheKey);
      this.geometryCacheKey = null;
      this.pathEntry = null;
    }
    this.geometry = null;
    super.destroy();
  }
}

export class CanvasGlyphRunShape
  extends CanvasShapeBase
  implements GlyphRunShape
{
  readonly type = 'glyphRun' as const;
  glyphs: GlyphRunResource | null = null;
  glyphCacheKeys: string[] = [];
  glyphEntries: CachedPathEntry[] = [];
  paints: PaintStack = { fills: [], strokes: [] };

  constructor(
    ownerId: string,
    private readonly pathCache: CanvasPathCache,
    onMutate?: CanvasShapeMutateCallback,
  ) {
    super(ownerId, onMutate);
  }

  private releaseGlyphCache(): void {
    for (const key of this.glyphCacheKeys) {
      this.pathCache.releaseGlyph(key);
    }
    this.glyphCacheKeys = [];
    this.glyphEntries = [];
  }

  setGlyphs(glyphs: GlyphRunResource): void {
    if (this.destroyed) {
      return;
    }
    if (
      this.glyphs &&
      this.glyphs.id === glyphs.id &&
      this.glyphs.version === glyphs.version
    ) {
      return;
    }
    this.releaseGlyphCache();
    this.glyphs = glyphs;
    for (const item of glyphs.items) {
      const { key, entry } = this.pathCache.acquireGlyph(item.glyph);
      this.glyphCacheKeys.push(key);
      this.glyphEntries.push(entry);
    }
    this.notifyMutated();
  }

  setPaints(paints: PaintStack): void {
    if (this.destroyed) {
      return;
    }
    this.paints = paints;
    this.notifyMutated();
  }

  override destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.releaseGlyphCache();
    this.glyphs = null;
    super.destroy();
  }
}

export class CanvasTextLabelShape
  extends CanvasShapeBase
  implements TextLabelShape
{
  readonly type = 'textLabel' as const;
  label: TextLabelResource | null = null;

  setLabel(label: TextLabelResource): void {
    if (this.destroyed) {
      return;
    }
    this.label = label;
    this.notifyMutated();
  }

  override destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.label = null;
    super.destroy();
  }
}
