import {
  getClosestTimesVal,
  nearestPixelVal,
  parseHexToRGBA,
  remainDecimal,
} from '@suika/common';
import {
  applyMatrix,
  distance,
  getPerpendicularPoints,
  getSweepAngle,
  type IPathCommand,
  type IPoint,
  isPointEqual,
  Matrix,
  pointMid,
  pointSub,
  rectToVertices,
} from '@suika/geo';
import {
  createPaintStack,
  createPathGeometry,
  createRectGeometry,
  type GroupShape,
  type IRGBA,
  PaintType,
  type PathShape,
  RenderDirty,
  type Renderer,
  type TextLabelShape,
} from '@suika/render';

import { HALF_PI } from '../constant';
import { type SuikaEditor } from '../editor';
import { isFrameGraphics, type SuikaGraphics } from '../graphics';
import { type RenderView } from '../render/render_view';
import { mergeIntervals } from '../utils';

const parseCssColorToRgba = (color: string): IRGBA => {
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    return parseHexToRGBA(trimmed) ?? { r: 0, g: 0, b: 0, a: 1 };
  }
  const match = trimmed.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i,
  );
  if (match) {
    return {
      r: Number(match[1]),
      g: Number(match[2]),
      b: Number(match[3]),
      a: match[4] !== undefined ? Number(match[4]) : 1,
    };
  }
  return { r: 0, g: 0, b: 0, a: 1 };
};

const getRulerStepByZoom = (zoom: number): number => {
  const steps = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000];
  const step = 50 / zoom;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i] >= step) return steps[i];
  }
  return steps[0];
};

const projectGraphicsOutlineCommands = (
  editor: SuikaEditor,
  graphicsArr: SuikaGraphics[],
): IPathCommand[] => {
  const viewMatrix = editor.viewportManager.getViewMatrix().getArray();
  const commands: IPathCommand[] = [];

  for (const graphics of graphicsArr) {
    const worldCmdGroups = graphics.toWorldPathCmds();
    if (worldCmdGroups.length > 0) {
      for (const group of worldCmdGroups) {
        for (const cmd of group) {
          commands.push({
            type: cmd.type,
            points: cmd.points.map((pt) => applyMatrix(viewMatrix, pt)),
          });
        }
      }
      continue;
    }

    // Fallback for graphics without toWorldPathCmds (e.g. Frame / Text): transformed rect outline
    const verts = rectToVertices(
      {
        x: 0,
        y: 0,
        width: graphics.attrs.width,
        height: graphics.attrs.height,
      },
      graphics.getWorldTransform(),
    ).map((pt) => applyMatrix(viewMatrix, pt));

    if (verts.length >= 4) {
      commands.push(
        { type: 'M', points: [verts[0]] },
        { type: 'L', points: [verts[1]] },
        { type: 'L', points: [verts[2]] },
        { type: 'L', points: [verts[3]] },
        { type: 'Z', points: [] },
      );
    }
  }

  return commands;
};

/**
 * Manages screen-space guide shapes mounted in `renderer.guideRoot`.
 * Reuses persistent PathShape and TextLabelShape instances across frames.
 */
export class GuideManager {
  private readonly renderer: Renderer;
  private versionSeq = 1;

  private readonly gridShape: PathShape;
  private readonly hoverOutlineShape: PathShape;
  private readonly selectedOutlineShape: PathShape;
  private readonly selectedBoxShape: PathShape;
  private readonly sizeIndicatorLabel: TextLabelShape;
  private readonly pathEditorOutlineShape: PathShape;
  private readonly frameLabelGroup: GroupShape;
  private readonly frameLabels: TextLabelShape[] = [];
  private readonly handleGroup: GroupShape;
  private mountedHandles = new Set<SuikaGraphics>();
  private readonly textSelectionShape: PathShape;
  private readonly textCursorShape: PathShape;
  private readonly selectionRectShape: PathShape;
  private readonly refLineShape: PathShape;

  private readonly rulerGroup: GroupShape;
  private readonly rulerBgShape: PathShape;
  private readonly rulerSelectedAreaShape: PathShape;
  private readonly rulerTicksShape: PathShape;
  private readonly rulerTickLabelGroup: GroupShape;
  private readonly rulerTickLabels: TextLabelShape[] = [];
  private readonly rulerCornerMaskShape: PathShape;
  private readonly rulerBorderShape: PathShape;

  private destroyed = false;

