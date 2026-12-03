import { remainDecimal } from '@suika/common';
import {
  distance,
  getPerpendicularPoints,
  getSweepAngle,
  type IPathCommand,
  type IPoint,
  isPointEqual,
  pointMid,
  pointSub,
  rectToVertices,
} from '@suika/geo';
import {
  createPaintStack,
  createPathGeometry,
  PaintType,
  type PathShape,
  type Renderer,
  type TextLabelShape,
} from '@suika/render';

import { type SuikaEditor } from '../editor';
import { type IGuideLayer, parseCssColorToRgba } from './utils';

export class SelectedBoxGuide implements IGuideLayer {
  private readonly boxShape: PathShape;
  private readonly sizeLabel: TextLabelShape;
  private version = 1;

  constructor(private readonly editor: SuikaEditor, renderer: Renderer) {
    this.boxShape = renderer.createPath();
    this.sizeLabel = renderer.createTextLabel();
    renderer.guideRoot.insert(this.boxShape);
    renderer.guideRoot.insert(this.sizeLabel);
  }

  sync(): void {
    const setting = this.editor.setting;
    const selectedTransformBox = this.editor.selectedBox.updateBbox();

    if (
      !this.editor.sceneGraph.showSelectedGraphsOutline ||
      !selectedTransformBox
    ) {
      this.boxShape.setState({ visible: false });
      this.sizeLabel.setState({ visible: false });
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
    this.boxShape.setState({ visible: true });
    this.boxShape.setGeometry(
      createPathGeometry({
        id: 'guide-selected-box',
        version: this.version++,
        commands: boxCmds,
      }),
    );
    this.boxShape.setPaints(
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
      this.sizeLabel.setState({ visible: false });
      return;
    }

    const minSize = setting.get('sizeIndicatorMinSize');
    if (
      distance(polygon[0], polygon[1]) < minSize &&
      distance(polygon[1], polygon[2]) < minSize
    ) {
      this.sizeLabel.setState({ visible: false });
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

    this.sizeLabel.setState({
      visible: true,
      transform: [1, 0, 0, 1, pos.x, pos.y + fontSize / 2 + 2],
    });
    this.sizeLabel.setLabel({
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

  destroy(): void {
    this.boxShape.destroy();
    this.sizeLabel.destroy();
  }
}
