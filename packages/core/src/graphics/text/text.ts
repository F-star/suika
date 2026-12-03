import { parseRGBAStr } from '@suika/common';
import {
  applyInverseMatrix,
  applyMatrix,
  type IMatrixArr,
  type IPathCommand,
  type IPoint,
  Matrix,
} from '@suika/geo';
import {
  createPaintStack,
  type GlyphRunItem,
  type GlyphRunShape,
  RenderDirty,
} from '@suika/render';
import svgpath from 'svgpath';

import { fontManager } from '../../font_manager';
import { type IPaint, PaintType } from '../../paint';
import { type RenderView } from '../../render/render_view';
import { GraphicsType, type Optional } from '../../type';
import {
  type GraphicsAttrs,
  type IAdvancedAttrs,
  type IGraphicsOpts,
  type IShapeViewRecord,
  SuikaGraphics,
} from '../graphics';
import { type IDrawInfo } from '../type';
import { drawLayer } from '../utils';
import { Paragraph } from './paragraph';
import {
  type ILetterSpacing,
  type ILineHeight,
  type ITextAutoResize,
} from './type';

export interface TextAttrs extends GraphicsAttrs {
  content: string;
  fontSize: number;
  fontFamily: string;
  lineHeight: ILineHeight;
  letterSpacing: ILetterSpacing;

  autoFit?: boolean;
  textAutoResize?: ITextAutoResize;
}

const DEFAULT_TEXT_WIDTH = 80;
const DEFAULT_TEXT_WEIGHT = 30;

export class SuikaText extends SuikaGraphics<TextAttrs> {
  override type = GraphicsType.Text;

  paragraph: Paragraph;
  private glyphRunVersion = 1;

  constructor(
    attrs: Optional<Omit<TextAttrs, 'id'>, 'width' | 'height' | 'transform'>,
    opts: IGraphicsOpts,
  ) {
    super(
      {
        ...attrs,
        type: GraphicsType.Text,
        width: attrs.width ?? DEFAULT_TEXT_WIDTH,
        height: attrs.height ?? DEFAULT_TEXT_WEIGHT,
        lineHeight: attrs.lineHeight ?? { value: 1, units: 'RAW' },
        letterSpacing: attrs.letterSpacing ?? { value: 0, units: 'PIXELS' },
        textAutoResize: attrs.textAutoResize ?? 'WIDTH_AND_HEIGHT',
      },
      opts,
    );

    let maxWidth = Infinity;
    if (attrs.textAutoResize === 'WIDTH_AND_HEIGHT') {
      maxWidth = Infinity;
    } else if (attrs.textAutoResize === 'HEIGHT') {
      maxWidth = attrs.width!;
    } else if (attrs.textAutoResize === 'NONE') {
      maxWidth = attrs.width!;
    }

    this.paragraph = new Paragraph({
      content: attrs.content,
      fontSize: attrs.fontSize,
      fontFamily: attrs.fontFamily,
      lineHeight: this.attrs.lineHeight,
      letterSpacing: this.attrs.letterSpacing,
      maxWidth,
    });
  }

  override updateAttrs(partialAttrs: Partial<TextAttrs> & IAdvancedAttrs) {
    const isSizeChanged = 'width' in partialAttrs || 'height' in partialAttrs;
    const isContentChanged =
      'content' in partialAttrs && partialAttrs.content !== this.attrs.content;
    const isFontSizeChanged = 'fontSize' in partialAttrs;
    const isFontFamilyChanged =
      'fontFamily' in partialAttrs &&
      partialAttrs.fontFamily !== this.attrs.fontFamily;
    const isLetterSpacingChanged = 'letterSpacing' in partialAttrs;
    const isLineHeightChanged = 'lineHeight' in partialAttrs;
    const isTextAutoResizeChanged = 'textAutoResize' in partialAttrs;
    super.updateAttrs(partialAttrs);

    if (
      isSizeChanged ||
      isContentChanged ||
      isFontSizeChanged ||
      isFontFamilyChanged ||
      isLetterSpacingChanged ||
      isLineHeightChanged ||
      isTextAutoResizeChanged
    ) {
      const { content, fontSize, fontFamily } = this.attrs;

      // recompute
      let maxWidth = Infinity;
      if (this.attrs.textAutoResize === 'WIDTH_AND_HEIGHT') {
        maxWidth = Infinity;
      } else if (this.attrs.textAutoResize === 'HEIGHT') {
        maxWidth = this.attrs.width!;
      } else if (this.attrs.textAutoResize === 'NONE') {
        maxWidth = this.attrs.width!;
      }
      this.paragraph = new Paragraph({
        content,
        fontSize,
        fontFamily,
        lineHeight: this.attrs.lineHeight,
        letterSpacing: this.attrs.letterSpacing,
        maxWidth,
      });
      this.glyphRunVersion += 1;
      this.markRenderDirty(RenderDirty.Layout);
    }
  }