  constructor(private readonly editor: SuikaEditor, renderer: Renderer) {
    this.renderer = renderer;
    const root = renderer.guideRoot;

    this.gridShape = renderer.createPath();
    this.hoverOutlineShape = renderer.createPath();
    this.selectedOutlineShape = renderer.createPath();
    this.selectedBoxShape = renderer.createPath();
    this.sizeIndicatorLabel = renderer.createTextLabel();
    this.pathEditorOutlineShape = renderer.createPath();
    this.frameLabelGroup = renderer.createGroup();
    this.handleGroup = renderer.createGroup();
    this.textSelectionShape = renderer.createPath();
    this.textCursorShape = renderer.createPath();
    this.selectionRectShape = renderer.createPath();
    this.refLineShape = renderer.createPath();

    this.rulerGroup = renderer.createGroup();
    this.rulerBgShape = renderer.createPath();
    this.rulerSelectedAreaShape = renderer.createPath();
    this.rulerTicksShape = renderer.createPath();
    this.rulerTickLabelGroup = renderer.createGroup();
    this.rulerCornerMaskShape = renderer.createPath();
    this.rulerBorderShape = renderer.createPath();

    this.rulerGroup.insert(this.rulerBgShape);
    this.rulerGroup.insert(this.rulerSelectedAreaShape);
    this.rulerGroup.insert(this.rulerTicksShape);
    this.rulerGroup.insert(this.rulerTickLabelGroup);
    this.rulerGroup.insert(this.rulerCornerMaskShape);
    this.rulerGroup.insert(this.rulerBorderShape);

    root.insert(this.gridShape);
    root.insert(this.hoverOutlineShape);
    root.insert(this.selectedOutlineShape);
    root.insert(this.selectedBoxShape);
    root.insert(this.sizeIndicatorLabel);
    root.insert(this.pathEditorOutlineShape);
    root.insert(this.frameLabelGroup);
    root.insert(this.handleGroup);
    root.insert(this.textSelectionShape);
    root.insert(this.textCursorShape);
    root.insert(this.selectionRectShape);
    root.insert(this.refLineShape);
    root.insert(this.rulerGroup);
  }

  private nextVersion(): number {
    return this.versionSeq++;
  }

  sync(view?: RenderView): void {
    if (this.destroyed) {
      return;
    }

    this.syncGrid();
    this.syncHoverOutline();
    this.syncSelectedOutlinesAndBox();
    this.syncPathEditorOutline();
    this.syncFrameLabels();
    this.syncControlHandles(view);
    this.syncTextRange();
    this.syncSelectionRect();
    this.syncRefLines();
    this.syncRuler();
  }

  private syncGrid(): void {
    const setting = this.editor.setting;
    const zoom = this.editor.viewportManager.getZoom();
    if (
      !setting.get('enablePixelGrid') ||
      zoom < setting.get('minPixelGridZoom')
    ) {
      this.gridShape.setState({ visible: false });
      return;
    }

    const stepX = setting.get('gridViewX');
    const stepY = setting.get('gridViewY');
    const bbox = this.editor.viewportManager.getSceneBbox();
    const pageSize = this.editor.viewportManager.getPageSize();

    const commands: IPathCommand[] = [];
    const startX = getClosestTimesVal(bbox.minX, stepX);
    const endX = getClosestTimesVal(bbox.maxX, stepX);
    for (let x = startX; x <= endX; x += stepX) {
      const px = nearestPixelVal(this.editor.toViewportPt({ x, y: 0 }).x);
      commands.push(
        { type: 'M', points: [{ x: px, y: 0 }] },
        { type: 'L', points: [{ x: px, y: pageSize.height }] },
      );
    }

    const startY = getClosestTimesVal(bbox.minY, stepY);
    const endY = getClosestTimesVal(bbox.maxY, stepY);
    for (let y = startY; y <= endY; y += stepY) {
      const py = nearestPixelVal(this.editor.toViewportPt({ x: 0, y }).y);
      commands.push(
        { type: 'M', points: [{ x: 0, y: py }] },
        { type: 'L', points: [{ x: pageSize.width, y: py }] },
      );
    }

    this.gridShape.setState({ visible: commands.length > 0 });
    this.gridShape.setGeometry(
      createPathGeometry({
        id: 'guide-grid',
        version: this.nextVersion(),
        commands,
      }),
    );
    this.gridShape.setPaints(
      createPaintStack({
        stroke: [
          {
            type: PaintType.Solid,
            attrs: parseCssColorToRgba(setting.get('pixelGridLineColor')),
          },
        ],
        strokeWidth: 1,
      }),
    );
  }

