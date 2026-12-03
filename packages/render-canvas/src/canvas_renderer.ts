import { Matrix } from '@suika/geo';
import {
  createDefaultViewport,
  type CreateRendererOptions,
  type ExportImageOptions,
  type GeometryResource,
  getGeometryBounds,
  type GlyphRunShape,
  type GroupShape,
  type PaintImage,
  type PaintStack,
  PaintType,
  type PathShape,
  type Renderer,
  type RendererCapabilities,
  type RenderViewport,
  rgbaToCss,
  type TextLabelShape,
} from '@suika/render';

import {
  type CanvasFactory,
  CanvasImageCache,
  type CanvasLike,
} from './image_cache';
import { OffscreenSurfacePool } from './offscreen_pool';
import {
  CanvasPathCache,
  traceGeometryOnContext,
  tracePathCommands,
  traceRoundRect,
} from './path_builder';
import {
  CanvasGlyphRunShape,
  CanvasGroupShape,
  CanvasPathShape,
  type CanvasShapeBase,
  CanvasTextLabelShape,
} from './shapes';

let nextRendererSeq = 1;

export interface CanvasRendererOptions extends CreateRendererOptions {
  /** Optional custom canvas factory for headless or test environments. */
  createCanvas?: CanvasFactory;
}

const defaultCanvasFactory: CanvasFactory = () => {
  return document.createElement('canvas');
};

export const CANVAS_RENDERER_CAPABILITIES: RendererCapabilities = {
  backend: 'canvas2d',
  isolatedGroup: 'native',
  evenOddFillRule: 'native',
  clipPath: 'native',
  imageFill: 'native',
  dashedStroke: 'native',
  glyphRun: 'native',
  textLabel: 'native',
  exportImage: 'native',
};

export class CanvasRenderer implements Renderer {
  readonly id: string;
  readonly element: HTMLElement | null;
  readonly capabilities: RendererCapabilities = CANVAS_RENDERER_CAPABILITIES;

  readonly contentRoot: CanvasGroupShape;
  readonly overlayRoot: CanvasGroupShape;

  private readonly canvas: CanvasLike;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly container?: HTMLElement;
  private readonly pathCache = new CanvasPathCache();
  private readonly imageCache: CanvasImageCache;
  private readonly surfacePool: OffscreenSurfacePool;

  private viewport: RenderViewport = createDefaultViewport();
  private width = 0;
  private height = 0;
  private dpr = 1;
  private destroyed = false;
  private frameCommitCount = 0;

  constructor(options: CanvasRendererOptions) {
    this.id = `canvas-renderer-${nextRendererSeq++}`;
    const createCanvas = options.createCanvas ?? defaultCanvasFactory;
    this.canvas = createCanvas();
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire 2D rendering context');
    }
    this.ctx = ctx;
    this.container = options.container;
    this.element = options.container
      ? (this.canvas as unknown as HTMLElement)
      : null;

    if (options.container && this.element) {
      options.container.appendChild(this.element);
    }

    this.imageCache = new CanvasImageCache(createCanvas, options.onInvalidate);
    this.surfacePool = new OffscreenSurfacePool(createCanvas);

