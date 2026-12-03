import { type IPathCommand } from '@suika/geo';
import {
  createPaintStack,
  createPathGeometry,
  PaintType,
  type PathShape,
  type Renderer,
} from '@suika/render';

import { type SuikaEditor } from '../editor';
import { type IGuideLayer, parseCssColorToRgba } from './utils';

export class RefLineGuide implements IGuideLayer {
  private readonly shape: PathShape;
  private version = 1;

  constructor(private readonly editor: SuikaEditor, renderer: Renderer) {
    this.shape = renderer.createPath();
    renderer.guideRoot.insert(this.shape);
  }

  sync(): void {
    const { vLines, hLines } = this.editor.refLine.getRefLines();
    if (vLines.length === 0 && hLines.length === 0) {
      this.shape.setState({ visible: false });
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

    this.shape.setState({ visible: commands.length > 0 });
    this.shape.setGeometry(
      createPathGeometry({
        id: 'guide-ref-lines',
        version: this.version++,
        commands,
      }),
    );
    this.shape.setPaints(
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
    this.shape.destroy();
  }
}
