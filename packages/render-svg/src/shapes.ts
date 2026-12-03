import {
  createDefaultShapeState,
  type GeometryResource,
  type GlyphRunResource,
  type GlyphRunShape,
  type GroupShape,
  type PaintStack,
  PaintType,
  type PathShape,
  type RefCountedResourceCache,
  rgbaToCss,
  type Shape,
  type ShapeState,
  type ShapeType,
  type TextLabelResource,
  type TextLabelShape,
} from '@suika/render';

import {
  applyGeometryToSvgElement,
  createGeometrySvgElement,
  matrixToSvgTransform,
  pathCommandsToSvgD,
  type SvgElementFactory,
  type SvgNodeLike,
} from './svg_dom';

export interface SvgClipDefEntry {
  readonly id: string;
  readonly node: SvgNodeLike;
}

export abstract class SvgShapeBase implements Shape {
  abstract readonly type: ShapeType;
  readonly ownerId: string;
  readonly node: SvgNodeLike;
  state: ShapeState = createDefaultShapeState();
  parent: SvgGroupShape | null = null;
  destroyed = false;
  protected stateDirty = true;

  constructor(ownerId: string, node: SvgNodeLike) {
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

  syncToDom(inheritedOpacity = 1): void {
    if (this.destroyed) {
      return;
    }
    if (this.stateDirty) {
      this.node.setAttribute(
        'transform',
        matrixToSvgTransform(this.state.transform),
      );
      if (this.state.visible) {
        this.node.removeAttribute('display');
      } else {
        this.node.setAttribute('display', 'none');
      }
      this.stateDirty = false;
    }
    const effectiveOpacity = inheritedOpacity * this.state.opacity;
    if (effectiveOpacity < 1) {
      this.node.setAttribute('opacity', String(effectiveOpacity));
    } else {
      this.node.removeAttribute('opacity');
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
    if (this.node.parentNode) {
      this.node.parentNode.removeChild(this.node);
    }
  }
}

export class SvgGroupShape extends SvgShapeBase implements GroupShape {
  readonly type = 'group' as const;
  readonly children: SvgShapeBase[] = [];
  clipGeometry: GeometryResource | null = null;
  private clipKey: string | null = null;
  private clipDefId: string | null = null;
  isolated = false;

  constructor(
    ownerId: string,
    private readonly createEl: SvgElementFactory,
    private readonly defsNode: SvgNodeLike,
    private readonly clipCache: RefCountedResourceCache<SvgClipDefEntry>,
  ) {
    super(ownerId, createEl('g'));
  }

  insert(child: Shape, before?: Shape): void {
    if (this.destroyed) {
      throw new Error('Cannot insert into a destroyed GroupShape');
    }
    if (!(child instanceof SvgShapeBase) || child.ownerId !== this.ownerId) {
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
      const refShape = before as SvgShapeBase;
      const idx = this.children.indexOf(refShape);
      if (idx !== -1) {
        this.children.splice(idx, 0, child);
        child.parent = this;
        this.node.insertBefore(child.node, refShape.node);
        return;
      }
    }

    this.children.push(child);
    child.parent = this;
    this.node.appendChild(child.node);
  }

  remove(child: Shape): void {
    const idx = this.children.indexOf(child as SvgShapeBase);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      const svgChild = child as SvgShapeBase;
      svgChild.parent = null;
      if (svgChild.node.parentNode === this.node) {
        this.node.removeChild(svgChild.node);
      }
    }
  }

  setClip(geometry: GeometryResource | null): void {
    if (this.destroyed) {
      return;
    }
    if (this.clipKey) {
      this.clipCache.release(this.clipKey);
      this.clipKey = null;
      this.clipDefId = null;
    }
    this.clipGeometry = geometry;
    if (geometry) {
      const key = `${geometry.id}@${geometry.version}`;
      const entry = this.clipCache.acquire(key, () => {
        const clipId = `clip-${this.ownerId}-${key.replace(
          /[^a-zA-Z0-9_-]/g,
          '_',
        )}`;
        const clipPathEl = this.createEl('clipPath');
        clipPathEl.setAttribute('id', clipId);
        const shapeEl = createGeometrySvgElement(this.createEl, geometry);
        clipPathEl.appendChild(shapeEl);
        this.defsNode.appendChild(clipPathEl);
        return { id: clipId, node: clipPathEl };
      });
      this.clipKey = key;
      this.clipDefId = entry.id;
      this.node.setAttribute('clip-path', `url(#${this.clipDefId})`);
    } else {
      this.node.removeAttribute('clip-path');
    }
  }

  setIsolated(isolated: boolean): void {
    if (this.destroyed) {
      return;
    }
    this.isolated = isolated;
  }

  override syncToDom(inheritedOpacity = 1): void {
    if (this.destroyed) {
      return;
    }
    if (this.stateDirty) {
      this.node.setAttribute(
        'transform',
        matrixToSvgTransform(this.state.transform),
      );
      if (this.state.visible) {
        this.node.removeAttribute('display');
      } else {
        this.node.setAttribute('display', 'none');
      }
      this.stateDirty = false;
    }

    const effectiveOpacity = inheritedOpacity * this.state.opacity;
    if (this.isolated) {
      // SVG <g opacity> composites children as an isolated group natively
      if (effectiveOpacity < 1) {
        this.node.setAttribute('opacity', String(effectiveOpacity));
      } else {
        this.node.removeAttribute('opacity');
      }
      for (const child of this.children) {
        child.syncToDom(1);
      }
    } else {
      this.node.removeAttribute('opacity');
      for (const child of this.children) {
        child.syncToDom(effectiveOpacity);
      }
    }
  }

  override destroy(): void {
    if (this.destroyed) {
      return;
    }
    if (this.clipKey) {
      this.clipCache.release(this.clipKey);
      this.clipKey = null;
      this.clipDefId = null;
    }
    this.clipGeometry = null;
    for (const child of this.children) {
      child.parent = null;
    }
    this.children.length = 0;
    super.destroy();
  }
}

export class SvgPathShape extends SvgShapeBase implements PathShape {
  readonly type = 'path' as const;
  geometry: GeometryResource | null = null;
  paints: PaintStack = { fills: [], strokes: [] };
  private geometryDirty = false;
  private paintsDirty = false;
  private layerNodes: SvgNodeLike[] = [];

