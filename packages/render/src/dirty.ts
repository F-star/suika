export const RenderDirty = {
  None: 0,
  Transform: 1 << 0,
  Geometry: 1 << 1,
  Paint: 1 << 2,
  State: 1 << 3,
  Layout: 1 << 4,
  Structure: 1 << 5,
  All: (1 << 6) - 1,
} as const;

export type RenderDirty = number;