  fitContent() {
    // if fixed, do nothing
    if (this.attrs.textAutoResize === 'NONE') {
      return;
    } else if (this.attrs.textAutoResize === 'WIDTH_AND_HEIGHT') {
      const { width, height } = this.paragraph.getLayoutSize();
      if (width === this.attrs.width && height === this.attrs.height) {
        return;
      }
      this.updateAttrs({
        width,
        height,
      });
      this.clearBboxCache();
    } else if (this.attrs.textAutoResize === 'HEIGHT') {
      const { height } = this.paragraph.getLayoutSize();
      if (height === this.attrs.height) {
        return;
      }
      this.updateAttrs({
        height,
      });
      this.clearBboxCache();
    }
  }

  private _realDraw(
    drawInfo: IDrawInfo,
    overrideStyle?: {
      fill?: IPaint[];
      stroke?: IPaint[];
      strokeWidth?: number;
      transform: IMatrixArr;
    },
  ) {
    const { ctx } = drawInfo;
    const { fill, strokeWidth, stroke, transform } =
      overrideStyle || this.attrs;

    ctx.save();
    ctx.transform(...transform);

    const draw = (layerCtx: CanvasRenderingContext2D) => {
      const glyphs = this.getGlyphs();
      const font = fontManager.getFont(this.attrs.fontFamily);

      const fontSize = this.attrs.fontSize;
      const unitsPerEm = font.unitsPerEm;
      const matrix = this.paragraph.getToPixelMatrix();

      // Build text paths with their positions
      const textPaths: Array<{ path: Path2D; x: number; y: number }> = [];
      for (const line of glyphs) {
        for (const glyph of line) {
          const path2d = new Path2D(glyph.commands);
          textPaths.push({
            path: path2d,
            x: glyph.position.x,
            y: glyph.position.y,
          });
        }
      }
      layerCtx.save();
      // Apply font transform matrix
      layerCtx.transform(...matrix.getArray());

      // Calculate inverse matrix scale factor for strokeWidth
      // The matrix scale factor is fontSize / unitsPerEm, so we need to divide strokeWidth by it
      // to keep strokeWidth constant in pixel space
      const scale = fontSize / unitsPerEm;

      // Apply fills
      for (const paint of fill ?? []) {
        if (paint.visible === false) continue;
        switch (paint.type) {
          case PaintType.Solid: {
            layerCtx.fillStyle = parseRGBAStr(paint.attrs);
            for (const { path, x, y } of textPaths) {
              layerCtx.save();
              layerCtx.translate(x, y);
              layerCtx.fill(path);
              layerCtx.restore();
            }
            break;
          }
          case PaintType.Image: {
            // TODO:
          }
        }
      }

      // Apply strokes
      if (strokeWidth) {
        layerCtx.lineWidth = strokeWidth / scale;
        layerCtx.miterLimit = 8;
        for (const paint of stroke ?? []) {
          if (paint.visible === false) continue;
          switch (paint.type) {
            case PaintType.Solid: {
              layerCtx.strokeStyle = parseRGBAStr(paint.attrs);
              for (const { path, x, y } of textPaths) {
                layerCtx.save();
                layerCtx.translate(x, y);
                layerCtx.stroke(path);
                layerCtx.restore();
              }
              break;
            }
            case PaintType.Image: {
              // TODO: stroke image
            }
          }
        }
      }

      layerCtx.restore();
    };

    const opacity = drawInfo.opacity ?? 1;
    if (opacity < 1) {
      ctx.globalAlpha = opacity;
    }

    if (opacity !== 1) {
      drawLayer({
        originCtx: ctx,
        viewSize: this.doc.getDeviceViewSize(),
        draw,
      });
    } else {
      draw(ctx);
    }

    ctx.restore();
  }

