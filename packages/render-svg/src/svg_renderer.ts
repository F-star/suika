import {
  createDefaultViewport,
  type CreateRendererOptions,
  type GlyphRunShape,
  type GroupShape,
  type PathShape,
  RefCountedResourceCache,
  type Renderer,
  type RendererCapabilities,
  type RenderViewport,
  type TextLabelShape,
} from '@suika/render';

import {
  type SvgClipDefEntry,
  SvgGlyphRunShape,
  SvgGroupShape,
  SvgPathShape,
  SvgTextLabelShape,
} from './shapes';
import {
  createDefaultSvgElementFactory,
  matrixToSvgTransform,
  SVG_NS,
  type SvgElementFactory,
  type SvgNodeLike,
} from './svg_dom';

let nextSvgRendererSeq = 1;

export interface SvgRendererOptions extends CreateRendererOptions {
  createElement?: SvgElementFactory;
}

export const SVG_RENDERER_CAPABILITIES: RendererCapabilities = {
  backend: 'svg',
  isolatedGroup: 'native',
  evenOddFillRule: 'native',
  clipPath: 'native',
  imageFill: 'fallback',
  dashedStroke: 'native',
  glyphRun: 'native',
  textLabel: 'native',
  exportImage: 'unsupported',
  fallbackNotes: {
    imageFill:
      'First-version SVG backend supports solid fills; image pattern fill is planned for later phases.',
  },
};

export class SvgRenderer implements Renderer {
  readonly id: string;
  readonly element: SVGElement | null;
  readonly capabilities: RendererCapabilities = SVG_RENDERER_CAPABILITIES;

  readonly contentRoot: SvgGroupShape;
  readonly overlayRoot: SvgGroupShape;

  private readonly svgRoot: SvgNodeLike;
  private readonly defsNode: SvgNodeLike;
  private readonly bgRect: SvgNodeLike;
  private readonly contentCameraNode: SvgNodeLike;
  private readonly createEl: SvgElementFactory;
  private readonly container?: HTMLElement;
  private readonly clipCache: RefCountedResourceCache<SvgClipDefEntry>;

  private viewport: RenderViewport = createDefaultViewport();
  private destroyed = false;
  private frameCommitCount = 0;

  constructor(options: SvgRendererOptions) {
    this.id = `svg-renderer-${nextSvgRendererSeq++}`;
    this.createEl = options.createElement ?? createDefaultSvgElementFactory();
    this.container = options.container;

    this.svgRoot = this.createEl('svg');
    this.svgRoot.setAttribute('xmlns', SVG_NS);
    this.defsNode = this.createEl('defs');
    this.bgRect = this.createEl('rect');
    this.bgRect.setAttribute('x', '0');
    this.bgRect.setAttribute('y', '0');
    this.bgRect.setAttribute('width', '100%');
    this.bgRect.setAttribute('height', '100%');
    this.contentCameraNode = this.createEl('g');

    this.clipCache = new RefCountedResourceCache<SvgClipDefEntry>((entry) => {
      if (entry.node.parentNode === this.defsNode) {
        this.defsNode.removeChild(entry.node);
      }
    });

    this.contentRoot = new SvgGroupShape(
      this.id,
      this.createEl,
      this.defsNode,
      this.clipCache,
    );
    this.overlayRoot = new SvgGroupShape(
      this.id,
      this.createEl,
      this.defsNode,
      this.clipCache,
    );

    this.contentCameraNode.appendChild(this.contentRoot.node);
    this.svgRoot.appendChild(this.defsNode);
    this.svgRoot.appendChild(this.bgRect);
    this.svgRoot.appendChild(this.contentCameraNode);
    this.svgRoot.appendChild(this.overlayRoot.node);

    this.element = options.container
      ? (this.svgRoot as unknown as SVGElement)
      : null;

    if (options.container && this.element) {
      options.container.appendChild(this.element);
    }
  }

  createGroup(): GroupShape {
    return new SvgGroupShape(
      this.id,
      this.createEl,
      this.defsNode,
      this.clipCache,
    );
  }

  createPath(): PathShape {
    return new SvgPathShape(this.id, this.createEl);
  }

  createGlyphRun(): GlyphRunShape {
    return new SvgGlyphRunShape(this.id, this.createEl);
  }

  createTextLabel(): TextLabelShape {
    return new SvgTextLabelShape(this.id, this.createEl);
  }

  setViewport(viewport: RenderViewport): void {
    this.viewport = {
      ...viewport,
      viewMatrix: [...viewport.viewMatrix],
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  resize(width: number, height: number, _dpr: number): void {
    const safeW = Math.max(0, width);
    const safeH = Math.max(0, height);
    this.svgRoot.setAttribute('width', String(safeW));
    this.svgRoot.setAttribute('height', String(safeH));
    this.svgRoot.setAttribute('viewBox', `0 0 ${safeW} ${safeH}`);
  }

  commitFrame(): void {
    if (this.destroyed) {
      return;
    }
    this.frameCommitCount += 1;

    this.bgRect.setAttribute(
      'fill',
      this.viewport.backgroundColor || 'transparent',
    );
    this.contentCameraNode.setAttribute(
      'transform',
      matrixToSvgTransform(this.viewport.viewMatrix),
    );

    this.contentRoot.syncToDom(1);
    this.overlayRoot.syncToDom(1);
  }

  toSvgString(): string {
    if (typeof this.svgRoot.toSvgString === 'function') {
      return this.svgRoot.toSvgString();
    }
    if (typeof XMLSerializer !== 'undefined') {
      return new XMLSerializer().serializeToString(
        this.svgRoot as unknown as Node,
      );
    }
    return '';
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.contentRoot.destroy();
    this.overlayRoot.destroy();
    this.clipCache.clear();
    if (this.container && this.element && this.element.parentNode) {
      this.element.parentNode.removeChild(this.element);
    }
  }

  get commitCount(): number {
    return this.frameCommitCount;
  }

  get clipDefCount(): number {
    return this.clipCache.size;
  }
}
