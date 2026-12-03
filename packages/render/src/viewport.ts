import { identityMatrix, type IMatrixArr } from '@suika/geo';

export interface RenderViewport {
  readonly viewMatrix: IMatrixArr;
  readonly zoom: number;
  readonly backgroundColor: string;
  readonly imageSmoothing: boolean;
}

export const createDefaultViewport = (): RenderViewport => ({
  viewMatrix: identityMatrix(),
  zoom: 1,
  backgroundColor: '#f4f4f4',
  imageSmoothing: true,
});
