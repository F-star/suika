import { EventEmitter, genUuid } from '@suika/common';
import { type IPoint, mergeBoxes } from '@suika/geo';
import { type RenderBackend, type Renderer } from '@suika/render';

import { CanvasDragger } from './canvas_dragger';
import { ClipboardManager } from './clipboard';
import { CommandManager } from './commands/command_manager';
import { ControlHandleManager } from './control_handle_manager';
import { CursorManger, type ICursor } from './cursor_manager';
import { type GraphicsAttrs, SuikaCanvas } from './graphics';
import { SuikaDocument } from './graphics/document';
import { GuideManager } from './guide/guide_manager';
import { HostEventManager, MouseEventManager } from './host_event_manager';
import { ImgManager } from './Img_manager';
import { KeyBindingManager } from './key_binding_manager';
import { PathEditor } from './path_editor';
import { type PathTool } from './path_tool';
import { PerfMonitor } from './perf_monitor';
import { RefLine } from './ref_line';
import { RenderView } from './render/render_view';
import { Ruler } from './ruler';
import { SceneGraph } from './scene/scene_graph';
import { SelectedBox } from './selected_box';
import { SelectedElements } from './selected_elements';
import { importService } from './service';
import { Setting, type SettingValue } from './setting';
import { TextEditor } from './text/text_editor';
import { ToolManager } from './tools';
import { type IChanges, type IEditorPaperData } from './type';
import { ViewportManager } from './viewport_manager';

interface IEditorOptions {
  containerElement: HTMLDivElement;
  width: number;
  height: number;
  offsetX?: number;
  offsetY?: number;
  showPerfMonitor?: boolean;
  userPreference?: Partial<SettingValue>;
  pathTool: PathTool;
  /** Optional pre-created Renderer (used by SuikaEditor.create) */
  renderer?: Renderer;
  /** Optional backend factory retained for offscreen export views */
  renderBackend?: RenderBackend;
}

export interface IEditorCreateOptions extends Omit<IEditorOptions, 'renderer'> {
  renderBackend?: RenderBackend;
}

interface Events {
  destroy(): void;
  /** emitted after an SVG file has been imported (UI state only) */
  svgImported(payload: { groupId: string }): void;
}

export class SuikaEditor {
  containerElement: HTMLDivElement;
  canvasElement: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  renderView?: RenderView;
  renderBackend?: RenderBackend;
  guideManager?: GuideManager;

  appVersion = 'suika-editor_0.0.3';
  paperId: string;

  private emitter = new EventEmitter<Events>();
  private unbindCurrentDocEvents?: () => void;

  doc: SuikaDocument;
  sceneGraph: SceneGraph;
  controlHandleManager: ControlHandleManager;

  setting: Setting;

  viewportManager: ViewportManager;

  canvasDragger: CanvasDragger;
  toolManager: ToolManager;
  commandManager: CommandManager;
  imgManager: ImgManager;

  cursorManager: CursorManger;
  mouseEventManager: MouseEventManager;
  keybindingManager: KeyBindingManager;
  hostEventManager: HostEventManager;
  clipboard: ClipboardManager;

  selectedElements: SelectedElements;
  selectedBox: SelectedBox;
  ruler: Ruler;
  refLine: RefLine;
  textEditor: TextEditor;
  pathEditor: PathEditor;
  pathTool: PathTool;

  perfMonitor: PerfMonitor;
  private unbindSVGDropEvents: () => void;

  static async create(options: IEditorCreateOptions): Promise<SuikaEditor> {
    if (!options.renderBackend) {
      return new SuikaEditor(options);
    }

    let editorRef: SuikaEditor | null = null;
    const renderer = await options.renderBackend.createRenderer({
      container: options.containerElement,
      onInvalidate: () => {
        editorRef?.renderView?.requestRender();
      },
    });
    const editor = new SuikaEditor({
      ...options,
      renderer,
    });
    editorRef = editor;
    return editor;
  }