  private syncHoverOutline(): void {
    const setting = this.editor.setting;
    const sceneGraph = this.editor.sceneGraph;
    const selectedElements = this.editor.selectedElements;
    const hlItem = selectedElements.getHighlightedItem();

    if (
      !sceneGraph.highlightLayersOnHover ||
      !setting.get('highlightLayersOnHover') ||
      !hlItem ||
      selectedElements.hasItem(hlItem)
    ) {
      this.hoverOutlineShape.setState({ visible: false });
      return;
    }

    const commands = projectGraphicsOutlineCommands(this.editor, [hlItem]);
    this.hoverOutlineShape.setState({ visible: commands.length > 0 });
    this.hoverOutlineShape.setGeometry(
      createPathGeometry({
        id: 'guide-hover-outline',
        version: this.nextVersion(),
        commands,
      }),
    );
    this.hoverOutlineShape.setPaints(
      createPaintStack({
        stroke: [
          {
            type: PaintType.Solid,
            attrs: parseCssColorToRgba(setting.get('hoverOutlineStroke')),
          },
        ],
        strokeWidth: setting.get('hoverOutlineStrokeWidth'),
      }),
    );
  }

  private syncSelectedOutlinesAndBox(): void {
    const setting = this.editor.setting;
    const sceneGraph = this.editor.sceneGraph;
    const selectedTransformBox = this.editor.selectedBox.updateBbox();

    if (!sceneGraph.showSelectedGraphsOutline) {
      this.selectedOutlineShape.setState({ visible: false });
      this.selectedBoxShape.setState({ visible: false });
      this.sizeIndicatorLabel.setState({ visible: false });
      return;
    }

    const visibleItems = this.editor.selectedElements
      .getItems()
      .filter((item) => item.isVisible());

    if (visibleItems.length > 0) {
      const outlineCmds = projectGraphicsOutlineCommands(
        this.editor,
        visibleItems,
      );
      this.selectedOutlineShape.setState({ visible: outlineCmds.length > 0 });
      this.selectedOutlineShape.setGeometry(
        createPathGeometry({
          id: 'guide-selected-outline',
          version: this.nextVersion(),
          commands: outlineCmds,
        }),
      );
      this.selectedOutlineShape.setPaints(
        createPaintStack({
          stroke: [
            {
              type: PaintType.Solid,
              attrs: parseCssColorToRgba(setting.get('hoverOutlineStroke')),
            },
          ],
          strokeWidth: setting.get('selectedOutlineStrokeWidth'),
        }),
      );
    } else {
      this.selectedOutlineShape.setState({ visible: false });
    }

    if (!selectedTransformBox) {
      this.selectedBoxShape.setState({ visible: false });
      this.sizeIndicatorLabel.setState({ visible: false });
      return;
    }

    const polygon = rectToVertices(
      {
        x: 0,
        y: 0,
        width: selectedTransformBox.width,
        height: selectedTransformBox.height,
      },
      selectedTransformBox.transform,
    ).map((pt) => this.editor.toViewportPt(pt));

    const boxCmds: IPathCommand[] = [
      { type: 'M', points: [polygon[0]] },
      { type: 'L', points: [polygon[1]] },
      { type: 'L', points: [polygon[2]] },
      { type: 'L', points: [polygon[3]] },
      { type: 'Z', points: [] },
    ];
    this.selectedBoxShape.setState({ visible: true });
    this.selectedBoxShape.setGeometry(
      createPathGeometry({
        id: 'guide-selected-box',
        version: this.nextVersion(),
        commands: boxCmds,
      }),
    );
    this.selectedBoxShape.setPaints(
      createPaintStack({
        stroke: [
          {
            type: PaintType.Solid,
            attrs: parseCssColorToRgba(setting.get('selectBoxStroke')),
          },
        ],
        strokeWidth: setting.get('selectBoxStrokeWidth'),
      }),
    );

    this.syncSizeIndicator(polygon, selectedTransformBox);
  }

