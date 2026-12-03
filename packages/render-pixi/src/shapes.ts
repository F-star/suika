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

import {
  type PixiContainerLike,
  type PixiGraphicsLike,
  type PixiRuntime,
  type PixiTextLike,
} from './runtime';

export abstract class PixiShapeBase implements Shape {
  abstract readonly type: ShapeType;
  readonly ownerId: string;
  readonly node: PixiContainerLike;
  state: ShapeState = createDefaultShapeState();
  parent: PixiGroupShape | null = null;
  destroyed = false;
  protected stateDirty = true;

  constructor(ownerId: string, node: PixiContainerLike) {
    this.ownerId = ownerId;
    this.node = node;
  }

  setState(patch: Partial<ShapeState>): void {
    if (this.destroyed) {
      return;
    }
    if (patch.transform !== undefined) {
      this.state.transform = [...patch.transform];
      this.stateDirty = true;
    }
    if (patch.visible !== undefined) {
      this.state.visible = patch.visible;
      this.stateDirty = true;
    }
    if (patch.opacity !== undefined) {
      this.state.opacity = patch.opacity;
      this.stateDirty = true;
    }
  }

  sync(): void {
    if (this.destroyed) {
      return;
    }
    if (this.stateDirty) {
      this.node.setFromMatrix(this.state.transform);
      this.node.visible = this.state.visible;
      this.node.alpha = this.state.opacity;
      this.stateDirty = false;
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    if (this.parent) {
      this.parent.remove(this);
    }
    this.node.destroy();
  }
}

export class PixiGroupShape extends PixiShapeBase implements GroupShape {
  readonly type = 'group' as const;
  readonly children: PixiShapeBase[] = [];
  clipGeometry: GeometryResource | null = null;
  isolated = false;
  private clipNode: PixiGraphicsLike | null = null;
  private clipDirty = false;
  private isolationDirty = false;

  constructor(ownerId: string, private readonly runtime: PixiRuntime) {
    super(ownerId, runtime.createContainer());
  }

  insert(child: Shape, before?: Shape): void {
    if (this.destroyed) {
      throw new Error('Cannot insert into a destroyed GroupShape');
    }
    if (!(child instanceof PixiShapeBase) || child.ownerId !== this.ownerId) {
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
      const idx = this.children.indexOf(before as PixiShapeBase);
      if (idx !== -1) {
        this.children.splice(idx, 0, child);
        child.parent = this;
        this.node.addChildAt(child.node, idx);
        return;
      }
    }

    this.children.push(child);
    child.parent = this;
    this.node.addChild(child.node);
  }

  remove(child: Shape): void {
    const idx = this.children.indexOf(child as PixiShapeBase);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      const pixiChild = child as PixiShapeBase;
      pixiChild.parent = null;
      this.node.removeChild(pixiChild.node);
    }
  }

  setClip(geometry: GeometryResource | null): void {
    if (this.destroyed) return;
    if (
      this.clipGeometry &&
      geometry &&
      this.clipGeometry.id === geometry.id &&
      this.clipGeometry.version === geometry.version
    ) {
      return;
    }
    this.clipGeometry = geometry;
    this.clipDirty = true;
  }

  setIsolated(isolated: boolean): void {
    if (this.destroyed) return;
    if (this.isolated !== isolated) {
      this.isolated = isolated;
      this.isolationDirty = true;
    }
  }

  override sync(): void {
    if (this.destroyed) return;
    const needsIsolationSync = this.stateDirty || this.isolationDirty;
    super.sync();

    if (needsIsolationSync) {
      if (this.isolated && this.state.opacity < 1) {
        this.node.alpha = 1;
        this.node.filters = [
          this.runtime.createIsolationFilter(this.state.opacity),
        ];
      } else {
        this.node.filters = null;
      }
      this.isolationDirty = false;
    }

    if (this.clipDirty) {
      this.clipDirty = false;
      if (this.clipGeometry) {
        if (!this.clipNode) {
          this.clipNode = this.runtime.createGraphics();
          this.node.addChild(this.clipNode);
        }
        this.clipNode.drawMaskGeometry(this.clipGeometry);
        this.node.mask = this.clipNode;
      } else {
        this.node.mask = null;
        if (this.clipNode) {
          this.node.removeChild(this.clipNode);
          this.clipNode.destroy();
          this.clipNode = null;
        }
      }
    }

    for (const child of this.children) {
      child.sync();
    }
  }

