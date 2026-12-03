import { cloneDeep, parseHexToRGBA, parseRGBAStr } from '@suika/common';
import {
  applyMatrix,
  commandsToStr,
  type IMatrixArr,
  type IPathCommand,
  type IPoint,
  isPointInRoundRect,
  Matrix,
  roundRectToPathCmds,
} from '@suika/geo';
import { createRectGeometry, type PathShape, RenderDirty } from '@suika/render';

import { ControlHandle } from '../control_handle_manager';
import { type IPaint, PaintType } from '../paint';
import { type RenderView } from '../render/render_view';
import { GraphicsType, type Optional } from '../type';
import { SuikaEllipse } from './ellipse';
import {
  type GraphicsAttrs,
  type IGraphicsOpts,
  type IShapeViewRecord,
  SuikaGraphics,
} from './graphics';
import { type IDrawInfo } from './type';
import { drawLayer } from './utils';

export interface RectAttrs extends GraphicsAttrs {
  cornerRadius?: number;
}

export class SuikaRect extends SuikaGraphics<RectAttrs> {
  override type = GraphicsType.Rect;

  constructor(
    attrs: Optional<RectAttrs, 'transform' | 'id'>,
    opts: IGraphicsOpts,
  ) {
    super(
      {
        ...attrs,
        type: GraphicsType.Rect,
      },
      opts,
    );
  }

  override getAttrs(): RectAttrs {
    return cloneDeep({
      ...this.attrs,
      cornerRadius: this.attrs.cornerRadius ?? 0,
    });
  }

  override toJSON() {
    return {
      ...super.toJSON(),
      cornerRadius: this.attrs.cornerRadius,
    };
  }

  private getMaxCornerRadius() {
    return Math.min(this.attrs.width, this.attrs.height) / 2;
  }

  private _realDraw(
    drawInfo: IDrawInfo,
    overrideStyle?: {
      fill?: IPaint[];
      stroke?: IPaint[];
      strokeWidth?: number;
      transform: IMatrixArr;
    },
  ) {
    const { ctx, imgManager, smooth } = drawInfo;
    const attrs = this.attrs;
    const { fill, strokeWidth, stroke, transform } =
      overrideStyle || this.attrs;

    ctx.save();
    ctx.transform(...transform);

    const draw = (layerCtx: CanvasRenderingContext2D) => {
      layerCtx.beginPath();
      if (attrs.cornerRadius) {
        layerCtx.roundRect(0, 0, attrs.width, attrs.height, attrs.cornerRadius);
      } else {
        layerCtx.rect(0, 0, attrs.width, attrs.height);
      }

      for (const paint of fill ?? []) {
        if (paint.visible === false) continue;
        switch (paint.type) {
          case PaintType.Solid: {
            layerCtx.fillStyle = parseRGBAStr(paint.attrs);
            layerCtx.fill();
            break;
          }
          case PaintType.Image: {
            if (imgManager) {
              const maxCornerRadius = this.getMaxCornerRadius();
              const cornerRadius = Math.min(
                attrs.cornerRadius ?? 0,
                maxCornerRadius,
              );
              this.fillImage(layerCtx, paint, imgManager, smooth, cornerRadius);
            } else {
              console.warn('ImgManager is not provided');
            }
          }
        }
      }
      if (strokeWidth) {
        layerCtx.lineWidth = strokeWidth;
        for (const paint of stroke ?? []) {
          if (paint.visible === false) continue;
          switch (paint.type) {
            case PaintType.Solid: {
              layerCtx.strokeStyle = parseRGBAStr(paint.attrs);
              layerCtx.stroke();
              break;
            }
            case PaintType.Image: {
              // TODO: stroke image
            }
          }
        }
      }
      layerCtx.closePath();
    };

    const opacity = drawInfo.opacity ?? 1;
    if (opacity < 1) {
      ctx.globalAlpha = opacity;
    }

    if (opacity !== 1) {
      drawLayer({
        originCtx: ctx,
        viewSize: this.doc.getDeviceViewSize(),
        draw,
      });
    } else {
      draw(ctx);
    }

    ctx.restore();
  }

  override draw(drawInfo: IDrawInfo) {
    if (this.shouldSkipDraw(drawInfo)) return;

    const opacity = this.getOpacity() * (drawInfo.opacity ?? 1);
    this._realDraw({ ...drawInfo, opacity });
  }

