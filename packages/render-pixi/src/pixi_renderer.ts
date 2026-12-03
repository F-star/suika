import {
  createDefaultViewport,
  type CreateRendererOptions,
  type GlyphRunShape,
  type GroupShape,
  type PathShape,
  type Renderer,
  type RendererCapabilities,
  type RenderViewport,
  type TextLabelShape,
} from '@suika/render';

import {
  HeadlessPixiRuntime,
  type PixiAppLike,
  type PixiContainerLike,
  type PixiRuntime,
} from './runtime';
import {
  PixiGlyphRunShape,
  PixiGroupShape,
  PixiPathShape,
  PixiTextLabelShape,
} from './shapes';

let nextPixiRendererSeq = 1;

export const PIXI_RENDERER_CAPABILITIES: RendererCapabilities = {
  backend: 'pixi',
  isolatedGroup: 'native',
  evenOddFillRule: 'fallback',
  clipPath: 'native',
  imageFill: 'fallback',
  dashedStroke: 'fallback',
  glyphRun: 'native',
  textLabel: 'native',
  exportImage: 'unsupported',
  fallbackNotes: {
    evenOddFillRule:
      'PixiJS triangulates paths with holes using earcut; complex evenodd self-intersections may require path boolean preprocessing.',
    dashedStroke:
      'Dashed stroke is planned via tessellated segments in Phase 5.',
  },
};

export interface PixiRendererOptions extends CreateRendererOptions {
  runtime?: PixiRuntime;
}

export class PixiRenderer implements Renderer {
  readonly id: string;
  readonly element: HTMLElement | null;
  readonly capabilities: RendererCapabilities = PIXI_RENDERER_CAPABILITIES;

  readonly contentRoot: PixiGroupShape;
  readonly overlayRoot: PixiGroupShape;

  private readonly contentCamera: PixiContainerLike;
  private viewport: RenderViewport = createDefaultViewport();
  private destroyed = false;
  private frameCommitCount = 0;

  private constructor(
    private readonly runtime: PixiRuntime,
    private readonly app: PixiAppLike,
    private readonly container?: HTMLElement,
  ) {
    this.id = `pixi-renderer-${nextPixiRendererSeq++}`;
    this.element = container ? app.view : null;
    if (container && this.element) {
      container.appendChild(this.element);
    }

    this.contentCamera = runtime.createContainer();
    this.contentCamera.isRenderGroup = true;
    this.contentRoot = new PixiGroupShape(this.id, runtime);
    this.overlayRoot = new PixiGroupShape(this.id, runtime);

    this.contentCamera.addChild(this.contentRoot.node);
    this.app.stage.addChild(this.contentCamera);
    this.app.stage.addChild(this.overlayRoot.node);
  }

  static async create(options: PixiRendererOptions): Promise<PixiRenderer> {
    const runtime = options.runtime ?? new HeadlessPixiRuntime();
    const app = await runtime.createApp({ container: options.container });
    return new PixiRenderer(runtime, app, options.container);
  }

  createGroup(): GroupShape {
    return new PixiGroupShape(this.id, this.runtime);
  }

  createPath(): PathShape {
    return new PixiPathShape(this.id, this.runtime);
  }

  createGlyphRun(): GlyphRunShape {
    return new PixiGlyphRunShape(this.id, this.runtime);
  }

  createTextLabel(): TextLabelShape {
    return new PixiTextLabelShape(this.id, this.runtime);
  }

  setViewport(viewport: RenderViewport): void {
    this.viewport = {
      ...viewport,
      viewMatrix: [...viewport.viewMatrix],
    };
  }

  resize(width: number, height: number, dpr: number): void {
    this.app.resize(Math.max(0, width), Math.max(0, height), Math.max(1, dpr));
  }

  commitFrame(): void {
    if (this.destroyed) {
      return;
    }
    this.frameCommitCount += 1;
    this.app.setBackground(this.viewport.backgroundColor);
    this.contentCamera.setFromMatrix(this.viewport.viewMatrix);

    this.contentRoot.sync();
    this.overlayRoot.sync();
    this.app.render();
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.contentRoot.destroy();
    this.overlayRoot.destroy();
    this.contentCamera.destroy();
    this.app.destroy();
    if (this.container && this.element && this.element.parentNode) {
      this.element.parentNode.removeChild(this.element);
    }
  }

  get commitCount(): number {
    return this.frameCommitCount;
  }
}