  constructor(ownerId: string, private readonly createEl: SvgElementFactory) {
    super(ownerId, createEl('g'));
  }

  setGeometry(geometry: GeometryResource): void {
    if (this.destroyed) {
      return;
    }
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
    if (this.destroyed) {
      return;
    }
    this.paints = paints;
    this.paintsDirty = true;
  }

  override syncToDom(inheritedOpacity = 1): void {
    if (this.destroyed) {
      return;
    }
    super.syncToDom(inheritedOpacity);

    if (!this.geometry) {
      this.clearLayers();
      return;
    }

    if (!this.geometryDirty && !this.paintsDirty) {
      return;
    }

    const expectedTag =
      this.geometry.type === 'rect'
        ? 'rect'
        : this.geometry.type === 'ellipse'
        ? 'ellipse'
        : 'path';

    const desiredLayers: Array<{
      fill: string;
      stroke: string;
      strokeWidth?: number;
      lineCap?: string;
      lineJoin?: string;
      miterLimit?: number;
      dash?: readonly number[];
      dashOffset?: number;
    }> = [];

    for (const paint of this.paints.fills) {
      if (paint.visible === false) continue;
      if (paint.type === PaintType.Solid && paint.attrs.a !== 0) {
        desiredLayers.push({
          fill: rgbaToCss(paint.attrs),
          stroke: 'none',
        });
      }
    }

    for (const stroke of this.paints.strokes ?? []) {
      if (stroke.width <= 0) continue;
      for (const paint of stroke.paints) {
        if (paint.visible === false) continue;
        if (paint.type === PaintType.Solid && paint.attrs.a !== 0) {
          desiredLayers.push({
            fill: 'none',
            stroke: rgbaToCss(paint.attrs),
            strokeWidth: stroke.width,
            lineCap: stroke.lineCap,
            lineJoin: stroke.lineJoin,
            miterLimit: stroke.miterLimit,
            dash: stroke.dash,
            dashOffset: stroke.dashOffset,
          });
        }
      }
    }

    // Reuse existing SVG child nodes when tag matches
    while (this.layerNodes.length > desiredLayers.length) {
      const removed = this.layerNodes.pop()!;
      if (removed.parentNode === this.node) {
        this.node.removeChild(removed);
      }
    }

    for (let i = 0; i < desiredLayers.length; i++) {
      let el = this.layerNodes[i];
      if (!el || el.tagName !== expectedTag) {
        const nextEl = createGeometrySvgElement(this.createEl, this.geometry);
        if (el && el.parentNode === this.node) {
          this.node.insertBefore(nextEl, el);
          this.node.removeChild(el);
        } else {
          this.node.appendChild(nextEl);
        }
        this.layerNodes[i] = nextEl;
        el = nextEl;
      } else if (this.geometryDirty) {
        applyGeometryToSvgElement(el, this.geometry);
      }

      const layer = desiredLayers[i];
      el.setAttribute('fill', layer.fill);
      el.setAttribute('stroke', layer.stroke);
      if (layer.strokeWidth !== undefined) {
        el.setAttribute('stroke-width', String(layer.strokeWidth));
      } else {
        el.removeAttribute('stroke-width');
      }
      if (layer.lineCap) el.setAttribute('stroke-linecap', layer.lineCap);
      else el.removeAttribute('stroke-linecap');
      if (layer.lineJoin) el.setAttribute('stroke-linejoin', layer.lineJoin);
      else el.removeAttribute('stroke-linejoin');
      if (layer.miterLimit !== undefined)
        el.setAttribute('stroke-miterlimit', String(layer.miterLimit));
      else el.removeAttribute('stroke-miterlimit');
      if (layer.dash && layer.dash.length > 0) {
        el.setAttribute('stroke-dasharray', layer.dash.join(' '));
        if (layer.dashOffset !== undefined) {
          el.setAttribute('stroke-dashoffset', String(layer.dashOffset));
        }
      } else {
        el.removeAttribute('stroke-dasharray');
        el.removeAttribute('stroke-dashoffset');
      }
    }

    this.geometryDirty = false;
    this.paintsDirty = false;
  }