  override drawOutline(
    ctx: CanvasRenderingContext2D,
    stroke: string,
    strokeWidth: number,
  ) {
    this._realDraw(
      { ctx },
      {
        stroke: [{ type: PaintType.Solid, attrs: parseHexToRGBA(stroke)! }],
        strokeWidth,
        transform: this.getWorldTransform(),
      },
    );
  }

  /**
   * get rect before transform
   */
  override getRect() {
    return {
      ...this.getLocalPosition(),
      width: this.attrs.width,
      height: this.attrs.height,
    };
  }

  private createCornerRadiusHandleGraph() {
    return new SuikaEllipse(
      {
        objectName: 'cornerRadius',
        width: 8,
        height: 8,
        fill: [{ type: PaintType.Solid, attrs: parseHexToRGBA('#fff')! }],
        stroke: [{ type: PaintType.Solid, attrs: parseHexToRGBA('#1592fe')! }],
        strokeWidth: 1,
      },
      { doc: this.doc },
    );
  }

  override hitTest(point: IPoint, tol = 0): boolean {
    const tf = new Matrix(...this.getWorldTransform());
    const pt = tf.applyInverse(point);
    const maxCornerRadius = this.getMaxCornerRadius();
    const cornerRadii = new Array(4).fill(
      Math.min(this.attrs.cornerRadius ?? 0, maxCornerRadius),
    );
    const strokeWidth = this.getStrokeWidth();
    const halfStrokeWidth = strokeWidth / 2;
    const rect = {
      x: 0,
      y: 0,
      width: this.attrs.width,
      height: this.attrs.height,
    };

    const hit = isPointInRoundRect(
      pt,
      rect,
      cornerRadii,
      tol + halfStrokeWidth,
    );
    if (!this.isFillShouldRender()) {
      if (!hit) {
        return false;
      }
      return !isPointInRoundRect(
        pt,
        rect,
        cornerRadii.map((r) => Math.max(0, r - halfStrokeWidth)),
        -halfStrokeWidth - tol,
      );
    } else {
      return hit;
    }
  }

  override getControlHandles(zoom: number, initial?: boolean) {
    let minCornerRadius = 0;
    if (initial) {
      minCornerRadius = 14 / zoom;
    }

    const MIN_SIZE_TO_SHOW_HANDLE = 108;
    const attrs = this.attrs;
    if (
      attrs.width * zoom < MIN_SIZE_TO_SHOW_HANDLE ||
      attrs.height * zoom < MIN_SIZE_TO_SHOW_HANDLE
    ) {
      return [];
    }
    const maxCornerRadius = Math.min(attrs.width, attrs.height) / 2;
    const cornerRadius = attrs.cornerRadius ?? 0;
    const cornerRadii = [
      cornerRadius,
      cornerRadius,
      cornerRadius,
      cornerRadius,
    ];

    const handles: ControlHandle[] = [];
    const rect = {
      x: 0,
      y: 0,
      width: attrs.width,
      height: attrs.height,
    };
    const infos = [
      {
        type: 'nwCornerRadius',
        origin: { x: rect.x, y: rect.y },
        direction: { x: 1, y: 1 },
        cornerRadius: cornerRadii[0],
      },
      {
        type: 'neCornerRadius',
        origin: { x: rect.x + rect.width, y: rect.y },
        direction: { x: -1, y: 1 },
        cornerRadius: cornerRadii[1],
      },
      {
        type: 'seCornerRadius',
        origin: { x: rect.x + rect.width, y: rect.y + rect.height },
        direction: { x: -1, y: -1 },
        cornerRadius: cornerRadii[2],
      },
      {
        type: 'swCornerRadius',
        origin: { x: rect.x, y: rect.y + rect.height },
        direction: { x: 1, y: -1 },
        cornerRadius: cornerRadii[3],
      },
    ];
    for (let i = 0; i < infos.length; i++) {
      const info = infos[i];
      let cornerRadius = info.cornerRadius;
      if (cornerRadius < minCornerRadius) {
        cornerRadius = minCornerRadius;
      } else if (cornerRadius > maxCornerRadius) {
        cornerRadius = maxCornerRadius;
      }

      let x = info.origin.x + info.direction.x * cornerRadius;
      let y = info.origin.y + info.direction.y * cornerRadius;

      const tf = new Matrix(...this.getWorldTransform());
      const pos = tf.apply({ x, y });
      x = pos.x;
      y = pos.y;

      const handle = new ControlHandle({
        cx: x,
        cy: y,
        type: info.type,
        graphics: this.createCornerRadiusHandleGraph(),
        getCursor: () => 'default',
      });
      handles.push(handle);
    }
    return handles;
  }

