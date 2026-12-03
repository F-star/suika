import { mergeBoxes } from '@suika/geo';
import { type ExportImageOptions, type RenderBackend } from '@suika/render';

import { type SuikaGraphics } from '../graphics/graphics/graphics';
import { RenderView } from './render_view';

export interface OffscreenExportOptions extends ExportImageOptions {
  dpr?: number;
  padding?: number;
  backgroundColor?: string;
}

/**
 * Renders a page using an isolated offscreen RenderView without mutating
 * the editor's active camera, Shapes, or shared resources.
 */
export const exportPageImageWithBackend = async (
  page: SuikaGraphics,
  backend: RenderBackend,
  options?: OffscreenExportOptions,
): Promise<Blob> => {
  const visibleChildren = page
    .getChildren()
    .filter((item) => item.isVisible() && !item.isDeleted());
  if (visibleChildren.length === 0) {
    throw new Error('No visible graphics to export');
  }

  const bbox = mergeBoxes(
    visibleChildren.map((item) => item.getBboxWithStroke()),
  );
  const padding = options?.padding ?? 0;
  const width = Math.max(1, Math.ceil(bbox.maxX - bbox.minX + padding * 2));
  const height = Math.max(1, Math.ceil(bbox.maxY - bbox.minY + padding * 2));
  const dpr = options?.dpr ?? 2;

  const exportView = await RenderView.create(backend);
  try {
    exportView.resize(width, height, dpr);
    exportView.setViewport({
      viewMatrix: [1, 0, 0, 1, -bbox.minX + padding, -bbox.minY + padding],
      zoom: 1,
      backgroundColor: options?.backgroundColor ?? 'transparent',
      imageSmoothing: true,
    });
    exportView.mountPage(page);
    exportView.flushFrame();

    if (typeof exportView.renderer.waitForResources === 'function') {
      await exportView.renderer.waitForResources();
      exportView.flushFrame();
    }

    if (typeof exportView.renderer.exportImage !== 'function') {
      throw new Error(
        `Backend "${backend.name}" does not support offscreen exportImage()`,
      );
    }

    return await exportView.renderer.exportImage({
      mimeType: options?.mimeType ?? 'image/png',
      quality: options?.quality,
    });
  } finally {
    exportView.destroy();
  }
};
