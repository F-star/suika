import { applyMatrix, type IPathCommand } from '@suika/geo';
import {
  createPaintStack,
  createPathGeometry,
  PaintType,
  type PathShape,
  type Renderer,
} from '@suika/render';

import { type SuikaEditor } from '../editor';
import { type IGuideLayer, parseCssColorToRgba } from './utils';

export class TextRangeGuide implements IGuideLayer {
  private readonly selectionShape: PathShape;
  private readonly cursorShape: PathShape;
  private version = 1;

  constructor(private readonly editor: SuikaEditor, renderer: Renderer) {
    this.selectionShape = renderer.createPath();
    this.cursorShape = renderer.createPath();
    renderer.guideRoot.insert(this.selectionShape);
    renderer.guideRoot.insert(this.cursorShape);
  }

  sync(): void {
    const data = this.editor.textEditor.getRangeRenderData();
    if (!data || data.rects.length === 0) {
      this.selectionShape.setState({ visible: false });
      this.cursorShape.setState({ visible: false });
      return;
    }

    const setting = this.editor.setting;
    const matrix = data.matrix.getArray();

    if (data.isCollapsed) {
      const r = data.rects[0];
      const p1 = applyMatrix(matrix, { x: r.x, y: r.y });
      const p2 = applyMatrix(matrix, { x: r.x, y: r.y + r.height });
      this.selectionShape.setState({ visible: false });
      this.cursorShape.setState({ visible: true });
      this.cursorShape.setGeometry(
        createPathGeometry({
          id: 'guide-text-cursor',
          version: this.version++,
          commands: [
            { type: 'M', points: [p1] },
            { type: 'L', points: [p2] },
          ],
        }),
      );
      this.cursorShape.setPaints(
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

    this.cursorShape.setState({ visible: false });
    this.selectionShape.setState({ visible: true });
    this.selectionShape.setGeometry(
      createPathGeometry({
        id: 'guide-text-selection',
        version: this.version++,
        commands: cmds,
      }),
    );
    this.selectionShape.setPaints(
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

  destroy(): void {
    this.selectionShape.destroy();
    this.cursorShape.destroy();
  }
}