  private syncSizeIndicator(
    polygon: IPoint[],
    size: { width: number; height: number },
  ): void {
    const setting = this.editor.setting;
    if (!this.editor.selectedBox.enableDrawSizeIndicator) {
      this.sizeIndicatorLabel.setState({ visible: false });
      return;
    }

    const minSize = setting.get('sizeIndicatorMinSize');
    if (
      distance(polygon[0], polygon[1]) < minSize &&
      distance(polygon[1], polygon[2]) < minSize
    ) {
      this.sizeIndicatorLabel.setState({ visible: false });
      return;
    }

    let bottomPt = polygon[0];
    let bottomPtIndex = 0;
    for (let i = 1; i < polygon.length; i++) {
      if (polygon[i].y > bottomPt.y) {
        bottomPt = polygon[i];
        bottomPtIndex = i;
      }
    }

    let minAngle = Infinity;
    let minAnglePt = polygon[0];
    for (let i = 0; i < polygon.length; i++) {
      if (i === bottomPtIndex || isPointEqual(polygon[i], bottomPt)) {
        continue;
      }
      let angle = getSweepAngle(
        { x: 1, y: 0 },
        pointSub(polygon[i], bottomPt),
        true,
      );
      if (angle > Math.PI / 2) {
        angle = Math.PI - angle;
      }
      if (angle < minAngle) {
        minAngle = angle;
        minAnglePt = polygon[i];
      }
    }

    const centerPt = pointMid(bottomPt, minAnglePt);
    const offset = setting.get('sizeIndicatorOffset');
    const [p1, p2] = getPerpendicularPoints(
      [bottomPt, minAnglePt],
      centerPt,
      offset,
    );
    const pos = p1.y > p2.y ? p1 : p2;

    const precision = setting.get('sizeIndicatorNumPrecision');
    const text = `${remainDecimal(size.width, precision)} × ${remainDecimal(
      size.height,
      precision,
    )}`;
    const fontStyle = setting.get('sizeIndicatorTextFontStyle');
    const fontSizeMatch = fontStyle.match(/(\d+(?:\.\d+)?)px/);
    const fontSize = fontSizeMatch ? Number(fontSizeMatch[1]) : 12;
    const rectPadding = setting.get('sizeIndicatorRectPadding');
    const paddingX = rectPadding[1] ?? 4;
    const paddingY = Math.max(2, rectPadding[0] ?? 2);

    this.sizeIndicatorLabel.setState({
      visible: true,
      transform: [1, 0, 0, 1, pos.x, pos.y + fontSize / 2 + 2],
    });
    this.sizeIndicatorLabel.setLabel({
      text,
      fontSize,
      fontFamily: 'sans-serif',
      color: parseCssColorToRgba(setting.get('sizeIndicatorTextColor')),
      backgroundColor: parseCssColorToRgba(setting.get('selectBoxStroke')),
      paddingX,
      paddingY,
      borderRadius: setting.get('sizeIndicatorRectRadius'),
      align: 'center',
      baseline: 'middle',
      charset: 'ascii',
    });
  }

  private syncPathEditorOutline(): void {
    const setting = this.editor.setting;
    const path = this.editor.pathEditor.isActive()
      ? this.editor.pathEditor.getPath()
      : null;

    if (!path) {
      this.pathEditorOutlineShape.setState({ visible: false });
      return;
    }

    const commands = projectGraphicsOutlineCommands(this.editor, [path]);
    this.pathEditorOutlineShape.setState({ visible: commands.length > 0 });
    this.pathEditorOutlineShape.setGeometry(
      createPathGeometry({
        id: 'guide-path-editor-outline',
        version: this.nextVersion(),
        commands,
      }),
    );
    this.pathEditorOutlineShape.setPaints(
      createPaintStack({
        stroke: [
          {
            type: PaintType.Solid,
            attrs: parseCssColorToRgba(setting.get('pathLineStroke')),
          },
        ],
        strokeWidth: setting.get('selectedOutlineStrokeWidth'),
      }),
    );
  }

