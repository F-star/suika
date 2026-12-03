import {
  distance,
  getTransformAngle,
  type IPoint,
  type IRect,
  type ITransformRect,
  Matrix,
  offsetRect,
  rectToMidPoints,
  rectToVertices,
} from '@suika/geo';

import { HALF_PI } from '../constant';
import { type ICursor } from '../cursor_manager';
import { type SuikaEditor } from '../editor';
import { GraphicsType } from '../type';
import { type ControlHandle } from './control_handle';
import { type ITransformHandleType } from './type';
import { createTransformHandles } from './util';

const types = [
  'n',
  'e',
  's',
  'w',
  'nwRotation',
  'neRotation',
  'seRotation',
  'swRotation',
  'nw',
  'ne',
  'se',
  'sw',
] as const;

/**
 * Control Point Handle
 */
export class ControlHandleManager {
  private transformHandles: Map<ITransformHandleType, ControlHandle>;

  private customHandlesVisible = false;
  private customHandles: ControlHandle[] = [];
  private selectedBoxRect: ITransformRect | null = null;
  enableTransformControl = true;

  constructor(private editor: SuikaEditor) {
    const setting = editor.setting;
    this.transformHandles = createTransformHandles(
      {
        size: setting.get('handleSize'),
        fill: setting.get('handleFill'),
        stroke: setting.get('handleStroke'),
        strokeWidth: setting.get('handleStrokeWidth'),
      },
      editor.doc,
    );
  }

  private onHoverItemChange = () => {
    if (!this.editor.pathEditor.isActive()) {
      const hoverItem = this.editor.selectedElements.getHoverItem();
      const isSingleSelectedGraph =
        this.editor.selectedElements.getSelectedCount() === 1;
      const selectedGraph = isSingleSelectedGraph
        ? this.editor.selectedElements.getItems()[0]
        : null;
      const isSelectedBoxHovered = this.editor.selectedBox.isHover();

      if (
        isSingleSelectedGraph &&
        selectedGraph &&
        (hoverItem === selectedGraph || isSelectedBoxHovered)
      ) {
        const zoom = this.editor.viewportManager.getZoom();
        this.setCustomHandles(selectedGraph.getControlHandles(zoom, true));
      } else {
        this.setCustomHandles([]);
      }
    }
    this.editor.render();
  };
  bindEvents() {
    this.editor.selectedElements.on('hoverItemChange', this.onHoverItemChange);
    this.editor.selectedBox.on('hoverChange', this.onHoverItemChange);
    this.editor.viewportManager.on('zoomChange', this.onHoverItemChange);
    this.editor.commandManager.on('change', this.onHoverItemChange);
  }

  unbindEvents() {
    this.editor.selectedElements.off('hoverItemChange', this.onHoverItemChange);
    this.editor.selectedBox.off('hoverChange', this.onHoverItemChange);
    this.editor.viewportManager.off('zoomChange', this.onHoverItemChange);
    this.editor.commandManager.off('change', this.onHoverItemChange);
  }

  private updateTransformHandles(rect: ITransformRect) {
    const zoom = this.editor.viewportManager.getZoom();
    const handleSize = this.editor.setting.get('handleSize');
    const handleStrokeWidth = this.editor.setting.get('handleStrokeWidth');
    const neswHandleWidth = this.editor.setting.get('neswHandleWidth');

    // calculate handle position
    const _rect = {
      x: 0,
      y: 0,
      width: rect.width,
      height: rect.height,
    };
    const handlePoints = (() => {
      const cornerPoints = rectToVertices(_rect, rect.transform);

      const offset = handleSize / 2 / zoom;
      const cornerRotates = rectToVertices(
        offsetRect(_rect, offset),
        rect.transform,
      );

      // when rect size < 40（viewport）, nwse handle should outside the selectedBox
      const MIN_SIZE = 40;
      const offsets: number[] = new Array(4).fill(0);
      if (rect.width * zoom < MIN_SIZE) {
        offsets[1] = offsets[3] = neswHandleWidth / 2 / zoom;
      }
      if (rect.height * zoom < MIN_SIZE) {
        offsets[0] = offsets[2] = neswHandleWidth / 2 / zoom;
      }
      const neswRect = offsetRect(_rect, offsets);

      const tf = new Matrix(...rect.transform);
      const midPoints = rectToMidPoints(neswRect).map((point) => {
        const { x, y } = tf.apply(point);
        return { x, y };
      });

      return {
        nw: cornerPoints[0],
        ne: cornerPoints[1],
        se: cornerPoints[2],
        sw: cornerPoints[3],

        n: midPoints[0],
        e: midPoints[1],
        s: midPoints[2],
        w: midPoints[3],

        nwRotation: cornerRotates[0],
        neRotation: cornerRotates[1],
        seRotation: cornerRotates[2],
        swRotation: cornerRotates[3],
      };
    })();

    // update handle position
    for (const type of types) {
      const point = handlePoints[type];
      const handle = this.transformHandles.get(type);
      if (!handle) {
        console.warn(`handle ${type} not found`);
        continue;
      }
      handle.cx = point.x;
      handle.cy = point.y;
    }

    // update n/s/w/e handle graphics size
    const n = this.transformHandles.get('n')!;
    const s = this.transformHandles.get('s')!;
    const w = this.transformHandles.get('w')!;
    const e = this.transformHandles.get('e')!;
    const nsWidth = rect.width * zoom - handleSize - handleStrokeWidth;
    const weHeight = rect.height * zoom - handleSize - handleStrokeWidth;
    n.graphics.updateAttrs({ width: nsWidth, height: neswHandleWidth });
    s.graphics.updateAttrs({ width: nsWidth, height: neswHandleWidth });
    w.graphics.updateAttrs({ width: neswHandleWidth, height: weHeight });
    e.graphics.updateAttrs({ width: neswHandleWidth, height: weHeight });

    const heightTransform = new Matrix()
      .rotate(HALF_PI)
      .prepend(new Matrix(...rect.transform))
      .rotate(HALF_PI);
    const heightRotate = getTransformAngle([
      heightTransform.a,
      heightTransform.b,
      heightTransform.c,
      heightTransform.d,
      heightTransform.tx,
      heightTransform.ty,
    ]);
    n.rotation = heightRotate;
    s.rotation = heightRotate;
  }

