import {
  type CreateRendererOptions,
  type RenderBackend,
  type Renderer,
} from '@suika/render';

import { type SvgElementFactory } from './svg_dom';
import { SvgRenderer, type SvgRendererOptions } from './svg_renderer';

export * from './shapes';
export * from './svg_dom';
export * from './svg_renderer';

export interface SvgRenderBackendOptions {
  createElement?: SvgElementFactory;
}

export class SvgRenderBackend implements RenderBackend {
  readonly name = 'svg';

  constructor(private readonly options?: SvgRenderBackendOptions) {}

  async createRenderer(options: CreateRendererOptions): Promise<Renderer> {
    const rendererOpts: SvgRendererOptions = {
      ...options,
      createElement: this.options?.createElement,
    };
    return new SvgRenderer(rendererOpts);
  }
}