  private syncFrameLabels(): void {
    const canvasGraphics = this.editor.doc.getCurrentCanvas();
    const frames = this.editor.doc.graphicsStoreManager.getFrames();
    const padding = 4;

    let usedCount = 0;
    if (canvasGraphics) {
      for (const frame of frames) {
        if (
          (isFrameGraphics(frame) && frame.isGroup()) ||
          frame.isDeleted() ||
          !frame.hasAncestor(canvasGraphics.attrs.id)
        ) {
          continue;
        }
        let labelShape = this.frameLabels[usedCount];
        if (!labelShape) {
          labelShape = this.renderer.createTextLabel();
          this.frameLabelGroup.insert(labelShape);
          this.frameLabels.push(labelShape);
        }
        const viewportPos = this.editor.toViewportPt(frame.getWorldPosition());
        labelShape.setState({
          visible: true,
          transform: [1, 0, 0, 1, viewportPos.x, viewportPos.y - padding],
        });
        labelShape.setLabel({
          text: frame.attrs.objectName,
          fontSize: 12,
          fontFamily: 'sans-serif',
          color: { r: 172, g: 172, b: 172, a: 1 },
          align: 'left',
          baseline: 'bottom',
          charset: 'unicode',
        });
        usedCount += 1;
      }
    }

    for (let i = usedCount; i < this.frameLabels.length; i++) {
      this.frameLabels[i].setState({ visible: false });
    }
  }

  private syncSelectionRect(): void {
    const selection = this.editor.sceneGraph.selection;
    if (!selection) {
      this.selectionRectShape.setState({ visible: false });
      return;
    }

    const setting = this.editor.setting;
    const zoom = this.editor.viewportManager.getZoom();
    const pt = this.editor.toViewportPt({ x: selection.x, y: selection.y });
    const w = selection.width * zoom;
    const h = selection.height * zoom;

    this.selectionRectShape.setState({ visible: true });
    this.selectionRectShape.setGeometry(
      createRectGeometry({
        id: 'guide-selection-rect',
        version: this.nextVersion(),
        x: pt.x,
        y: pt.y,
        width: w,
        height: h,
      }),
    );
    this.selectionRectShape.setPaints(
      createPaintStack({
        fill: [
          {
            type: PaintType.Solid,
            attrs: parseCssColorToRgba(setting.get('selectionFill')),
          },
        ],
        stroke: [
          {
            type: PaintType.Solid,
            attrs: parseCssColorToRgba(setting.get('selectionStroke')),
          },
        ],
        strokeWidth: 1,
      }),
    );
  }

