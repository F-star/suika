import {
  type CreateRendererOptions,
  type RenderBackend,
  type Renderer,
} from '@suika/render';

import { CanvasRenderer, type CanvasRendererOptions } from './canvas_renderer';
import { type CanvasFactory } from './image_cache';

export * from './canvas_renderer';
export * from './image_cache';
export * from './offscreen_pool';
export * from './path_builder';
export * from './shapes';

export interface CanvasRenderBackendOptions {
  createCanvas?: CanvasFactory;
  enableContentCache?: boolean;
}

export class CanvasRenderBackend implements RenderBackend {
  readonly name = 'canvas2d';

  constructor(private readonly options?: CanvasRenderBackendOptions) {}

  async createRenderer(options: CreateRendererOptions): Promise<Renderer> {
    const rendererOpts: CanvasRendererOptions = {
      ...options,
      createCanvas: this.options?.createCanvas,
      enableContentCache: this.options?.enableContentCache,
    };
    return new CanvasRenderer(rendererOpts);
  }
}