  private clearLayers(): void {
    for (const el of this.layerNodes) {
      if (el.parentNode === this.node) {
        this.node.removeChild(el);
      }
    }
    this.layerNodes = [];
  }

  override destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.clearLayers();
    this.geometry = null;
    super.destroy();
  }
}

export class SvgGlyphRunShape extends SvgShapeBase implements GlyphRunShape {
  readonly type = 'glyphRun' as const;
  glyphs: GlyphRunResource | null = null;
  paints: PaintStack = { fills: [], strokes: [] };
  private dirty = false;
  private glyphNodes: SvgNodeLike[] = [];

  constructor(ownerId: string, private readonly createEl: SvgElementFactory) {
    super(ownerId, createEl('g'));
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

  override syncToDom(inheritedOpacity = 1): void {
    if (this.destroyed) return;
    super.syncToDom(inheritedOpacity);
    if (!this.dirty) return;
    this.dirty = false;

    const items = this.glyphs?.items ?? [];
    while (this.glyphNodes.length > items.length) {
      const removed = this.glyphNodes.pop()!;
      if (removed.parentNode === this.node) {
        this.node.removeChild(removed);
      }
    }

    const firstSolidFill = this.paints.fills.find(
      (p) => p.visible !== false && p.type === PaintType.Solid && p.attrs.a > 0,
    );
    const fillStr =
      firstSolidFill && firstSolidFill.type === PaintType.Solid
        ? rgbaToCss(firstSolidFill.attrs)
        : 'none';

    const firstStroke = this.paints.strokes?.[0];
    const firstStrokePaint = firstStroke?.paints.find(
      (p) => p.visible !== false && p.type === PaintType.Solid && p.attrs.a > 0,
    );
    const strokeStr =
      firstStrokePaint && firstStrokePaint.type === PaintType.Solid
        ? rgbaToCss(firstStrokePaint.attrs)
        : 'none';

    for (let i = 0; i < items.length; i++) {
      let pathEl = this.glyphNodes[i];
      if (!pathEl) {
        pathEl = this.createEl('path');
        this.node.appendChild(pathEl);
        this.glyphNodes.push(pathEl);
      }
      const item = items[i];
      pathEl.setAttribute('d', pathCommandsToSvgD(item.glyph.commands));
      pathEl.setAttribute('transform', `translate(${item.x} ${item.y})`);
      pathEl.setAttribute('fill', fillStr);
      pathEl.setAttribute('stroke', strokeStr);
      if (firstStroke && strokeStr !== 'none') {
        pathEl.setAttribute('stroke-width', String(firstStroke.width));
      } else {
        pathEl.removeAttribute('stroke-width');
      }
    }
  }

  override destroy(): void {
    if (this.destroyed) return;
    this.glyphNodes = [];
    this.glyphs = null;
    super.destroy();
  }
}

export class SvgTextLabelShape extends SvgShapeBase implements TextLabelShape {
  readonly type = 'textLabel' as const;
  label: TextLabelResource | null = null;
  private textNode: SvgNodeLike;
  private dirty = false;

  constructor(ownerId: string, private readonly createEl: SvgElementFactory) {
    super(ownerId, createEl('g'));
    this.textNode = this.createEl('text');
    this.node.appendChild(this.textNode);
  }

  setLabel(label: TextLabelResource): void {
    if (this.destroyed) return;
    this.label = label;
    this.dirty = true;
  }

  override syncToDom(inheritedOpacity = 1): void {
    if (this.destroyed) return;
    super.syncToDom(inheritedOpacity);
    if (!this.dirty || !this.label) return;
    this.dirty = false;

    this.textNode.textContent = this.label.text;
    this.textNode.setAttribute('font-size', String(this.label.fontSize));
    this.textNode.setAttribute(
      'font-family',
      this.label.fontFamily ?? 'sans-serif',
    );
    if (this.label.fontWeight !== undefined) {
      this.textNode.setAttribute('font-weight', String(this.label.fontWeight));
    } else {
      this.textNode.removeAttribute('font-weight');
    }
    this.textNode.setAttribute('fill', rgbaToCss(this.label.color));
    const anchor =
      this.label.align === 'center'
        ? 'middle'
        : this.label.align === 'right'
        ? 'end'
        : 'start';
    this.textNode.setAttribute('text-anchor', anchor);
  }

  override destroy(): void {
    if (this.destroyed) return;
    this.label = null;
    super.destroy();
  }
}
