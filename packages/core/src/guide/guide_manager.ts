import { type Renderer } from '@suika/render';

import { type SuikaEditor } from '../editor';
import { type RenderView } from '../render/render_view';
import { ControlHandleGuide } from './control_handle_guide';
import { FrameLabelGuide } from './frame_label_guide';
import { GridGuide } from './grid_guide';
import { OutlineGuide } from './outline_guide';
import { RefLineGuide } from './ref_line_guide';
import { RulerGuide } from './ruler_guide';
import { SelectedBoxGuide } from './selected_box_guide';
import { SelectionRectGuide } from './selection_rect_guide';
import { TextRangeGuide } from './text_range_guide';
import { type IGuideLayer } from './utils';

/**
 * Orchestrates all screen-space guide layers mounted in `renderer.guideRoot`
 * in deterministic z-order.
 */
export class GuideManager {
  private readonly layers: IGuideLayer[];
  private destroyed = false;

  constructor(editor: SuikaEditor, renderer: Renderer) {
    this.layers = [
      new GridGuide(editor, renderer),
      new OutlineGuide(editor, renderer),
      new SelectedBoxGuide(editor, renderer),
      new FrameLabelGuide(editor, renderer),
      new ControlHandleGuide(editor, renderer),
      new TextRangeGuide(editor, renderer),
      new SelectionRectGuide(editor, renderer),
      new RefLineGuide(editor, renderer),
      new RulerGuide(editor, renderer),
    ];
  }

  sync(view?: RenderView): void {
    if (this.destroyed) {
      return;
    }
    for (const layer of this.layers) {
      layer.sync(view);
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    for (const layer of this.layers) {
      layer.destroy();
    }
  }
}
