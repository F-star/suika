import {
  createPaintStack,
  createPathGeometry,
  PaintType,
  type PathShape,
  type Renderer,
} from '@suika/render';

import { type SuikaEditor } from '../editor';
import {
  type IGuideLayer,
  parseCssColorToRgba,
  projectGraphicsOutlineCommands,
} from './utils';

export class OutlineGuide implements IGuideLayer {
  private readonly hoverShape: PathShape;
  private readonly selectedShape: PathShape;
  private readonly pathEditorShape: PathShape;
  private version = 1;

  constructor(private readonly editor: SuikaEditor, renderer: Renderer) {
    this.hoverShape = renderer.createPath();
    this.selectedShape = renderer.createPath();
    this.pathEditorShape = renderer.createPath();

    renderer.guideRoot.insert(this.hoverShape);
    renderer.guideRoot.insert(this.selectedShape);
    renderer.guideRoot.insert(this.pathEditorShape);
  }

  sync(): void {
    this.syncHover();
    this.syncSelected();
    this.syncPathEditor();
  }

  private syncHover(): void {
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
      this.hoverShape.setState({ visible: false });
      return;
    }

    const commands = projectGraphicsOutlineCommands(this.editor, [hlItem]);
    this.hoverShape.setState({ visible: commands.length > 0 });
    this.hoverShape.setGeometry(
      createPathGeometry({
        id: 'guide-hover-outline',
        version: this.version++,
        commands,
      }),
    );
    this.hoverShape.setPaints(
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

  private syncSelected(): void {
    const setting = this.editor.setting;
    const sceneGraph = this.editor.sceneGraph;
    if (!sceneGraph.showSelectedGraphsOutline) {
      this.selectedShape.setState({ visible: false });
      return;
    }

    const visibleItems = this.editor.selectedElements
      .getItems()
      .filter((item) => item.isVisible());

    if (visibleItems.length === 0) {
      this.selectedShape.setState({ visible: false });
      return;
    }

    const commands = projectGraphicsOutlineCommands(this.editor, visibleItems);
    this.selectedShape.setState({ visible: commands.length > 0 });
    this.selectedShape.setGeometry(
      createPathGeometry({
        id: 'guide-selected-outline',
        version: this.version++,
        commands,
      }),
    );
    this.selectedShape.setPaints(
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
  }

  private syncPathEditor(): void {
    const setting = this.editor.setting;
    const path = this.editor.pathEditor.isActive()
      ? this.editor.pathEditor.getPath()
      : null;

    if (!path) {
      this.pathEditorShape.setState({ visible: false });
      return;
    }

    const commands = projectGraphicsOutlineCommands(this.editor, [path]);
    this.pathEditorShape.setState({ visible: commands.length > 0 });
    this.pathEditorShape.setGeometry(
      createPathGeometry({
        id: 'guide-path-editor-outline',
        version: this.version++,
        commands,
      }),
    );
    this.pathEditorShape.setPaints(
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

  destroy(): void {
    this.hoverShape.destroy();
    this.selectedShape.destroy();
    this.pathEditorShape.destroy();
  }
}
