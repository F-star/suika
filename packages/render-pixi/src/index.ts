import {
  type CreateRendererOptions,
  type RenderBackend,
  type Renderer,
} from '@suika/render';

import { PixiRenderer } from './pixi_renderer';
import { type PixiRuntime } from './runtime';

export * from './pixi_renderer';
export * from './runtime';
export * from './shapes';

export interface PixiRenderBackendOptions {
  runtime?: PixiRuntime;
}

export class PixiRenderBackend implements RenderBackend {
  readonly name = 'pixi';

  constructor(private readonly options?: PixiRenderBackendOptions) {}

  async createRenderer(options: CreateRendererOptions): Promise<Renderer> {
    return PixiRenderer.create({
      ...options,
      runtime: this.options?.runtime,
    });
  }
}
