import { EventEmitter } from '@suika/common';
import {
  type IPoint,
  isPointInTransformedRect,
  type ITransformRect,
} from '@suika/geo';

import { type SuikaEditor } from './editor';

interface Events {
  hoverChange(isHover: boolean): void;
}

export class SelectedBox {
  private box: ITransformRect | null = null;
  private eventEmitter = new EventEmitter<Events>();
  private _hover = false;
  public enableDrawSizeIndicator = true;

  constructor(private editor: SuikaEditor) {}

  isHover() {
    return this._hover;
  }

  getBox(): ITransformRect | null {
    return this.box ? { ...this.box } : null;
  }

  updateBbox() {
    const selectedElements = this.editor.selectedElements;

    const count = selectedElements.getSelectedCount();
    if (count > 0) {
      if (count === 1) {
        const selectedGraph = selectedElements.getItems()[0];
        const rect = selectedGraph.getSize();
        this.box = {
          width: rect.width,
          height: rect.height,
          transform: selectedGraph.getWorldTransform(),
        };
      } else {
        const rect = selectedElements.getBoundingRect()!;
        this.box = {
          width: rect.width,
          height: rect.height,
          transform: [1, 0, 0, 1, rect.x, rect.y],
        };
      }
    } else {
      this.box = null;
    }

    return this.box;
  }

  /** check if the point is in the selected box */
  hitTest(point: IPoint) {
    if (!this.box) {
      return false;
    }
    const TOL = 2;
    return isPointInTransformedRect(
      point,
      this.box,
      TOL / this.editor.viewportManager.getZoom(),
    );
  }

  setHover(hover: boolean) {
    if (this._hover === hover) {
      return;
    }
    this._hover = hover;
    this.eventEmitter.emit('hoverChange', hover);
  }

  setHoverByPoint(point: IPoint) {
    const hover = this.hitTest(point);
    this.setHover(hover);
  }

  on<K extends keyof Events>(eventName: K, handler: Events[K]) {
    this.eventEmitter.on(eventName, handler);
  }

  off<K extends keyof Events>(eventName: K, handler: Events[K]) {
    this.eventEmitter.off(eventName, handler);
  }
}
