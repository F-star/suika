import { type IMatrixArr, type IPathCommand } from '@suika/geo';
import { type GeometryResource } from '@suika/render';

export const SVG_NS = 'http://www.w3.org/2000/svg';

export interface SvgNodeLike {
  readonly tagName: string;
  textContent: string | null;
  parentNode: SvgNodeLike | null;
  readonly children: SvgNodeLike[];
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  getAttribute(name: string): string | null;
  appendChild(child: SvgNodeLike): SvgNodeLike;
  insertBefore(child: SvgNodeLike, ref: SvgNodeLike | null): SvgNodeLike;
  removeChild(child: SvgNodeLike): SvgNodeLike;
  toSvgString?(): string;
}

export type SvgElementFactory = (tag: string) => SvgNodeLike;

/**
 * Lightweight virtual SVG node used when running offscreen or in Node/Jest
 * without a browser DOM.
 */
export class VirtualSvgNode implements SvgNodeLike {
  readonly attrs = new Map<string, string>();
  readonly children: VirtualSvgNode[] = [];
  parentNode: VirtualSvgNode | null = null;
  textContent: string | null = null;

  constructor(readonly tagName: string) {}

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  appendChild(child: SvgNodeLike): SvgNodeLike {
    return this.insertBefore(child, null);
  }

  insertBefore(child: SvgNodeLike, ref: SvgNodeLike | null): SvgNodeLike {
    const node = child as VirtualSvgNode;
    if (node.parentNode) {
      node.parentNode.removeChild(node);
    }
    if (ref) {
      const idx = this.children.indexOf(ref as VirtualSvgNode);
      if (idx !== -1) {
        this.children.splice(idx, 0, node);
        node.parentNode = this;
        return node;
      }
    }
    this.children.push(node);
    node.parentNode = this;
    return node;
  }

  removeChild(child: SvgNodeLike): SvgNodeLike {
    const idx = this.children.indexOf(child as VirtualSvgNode);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      (child as VirtualSvgNode).parentNode = null;
    }
    return child;
  }

  toSvgString(): string {
    const attrStr = [...this.attrs.entries()]
      .map(([k, v]) => ` ${k}="${escapeXml(v)}"`)
      .join('');
    if (this.children.length === 0 && !this.textContent) {
      return `<${this.tagName}${attrStr}/>`;
    }
    const inner =
      this.children.map((c) => c.toSvgString()).join('') +
      (this.textContent ? escapeXml(this.textContent) : '');
    return `<${this.tagName}${attrStr}>${inner}</${this.tagName}>`;
  }
}

const escapeXml = (str: string): string =>
  str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export const createDefaultSvgElementFactory = (): SvgElementFactory => {
  if (
    typeof document !== 'undefined' &&
    typeof document.createElementNS === 'function'
  ) {
    return (tag: string) =>
      document.createElementNS(SVG_NS, tag) as unknown as SvgNodeLike;
  }
  return (tag: string) => new VirtualSvgNode(tag);
};

export const matrixToSvgTransform = (m: IMatrixArr): string => {
  return `matrix(${m[0]} ${m[1]} ${m[2]} ${m[3]} ${m[4]} ${m[5]})`;
};

export const pathCommandsToSvgD = (
  commands: readonly IPathCommand[],
): string => {
  const parts: string[] = [];
  for (const cmd of commands) {
    if (cmd.type === 'M' && cmd.points[0]) {
      parts.push(`M${cmd.points[0].x} ${cmd.points[0].y}`);
    } else if (cmd.type === 'L' && cmd.points[0]) {
      parts.push(`L${cmd.points[0].x} ${cmd.points[0].y}`);
    } else if (cmd.type === 'C' && cmd.points.length >= 3) {
      parts.push(
        `C${cmd.points[0].x} ${cmd.points[0].y} ${cmd.points[1].x} ${cmd.points[1].y} ${cmd.points[2].x} ${cmd.points[2].y}`,
      );
    } else if (cmd.type === 'Q' && cmd.points.length >= 2) {
      parts.push(
        `Q${cmd.points[0].x} ${cmd.points[0].y} ${cmd.points[1].x} ${cmd.points[1].y}`,
      );
    } else if (cmd.type === 'Z' || cmd.type === 'z') {
      parts.push('Z');
    }
  }
  return parts.join(' ');
};

export const createGeometrySvgElement = (
  createEl: SvgElementFactory,
  geometry: GeometryResource,
): SvgNodeLike => {
  if (geometry.type === 'rect') {
    const el = createEl('rect');
    applyGeometryToSvgElement(el, geometry);
    return el;
  }
  if (geometry.type === 'ellipse') {
    const el = createEl('ellipse');
    applyGeometryToSvgElement(el, geometry);
    return el;
  }
  const el = createEl('path');
  applyGeometryToSvgElement(el, geometry);
  return el;
};

export const applyGeometryToSvgElement = (
  el: SvgNodeLike,
  geometry: GeometryResource,
): void => {
  if (geometry.type === 'rect') {
    el.setAttribute('x', String(geometry.x));
    el.setAttribute('y', String(geometry.y));
    el.setAttribute('width', String(geometry.width));
    el.setAttribute('height', String(geometry.height));
    const maxR = Math.max(0, Math.min(geometry.width, geometry.height) / 2);
    const r = Math.min(Math.max(0, geometry.cornerRadius ?? 0), maxR);
    if (r > 0) {
      el.setAttribute('rx', String(r));
      el.setAttribute('ry', String(r));
    } else {
      el.removeAttribute('rx');
      el.removeAttribute('ry');
    }
    return;
  }
  if (geometry.type === 'ellipse') {
    el.setAttribute('cx', String(geometry.x + geometry.width / 2));
    el.setAttribute('cy', String(geometry.y + geometry.height / 2));
    el.setAttribute('rx', String(Math.max(0, geometry.width / 2)));
    el.setAttribute('ry', String(Math.max(0, geometry.height / 2)));
    return;
  }
  el.setAttribute('d', pathCommandsToSvgD(geometry.commands));
  el.setAttribute('fill-rule', geometry.fillRule ?? 'nonzero');
};
