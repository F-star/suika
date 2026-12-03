import { EventEmitter, getDevicePixelRatio } from '@suika/common';
import { type IRect, Matrix } from '@suika/geo';

import { type SuikaEditor } from '../editor';
import {
  type GraphicsAttrs,
  isFrameGraphics,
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
import { Grid } from '../grid';
import { GraphicsType, type IEditorPaperData } from '../type';
import { rafThrottle } from '../utils';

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
  private grid: Grid;
  showBoxAndHandleWhenSelected = true;
  showSelectedGraphsOutline = true;
  highlightLayersOnHover = true;

  constructor(private editor: SuikaEditor) {
    this.grid = new Grid(editor);
  }

  addItems(graphicsArr: SuikaGraphics[]) {
    for (const graphics of graphicsArr) {
      this.editor.doc.addGraphics(graphics);
    }
  }

  // 全局重渲染
  render = rafThrottle(() => {
    // 获取视口区域
    const { canvasElement: canvas, ctx, setting } = this.editor;
    const zoom = this.editor.viewportManager.getZoom();

    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 2. 清空画布，然后绘制所有可见元素
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // 绘制背景色
    ctx.save();
    ctx.fillStyle = setting.get('canvasBgColor');
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    // 场景坐标转换为视口坐标
    const dpr = getDevicePixelRatio();

    const viewMatrix = new Matrix()
      .scale(dpr, dpr)
      .append(this.editor.viewportManager.getViewMatrix());
    ctx.setTransform(...viewMatrix.getArray());

    const imgManager = this.editor.imgManager;

    const canvasGraphics = this.editor.doc.getCurrentCanvas();
    const smooth = zoom <= 1;
    if (canvasGraphics) {
      const viewportArea = this.editor.viewportManager.getSceneBbox();
      ctx.save();
      canvasGraphics.draw({ ctx, imgManager, smooth, viewportArea });
      ctx.restore();
    }

    this.renderGuideOnly();
    this.emitRender();
  });

  /**
   * Transitional helper that draws legacy guides on top of the canvas
   * after RenderView commits contentRoot. Will be removed when all
   * guides migrate to renderer.guideRoot.
   */
  renderGuideOnly() {
    const { ctx, setting } = this.editor;
    const zoom = this.editor.viewportManager.getZoom();
    const selectedElements = this.editor.selectedElements;
    const dpr = getDevicePixelRatio();
    const imgManager = this.editor.imgManager;
    const canvasGraphics = this.editor.doc.getCurrentCanvas();
    const smooth = zoom <= 1;

    /********** draw guide line *********/
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);

    /** draw pixel grid */
    if (
      setting.get('enablePixelGrid') &&
      zoom >= this.editor.setting.get('minPixelGridZoom')
    ) {
      this.grid.draw();
    }

    /** draw hover graphics outline and its control handle */
    if (this.highlightLayersOnHover && setting.get('highlightLayersOnHover')) {
      const hlItem = selectedElements.getHighlightedItem();
      if (hlItem && !selectedElements.hasItem(hlItem)) {
        this.drawGraphsOutline(
          [hlItem],
          setting.get('hoverOutlineStrokeWidth'),
          this.editor.setting.get('hoverOutlineStroke'),
        );
      }
    }

    const selectedTransformBox = this.editor.selectedBox.updateBbox();

    /** draw selected elements outline */
    if (this.showSelectedGraphsOutline) {
      this.drawGraphsOutline(
        this.editor.selectedElements
          .getItems()
          .filter((item) => item.isVisible()),
        setting.get('selectedOutlineStrokeWidth'),
        this.editor.setting.get('hoverOutlineStroke'),
      );
      this.editor.selectedBox.draw();
    }

    // draw path editor path outline
    if (this.editor.pathEditor.isActive()) {
      const path = this.editor.pathEditor.getPath();
      if (path) {
        this.drawGraphsOutline(
          [path],
          setting.get('selectedOutlineStrokeWidth'),
          this.editor.setting.get('pathLineStroke'),
        );
      }
    }

    // draw frame text
    const padding = 4;
    const frames = this.editor.doc.graphicsStoreManager.getFrames();
    for (const frame of frames) {
      if (
        (isFrameGraphics(frame) && frame.isGroup()) ||
        frame.isDeleted() ||
        // check canvas
        !canvasGraphics ||
        !frame.hasAncestor(canvasGraphics.attrs.id)
      ) {
        continue;
      }
      const pos = frame.getWorldPosition();
      const viewportPos = this.editor.toViewportPt(pos);
      frame.drawText(ctx, viewportPos.x, viewportPos.y - padding);
    }

    /** draw transform handle */
    if (this.showBoxAndHandleWhenSelected) {
      this.editor.controlHandleManager.draw(selectedTransformBox);
    }

    this.editor.textEditor.drawRange({
      ctx,
      imgManager,
      smooth,
    });

    /** draw selection */
    if (this.selection) {
      ctx.save();
      ctx.strokeStyle = setting.get('selectionStroke');
      ctx.fillStyle = setting.get('selectionFill');
      const { x, y, width, height } = this.selection;

      const { x: xInViewport, y: yInViewport } = this.editor.toViewportPt({
        x,
        y,
      });

      const widthInViewport = width * zoom;
      const heightInViewport = height * zoom;

      ctx.fillRect(xInViewport, yInViewport, widthInViewport, heightInViewport);
      ctx.strokeRect(
        xInViewport,
        yInViewport,
        widthInViewport,
        heightInViewport,
      );
      ctx.restore();
    }

    this.editor.refLine.drawRefLine(ctx);

    /** drawing rulers */
    if (setting.get('enableRuler')) {
      this.editor.ruler.draw();
    }

    ctx.restore();
  }

  /**
   * Transitional helper for the remaining interactive guides not yet
   * converted to guideRoot shapes (control handles, text cursor/range,
   * snap ref-lines).
   */
  renderLegacyInteractiveGuides() {
    const { ctx } = this.editor;
    const zoom = this.editor.viewportManager.getZoom();
    const dpr = getDevicePixelRatio();
    const imgManager = this.editor.imgManager;
    const smooth = zoom <= 1;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);

    const selectedTransformBox = this.editor.selectedBox.updateBbox();
    if (this.showBoxAndHandleWhenSelected) {
      this.editor.controlHandleManager.draw(selectedTransformBox);
    }

    this.editor.textEditor.drawRange({
      ctx,
      imgManager,
      smooth,
    });

    this.editor.refLine.drawRefLine(ctx);

    ctx.restore();
  }

  emitRender() {
    this.eventEmitter.emit('render');
  }

  private drawGraphsOutline(
    graphicsArr: SuikaGraphics[],
    strokeWidth: number,
    stroke: string,
  ) {
    const ctx = this.editor.ctx;
    const dpr = getDevicePixelRatio();
    const zoom = this.editor.viewportManager.getZoom();

    ctx.save();
    const viewMatrix = new Matrix()
      .scale(dpr, dpr)
      .append(this.editor.viewportManager.getViewMatrix());
    ctx.setTransform(...viewMatrix.getArray());

    strokeWidth /= zoom;
    for (const graphics of graphicsArr) {
      ctx.save();
      graphics.drawOutline(ctx, stroke, strokeWidth);
      ctx.restore();
    }
    ctx.restore();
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
