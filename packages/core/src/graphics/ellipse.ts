import {
  applyMatrix,
  commandsToStr,
  ellipseToPathCmds,
  type IPoint,
  Matrix,
} from '@suika/geo';
import {
  createEllipseGeometry,
  type PathShape,
  RenderDirty,
} from '@suika/render';

import { type RenderView } from '../render/render_view';
import { GraphicsType, type Optional } from '../type';
import {
  type GraphicsAttrs,
  type IGraphicsOpts,
  type IShapeViewRecord,
  SuikaGraphics,
} from './graphics';

export type EllipseAttrs = GraphicsAttrs;

export class SuikaEllipse extends SuikaGraphics<EllipseAttrs> {
  override type = GraphicsType.Ellipse;

  constructor(
    attrs: Optional<EllipseAttrs, 'id' | 'transform'>,
    opts: IGraphicsOpts,
  ) {
    super({ ...attrs, type: GraphicsType.Ellipse }, opts);
  }

  override hitTest(point: IPoint, padding = 0) {
    const attrs = this.attrs;
    const cx = attrs.width / 2;
    const cy = attrs.height / 2;
    const strokeWidth = this.getStrokeWidth();
    padding = padding + strokeWidth / 2;
    const w = attrs.width / 2 + padding;
    const h = attrs.height / 2 + padding;

    const tf = new Matrix(...this.getWorldTransform());
    const rotatedHitPoint = tf.applyInverse(point);

    return (
      (rotatedHitPoint.x - cx) ** 2 / w ** 2 +
        (rotatedHitPoint.y - cy) ** 2 / h ** 2 <=
      1
    );
  }

  override getSVGTagHead(offset?: IPoint) {
    const tf = this.getWorldTransform();
    if (offset) {
      tf[4] += offset.x;
      tf[5] += offset.y;
    }

    const cx = this.attrs.width / 2;
    const cy = this.attrs.height / 2;

    if (this.attrs.width === this.attrs.height) {
      return `<circle cx="${cx}" cy="${cy}" r="${cx}" transform="matrix(${tf.join(
        ' ',
      )})"`;
    } else {
      return `<ellipse cx="${cx}" cy="${cy}" rx="${cx}" ry="${cy}" transform="matrix(${tf.join(
        ' ',
      )})"`;
    }
  }

  override isSupportOffsetPath(): boolean {
    return true;
  }

  override toWorldPathCmds() {
    const attrs = this.attrs;
    const commands = ellipseToPathCmds({
      x: 0,
      y: 0,
      width: attrs.width,
      height: attrs.height,
    });

    const matrix = this.getWorldTransform();
    commands.forEach((cmd) => {
      cmd.points.forEach((pt, idx) => {
        cmd.points[idx] = applyMatrix(matrix, pt);
      });
    });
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

    const attrs = this.attrs;
    const commands = ellipseToPathCmds({
      x: 0,
      y: 0,
      width: attrs.width,
      height: attrs.height,
    });
    commands.forEach((cmd) => {
      cmd.points.forEach((pt, idx) => {
        cmd.points[idx] = matrix.apply(pt);
      });
    });

    return commandsToStr(commands, precision);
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
        createEllipseGeometry({
          id: this.attrs.id,
          version: this.geometryVersion,
          width: this.attrs.width,
          height: this.attrs.height,
        }),
      );
    }
    if ((dirty & RenderDirty.Paint) !== 0) {
      pathShape.setPaints(this.buildPaintStack());
    }
  }
}
