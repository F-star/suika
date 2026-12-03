import { parseHexToRGBA } from '@suika/common';
import { applyMatrix, type IPathCommand, rectToVertices } from '@suika/geo';
import { type IRGBA } from '@suika/render';

import { type SuikaEditor } from '../editor';
import { type SuikaGraphics } from '../graphics';
import { type RenderView } from '../render/render_view';

export interface IGuideLayer {
  sync(view?: RenderView): void;
  destroy(): void;
}

export const parseCssColorToRgba = (color: string): IRGBA => {
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    return parseHexToRGBA(trimmed) ?? { r: 0, g: 0, b: 0, a: 1 };
  }
  const match = trimmed.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i,
  );
  if (match) {
    return {
      r: Number(match[1]),
      g: Number(match[2]),
      b: Number(match[3]),
      a: match[4] !== undefined ? Number(match[4]) : 1,
    };
  }
  return { r: 0, g: 0, b: 0, a: 1 };
};

export const projectGraphicsOutlineCommands = (
  editor: SuikaEditor,
  graphicsArr: SuikaGraphics[],
): IPathCommand[] => {
  const viewMatrix = editor.viewportManager.getViewMatrix().getArray();
  const commands: IPathCommand[] = [];

  for (const graphics of graphicsArr) {
    const worldCmdGroups = graphics.toWorldPathCmds();
    if (worldCmdGroups.length > 0) {
      for (const group of worldCmdGroups) {
        for (const cmd of group) {
          commands.push({
            type: cmd.type,
            points: cmd.points.map((pt) => applyMatrix(viewMatrix, pt)),
          });
        }
      }
      continue;
    }

    // Fallback for graphics without toWorldPathCmds (e.g. Frame / Text)
    const verts = rectToVertices(
      {
        x: 0,
        y: 0,
        width: graphics.attrs.width,
        height: graphics.attrs.height,
      },
      graphics.getWorldTransform(),
    ).map((pt) => applyMatrix(viewMatrix, pt));

    if (verts.length >= 4) {
      commands.push(
        { type: 'M', points: [verts[0]] },
        { type: 'L', points: [verts[1]] },
        { type: 'L', points: [verts[2]] },
        { type: 'L', points: [verts[3]] },
        { type: 'Z', points: [] },
      );
    }
  }

  return commands;
};
