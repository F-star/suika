import {
  type GroupShape,
  type Renderer,
  type TextLabelShape,
} from '@suika/render';

import { type SuikaEditor } from '../editor';
import { isFrameGraphics } from '../graphics';
import { type IGuideLayer } from './utils';

export class FrameLabelGuide implements IGuideLayer {
  private readonly group: GroupShape;
  private readonly labels: TextLabelShape[] = [];

  constructor(
    private readonly editor: SuikaEditor,
    private readonly renderer: Renderer,
  ) {
    this.group = renderer.createGroup();
    renderer.guideRoot.insert(this.group);
  }

  sync(): void {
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
        let labelShape = this.labels[usedCount];
        if (!labelShape) {
          labelShape = this.renderer.createTextLabel();
          this.group.insert(labelShape);
          this.labels.push(labelShape);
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

    for (let i = usedCount; i < this.labels.length; i++) {
      this.labels[i].setState({ visible: false });
    }
  }

  destroy(): void {
    for (const label of this.labels) {
      label.destroy();
    }
    this.labels.length = 0;
    this.group.destroy();
  }
}
