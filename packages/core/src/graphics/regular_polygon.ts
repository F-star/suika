import { cloneDeep } from '@suika/common';
import {
  applyMatrix,
  commandsToStr,
  getPointsBbox,
  getRegularPolygon,
  type IBox,
  type IPathCommand,
  type IPoint,
  isPointInConvexPolygon,
  Matrix,
  roundPolygon,
} from '@suika/geo';
import { createPathGeometry, type PathShape, RenderDirty } from '@suika/render';

import { type RenderView } from '../render/render_view';
import { GraphicsType, type Optional } from '../type';
import {
  type GraphicsAttrs,
  type IAdvancedAttrs,
  type IGraphicsOpts,
  type IShapeViewRecord,
  SuikaGraphics,
} from './graphics';

interface RegularPolygonAttrs extends GraphicsAttrs {
  count: number;
  cornerRadius?: number;
}

export class SuikaRegularPolygon extends SuikaGraphics<RegularPolygonAttrs> {
  override type = GraphicsType.RegularPolygon;

  constructor(
    attrs: Optional<RegularPolygonAttrs, 'transform' | 'id'>,
    opts: IGraphicsOpts,
  ) {
    super(
      {
        ...attrs,
        type: GraphicsType.RegularPolygon,
      },
      opts,
    );
  }

  override getAttrs(): RegularPolygonAttrs {
    return cloneDeep({ ...this.attrs, count: this.attrs.count });
  }

  override toJSON() {
    return {
      ...super.toJSON(),
      count: this.attrs.count,
    };
  }

  private getPoints() {
    return getRegularPolygon(this.getSize(), this.attrs.count);
  }

  override getMinBbox(): Readonly<IBox> {
    if (this._cacheMinBbox) {
      return this._cacheMinBbox;
    }
    const tf = new Matrix(...this.attrs.transform);
    const points = this.getPoints().map((pt) => tf.apply(pt));
    const bbox = getPointsBbox(points);
    this._cacheMinBbox = bbox;
    return bbox;
  }

  override getInfoPanelAttrs() {
    return [
      ...super.getInfoPanelAttrs(),
      {
        label: 'N',
        key: 'count',
        value: this.attrs.count,
        min: 3,
        max: 60,
        uiType: 'number',
      },
      {
        label: 'C',
        key: 'cornerRadius',
        value: this.attrs.cornerRadius ?? 0,
        min: 0,
        max: 100,
        uiType: 'number',
      },
    ];
  }

  override updateAttrs(
    partialAttrs: Partial<RegularPolygonAttrs> & IAdvancedAttrs,
    options?: { finishRecomputed?: boolean },
  ) {
    super.updateAttrs(partialAttrs, options);
  }

  override hitTest(point: IPoint, _padding?: number) {
    // TODO: solve padding
    const tf = new Matrix(...this.getWorldTransform());
    const pt = tf.applyInverse(point);
    return isPointInConvexPolygon(this.getPoints(), pt);
  }

  override getSVGTagHead(offset?: IPoint) {
    const tf = this.getWorldTransform();
    if (offset) {
      tf[4] += offset.x;
      tf[5] += offset.y;
    }

    const cornerRadius = this.attrs.cornerRadius ?? 0;
    if (cornerRadius > 0) {
      return `<path d="${commandsToStr(
        this.toPathCmds(),
        10,
      )}" transform="matrix(${tf.join(' ')})"`;
    }
    const points = this.getPoints();
    return `<polygon points="${points
      .map((p) => `${p.x},${p.y}`)
      .join(' ')}" transform="matrix(${tf.join(' ')})"`;
  }

  private toPathCmds() {
    let cmds: IPathCommand[] = [];
    const points = this.getPoints();
    const cornerRadius = this.attrs.cornerRadius ?? 0;
    if (cornerRadius > 0) {
      cmds = roundPolygon(points, cornerRadius);
    } else {
      cmds = points.map((p, i) => ({
        type: i === 0 ? 'M' : 'L',
        points: [p],
      }));
      cmds.push({ type: 'Z', points: [] });
    }
    return cmds;
  }

  override isSupportOffsetPath(): boolean {
    return true;
  }

  override toWorldPathCmds(): IPathCommand[][] {
    const matrix = this.getWorldTransform();
    const commands = this.toPathCmds();
    for (const command of commands) {
      command.points = command.points.map((point) =>
        applyMatrix(matrix, point),
      );
    }
    return [commands];
  }

  override getLayerIconPath() {
    const containerSize = 12;
    const padding = 0.5;
    const precision = 5;

    const targetSize = containerSize - padding * 2;

    const bbox = this.getBbox();
    const bboxWidth = bbox.maxX - bbox.minX;
    const bboxHeight = bbox.maxY - bbox.minY;
    const scale = targetSize / Math.max(bboxWidth, bboxHeight);

    const matrix = new Matrix()
      .prepend(new Matrix(...this.getWorldTransform()))
      .translate(-bbox.minX - bboxWidth / 2, -bbox.minY - bboxHeight / 2)
      .scale(scale, scale)
      .translate(containerSize / 2, containerSize / 2);

    const cmds = this.toPathCmds();
    for (const cmd of cmds) {
      cmd.points = cmd.points.map((p) => matrix.apply(p));
    }
    return commandsToStr(cmds, precision);
  }

  protected override createShapeRecord(view: RenderView): IShapeViewRecord {
    return {
      view,
      root: view.renderer.createPath(),
    };
  }

  protected override syncShapeContent(
    record: IShapeViewRecord,
    dirty: RenderDirty,
  ): void {
    const pathShape = record.root as PathShape;
    if ((dirty & RenderDirty.Geometry) !== 0) {
      pathShape.setGeometry(
        createPathGeometry({
          id: this.attrs.id,
          version: this.geometryVersion,
          commands: this.toPathCmds(),
        }),
      );
    }
    if ((dirty & RenderDirty.Paint) !== 0) {
      pathShape.setPaints(this.buildPaintStack());
    }
  }
}