  override draw(drawInfo: IDrawInfo) {
    if (this.shouldSkipDraw(drawInfo)) return;

    const opacity = this.getOpacity() * (drawInfo.opacity ?? 1);
    this._realDraw({ ...drawInfo, opacity });
  }

  protected override getSVGTagHead(offset?: IPoint) {
    const tf = this.getWorldTransform();
    if (offset) {
      tf[4] += offset.x;
      tf[5] += offset.y;
    }

    const d = this.paragraph.getMergedPathString();
    return `<path d="${d}" transform="matrix(${tf.join(' ')})"`;
  }

  override isSupportOffsetPath(): boolean {
    return true;
  }

  override toWorldPathCmds(): IPathCommand[][] {
    const pathCmds: IPathCommand[][] = [];
    const matrix = this.getWorldTransform();
    let commands: IPathCommand[] | undefined;

    svgpath(this.paragraph.getMergedPathString())
      .abs()
      .unshort()
      .unarc()
      .iterate((segment) => {
        const type = segment[0].toUpperCase();
        const values = segment.slice(1) as number[];
        const points: IPoint[] = [];
        for (let i = 0; i < values.length; i += 2) {
          points.push(applyMatrix(matrix, { x: values[i], y: values[i + 1] }));
        }

        if (type === 'M') {
          commands = [];
          pathCmds.push(commands);
        }
        commands?.push({ type, points });
      });

    return pathCmds;
  }

  override getLayerIconPath() {
    return 'M0 0H11V3H10V1H6V9H7.5V10H3.5V9H5V1H1V3H0V0Z';
  }

  getGlyphs() {
    return this.paragraph.getGlyphs();
  }

  getActualLineHeight() {
    return this.paragraph.getLineHeightPx();
  }

  getContentLength() {
    // -1 because of the fallback newline character
    return this.paragraph.getGlyphCount() - 1;
  }

  protected override isFillShouldRender() {
    // TODO: optimize
    return true;
  }

  getCursorIndex(point: IPoint) {
    point = applyInverseMatrix(this.getWorldTransform(), point);
    const font = fontManager.getFont(this.attrs.fontFamily);
    const scale = this.attrs.fontSize / font.unitsPerEm;
    const matrix = new Matrix().scale(scale, scale);
    point = matrix.applyInverse(point);

    return this.paragraph.getPositionByPt(point);
  }

  override getInfoPanelAttrs() {
    return [
      ...super.getInfoPanelAttrs(),
      {
        label: '',
        key: 'fontSize',
        value: this.attrs.fontSize,
        min: 1,
        max: 100,
        uiType: 'number',
      },
      {
        label: '',
        key: 'fontFamily',
        value: this.attrs.fontFamily,
        uiType: 'string',
      },
    ];
  }

  protected override createShapeRecord(view: RenderView): IShapeViewRecord {
    return {
      view,
      root: view.renderer.createGlyphRun(),
    };
  }

  protected override syncShapeContent(
    record: IShapeViewRecord,
    dirty: RenderDirty,
  ): void {
    const glyphRunShape = record.root as GlyphRunShape;
    if ((dirty & (RenderDirty.Layout | RenderDirty.Geometry)) !== 0) {
      const toPixelMatrix = this.paragraph.getToPixelMatrix();
      const glyphLines = this.getGlyphs();
      const items: GlyphRunItem[] = [];
      for (const line of glyphLines) {
        for (const glyph of line) {
          if (!glyph.glyphGeometry) continue;
          const pos = toPixelMatrix.apply(glyph.position);
          items.push({
            glyph: glyph.glyphGeometry,
            x: pos.x,
            y: pos.y,
          });
        }
      }
      glyphRunShape.setGlyphs({
        id: this.attrs.id,
        version: this.glyphRunVersion,
        items,
      });
    }
    if ((dirty & RenderDirty.Paint) !== 0) {
      glyphRunShape.setPaints(
        createPaintStack({
          fill: this.attrs.fill,
          stroke: this.attrs.stroke,
          strokeWidth: this.getStrokeWidth(),
          miterLimit: 8,
        }),
      );
    }
  }
}
