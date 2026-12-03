import { getClosestTimesVal, nearestPixelVal } from '@suika/common';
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

export class GridGuide implements IGuideLayer {
  private readonly shape: PathShape;
  private version = 1;

  constructor(private readonly editor: SuikaEditor, renderer: Renderer) {
    this.shape = renderer.createPath();
    renderer.guideRoot.insert(this.shape);
  }

  sync(): void {
    const setting = this.editor.setting;
    const zoom = this.editor.viewportManager.getZoom();
    if (
      !setting.get('enablePixelGrid') ||
      zoom < setting.get('minPixelGridZoom')
    ) {
      this.shape.setState({ visible: false });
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

    this.shape.setState({ visible: commands.length > 0 });
    this.shape.setGeometry(
      createPathGeometry({
        id: 'guide-grid',
        version: this.version++,
        commands,
      }),
    );
    this.shape.setPaints(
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

  destroy(): void {
    this.shape.destroy();
  }
}