  override calcNewAttrsByControlHandle(
    type: string,
    newPos: IPoint,
    oldBox: RectAttrs,
    oldWorldTransform: IMatrixArr,
    keepRatio?: boolean,
    scaleFromCenter?: boolean,
    flipWhenResize?: boolean,
  ): Partial<RectAttrs> {
    const newAttrs = {} as Partial<RectAttrs>;
    if (type.endsWith('CornerRadius')) {
      const attrs = this.attrs;
      const tf = new Matrix(...oldWorldTransform);
      const pos = tf.applyInverse(newPos);

      let a = { x: 0, y: 0 };
      let b = { x: 0, y: 0 };

      const rect = {
        x: 0,
        y: 0,
        width: attrs.width,
        height: attrs.height,
      };
      switch (type) {
        case 'nwCornerRadius': {
          a = { x: 1, y: 1 };
          b = { x: pos.x - rect.x, y: pos.y - rect.y };
          break;
        }
        case 'neCornerRadius': {
          a = { x: -1, y: 1 };
          b = { x: pos.x - (rect.x + rect.width), y: pos.y - rect.y };
          break;
        }
        case 'seCornerRadius': {
          a = { x: -1, y: -1 };
          b = {
            x: pos.x - (rect.x + rect.width),
            y: pos.y - (rect.y + rect.height),
          };
          break;
        }
        case 'swCornerRadius': {
          a = { x: 1, y: -1 };
          b = { x: pos.x - rect.x, y: pos.y - (rect.y + rect.height) };
          break;
        }
      }
      const dist = (a.x * b.x + a.y * b.y) / Math.sqrt(a.x * a.x + a.y * a.y);
      newAttrs.cornerRadius = Math.min(
        this.getMaxCornerRadius(),
        Math.round(Math.max(dist, 0) * Math.cos(Math.PI / 4)),
      );
    } else {
      Object.assign(
        newAttrs,
        super.calcNewAttrsByControlHandle(
          type,
          newPos,
          oldBox,
          oldWorldTransform,
          keepRatio,
          scaleFromCenter,
          flipWhenResize,
        ),
      );
    }
    return newAttrs;
  }

  override getInfoPanelAttrs() {
    return [
      ...super.getInfoPanelAttrs(),
      {
        label: 'C',
        key: 'cornerRadius',
        value: this.attrs.cornerRadius ?? 0,
        uiType: 'number',
      },
    ];
  }

  override getSVGTagHead(offset?: IPoint) {
    const tf = this.getWorldTransform();
    if (offset) {
      tf[4] += offset.x;
      tf[5] += offset.y;
    }

    const cornerRadius = this.attrs.cornerRadius ?? 0;
    const cornerRadiusStr = cornerRadius > 1 ? ` rx="${cornerRadius}"` : '';

    return `<rect width="${this.attrs.width}" height="${
      this.attrs.height
    }" transform="matrix(${tf.join(' ')})"${cornerRadiusStr}`;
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

    const attrs = this.attrs;
    const commands = roundRectToPathCmds(
      {
        x: 0,
        y: 0,
        width: attrs.width,
        height: attrs.height,
      },
      this.attrs.cornerRadius,
    );
    commands.forEach((cmd) => {
      cmd.points.forEach((pt, idx) => {
        cmd.points[idx] = matrix.apply(pt);
      });
    });

    return commandsToStr(commands, precision);
  }

  override isSupportOffsetPath(): boolean {
    return true;
  }

  override toWorldPathCmds(): IPathCommand[][] {
    const commands = roundRectToPathCmds(
      { x: 0, y: 0, width: this.attrs.width, height: this.attrs.height },
      this.attrs.cornerRadius,
    );
    const matrix = this.getWorldTransform();
    for (const command of commands) {
      command.points = command.points.map((point) =>
        applyMatrix(matrix, point),
      );
    }
    return [commands];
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
        createRectGeometry({
          id: this.attrs.id,
          version: this.geometryVersion,
          width: this.attrs.width,
          height: this.attrs.height,
          cornerRadius: this.attrs.cornerRadius,
        }),
      );
    }
    if ((dirty & RenderDirty.Paint) !== 0) {
      pathShape.setPaints(this.buildPaintStack());
    }
  }
}