  private syncRuler(): void {
    const setting = this.editor.setting;
    if (!setting.get('enableRuler')) {
      this.rulerGroup.setState({ visible: false });
      return;
    }
    this.rulerGroup.setState({ visible: true });

    const rulerWidth = setting.get('rulerWidth');
    const { width: viewportWidth, height: viewportHeight } =
      this.editor.viewportManager.getPageSize();
    const bgColor = parseCssColorToRgba(setting.get('rulerBgColor'));

    // 1. Background strips (top & left)
    const bgCmds: IPathCommand[] = [
      { type: 'M', points: [{ x: 0, y: 0 }] },
      { type: 'L', points: [{ x: viewportWidth, y: 0 }] },
      { type: 'L', points: [{ x: viewportWidth, y: rulerWidth }] },
      { type: 'L', points: [{ x: 0, y: rulerWidth }] },
      { type: 'Z', points: [] },
      { type: 'M', points: [{ x: 0, y: 0 }] },
      { type: 'L', points: [{ x: rulerWidth, y: 0 }] },
      { type: 'L', points: [{ x: rulerWidth, y: viewportHeight }] },
      { type: 'L', points: [{ x: 0, y: viewportHeight }] },
      { type: 'Z', points: [] },
    ];
    this.rulerBgShape.setGeometry(
      createPathGeometry({
        id: 'guide-ruler-bg',
        version: this.nextVersion(),
        commands: bgCmds,
      }),
    );
    this.rulerBgShape.setPaints(
      createPaintStack({
        fill: [{ type: PaintType.Solid, attrs: bgColor }],
      }),
    );

    // 2. Selected intervals highlight on X/Y rulers
    const bboxes = this.editor.selectedElements
      .getItems()
      .map((item) => item.getBbox());
    const selCmds: IPathCommand[] = [];
    for (const [minX, maxX] of mergeIntervals(
      bboxes.map(({ minX, maxX }) => [minX, maxX]),
    )) {
      const x = this.editor.toViewportPt({ x: minX, y: 0 }).x;
      const w = this.editor.toViewportSize(maxX - minX);
      selCmds.push(
        { type: 'M', points: [{ x, y: 0 }] },
        { type: 'L', points: [{ x: x + w, y: 0 }] },
        { type: 'L', points: [{ x: x + w, y: rulerWidth }] },
        { type: 'L', points: [{ x, y: rulerWidth }] },
        { type: 'Z', points: [] },
      );
    }
    for (const [minY, maxY] of mergeIntervals(
      bboxes.map(({ minY, maxY }) => [minY, maxY]),
    )) {
      const y = this.editor.toViewportPt({ x: 0, y: minY }).y;
      const h = this.editor.toViewportSize(maxY - minY);
      selCmds.push(
        { type: 'M', points: [{ x: 0, y }] },
        { type: 'L', points: [{ x: rulerWidth, y }] },
        { type: 'L', points: [{ x: rulerWidth, y: y + h }] },
        { type: 'L', points: [{ x: 0, y: y + h }] },
        { type: 'Z', points: [] },
      );
    }
    this.rulerSelectedAreaShape.setState({ visible: selCmds.length > 0 });
    if (selCmds.length > 0) {
      this.rulerSelectedAreaShape.setGeometry(
        createPathGeometry({
          id: 'guide-ruler-selected',
          version: this.nextVersion(),
          commands: selCmds,
        }),
      );
      this.rulerSelectedAreaShape.setPaints(
        createPaintStack({
          fill: [
            {
              type: PaintType.Solid,
              attrs: parseCssColorToRgba(setting.get('rulerSelectedBgColor')),
            },
          ],
        }),
      );
    }

    // 3. Ticks & numeric TextLabelShape pool
    const zoom = this.editor.viewportManager.getZoom();
    const stepInScene = getRulerStepByZoom(zoom);
    const viewBbox = this.editor.viewportManager.getSceneBbox();
    const markSize = setting.get('rulerMarkSize');
    const markStroke = parseCssColorToRgba(setting.get('rulerMarkStroke'));

    const tickCmds: IPathCommand[] = [];
    let labelIdx = 0;

    const acquireLabel = (): TextLabelShape => {
      let label = this.rulerTickLabels[labelIdx];
      if (!label) {
        label = this.renderer.createTextLabel();
        this.rulerTickLabelGroup.insert(label);
        this.rulerTickLabels.push(label);
      }
      labelIdx += 1;
      return label;
    };

    const startX = getClosestTimesVal(viewBbox.minX, stepInScene);
    const endX = getClosestTimesVal(viewBbox.maxX, stepInScene);
    for (let x = startX; x <= endX; x += stepInScene) {
      const px = nearestPixelVal(this.editor.toViewportPt({ x, y: 0 }).x);
      if (px < rulerWidth) continue;
      tickCmds.push(
        { type: 'M', points: [{ x: px, y: rulerWidth - markSize }] },
        { type: 'L', points: [{ x: px, y: rulerWidth }] },
      );
      const label = acquireLabel();
      label.setState({
        visible: true,
        transform: [1, 0, 0, 1, px, rulerWidth - markSize - 2],
      });
      label.setLabel({
        text: String(x),
        fontSize: 10,
        fontFamily: 'sans-serif',
        color: markStroke,
        align: 'center',
        baseline: 'bottom',
        charset: 'ascii',
      });
    }

    const startY = getClosestTimesVal(viewBbox.minY, stepInScene);
    const endY = getClosestTimesVal(viewBbox.maxY, stepInScene);
    for (let y = startY; y <= endY; y += stepInScene) {
      const py = nearestPixelVal(this.editor.toViewportPt({ x: 0, y }).y);
      if (py < rulerWidth) continue;
      tickCmds.push(
        { type: 'M', points: [{ x: rulerWidth - markSize, y: py }] },
        { type: 'L', points: [{ x: rulerWidth, y: py }] },
      );
      const label = acquireLabel();
      const rotMatrix = new Matrix()
        .rotate(-HALF_PI)
        .translate(rulerWidth - markSize - 2, py);
      label.setState({
        visible: true,
        transform: rotMatrix.getArray(),
      });
      label.setLabel({
        text: String(y),
        fontSize: 10,
        fontFamily: 'sans-serif',
        color: markStroke,
        align: 'center',
        baseline: 'bottom',
        charset: 'ascii',
      });
    }

    for (let i = labelIdx; i < this.rulerTickLabels.length; i++) {
      this.rulerTickLabels[i].setState({ visible: false });
    }

    this.rulerTicksShape.setState({ visible: tickCmds.length > 0 });
    this.rulerTicksShape.setGeometry(
      createPathGeometry({
        id: 'guide-ruler-ticks',
        version: this.nextVersion(),
        commands: tickCmds,
      }),
    );
    this.rulerTicksShape.setPaints(
      createPaintStack({
        stroke: [{ type: PaintType.Solid, attrs: markStroke }],
        strokeWidth: 1,
      }),
    );

    // 4. Top-left corner mask
    this.rulerCornerMaskShape.setGeometry(
      createRectGeometry({
        id: 'guide-ruler-corner',
        version: this.nextVersion(),
        x: 0,
        y: 0,
        width: rulerWidth,
        height: rulerWidth,
      }),
    );
    this.rulerCornerMaskShape.setPaints(
      createPaintStack({
        fill: [{ type: PaintType.Solid, attrs: bgColor }],
      }),
    );

    // 5. Ruler borders
    const borderCmds: IPathCommand[] = [
      { type: 'M', points: [{ x: 0, y: rulerWidth + 0.5 }] },
      { type: 'L', points: [{ x: viewportWidth, y: rulerWidth + 0.5 }] },
      { type: 'M', points: [{ x: rulerWidth + 0.5, y: 0 }] },
      { type: 'L', points: [{ x: rulerWidth + 0.5, y: viewportHeight }] },
    ];
    this.rulerBorderShape.setGeometry(
      createPathGeometry({
        id: 'guide-ruler-border',
        version: this.nextVersion(),
        commands: borderCmds,
      }),
    );
    this.rulerBorderShape.setPaints(
      createPaintStack({
        stroke: [
          {
            type: PaintType.Solid,
            attrs: parseCssColorToRgba(setting.get('rulerStroke')),
          },
        ],
        strokeWidth: 1,
      }),
    );
  }

