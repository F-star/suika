import { type IPathCommand } from '@suika/geo';
import {
  type GeometryResource,
  type GlyphGeometryResource,
  RefCountedResourceCache,
} from '@suika/render';

export const tracePathCommands = (
  target: Pick<
    CanvasRenderingContext2D,
    'moveTo' | 'lineTo' | 'bezierCurveTo' | 'quadraticCurveTo' | 'closePath'
  >,
  commands: readonly IPathCommand[],
): void => {
  for (const cmd of commands) {
    if (cmd.type === 'M' && cmd.points[0]) {
      target.moveTo(cmd.points[0].x, cmd.points[0].y);
    } else if (cmd.type === 'L' && cmd.points[0]) {
      target.lineTo(cmd.points[0].x, cmd.points[0].y);
    } else if (cmd.type === 'C' && cmd.points.length >= 3) {
      target.bezierCurveTo(
        cmd.points[0].x,
        cmd.points[0].y,
        cmd.points[1].x,
        cmd.points[1].y,
        cmd.points[2].x,
        cmd.points[2].y,
      );
    } else if (cmd.type === 'Q' && cmd.points.length >= 2) {
      target.quadraticCurveTo(
        cmd.points[0].x,
        cmd.points[0].y,
        cmd.points[1].x,
        cmd.points[1].y,
      );
    } else if (cmd.type === 'Z' || cmd.type === 'z') {
      target.closePath();
    }
  }
};

export const traceRoundRect = (
  target: Pick<
    CanvasRenderingContext2D,
    'moveTo' | 'lineTo' | 'arcTo' | 'closePath' | 'rect'
  > & {
    roundRect?: (
      x: number,
      y: number,
      w: number,
      h: number,
      radii?: number | number[],
    ) => void;
  },
  x: number,
  y: number,
  width: number,
  height: number,
  cornerRadius?: number,
): void => {
  const maxRadius = Math.max(0, Math.min(width, height) / 2);
  const r = Math.min(Math.max(0, cornerRadius ?? 0), maxRadius);
  if (r <= 0) {
    target.rect(x, y, width, height);
    return;
  }
  if (typeof target.roundRect === 'function') {
    target.roundRect(x, y, width, height, r);
    return;
  }
  target.moveTo(x + r, y);
  target.lineTo(x + width - r, y);
  target.arcTo(x + width, y, x + width, y + r, r);
  target.lineTo(x + width, y + height - r);
  target.arcTo(x + width, y + height, x + width - r, y + height, r);
  target.lineTo(x + r, y + height);
  target.arcTo(x, y + height, x, y + height - r, r);
  target.lineTo(x, y + r);
  target.arcTo(x, y, x + r, y, r);
  target.closePath();
};

export const traceGeometryOnContext = (
  ctx: CanvasRenderingContext2D,
  geometry: GeometryResource,
): void => {
  ctx.beginPath();
  switch (geometry.type) {
    case 'rect':
      traceRoundRect(
        ctx,
        geometry.x,
        geometry.y,
        geometry.width,
        geometry.height,
        geometry.cornerRadius,
      );
      break;
    case 'ellipse':
      ctx.ellipse(
        geometry.x + geometry.width / 2,
        geometry.y + geometry.height / 2,
        Math.max(0, geometry.width / 2),
        Math.max(0, geometry.height / 2),
        0,
        0,
        Math.PI * 2,
      );
      break;
    case 'path':
      tracePathCommands(ctx, geometry.commands);
      break;
  }
};

export const buildPath2DFromGeometry = (
  geometry: GeometryResource,
): Path2D | null => {
  if (typeof Path2D === 'undefined') {
    return null;
  }
  const path = new Path2D();
  switch (geometry.type) {
    case 'rect':
      traceRoundRect(
        path as unknown as CanvasRenderingContext2D,
        geometry.x,
        geometry.y,
        geometry.width,
        geometry.height,
        geometry.cornerRadius,
      );
      break;
    case 'ellipse':
      path.ellipse(
        geometry.x + geometry.width / 2,
        geometry.y + geometry.height / 2,
        Math.max(0, geometry.width / 2),
        Math.max(0, geometry.height / 2),
        0,
        0,
        Math.PI * 2,
      );
      break;
    case 'path':
      tracePathCommands(
        path as unknown as CanvasRenderingContext2D,
        geometry.commands,
      );
      break;
  }
  return path;
};

export const buildPath2DFromGlyph = (
  glyph: GlyphGeometryResource,
): Path2D | null => {
  if (typeof Path2D === 'undefined') {
    return null;
  }
  const path = new Path2D();
  tracePathCommands(
    path as unknown as CanvasRenderingContext2D,
    glyph.commands,
  );
  return path;
};

export interface CachedPathEntry {
  readonly path2d: Path2D | null;
}

export class CanvasPathCache {
  private readonly geometryCache =
    new RefCountedResourceCache<CachedPathEntry>();
  private readonly glyphCache = new RefCountedResourceCache<CachedPathEntry>();

  static geometryKey(geometry: GeometryResource): string {
    return `${geometry.id}@${geometry.version}`;
  }

  static glyphKey(glyph: GlyphGeometryResource): string {
    return `${glyph.key}@${glyph.version}`;
  }

  acquireGeometry(geometry: GeometryResource): {
    key: string;
    entry: CachedPathEntry;
  } {
    const key = CanvasPathCache.geometryKey(geometry);
    const entry = this.geometryCache.acquire(key, () => ({
      path2d: buildPath2DFromGeometry(geometry),
    }));
    return { key, entry };
  }

  releaseGeometry(key: string): void {
    this.geometryCache.release(key);
  }

  acquireGlyph(glyph: GlyphGeometryResource): {
    key: string;
    entry: CachedPathEntry;
  } {
    const key = CanvasPathCache.glyphKey(glyph);
    const entry = this.glyphCache.acquire(key, () => ({
      path2d: buildPath2DFromGlyph(glyph),
    }));
    return { key, entry };
  }

  releaseGlyph(key: string): void {
    this.glyphCache.release(key);
  }

  get geometryCacheSize(): number {
    return this.geometryCache.size;
  }

  get glyphCacheSize(): number {
    return this.glyphCache.size;
  }

  clear(): void {
    this.geometryCache.clear();
    this.glyphCache.clear();
  }
}
