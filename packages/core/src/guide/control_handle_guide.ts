import { type GroupShape, RenderDirty, type Renderer } from '@suika/render';

import { type SuikaEditor } from '../editor';
import { type SuikaGraphics } from '../graphics';
import { type RenderView } from '../render/render_view';
import { type IGuideLayer } from './utils';

export class ControlHandleGuide implements IGuideLayer {
  private readonly group: GroupShape;
  private mountedHandles = new Set<SuikaGraphics>();

  constructor(
    private readonly editor: SuikaEditor,
    private readonly renderer: Renderer,
  ) {
    this.group = renderer.createGroup();
    renderer.guideRoot.insert(this.group);
  }

  sync(view?: RenderView): void {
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
        const shape = g.mount(activeView, this.group);
        this.group.insert(shape);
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

  destroy(): void {
    for (const handleGraphics of this.mountedHandles) {
      handleGraphics.unmount(this.renderer.id);
    }
    this.mountedHandles.clear();
    this.group.destroy();
  }
}
