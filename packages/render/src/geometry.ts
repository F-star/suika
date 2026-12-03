import {
  GeoBezier,
  getPointsBbox,
  type IBox,
  type IPathCommand,
  type IPoint,
  mergeBoxes,
} from '@suika/geo';

export type FillRule = 'nonzero' | 'evenodd';

interface BaseGeometryResource {
  readonly id: string;
  readonly version: number;
  readonly bounds?: Readonly<IBox>;
}

export interface RectGeometryResource extends BaseGeometryResource {
  readonly type: 'rect';
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly cornerRadius?: number;
}

export interface EllipseGeometryResource extends BaseGeometryResource {
  readonly type: 'ellipse';
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PathGeometryResource extends BaseGeometryResource {
  readonly type: 'path';
  readonly commands: readonly IPathCommand[];
  readonly fillRule?: FillRule;
}

export type GeometryResource =
  | RectGeometryResource
  | EllipseGeometryResource
  | PathGeometryResource;

export const computePathCommandsBounds = (
  commands: readonly IPathCommand[],
): IBox => {
  const boxes: IBox[] = [];
  let current: IPoint | null = null;
  let subPathStart: IPoint | null = null;

  for (const cmd of commands) {
    if (cmd.type === 'M' && cmd.points[0]) {
      current = cmd.points[0];
      subPathStart = cmd.points[0];
      boxes.push(getPointsBbox([current]));
    } else if (cmd.type === 'L' && cmd.points[0]) {
      const next = cmd.points[0];
      if (current) {
        boxes.push(getPointsBbox([current, next]));
      } else {
        boxes.push(getPointsBbox([next]));
      }
      current = next;
    } else if (cmd.type === 'C' && cmd.points.length >= 3) {
      const [cp1, cp2, end] = cmd.points;
      if (current) {
        boxes.push(new GeoBezier([current, cp1, cp2, end]).getBbox());
      } else {
        boxes.push(getPointsBbox([end]));
      }
      current = end;
    } else if (cmd.type === 'Q' && cmd.points.length >= 2) {
      const [qcp, end] = cmd.points;
      if (current) {
        // Degree-elevate quadratic bezier to exact cubic bezier for GeoBezier
        const cp1: IPoint = {
          x: current.x + (2 / 3) * (qcp.x - current.x),
          y: current.y + (2 / 3) * (qcp.y - current.y),
        };
        const cp2: IPoint = {
          x: end.x + (2 / 3) * (qcp.x - end.x),
          y: end.y + (2 / 3) * (qcp.y - end.y),
        };
        boxes.push(new GeoBezier([current, cp1, cp2, end]).getBbox());
      } else {
        boxes.push(getPointsBbox([end]));
      }
      current = end;
    } else if (cmd.type === 'Z' || cmd.type === 'z') {
      if (subPathStart) {
        current = subPathStart;
      }
    }
  }

  if (boxes.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  return mergeBoxes(boxes);
};

export const getGeometryBounds = (geometry: GeometryResource): IBox => {
  if (geometry.bounds) {
    return { ...geometry.bounds };
  }
  switch (geometry.type) {
    case 'rect':
    case 'ellipse':
      return {
        minX: geometry.x,
        minY: geometry.y,
        maxX: geometry.x + geometry.width,
        maxY: geometry.y + geometry.height,
      };
    case 'path':
      return computePathCommandsBounds(geometry.commands);
  }
};

export const createRectGeometry = (params: {
  id: string;
  version: number;
  x?: number;
  y?: number;
  width: number;
  height: number;
  cornerRadius?: number;
}): RectGeometryResource => {
  const x = params.x ?? 0;
  const y = params.y ?? 0;
  return {
    type: 'rect',
    id: params.id,
    version: params.version,
    x,
    y,
    width: params.width,
    height: params.height,
    cornerRadius: params.cornerRadius,
    bounds: {
      minX: x,
      minY: y,
      maxX: x + params.width,
      maxY: y + params.height,
    },
  };
};

export const createEllipseGeometry = (params: {
  id: string;
  version: number;
  x?: number;
  y?: number;
  width: number;
  height: number;
}): EllipseGeometryResource => {
  const x = params.x ?? 0;
  const y = params.y ?? 0;
  return {
    type: 'ellipse',
    id: params.id,
    version: params.version,
    x,
    y,
    width: params.width,
    height: params.height,
    bounds: {
      minX: x,
      minY: y,
      maxX: x + params.width,
      maxY: y + params.height,
    },
  };
};

export const createPathGeometry = (params: {
  id: string;
  version: number;
  commands: readonly IPathCommand[];
  fillRule?: FillRule;
  bounds?: IBox;
}): PathGeometryResource => {
  return {
    type: 'path',
    id: params.id,
    version: params.version,
    commands: params.commands,
    fillRule: params.fillRule ?? 'nonzero',
    bounds: params.bounds ?? computePathCommandsBounds(params.commands),
  };
};
