import { type IMatrixArr } from '@suika/geo';
import {
  type GeometryResource,
  type GlyphRunResource,
  type PaintStack,
  type TextLabelResource,
} from '@suika/render';

export interface PixiContainerLike {
  visible: boolean;
  alpha: number;
  isRenderGroup?: boolean;
  mask: PixiGraphicsLike | null;
  filters?: unknown[] | null;
  readonly children: PixiContainerLike[];
  setFromMatrix(matrix: IMatrixArr): void;
  addChildAt(child: PixiContainerLike, index: number): void;
  addChild(child: PixiContainerLike): void;
  removeChild(child: PixiContainerLike): void;
  destroy(): void;
}

export interface PixiGraphicsLike extends PixiContainerLike {
  clear(): void;
  drawGeometry(geometry: GeometryResource, paints: PaintStack): void;
  drawMaskGeometry(geometry: GeometryResource): void;
  drawGlyphRun(glyphs: GlyphRunResource, paints: PaintStack): void;
}

export interface PixiTextLike extends PixiContainerLike {
  updateLabel(label: TextLabelResource): void;
}

export interface PixiAppLike {
  readonly view: HTMLElement | null;
  readonly stage: PixiContainerLike;
  setBackground(color: string): void;
  resize(width: number, height: number, dpr: number): void;
  render(): void;
  destroy(): void;
}

export interface PixiRuntime {
  createApp(options: { container?: HTMLElement }): Promise<PixiAppLike>;
  createContainer(): PixiContainerLike;
  createGraphics(): PixiGraphicsLike;
  createText(): PixiTextLike;
  createIsolationFilter(alpha: number): unknown;
}

/**
 * Headless Pixi runtime used for contract regression tests and environments
 * where WebGL / pixi.js is not installed. Preserves exact retained-node,
 * matrix, isolation filter, mask, and draw rebuild semantics.
 */
export class HeadlessPixiContainer implements PixiContainerLike {
  visible = true;
  alpha = 1;
  isRenderGroup = false;
  mask: PixiGraphicsLike | null = null;
  filters: unknown[] | null = null;
  matrix: IMatrixArr = [1, 0, 0, 1, 0, 0];
  readonly children: HeadlessPixiContainer[] = [];
  parent: HeadlessPixiContainer | null = null;
  destroyed = false;

  setFromMatrix(matrix: IMatrixArr): void {
    this.matrix = [...matrix];
  }

  addChild(child: PixiContainerLike): void {
    this.addChildAt(child, this.children.length);
  }

  addChildAt(child: PixiContainerLike, index: number): void {
    const node = child as HeadlessPixiContainer;
    if (node.parent) {
      node.parent.removeChild(node);
    }
    const clamped = Math.max(0, Math.min(index, this.children.length));
    this.children.splice(clamped, 0, node);
    node.parent = this;
  }

  removeChild(child: PixiContainerLike): void {
    const idx = this.children.indexOf(child as HeadlessPixiContainer);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      (child as HeadlessPixiContainer).parent = null;
    }
  }

  destroy(): void {
    this.destroyed = true;
    if (this.parent) {
      this.parent.removeChild(this);
    }
    for (const child of this.children) {
      child.parent = null;
    }
    this.children.length = 0;
    this.mask = null;
    this.filters = null;
  }
}

export class HeadlessPixiGraphics
  extends HeadlessPixiContainer
  implements PixiGraphicsLike
{
  lastGeometry: GeometryResource | null = null;
  lastPaints: PaintStack | null = null;
  lastGlyphs: GlyphRunResource | null = null;
  lastMaskGeometry: GeometryResource | null = null;
  rebuildCount = 0;

  clear(): void {
    this.lastGeometry = null;
    this.lastPaints = null;
    this.lastGlyphs = null;
  }

  drawGeometry(geometry: GeometryResource, paints: PaintStack): void {
    this.lastGeometry = geometry;
    this.lastPaints = paints;
    this.rebuildCount += 1;
  }

  drawMaskGeometry(geometry: GeometryResource): void {
    this.lastMaskGeometry = geometry;
    this.rebuildCount += 1;
  }

  drawGlyphRun(glyphs: GlyphRunResource, paints: PaintStack): void {
    this.lastGlyphs = glyphs;
    this.lastPaints = paints;
    this.rebuildCount += 1;
  }
}

export class HeadlessPixiText
  extends HeadlessPixiContainer
  implements PixiTextLike
{
  lastLabel: TextLabelResource | null = null;
  mode: 'static-bitmap' | 'dynamic-text' = 'dynamic-text';

  updateLabel(label: TextLabelResource): void {
    this.lastLabel = label;
    this.mode = label.charset === 'ascii' ? 'static-bitmap' : 'dynamic-text';
  }
}

export class HeadlessPixiRuntime implements PixiRuntime {
  renderCallCount = 0;
  lastBackground = '';
  lastSize = { width: 0, height: 0, dpr: 1 };

  async createApp(): Promise<PixiAppLike> {
    const stage = new HeadlessPixiContainer();
    return {
      view: null,
      stage,
      setBackground: (color: string) => {
        this.lastBackground = color;
      },
      resize: (width: number, height: number, dpr: number) => {
        this.lastSize = { width, height, dpr };
      },
      render: () => {
        this.renderCallCount += 1;
      },
      destroy: () => {
        stage.destroy();
      },
    };
  }

  createContainer(): PixiContainerLike {
    return new HeadlessPixiContainer();
  }

  createGraphics(): PixiGraphicsLike {
    return new HeadlessPixiGraphics();
  }

  createText(): PixiTextLike {
    return new HeadlessPixiText();
  }

  createIsolationFilter(alpha: number): unknown {
    return { type: 'AlphaFilter', alpha };
  }
}