  constructor(options: IEditorOptions) {
    this.pathTool = options.pathTool;
    this.containerElement = options.containerElement;
    this.renderBackend = options.renderBackend;

    if (options.renderer) {
      this.guideManager = new GuideManager(this, options.renderer);
      this.renderView = new RenderView(options.renderer, {
        hooks: {
          onBeforeCommit: () => {
            this.guideManager?.sync();
          },
          onAfterCommit: () => {
            if (this.ctx) {
              this.sceneGraph.renderLegacyInteractiveGuides();
            }
            this.sceneGraph.emitRender();
          },
        },
      });
      if (options.renderer.element instanceof HTMLCanvasElement) {
        this.canvasElement = options.renderer.element;
      } else {
        this.canvasElement = document.createElement('canvas');
      }
      this.ctx = this.canvasElement.getContext('2d')!;
    } else {
      this.canvasElement = document.createElement('canvas');
      this.containerElement.appendChild(this.canvasElement);
      this.ctx = this.canvasElement.getContext('2d')!;
    }

    this.setting = new Setting(options.userPreference);
    if (options.offsetX) {
      this.setting.set('offsetX', options.offsetX);
    }
    if (options.offsetY) {
      this.setting.set('offsetY', options.offsetY);
    }

    this.mouseEventManager = new MouseEventManager(this);
    this.keybindingManager = new KeyBindingManager(this);
    this.keybindingManager.bindEvent();

    this.sceneGraph = new SceneGraph(this);

    this.cursorManager = new CursorManger(this);
    this.viewportManager = new ViewportManager(this);

    this.commandManager = new CommandManager(this);
    this.imgManager = new ImgManager();

    this.selectedElements = new SelectedElements(this);
    this.selectedBox = new SelectedBox(this);
    this.ruler = new Ruler(this);
    this.refLine = new RefLine(this);

    this.controlHandleManager = new ControlHandleManager(this);
    this.controlHandleManager.bindEvents();

    this.textEditor = new TextEditor(this);
    this.pathEditor = new PathEditor(this);

    this.hostEventManager = new HostEventManager(this);
    this.hostEventManager.bindHotkeys();

    this.canvasDragger = new CanvasDragger(this);
    this.toolManager = new ToolManager(this);

    this.clipboard = new ClipboardManager(this);
    this.clipboard.bindEvents();

    this.unbindSVGDropEvents = importService.bindSVGDropEvents(this);

    this.imgManager.on('added', () => {
      this.render();
    });

    this.paperId = genUuid();

    this.doc = new SuikaDocument({
      id: '0-0',
      objectName: 'Document',
      width: 0,
      height: 0,
    });
    this.doc.setEditor(this);

    const canvas = new SuikaCanvas(
      {
        id: '0-1',
        objectName: 'Page 1',
      },
      {
        doc: this.doc,
      },
    );
    this.sceneGraph.addItems([this.doc, canvas]);
    this.doc.insertChild(canvas);

    this.viewportManager.setViewportSize({
      width: options.width,
      height: options.height,
    });

    if (this.renderView) {
      this.syncRenderViewport();
      this.viewportManager.on('viewMatrixChange', () => {
        this.syncRenderViewport();
      });
      this.setting.on('update', (_val, changedKey) => {
        if (changedKey === 'canvasBgColor') {
          this.syncRenderViewport();
        }
      });
    }

    this.bindCurrentDocEvents();
    this.doc.setCurrentCanvas(canvas.attrs.id);
    this.mountCurrentCanvasToRenderView();

    this.perfMonitor = new PerfMonitor();
    if (options.showPerfMonitor) {
      this.perfMonitor.start(this.containerElement);
    }

    /**
     * setViewport 其实会修改 canvas 的宽高，浏览器的 DOM 更新是异步的，
     * 所以下面的 render 要异步执行
     */
    Promise.resolve().then(() => {
      this.render();
    });
  }

  private syncRenderViewport() {
    if (!this.renderView) {
      return;
    }
    const zoom = this.viewportManager.getZoom();
    this.renderView.setViewport({
      viewMatrix: this.viewportManager.getViewMatrix().getArray(),
      zoom,
      backgroundColor: this.setting.get('canvasBgColor'),
      imageSmoothing: zoom <= 1,
    });
  }

  private bindCurrentDocEvents() {
    this.unbindCurrentDocEvents?.();
    const doc = this.doc;
    const onCanvasChange = () => {
      this.mountCurrentCanvasToRenderView();
    };
    doc.on('currentCanvasChange', onCanvasChange);
    this.unbindCurrentDocEvents = () => {
      doc.off('currentCanvasChange', onCanvasChange);
    };
  }

  private mountCurrentCanvasToRenderView() {
    if (!this.renderView) {
      return;
    }
    const currentCanvas = this.doc.getCurrentCanvas();
    if (currentCanvas) {
      this.renderView.mountPage(currentCanvas);
    } else {
      this.renderView.unmountPage();
    }
  }

  setContents(data: IEditorPaperData) {
    this.renderView?.unmountPage();
    this.sceneGraph.load(data.data);
    this.bindCurrentDocEvents();
    this.commandManager.clearRecords();
    this.paperId = data.paperId ?? genUuid();

    const firstCanvas = this.doc.getChildren()[0];
    if (firstCanvas) {
      this.doc.setCurrentCanvas(firstCanvas.attrs.id);
    }

    if (!this.doc.getChildren().length) {
      const canvas = new SuikaCanvas(
        {
          id: '0-1',
          objectName: 'Page 1',
        },
        {
          doc: this.doc,
        },
      );
      this.sceneGraph.addItems([canvas]);
      this.doc.insertChild(canvas);
      this.doc.setCurrentCanvas(canvas.attrs.id);
    }

    this.mountCurrentCanvasToRenderView();
    this.viewportManager.zoomToFit(1);
    this.syncRenderViewport();
  }

