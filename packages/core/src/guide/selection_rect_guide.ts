import {
  createPaintStack,
  createRectGeometry,
  PaintType,
  type PathShape,
  type Renderer,
} from '@suika/render';

import { type SuikaEditor } from '../editor';
import { type IGuideLayer, parseCssColorToRgba } from './utils';

export class SelectionRectGuide implements IGuideLayer {
  private readonly shape: PathShape;
  private version = 1;

  constructor(private readonly editor: SuikaEditor, renderer: Renderer) {
    this.shape = renderer.createPath();
    renderer.guideRoot.insert(this.shape);
  }

  sync(): void {
    const selection = this.editor.sceneGraph.selection;
    if (!selection) {
      this.shape.setState({ visible: false });
      return;
    }

    const setting = this.editor.setting;
    const zoom = this.editor.viewportManager.getZoom();
    const pt = this.editor.toViewportPt({ x: selection.x, y: selection.y });
    const w = selection.width * zoom;
    const h = selection.height * zoom;

    this.shape.setState({ visible: true });
    this.shape.setGeometry(
      createRectGeometry({
        id: 'guide-selection-rect',
        version: this.version++,
        x: pt.x,
        y: pt.y,
        width: w,
        height: h,
      }),
    );
    this.shape.setPaints(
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

  destroy(): void {
    this.shape.destroy();
  }
}