  override destroy(): void {
    if (this.destroyed) return;
    if (this.clipNode) {
      this.node.mask = null;
      this.clipNode.destroy();
      this.clipNode = null;
    }
    for (const child of this.children) {
      child.parent = null;
    }
    this.children.length = 0;
    super.destroy();
  }
}

export class PixiPathShape extends PixiShapeBase implements PathShape {
  readonly type = 'path' as const;
  readonly graphicsNode: PixiGraphicsLike;
  geometry: GeometryResource | null = null;
  paints: PaintStack = { fills: [], strokes: [] };
  private geometryDirty = false;
  private paintsDirty = false;

  constructor(ownerId: string, runtime: PixiRuntime) {
    const g = runtime.createGraphics();
    super(ownerId, g);
    this.graphicsNode = g;
  }

  setGeometry(geometry: GeometryResource): void {
    if (this.destroyed) return;
    if (
      this.geometry &&
      this.geometry.id === geometry.id &&
      this.geometry.version === geometry.version
    ) {
      return;
    }
    this.geometry = geometry;
    this.geometryDirty = true;
  }

  setPaints(paints: PaintStack): void {
    if (this.destroyed) return;
    this.paints = paints;
    this.paintsDirty = true;
  }

  override sync(): void {
    if (this.destroyed) return;
    super.sync();
    if (!this.geometryDirty && !this.paintsDirty) {
      return;
    }
    this.geometryDirty = false;
    this.paintsDirty = false;
    if (!this.geometry) {
      this.graphicsNode.clear();
      return;
    }
    this.graphicsNode.drawGeometry(this.geometry, this.paints);
  }
}

export class PixiGlyphRunShape extends PixiShapeBase implements GlyphRunShape {
  readonly type = 'glyphRun' as const;
  readonly graphicsNode: PixiGraphicsLike;
  glyphs: GlyphRunResource | null = null;
  paints: PaintStack = { fills: [], strokes: [] };
  private dirty = false;

  constructor(ownerId: string, runtime: PixiRuntime) {
    const g = runtime.createGraphics();
    super(ownerId, g);
    this.graphicsNode = g;
  }

  setGlyphs(glyphs: GlyphRunResource): void {
    if (this.destroyed) return;
    if (
      this.glyphs &&
      this.glyphs.id === glyphs.id &&
      this.glyphs.version === glyphs.version
    ) {
      return;
    }
    this.glyphs = glyphs;
    this.dirty = true;
  }

  setPaints(paints: PaintStack): void {
    if (this.destroyed) return;
    this.paints = paints;
    this.dirty = true;
  }

  override sync(): void {
    if (this.destroyed) return;
    super.sync();
    if (!this.dirty) return;
    this.dirty = false;
    if (!this.glyphs) {
      this.graphicsNode.clear();
      return;
    }
    this.graphicsNode.drawGlyphRun(this.glyphs, this.paints);
  }
}

export class PixiTextLabelShape
  extends PixiShapeBase
  implements TextLabelShape
{
  readonly type = 'textLabel' as const;
  readonly textNode: PixiTextLike;
  label: TextLabelResource | null = null;
  private dirty = false;

  constructor(ownerId: string, runtime: PixiRuntime) {
    const text = runtime.createText();
    super(ownerId, text);
    this.textNode = text;
  }

  setLabel(label: TextLabelResource): void {
    if (this.destroyed) return;
    this.label = label;
    this.dirty = true;
  }

  override sync(): void {
    if (this.destroyed) return;
    super.sync();
    if (!this.dirty || !this.label) return;
    this.dirty = false;
    this.textNode.updateLabel(this.label);
  }
}