    this.contentRoot = new CanvasGroupShape(this.id, this.pathCache);
    this.overlayRoot = new CanvasGroupShape(this.id, this.pathCache);
  }

  createGroup(): GroupShape {
    return new CanvasGroupShape(this.id, this.pathCache);
  }

  createPath(): PathShape {
    return new CanvasPathShape(this.id, this.pathCache);
  }

  createGlyphRun(): GlyphRunShape {
    return new CanvasGlyphRunShape(this.id, this.pathCache);
  }

  createTextLabel(): TextLabelShape {
    return new CanvasTextLabelShape(this.id);
  }

  setViewport(viewport: RenderViewport): void {
    this.viewport = {
      ...viewport,
      viewMatrix: [...viewport.viewMatrix],
    };
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = Math.max(0, width);
    this.height = Math.max(0, height);
    this.dpr = Math.max(1, dpr);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    if (this.canvas.style) {
      this.canvas.style.width = `${this.width}px`;
      this.canvas.style.height = `${this.height}px`;
    }
  }

  commitFrame(): void {
    if (this.destroyed) {
      return;
    }
    this.frameCommitCount += 1;

    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    if (this.viewport.backgroundColor) {
      ctx.save();
      ctx.fillStyle = this.viewport.backgroundColor;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.restore();
    }

    // 1. Render contentRoot in scene space (dpr * viewMatrix)
    ctx.save();
    const contentMatrix = new Matrix()
      .scale(this.dpr, this.dpr)
      .append(new Matrix(...this.viewport.viewMatrix));
    ctx.setTransform(...contentMatrix.getArray());
    this.renderNode(ctx, this.contentRoot, 1);
    ctx.restore();

    // 2. Render overlayRoot in logical screen space (dpr)
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.renderNode(ctx, this.overlayRoot, 1);
    ctx.restore();
  }

  async waitForResources(): Promise<void> {
    await this.imageCache.waitForAll();
  }

  async exportImage(options?: ExportImageOptions): Promise<Blob> {
    await this.waitForResources();
    this.commitFrame();

    const mimeType = options?.mimeType ?? 'image/png';
    const quality = options?.quality;

    if (typeof this.canvas.toBlob !== 'function') {
      throw new Error('Canvas.toBlob is not available in this environment');
    }

    return new Promise<Blob>((resolve, reject) => {
      this.canvas.toBlob!(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error('Failed to export canvas image'));
          }
        },
        mimeType,
        quality,
      );
    });
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.contentRoot.destroy();
    this.overlayRoot.destroy();
    this.pathCache.clear();
    this.imageCache.destroy();
    this.surfacePool.clear();
    if (this.container && this.element && this.element.parentNode) {
      this.element.parentNode.removeChild(this.element);
    }
  }

  /** Diagnostics helpers for tests & benchmarks */
  get commitCount(): number {
    return this.frameCommitCount;
  }

  get geometryCacheSize(): number {
    return this.pathCache.geometryCacheSize;
  }

  get glyphCacheSize(): number {
    return this.pathCache.glyphCacheSize;
  }

  get offscreenPoolCreatedCount(): number {
    return this.surfacePool.createdCount;
  }

  private renderNode(
    ctx: CanvasRenderingContext2D,
    node: CanvasShapeBase,
    inheritedOpacity: number,
  ): void {
    if (!node.state.visible || node.destroyed) {
      return;
    }
    const effectiveOpacity = inheritedOpacity * node.state.opacity;
    if (effectiveOpacity <= 0) {
      return;
    }

    ctx.save();
    ctx.transform(...node.state.transform);

    switch (node.type) {
      case 'group':
        this.renderGroup(ctx, node as CanvasGroupShape, effectiveOpacity);
        break;
      case 'path':
        this.renderPath(ctx, node as CanvasPathShape, effectiveOpacity);
        break;
      case 'glyphRun':
        this.renderGlyphRun(ctx, node as CanvasGlyphRunShape, effectiveOpacity);
        break;
      case 'textLabel':
        this.renderTextLabel(
          ctx,
          node as CanvasTextLabelShape,
          effectiveOpacity,
        );
        break;
    }

    ctx.restore();
  }

  private renderGroup(
    ctx: CanvasRenderingContext2D,
    group: CanvasGroupShape,
    effectiveOpacity: number,
  ): void {
    if (group.clipGeometry) {
      const fillRule =
        group.clipGeometry.type === 'path'
          ? group.clipGeometry.fillRule ?? 'nonzero'
          : 'nonzero';
      if (group.clipPathEntry?.path2d) {
        ctx.clip(group.clipPathEntry.path2d, fillRule);
      } else {
        traceGeometryOnContext(ctx, group.clipGeometry);
        ctx.clip(fillRule);
      }
    }

    // Isolated group with opacity < 1 composites children as a single layer
    if (group.isolated && effectiveOpacity < 1) {
      const width = Math.max(1, this.canvas.width);
      const height = Math.max(1, this.canvas.height);
      const surface = this.surfacePool.acquire(width, height);
      if (surface) {
        const layerCtx = surface.ctx;
        const currentTransform =
          typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
        if (currentTransform) {
          layerCtx.setTransform(currentTransform);
        }
        for (const child of group.children) {
          this.renderNode(layerCtx, child, 1);
        }
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = effectiveOpacity;
        ctx.drawImage(
          surface.canvas as unknown as CanvasImageSource,
          0,
          0,
          width,
          height,
          0,
          0,
          width,
          height,
        );
        ctx.restore();
        this.surfacePool.release(surface);
        return;
      }
    }

    for (const child of group.children) {
      this.renderNode(ctx, child, effectiveOpacity);
    }
  }

  private renderPath(
    ctx: CanvasRenderingContext2D,
    shape: CanvasPathShape,
    effectiveOpacity: number,
  ): void {
    const geometry = shape.geometry;
    if (!geometry) {
      return;
    }

    const drawToCtx = (targetCtx: CanvasRenderingContext2D) => {
      this.paintPath(targetCtx, shape, geometry, shape.paints);
    };

    const layerCount =
      shape.paints.fills.filter((p) => p.visible !== false).length +
      (shape.paints.strokes?.length ?? 0);

    // Composite multi-layer transparent paths via pooled offscreen layer to avoid overlap bleed
    if (effectiveOpacity < 1 && layerCount > 1) {
      const width = Math.max(1, this.canvas.width);
      const height = Math.max(1, this.canvas.height);
      const surface = this.surfacePool.acquire(width, height);
      if (surface) {
        const layerCtx = surface.ctx;
        const currentTransform =
          typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
        if (currentTransform) {
          layerCtx.setTransform(currentTransform);
        }
        drawToCtx(layerCtx);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = effectiveOpacity;
        ctx.drawImage(
          surface.canvas as unknown as CanvasImageSource,
          0,
          0,
          width,
          height,
          0,
          0,
          width,
          height,
        );
        ctx.restore();
        this.surfacePool.release(surface);
        return;
      }
    }

    if (effectiveOpacity < 1) {
      ctx.globalAlpha = effectiveOpacity;
    }
    drawToCtx(ctx);
  }

  private paintPath(
    ctx: CanvasRenderingContext2D,
    shape: CanvasPathShape,
    geometry: GeometryResource,
    paints: PaintStack,
  ): void {
    const path2d = shape.pathEntry?.path2d ?? null;
    const fillRule =
      geometry.type === 'path' ? geometry.fillRule ?? 'nonzero' : 'nonzero';

    if (!path2d) {
      traceGeometryOnContext(ctx, geometry);
    }

    // 1. Fills in stack order
    for (const paint of paints.fills) {
      if (paint.visible === false) {
        continue;
      }
      if (paint.type === PaintType.Solid) {
        if (paint.attrs.a === 0) continue;
        ctx.fillStyle = rgbaToCss(paint.attrs);
        if (path2d) {
          ctx.fill(path2d, fillRule);
        } else {
          ctx.fill(fillRule);
        }
      } else if (paint.type === PaintType.Image) {
        this.paintImageFill(ctx, paint, geometry, path2d, fillRule);
      }
    }

    // 2. Strokes in stack order
    for (const stroke of paints.strokes ?? []) {
      if (stroke.width <= 0) continue;
      ctx.save();
      ctx.lineWidth = stroke.width;
      if (stroke.lineCap) ctx.lineCap = stroke.lineCap;
      if (stroke.lineJoin) ctx.lineJoin = stroke.lineJoin;
      if (stroke.miterLimit !== undefined) ctx.miterLimit = stroke.miterLimit;
      if (stroke.dash && typeof ctx.setLineDash === 'function') {
        ctx.setLineDash([...stroke.dash]);
        if (stroke.dashOffset !== undefined) {
          ctx.lineDashOffset = stroke.dashOffset;
        }
      }

      for (const paint of stroke.paints) {
        if (paint.visible === false) continue;
        if (paint.type === PaintType.Solid) {
          if (paint.attrs.a === 0) continue;
          ctx.strokeStyle = rgbaToCss(paint.attrs);
          if (path2d) {
            ctx.stroke(path2d);
          } else {
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }
  }

  private paintImageFill(
    ctx: CanvasRenderingContext2D,
    paint: PaintImage,
    geometry: GeometryResource,
    path2d: Path2D | null,
    fillRule: CanvasFillRule,
  ): void {
    const opacity = paint.attrs.opacity ?? 1;
    if (opacity <= 0) return;

    const bounds = getGeometryBounds(geometry);
    const width = bounds.maxX - bounds.minX;
    const height = bounds.maxY - bounds.minY;
    if (width <= 0 || height <= 0) return;

    const src = paint.attrs.src;
    const img = src
      ? this.imageCache.get(src)
      : this.imageCache.getDefaultCheckerboard();
    if (!img || img.width <= 0 || img.height <= 0) {
      return;
    }

    ctx.save();
    ctx.imageSmoothingEnabled = src ? this.viewport.imageSmoothing : false;
    if (opacity < 1) {
      ctx.globalAlpha *= opacity;
    }
    if (path2d) {
      ctx.clip(path2d, fillRule);
    } else {
      traceGeometryOnContext(ctx, geometry);
      ctx.clip(fillRule);
    }

    const scale = Math.max(width / img.width, height / img.height);
    const sw = width / scale;
    const sh = height / scale;
    const sx = (img.width - sw) / 2;
    const sy = (img.height - sh) / 2;

    ctx.drawImage(
      img.source,
      sx,
      sy,
      sw,
      sh,
      bounds.minX,
      bounds.minY,
      width,
      height,
    );
    ctx.restore();
  }

  private renderGlyphRun(
    ctx: CanvasRenderingContext2D,
    shape: CanvasGlyphRunShape,
    effectiveOpacity: number,
  ): void {
    const glyphs = shape.glyphs;
    if (!glyphs || glyphs.items.length === 0) {
      return;
    }
    if (effectiveOpacity < 1) {
      ctx.globalAlpha = effectiveOpacity;
    }

    for (let i = 0; i < glyphs.items.length; i++) {
      const item = glyphs.items[i];
      const path2d = shape.glyphEntries[i]?.path2d ?? null;
      ctx.save();
      ctx.translate(item.x, item.y);

      if (!path2d) {
        ctx.beginPath();
        tracePathCommands(ctx, item.glyph.commands);
      }

      for (const paint of shape.paints.fills) {
        if (paint.visible === false) continue;
        if (paint.type === PaintType.Solid && paint.attrs.a !== 0) {
          ctx.fillStyle = rgbaToCss(paint.attrs);
          if (path2d) {
            ctx.fill(path2d);
          } else {
            ctx.fill();
          }
        }
      }

      for (const stroke of shape.paints.strokes ?? []) {
        if (stroke.width <= 0) continue;
        ctx.lineWidth = stroke.width;
        if (stroke.lineCap) ctx.lineCap = stroke.lineCap;
        if (stroke.lineJoin) ctx.lineJoin = stroke.lineJoin;
        for (const paint of stroke.paints) {
          if (paint.visible === false) continue;
          if (paint.type === PaintType.Solid && paint.attrs.a !== 0) {
            ctx.strokeStyle = rgbaToCss(paint.attrs);
            if (path2d) {
              ctx.stroke(path2d);
            } else {
              ctx.stroke();
            }
          }
        }
      }
      ctx.restore();
    }
  }

  private renderTextLabel(
    ctx: CanvasRenderingContext2D,
    shape: CanvasTextLabelShape,
    effectiveOpacity: number,
  ): void {
    const label = shape.label;
    if (!label || !label.text) {
      return;
    }
    if (effectiveOpacity < 1) {
      ctx.globalAlpha = effectiveOpacity;
    }

    const fontWeight = label.fontWeight ? `${label.fontWeight} ` : '';
    const fontFamily = label.fontFamily ?? 'sans-serif';
    ctx.font = `${fontWeight}${label.fontSize}px ${fontFamily}`;
    ctx.textAlign = label.align ?? 'left';
    ctx.textBaseline = label.baseline ?? 'top';

    const paddingX = label.paddingX ?? 0;
    const paddingY = label.paddingY ?? 0;

    if (label.backgroundColor && label.backgroundColor.a > 0) {
      const measured =
        typeof ctx.measureText === 'function'
          ? ctx.measureText(label.text)
          : { width: label.text.length * label.fontSize * 0.6 };
      const bgW = measured.width + paddingX * 2;
      const bgH = label.fontSize + paddingY * 2;
      let bgX = 0;
      if (label.align === 'center') bgX = -bgW / 2;
      else if (label.align === 'right') bgX = -bgW;
      let bgY = 0;
      if (label.baseline === 'middle') bgY = -bgH / 2;
      else if (label.baseline === 'bottom') bgY = -bgH;

      ctx.fillStyle = rgbaToCss(label.backgroundColor);
      ctx.beginPath();
      traceRoundRect(ctx, bgX, bgY, bgW, bgH, label.borderRadius);
      ctx.fill();
    }

    ctx.fillStyle = rgbaToCss(label.color);
    const textX =
      label.align === 'center'
        ? 0
        : label.align === 'right'
        ? -paddingX
        : paddingX;
    const textY =
      label.baseline === 'middle'
        ? 0
        : label.baseline === 'bottom'
        ? -paddingY
        : paddingY;
    ctx.fillText(label.text, textX, textY, label.maxWidth);
  }
}
