export interface CanvasLike {
  width: number;
  height: number;
  style?: { width?: string; height?: string };
  getContext(type: '2d'): CanvasRenderingContext2D | null;
  toBlob?: (
    callback: (blob: Blob | null) => void,
    type?: string,
    quality?: number,
  ) => void;
}

export type CanvasFactory = () => CanvasLike;

export interface LoadedImageLike {
  readonly width: number;
  readonly height: number;
  readonly source: CanvasImageSource;
}

export class CanvasImageCache {
  private images = new Map<string, LoadedImageLike>();
  private pending = new Map<string, Promise<void>>();
  private defaultCheckerboard: LoadedImageLike | null = null;
  private destroyed = false;

  constructor(
    private readonly createCanvas: CanvasFactory,
    private readonly onInvalidate: () => void,
  ) {}

  getDefaultCheckerboard(): LoadedImageLike | null {
    if (this.defaultCheckerboard) {
      return this.defaultCheckerboard;
    }
    const canvas = this.createCanvas();
    canvas.width = 4;
    canvas.height = 4;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return null;
    }
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        ctx.fillStyle = (i + j) % 2 === 0 ? 'black' : 'white';
        ctx.fillRect(i, j, 1, 1);
      }
    }
    this.defaultCheckerboard = {
      width: 4,
      height: 4,
      source: canvas as unknown as CanvasImageSource,
    };
    return this.defaultCheckerboard;
  }

  get(src: string): LoadedImageLike | undefined {
    const cached = this.images.get(src);
    if (cached) {
      return cached;
    }
    this.load(src);
    return undefined;
  }

  private load(src: string): void {
    if (this.destroyed || this.pending.has(src)) {
      return;
    }
    if (typeof Image === 'undefined') {
      return;
    }
    const promise = new Promise<void>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        this.pending.delete(src);
        if (this.destroyed) {
          resolve();
          return;
        }
        this.images.set(src, {
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
          source: img,
        });
        this.onInvalidate();
        resolve();
      };
      img.onerror = () => {
        this.pending.delete(src);
        resolve();
      };
      img.src = src;
    });
    this.pending.set(src, promise);
  }

  async waitForAll(): Promise<void> {
    if (this.pending.size === 0) {
      return;
    }
    await Promise.all([...this.pending.values()]);
  }

  destroy(): void {
    this.destroyed = true;
    this.images.clear();
    this.pending.clear();
    this.defaultCheckerboard = null;
  }
}
