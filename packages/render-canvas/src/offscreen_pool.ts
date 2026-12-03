import { type CanvasFactory, type CanvasLike } from './image_cache';

export interface PooledSurface {
  readonly canvas: CanvasLike;
  readonly ctx: CanvasRenderingContext2D;
}

/**
 * Pool of reusable offscreen 2D surfaces sized to the needed layer bounds,
 * avoiding allocating a full-viewport canvas per isolated/transparent draw.
 */
export class OffscreenSurfacePool {
  private freeList: PooledSurface[] = [];
  private activeCount = 0;
  private totalCreated = 0;

  constructor(private readonly createCanvas: CanvasFactory) {}

  acquire(width: number, height: number): PooledSurface | null {
    const safeW = Math.max(1, Math.ceil(width));
    const safeH = Math.max(1, Math.ceil(height));

    let surface = this.freeList.pop();
    if (!surface) {
      const canvas = this.createCanvas();
      canvas.width = safeW;
      canvas.height = safeH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return null;
      }
      this.totalCreated += 1;
      surface = { canvas, ctx };
    } else {
      if (surface.canvas.width < safeW || surface.canvas.height < safeH) {
        surface.canvas.width = Math.max(surface.canvas.width, safeW);
        surface.canvas.height = Math.max(surface.canvas.height, safeH);
      }
      surface.ctx.setTransform(1, 0, 0, 1, 0, 0);
      surface.ctx.clearRect(0, 0, safeW, safeH);
    }

    this.activeCount += 1;
    return surface;
  }

  release(surface: PooledSurface): void {
    this.activeCount = Math.max(0, this.activeCount - 1);
    this.freeList.push(surface);
  }

  get createdCount(): number {
    return this.totalCreated;
  }

  get activeSurfaceCount(): number {
    return this.activeCount;
  }

  clear(): void {
    this.freeList = [];
    this.activeCount = 0;
  }
}
