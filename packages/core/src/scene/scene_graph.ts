import { EventEmitter } from '@suika/common';
import { type IRect } from '@suika/geo';

import { type SuikaEditor } from '../editor';
import {
  type GraphicsAttrs,
  SuikaCanvas,
  SuikaDocument,
  SuikaEllipse,
  SuikaFrame,
  SuikaGraphics,
  SuikaLine,
  SuikaPath,
  SuikaRect,
  SuikaRegularPolygon,
  SuikaStar,
  SuikaText,
} from '../graphics';
import { GraphicsType, type IEditorPaperData } from '../type';

const graphCtorMap = {
  [GraphicsType.Graph]: SuikaGraphics,
  [GraphicsType.Rect]: SuikaRect,
  [GraphicsType.Ellipse]: SuikaEllipse,
  [GraphicsType.Line]: SuikaLine,
  [GraphicsType.Text]: SuikaText,
  [GraphicsType.Path]: SuikaPath,
  [GraphicsType.RegularPolygon]: SuikaRegularPolygon,
  [GraphicsType.Star]: SuikaStar,
  [GraphicsType.Frame]: SuikaFrame,
  [GraphicsType.Canvas]: SuikaCanvas,
  [GraphicsType.Document]: SuikaDocument,
};

interface Events {
  render(): void;
}

export class SceneGraph {
  selection: IRect | null = null;
  private eventEmitter = new EventEmitter<Events>();
  showBoxAndHandleWhenSelected = true;
  showSelectedGraphsOutline = true;
  highlightLayersOnHover = true;

  constructor(private editor: SuikaEditor) {}

  addItems(graphicsArr: SuikaGraphics[]) {
    for (const graphics of graphicsArr) {
      this.editor.doc.addGraphics(graphics);
    }
  }

  /**
   * Compatibility entry point that requests a frame from RenderView.
   */
  render = () => {
    this.editor.renderView?.requestRender();
  };

  emitRender() {
    this.eventEmitter.emit('render');
  }

  setSelection(partialRect: Partial<IRect>) {
    this.selection = Object.assign({}, this.selection, partialRect);
  }

  /**
   * get tree data with simple info (for layer panel)
   */
  toObjects() {
    const canvasGraphics = this.editor.doc.getCurrentCanvas();
    if (!canvasGraphics) {
      return [];
    }
    return canvasGraphics.toObject().children ?? [];
  }

  toJSON() {
    const data = [
      ...this.editor.doc
        .getAllGraphicsArr()
        .filter((graphics) => !graphics.isDeleted())
        .map((item) => item.toJSON()),
    ];
    const paperData: IEditorPaperData = {
      appVersion: this.editor.appVersion,
      paperId: this.editor.paperId,
      data: data,
    };
    return JSON.stringify(paperData);
  }

  createGraphicsArr(data: GraphicsAttrs[]) {
    const children: SuikaGraphics[] = [];

    /** document need to be handled separately */
    for (const item of data) {
      if (item.type === GraphicsType.Document) {
        const doc = new SuikaDocument(item);
        doc.setEditor(this.editor);
        this.editor.doc = doc;
        children.push(doc);
        break;
      }
    }

    for (const attrs of data) {
      const type = attrs.type;
      if (type === GraphicsType.Document) {
        continue;
      }
      const Ctor = graphCtorMap[type!];
      if (!Ctor) {
        console.error(`Unsupported graphics type "${attrs.type}", ignore it`);
        continue;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      children.push(new Ctor(attrs as any, { doc: this.editor.doc }));
    }
    return children;
  }

  initGraphicsTree(graphicsArr: SuikaGraphics[]) {
    for (const graphics of graphicsArr) {
      const parent = graphics.getParent();
      if (parent && parent !== graphics) {
        parent.insertChild(graphics, graphics.attrs.parentIndex?.position);
      }
    }
  }

  load(info: GraphicsAttrs[], isApplyChanges?: boolean) {
    const graphicsArr = this.createGraphicsArr(info);
    if (!isApplyChanges) {
      this.editor.doc.clear();
    }
    this.addItems(graphicsArr);
    this.initGraphicsTree(graphicsArr);
  }

  on<K extends keyof Events>(eventName: K, handler: Events[K]) {
    this.eventEmitter.on(eventName, handler);
  }

  off<K extends keyof Events>(eventName: K, handler: Events[K]) {
    this.eventEmitter.off(eventName, handler);
  }
}