  private syncControlHandles(view?: RenderView): void {
    const activeView = view ?? this.editor.renderView;
    if (!activeView) {
      return;
    }

    const activeGraphics = new Set<SuikaGraphics>();
    if (this.editor.sceneGraph.showBoxAndHandleWhenSelected) {
      const selectedBox = this.editor.selectedBox.getBox();
      const visibleHandles =
        this.editor.controlHandleManager.prepareHandlesForRender(selectedBox);
      for (const handle of visibleHandles) {
        const g = handle.graphics;
        activeGraphics.add(g);
        const shape = g.mount(activeView, this.handleGroup);
        this.handleGroup.insert(shape);
        g.syncShape(activeView.id, RenderDirty.All & ~RenderDirty.Structure);
      }
    }

    for (const prev of this.mountedHandles) {
      if (!activeGraphics.has(prev)) {
        prev.unmount(activeView.id);
      }
    }
    this.mountedHandles = activeGraphics;
  }

  private syncTextRange(): void {
    const data = this.editor.textEditor.getRangeRenderData();
    if (!data || data.rects.length === 0) {
      this.textSelectionShape.setState({ visible: false });
      this.textCursorShape.setState({ visible: false });
      return;
    }

    const setting = this.editor.setting;
    const matrix = data.matrix.getArray();

    if (data.isCollapsed) {
      const r = data.rects[0];
      const p1 = applyMatrix(matrix, { x: r.x, y: r.y });
      const p2 = applyMatrix(matrix, { x: r.x, y: r.y + r.height });
      this.textSelectionShape.setState({ visible: false });
      this.textCursorShape.setState({ visible: true });
      this.textCursorShape.setGeometry(
        createPathGeometry({
          id: 'guide-text-cursor',
          version: this.nextVersion(),
          commands: [
            { type: 'M', points: [p1] },
            { type: 'L', points: [p2] },
          ],
        }),
      );
      this.textCursorShape.setPaints(
        createPaintStack({
          stroke: [
            {
              type: PaintType.Solid,
              attrs: parseCssColorToRgba(
                setting.get('textEditorCursorLineStroke'),
              ),
            },
          ],
          strokeWidth: setting.get('textEditorCursorSize'),
        }),
      );
      return;
    }

    const cmds: IPathCommand[] = [];
    for (const r of data.rects) {
      const p1 = applyMatrix(matrix, { x: r.x, y: r.y });
      const p2 = applyMatrix(matrix, { x: r.x + r.width, y: r.y });
      const p3 = applyMatrix(matrix, { x: r.x + r.width, y: r.y + r.height });
      const p4 = applyMatrix(matrix, { x: r.x, y: r.y + r.height });
      cmds.push(
        { type: 'M', points: [p1] },
        { type: 'L', points: [p2] },
        { type: 'L', points: [p3] },
        { type: 'L', points: [p4] },
        { type: 'Z', points: [] },
      );
    }

    this.textCursorShape.setState({ visible: false });
    this.textSelectionShape.setState({ visible: true });
    this.textSelectionShape.setGeometry(
      createPathGeometry({
        id: 'guide-text-selection',
        version: this.nextVersion(),
        commands: cmds,
      }),
    );
    this.textSelectionShape.setPaints(
      createPaintStack({
        fill: [
          {
            type: PaintType.Solid,
            attrs: parseCssColorToRgba(setting.get('textEditorSelectionFill')),
          },
        ],
      }),
    );
  }

