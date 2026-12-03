export {
  DEFAULT_IMAGE_PAINT,
  DEFAULT_PAINTS,
  DEFAULT_SOLID_PAINT,
  type IPaint,
  type IRGBA,
  isPaintsShouldRender,
  type PaintImage,
  type PaintSolid,
  PaintType,
} from '@suika/render';

const createDefaultCheckerboardCanvas = (): HTMLCanvasElement | undefined => {
  if (typeof document === 'undefined') {
    return undefined;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 4;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return undefined;
  }
  // draw a 4x4 black-white grid
  for (let i = 0; i < canvas.width; i++) {
    for (let j = 0; j < canvas.height; j++) {
      const color = (i + j) % 2 === 0 ? 'black' : 'white';
      ctx.fillStyle = color;
      ctx.fillRect(i, j, 1, 1);
    }
  }
  return canvas;
};

export const DEFAULT_IMAGE = createDefaultCheckerboardCanvas()!;

export const DEFAULT_IMAGE_SRC = DEFAULT_IMAGE ? DEFAULT_IMAGE.toDataURL() : '';
