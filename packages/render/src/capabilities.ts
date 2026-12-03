export type CapabilitySupport = 'native' | 'fallback' | 'unsupported';

export interface RendererCapabilities {
  readonly backend: 'canvas2d' | 'pixi' | 'svg' | string;
  readonly isolatedGroup: CapabilitySupport;
  readonly evenOddFillRule: CapabilitySupport;
  readonly clipPath: CapabilitySupport;
  readonly imageFill: CapabilitySupport;
  readonly dashedStroke: CapabilitySupport;
  readonly glyphRun: CapabilitySupport;
  readonly textLabel: CapabilitySupport;
  readonly exportImage: CapabilitySupport;
  readonly fallbackNotes?: Readonly<Record<string, string>>;
}
