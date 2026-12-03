import { type RendererCapabilities } from './capabilities';
import {
  type GlyphRunShape,
  type GroupShape,
  type PathShape,
  type TextLabelShape,
} from './shape';
import { type RenderViewport } from './viewport';

export interface ExportImageOptions {
  mimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
  quality?: number;
}

export interface Renderer {
  readonly id: string;
  readonly element: HTMLElement | SVGElement | null;
  readonly capabilities: RendererCapabilities;

  readonly contentRoot: GroupShape;
  readonly overlayRoot: GroupShape;

  createGroup(): GroupShape;
  createPath(): PathShape;
  createGlyphRun(): GlyphRunShape;
  createTextLabel(): TextLabelShape;

  setViewport(viewport: RenderViewport): void;
  resize(width: number, height: number, dpr: number): void;

  commitFrame(): void;
  waitForResources?(): Promise<void>;
  exportImage?(options?: ExportImageOptions): Promise<Blob>;
  destroy(): void;
}

export interface CreateRendererOptions {
  /** Omit to create an offscreen renderer (e.g. export). */
  container?: HTMLElement;
  onInvalidate: () => void;
}

export interface RenderBackend {
  readonly name: string;
  createRenderer(options: CreateRendererOptions): Promise<Renderer>;
}
