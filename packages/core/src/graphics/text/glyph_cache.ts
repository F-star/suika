import { type IPathCommand } from '@suika/geo';
import { type GlyphGeometryResource } from '@suika/render';
import { type PathCommand as OpenTypePathCommand } from 'opentype.js';

const convertOpenTypeCommandsToLogicalPx = (
  commands: readonly OpenTypePathCommand[],
  scale: number,
): IPathCommand[] => {
  const result: IPathCommand[] = [];
  for (const cmd of commands) {
    if (cmd.type === 'M') {
      result.push({
        type: 'M',
        points: [{ x: cmd.x * scale, y: -cmd.y * scale }],
      });
    } else if (cmd.type === 'L') {
      result.push({
        type: 'L',
        points: [{ x: cmd.x * scale, y: -cmd.y * scale }],
      });
    } else if (cmd.type === 'C') {
      result.push({
        type: 'C',
        points: [
          { x: cmd.x1 * scale, y: -cmd.y1 * scale },
          { x: cmd.x2 * scale, y: -cmd.y2 * scale },
          { x: cmd.x * scale, y: -cmd.y * scale },
        ],
      });
    } else if (cmd.type === 'Q') {
      result.push({
        type: 'Q',
        points: [
          { x: cmd.x1 * scale, y: -cmd.y1 * scale },
          { x: cmd.x * scale, y: -cmd.y * scale },
        ],
      });
    } else if (cmd.type === 'Z') {
      result.push({ type: 'Z', points: [] });
    }
  }
  return result;
};

/**
 * Shared cache of single-glyph outlines pre-scaled into logical pixel space
 * (Y-axis down) keyed by `(fontFamily, glyphId, fontSize)`.
 */
export class GlyphGeometryCache {
  private cache = new Map<string, GlyphGeometryResource>();

  getOrCreate(params: {
    fontFamily: string;
    glyphId: number;
    fontSize: number;
    unitsPerEm: number;
    commands: readonly OpenTypePathCommand[];
  }): GlyphGeometryResource {
    const key = `${params.fontFamily}:${params.glyphId}:${params.fontSize}`;
    const cached = this.cache.get(key);
    if (cached) {
      return cached;
    }
    const scale =
      params.unitsPerEm > 0 ? params.fontSize / params.unitsPerEm : 1;
    const resource: GlyphGeometryResource = {
      key,
      fontFamily: params.fontFamily,
      glyphId: params.glyphId,
      fontSize: params.fontSize,
      version: 1,
      commands: convertOpenTypeCommandsToLogicalPx(params.commands, scale),
    };
    this.cache.set(key, resource);
    return resource;
  }

  get size(): number {
    return this.cache.size;
  }

  clear(): void {
    this.cache.clear();
  }
}

export const glyphGeometryCache = new GlyphGeometryCache();
