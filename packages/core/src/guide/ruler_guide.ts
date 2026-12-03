import { getClosestTimesVal, nearestPixelVal } from '@suika/common';
import { type IPathCommand, Matrix } from '@suika/geo';
import {
  createPaintStack,
  createPathGeometry,
  createRectGeometry,
  type GroupShape,
  PaintType,
  type PathShape,
  type Renderer,
  type TextLabelShape,
} from '@suika/render';

import { HALF_PI } from '../constant';
import { type SuikaEditor } from '../editor';
import { mergeIntervals } from '../utils';
import { type IGuideLayer, parseCssColorToRgba } from './utils';

const getRulerStepByZoom = (zoom: number): number => {
  const steps = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000];
  const step = 50 / zoom;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i] >= step) return steps[i];
  }
  return steps[0];
};

export class RulerGuide implements IGuideLayer {
  private readonly group: GroupShape;
  private readonly bgShape: PathShape;
  private readonly selectedAreaShape: PathShape;
  private readonly ticksShape: PathShape;
  private readonly tickLabelGroup: GroupShape;
  private readonly tickLabels: TextLabelShape[] = [];
  private readonly cornerMaskShape: PathShape;
  private readonly borderShape: PathShape;
  private version = 1;

  constructor(
    private readonly editor: SuikaEditor,
    private readonly renderer: Renderer,
  ) {
    this.group = renderer.createGroup();
    this.bgShape = renderer.createPath();
    this.selectedAreaShape = renderer.createPath();
    this.ticksShape = renderer.createPath();
    this.tickLabelGroup = renderer.createGroup();
    this.cornerMaskShape = renderer.createPath();
    this.borderShape = renderer.createPath();

    this.group.insert(this.bgShape);
    this.group.insert(this.selectedAreaShape);
    this.group.insert(this.ticksShape);
    this.group.insert(this.tickLabelGroup);
    this.group.insert(this.cornerMaskShape);
    this.group.insert(this.borderShape);

    renderer.guideRoot.insert(this.group);
  }

  sync(): void {
    const setting = this.editor.setting;
    if (!setting.get('enableRuler')) {
      this.group.setState({ visible: false });
      return;
    }
    this.group.setState({ visible: true });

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
    this.bgShape.setGeometry(
      createPathGeometry({
        id: 'guide-ruler-bg',
        version: this.version++,
        commands: bgCmds,
      }),
    );
    this.bgShape.setPaints(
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
    this.selectedAreaShape.setState({ visible: selCmds.length > 0 });
    if (selCmds.length > 0) {
      this.selectedAreaShape.setGeometry(
        createPathGeometry({
          id: 'guide-ruler-selected',
          version: this.version++,
          commands: selCmds,
        }),
      );
      this.selectedAreaShape.setPaints(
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
      let label = this.tickLabels[labelIdx];
      if (!label) {
        label = this.renderer.createTextLabel();
        this.tickLabelGroup.insert(label);
        this.tickLabels.push(label);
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

    for (let i = labelIdx; i < this.tickLabels.length; i++) {
      this.tickLabels[i].setState({ visible: false });
    }

    this.ticksShape.setState({ visible: tickCmds.length > 0 });
    this.ticksShape.setGeometry(
      createPathGeometry({
        id: 'guide-ruler-ticks',
        version: this.version++,
        commands: tickCmds,
      }),
    );
    this.ticksShape.setPaints(
      createPaintStack({
        stroke: [{ type: PaintType.Solid, attrs: markStroke }],
        strokeWidth: 1,
      }),
    );

    // 4. Top-left corner mask
    this.cornerMaskShape.setGeometry(
      createRectGeometry({
        id: 'guide-ruler-corner',
        version: this.version++,
        x: 0,
        y: 0,
        width: rulerWidth,
        height: rulerWidth,
      }),
    );
    this.cornerMaskShape.setPaints(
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
    this.borderShape.setGeometry(
      createPathGeometry({
        id: 'guide-ruler-border',
        version: this.version++,
        commands: borderCmds,
      }),
    );
    this.borderShape.setPaints(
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

  destroy(): void {
    for (const label of this.tickLabels) {
      label.destroy();
    }
    this.tickLabels.length = 0;
    this.bgShape.destroy();
    this.selectedAreaShape.destroy();
    this.ticksShape.destroy();
    this.tickLabelGroup.destroy();
    this.cornerMaskShape.destroy();
    this.borderShape.destroy();
    this.group.destroy();
  }
}