  appendContent(data: GraphicsAttrs[]) {
    const addedMap = new Map<string, GraphicsAttrs>();
    for (const item of data) {
      addedMap.set(item.id, item);
    }
    this.applyChanges({
      added: addedMap,
      deleted: new Set(),
      update: new Map(),
    });
  }

  getStageElement(): HTMLElement | SVGElement {
    return this.renderView?.renderer.element ?? this.canvasElement;
  }

  /**
   * Returns true if the DOM event target belongs to the active rendering surface
   * (supports single <canvas>, Pixi canvas, and multi-node <svg> subtrees).
   */
  isEventInsideStage(target: EventTarget | null): boolean {
    if (!target) {
      return false;
    }
    const stageEl = this.getStageElement();
    if (target === stageEl) {
      return true;
    }
    if (typeof Node !== 'undefined' && target instanceof Node) {
      return stageEl.contains(target);
    }
    return false;
  }

  destroy() {
    this.unbindCurrentDocEvents?.();
    this.guideManager?.destroy();
    if (this.renderView) {
      this.renderView.destroy();
    } else if (this.canvasElement.parentNode === this.containerElement) {
      this.containerElement.removeChild(this.canvasElement);
    }
    this.textEditor.destroy();
    this.keybindingManager.destroy();
    this.hostEventManager.destroy();
    this.clipboard.destroy();
    this.unbindSVGDropEvents();
    this.canvasDragger.destroy();
    this.toolManager.unbindEvent();
    this.toolManager.destroy();
    this.perfMonitor.destroy();
    this.controlHandleManager.unbindEvents();
    this.emitter.emit('destroy');
  }
  setCursor(cursor: ICursor) {
    this.cursorManager.setCursor(cursor);
  }
  getCursor() {
    return this.cursorManager.getCursor();
  }

  toScenePt(point: IPoint, round = false) {
    return this.viewportManager.toScenePt(point, round);
  }
  toViewportPt(point: IPoint) {
    return this.viewportManager.toViewportPt(point);
  }
  toSceneSize(size: number) {
    return this.viewportManager.toSceneSize(size);
  }
  toViewportSize(size: number) {
    return this.viewportManager.toViewportSize(size);
  }
  /** get cursor viewport xy */
  getCursorXY(event: { clientX: number; clientY: number }) {
    return {
      x: event.clientX - this.setting.get('offsetX'),
      y: event.clientY - this.setting.get('offsetY'),
    };
  }
  /** get cursor scene xy */
  getSceneCursorXY(event: { clientX: number; clientY: number }, round = false) {
    const { x, y } = this.getCursorXY(event);
    return this.toScenePt({ x, y }, round);
  }
  render() {
    if (this.renderView) {
      this.renderView.requestRender();
      return;
    }
    this.sceneGraph.render();
  }

  getCanvasChildrenBbox() {
    const canvasGraphics = this.doc.getCurrentCanvas();
    if (!canvasGraphics) {
      return null;
    }
    const children = canvasGraphics
      .getChildren()
      .filter((item) => item.isVisible());
    if (children.length === 0) return null;
    return mergeBoxes(children.map((item) => item.getBbox()));
  }

  applyChanges(changes: IChanges) {
    const addedGraphicsArr: GraphicsAttrs[] = [];
    for (const [, attrs] of changes.added) {
      addedGraphicsArr.push(attrs);
    }
    this.sceneGraph.load(addedGraphicsArr, true);

    for (const [id, partialAttrs] of changes.update) {
      const graphics = this.doc.getGraphicsById(id);
      if (!graphics) {
        console.warn(`graphics ${id} is not exist`);
        continue;
      }
      graphics.updateAttrs(partialAttrs);
      // 处理父子关系
      if (partialAttrs.parentIndex) {
        graphics.insertAtParent(partialAttrs.parentIndex.position);
      }
    }

    for (const id of changes.deleted) {
      const graphics = this.doc.getGraphicsById(id);
      if (!graphics) {
        console.warn(`graphics ${id} is not exist`);
        continue;
      }
      graphics.setDeleted(true);
      graphics.removeFromParent();
    }
  }

  on<T extends keyof Events>(eventName: T, listener: Events[T]) {
    this.emitter.on(eventName, listener);
  }
  off<T extends keyof Events>(eventName: T, listener: Events[T]) {
    this.emitter.off(eventName, listener);
  }
  emit<T extends keyof Events>(
    eventName: T,
    ...args: Parameters<Events[T]>
  ): void {
    this.emitter.emit(eventName, ...args);
  }
}