  private syncRefLines(): void {
    const { vLines, hLines } = this.editor.refLine.getRefLines();
    if (vLines.length === 0 && hLines.length === 0) {
      this.refLineShape.setState({ visible: false });
      return;
    }

    const setting = this.editor.setting;
    const pointSize = setting.get('refLinePointSize');
    const commands: IPathCommand[] = [];
    const pointsSet = new Set<string>();

    const addCross = (x: number, y: number) => {
      const key = `${x},${y}`;
      if (pointsSet.has(key)) return;
      pointsSet.add(key);
      commands.push(
        { type: 'M', points: [{ x: x - pointSize, y: y - pointSize }] },
        { type: 'L', points: [{ x: x + pointSize, y: y + pointSize }] },
        { type: 'M', points: [{ x: x + pointSize, y: y - pointSize }] },
        { type: 'L', points: [{ x: x - pointSize, y: y + pointSize }] },
      );
    };

    for (const vLine of vLines) {
      let minY = Infinity;
      let maxY = -Infinity;
      const { x } = this.editor.toViewportPt({ x: vLine.x, y: 0 });
      for (const yScene of vLine.ys) {
        const { y } = this.editor.toViewportPt({ x: 0, y: yScene });
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
        addCross(x, y);
      }
      if (Number.isFinite(minY)) {
        commands.push(
          { type: 'M', points: [{ x, y: minY }] },
          { type: 'L', points: [{ x, y: maxY }] },
        );
      }
    }

    for (const hLine of hLines) {
      let minX = Infinity;
      let maxX = -Infinity;
      const { y } = this.editor.toViewportPt({ x: 0, y: hLine.y });
      for (const xScene of hLine.xs) {
        const { x } = this.editor.toViewportPt({ x: xScene, y: 0 });
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        addCross(x, y);
      }
      if (Number.isFinite(minX)) {
        commands.push(
          { type: 'M', points: [{ x: minX, y }] },
          { type: 'L', points: [{ x: maxX, y }] },
        );
      }
    }

    this.refLineShape.setState({ visible: commands.length > 0 });
    this.refLineShape.setGeometry(
      createPathGeometry({
        id: 'guide-ref-lines',
        version: this.nextVersion(),
        commands,
      }),
    );
    this.refLineShape.setPaints(
      createPaintStack({
        stroke: [
          {
            type: PaintType.Solid,
            attrs: parseCssColorToRgba(setting.get('refLineStroke')),
          },
        ],
        strokeWidth: setting.get('refLineStrokeWidth'),
      }),
    );
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    for (const handleGraphics of this.mountedHandles) {
      handleGraphics.unmount(this.renderer.id);
    }
    this.mountedHandles.clear();
    for (const label of this.frameLabels) {
      label.destroy();
    }
    this.frameLabels.length = 0;
    for (const label of this.rulerTickLabels) {
      label.destroy();
    }
    this.rulerTickLabels.length = 0;

    this.gridShape.destroy();
    this.hoverOutlineShape.destroy();
    this.selectedOutlineShape.destroy();
    this.selectedBoxShape.destroy();
    this.sizeIndicatorLabel.destroy();
    this.pathEditorOutlineShape.destroy();
    this.frameLabelGroup.destroy();
    this.handleGroup.destroy();
    this.textSelectionShape.destroy();
    this.textCursorShape.destroy();
    this.selectionRectShape.destroy();
    this.refLineShape.destroy();
    this.rulerBgShape.destroy();
    this.rulerSelectedAreaShape.destroy();
    this.rulerTicksShape.destroy();
    this.rulerTickLabelGroup.destroy();
    this.rulerCornerMaskShape.destroy();
    this.rulerBorderShape.destroy();
    this.rulerGroup.destroy();
  }
}