  private checkEnableRender(rect: ITransformRect) {
    const polygon = rectToVertices(
      {
        x: 0,
        y: 0,
        width: rect.width,
        height: rect.height,
      },
      rect.transform,
    ).map((pt) => this.editor.toViewportPt(pt));
    const minSize = this.editor.setting.get('sizeIndicatorMinSize');
    if (
      distance(polygon[0], polygon[1]) < minSize &&
      distance(polygon[1], polygon[2]) < minSize
    ) {
      return false;
    }
    return true;
  }

  prepareHandlesForRender(rect: ITransformRect | null): ControlHandle[] {
    this.selectedBoxRect = rect;
    if (rect) {
      if (!this.checkEnableRender(rect)) {
        return [];
      }
      this.updateTransformHandles(rect);
    }
    const handles: ControlHandle[] = [];
    if (this.shouldRenderTransformControl()) {
      handles.push(...Array.from(this.transformHandles.values()));
    }
    if (this.customHandlesVisible) {
      handles.push(...this.customHandles);
    }

    const rotate = rect ? getTransformAngle(rect.transform) : 0;
    const visibleHandles: ControlHandle[] = [];
    handles.forEach((handle) => {
      const graphics = handle.graphics;
      if (graphics.type !== GraphicsType.Path) {
        const { x, y } = this.editor.toViewportPt({
          x: handle.cx,
          y: handle.cy,
        });
        graphics.updateAttrs({
          transform: [
            1,
            0,
            0,
            1,
            x - graphics.attrs.width / 2,
            y - graphics.attrs.height / 2,
          ],
        });
      }
      if (rect && handle.isTransformHandle) {
        graphics.setRotate(rotate);
      }
      if (handle.rotation !== undefined) {
        graphics.setRotate(handle.rotation);
      }
      if (graphics.isVisible()) {
        visibleHandles.push(handle);
      }
    });
    return visibleHandles;
  }

  draw(rect: ITransformRect | null) {
    const visibleHandles = this.prepareHandlesForRender(rect);
    const ctx = this.editor.ctx;
    visibleHandles.forEach((handle) => {
      ctx.save();
      handle.graphics.draw({ ctx });
      ctx.restore();
    });
  }

  getHandleInfoByPoint(hitPoint: IPoint): {
    handleName: string;
    cursor: ICursor;
  } | null {
    const handles: ControlHandle[] = [];
    if (this.shouldRenderTransformControl()) {
      handles.push(...Array.from(this.transformHandles.values()));
    }
    if (this.customHandlesVisible) {
      handles.push(...this.customHandles);
    }

    if (handles.length === 0) {
      return null;
    }

    const hitPointVW = this.editor.toViewportPt(hitPoint);

    const selectedBox = this.editor.selectedBox.getBox();

    for (let i = handles.length - 1; i >= 0; i--) {
      const handle = handles[i];
      const type = handle.type;
      if (!handle) {
        console.warn(`handle ${type} not found`);
        continue;
      }

      const isHit = handle.hitTest
        ? handle.hitTest(hitPointVW, handle.padding, selectedBox)
        : handle.graphics.hitTest(hitPointVW, handle.padding);

      if (isHit) {
        return {
          handleName: type,
          cursor: handle.getCursor(type, selectedBox),
        };
      }
    }

    return null;
  }

  private shouldRenderTransformControl() {
    return this.selectedBoxRect && this.enableTransformControl;
  }

  setCustomHandles(handles: ControlHandle[]) {
    this.customHandles = handles;
  }
  getCustomHandlesIntersectedWithRect(rect: IRect) {
    // convert rect to viewport
    const leftTop = this.editor.toViewportPt(rect);
    const bottomRight = this.editor.toViewportPt({
      x: rect.x + rect.width,
      y: rect.y + rect.height,
    });
    const box = {
      minX: leftTop.x,
      minY: leftTop.y,
      maxX: bottomRight.x,
      maxY: bottomRight.y,
    };
    return this.customHandles.filter((handle) =>
      handle.graphics.intersectWithBox(box),
    );
  }

  clearCustomHandles() {
    this.customHandles = [];
  }
  hasCustomHandles() {
    return this.customHandles.length > 0;
  }

  showCustomHandles() {
    if (!this.customHandlesVisible) {
      this.customHandlesVisible = true;
      this.editor.render();
    }
  }
  hideCustomHandles() {
    if (this.customHandlesVisible) {
      this.customHandlesVisible = false;
      this.editor.render();
    }
  }
}

export const isTransformHandle = (handleName: string) => {
  return types.includes(handleName as any);
};
