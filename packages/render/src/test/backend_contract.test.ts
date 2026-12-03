import {
  computePathCommandsBounds,
  createEllipseGeometry,
  createPaintStack,
  createPathGeometry,
  createRectGeometry,
  PaintType,
  type RenderBackend,
  type Renderer,
} from '@suika/render';
import {
  type CanvasFactory,
  type CanvasLike,
  CanvasRenderBackend,
  type CanvasRenderer,
} from '@suika/render-canvas';
import {
  type HeadlessPixiGraphics,
  HeadlessPixiRuntime,
  type PixiPathShape,
  PixiRenderBackend,
  type PixiRenderer,
} from '@suika/render-pixi';
import { SvgRenderBackend, type SvgRenderer } from '@suika/render-svg';

const createMock2DContext = () => {
  const ops: string[] = [];
  const ctx: Record<string, unknown> = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    lineDashOffset: 0,
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
    save: () => ops.push('save'),
    restore: () => ops.push('restore'),
    setTransform: () => ops.push('setTransform'),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    transform: () => ops.push('transform'),
    translate: () => ops.push('translate'),
    clearRect: () => ops.push('clearRect'),
    fillRect: () => ops.push('fillRect'),
    beginPath: () => ops.push('beginPath'),
    closePath: () => ops.push('closePath'),
    rect: () => ops.push('rect'),
    roundRect: () => ops.push('roundRect'),
    ellipse: () => ops.push('ellipse'),
    moveTo: () => ops.push('moveTo'),
    lineTo: () => ops.push('lineTo'),
    bezierCurveTo: () => ops.push('bezierCurveTo'),
    quadraticCurveTo: () => ops.push('quadraticCurveTo'),
    arcTo: () => ops.push('arcTo'),
    fill: () => ops.push('fill'),
    stroke: () => ops.push('stroke'),
    clip: () => ops.push('clip'),
    setLineDash: () => ops.push('setLineDash'),
    drawImage: () => ops.push('drawImage'),
    fillText: () => ops.push('fillText'),
    measureText: (text: string) => ({ width: text.length * 8 }),
    __ops: ops,
  };
  return ctx as unknown as CanvasRenderingContext2D & { __ops: string[] };
};

const createHeadlessCanvasFactory = (): CanvasFactory => {
  return (): CanvasLike => {
    const ctx = createMock2DContext();
    return {
      width: 0,
      height: 0,
      style: {},
      getContext: () => ctx,
    };
  };
};

interface BackendCase {
  name: string;
  createBackend: () => RenderBackend;
}

const backendCases: BackendCase[] = [
  {
    name: 'canvas2d',
    createBackend: () =>
      new CanvasRenderBackend({
        createCanvas: createHeadlessCanvasFactory(),
      }),
  },
  {
    name: 'svg',
    createBackend: () => new SvgRenderBackend(),
  },
  {
    name: 'pixi',
    createBackend: () =>
      new PixiRenderBackend({
        runtime: new HeadlessPixiRuntime(),
      }),
  },
];

describe.each(backendCases)(
  'Phase 1 Render Contract: $name',
  ({ name, createBackend }) => {
    let renderer: Renderer;
    let otherRenderer: Renderer;

    beforeEach(async () => {
      const backend = createBackend();
      renderer = await backend.createRenderer({ onInvalidate: () => {} });
      otherRenderer = await backend.createRenderer({ onInvalidate: () => {} });
      renderer.resize(800, 600, 2);
      renderer.setViewport({
        viewMatrix: [1, 0, 0, 1, 0, 0],
        zoom: 1,
        backgroundColor: '#f4f4f4',
        imageSmoothing: true,
      });
    });

    afterEach(() => {
      renderer.destroy();
      otherRenderer.destroy();
    });

    test('declares capabilities and creates all 4 shape types', () => {
      expect(renderer.capabilities.backend).toBe(name);
      expect(renderer.contentRoot.type).toBe('group');
      expect(renderer.guideRoot.type).toBe('group');

      const group = renderer.createGroup();
      const path = renderer.createPath();
      const glyphRun = renderer.createGlyphRun();
      const label = renderer.createTextLabel();

      expect(group.type).toBe('group');
      expect(path.type).toBe('path');
      expect(glyphRun.type).toBe('glyphRun');
      expect(label.type).toBe('textLabel');

      group.destroy();
      path.destroy();
      glyphRun.destroy();
      label.destroy();
    });

    test('renders rect, evenodd path with hole, clip, isolated group, glyphRun, and textLabel', () => {
      const group = renderer.createGroup();
      group.setIsolated(true);
      group.setState({
        transform: [1, 0, 0, 1, 10, 20],
        opacity: 0.5,
        visible: true,
      });
      group.setClip(
        createRectGeometry({
          id: 'clip-1',
          version: 1,
          width: 200,
          height: 150,
          cornerRadius: 8,
        }),
      );

      const rectShape = renderer.createPath();
      rectShape.setGeometry(
        createRectGeometry({
          id: 'rect-1',
          version: 1,
          width: 100,
          height: 80,
          cornerRadius: 6,
        }),
      );
      rectShape.setPaints(
        createPaintStack({
          fill: [
            { type: PaintType.Solid, attrs: { r: 255, g: 0, b: 0, a: 1 } },
          ],
          stroke: [
            { type: PaintType.Solid, attrs: { r: 0, g: 0, b: 0, a: 1 } },
          ],
          strokeWidth: 2,
          dash: [4, 2],
        }),
      );

      const holePath = renderer.createPath();
      holePath.setGeometry(
        createPathGeometry({
          id: 'hole-1',
          version: 1,
          fillRule: 'evenodd',
          commands: [
            { type: 'M', points: [{ x: 0, y: 0 }] },
            { type: 'L', points: [{ x: 100, y: 0 }] },
            { type: 'L', points: [{ x: 100, y: 100 }] },
            { type: 'L', points: [{ x: 0, y: 100 }] },
            { type: 'Z', points: [] },
            { type: 'M', points: [{ x: 25, y: 25 }] },
            { type: 'L', points: [{ x: 75, y: 25 }] },
            { type: 'L', points: [{ x: 75, y: 75 }] },
            { type: 'L', points: [{ x: 25, y: 75 }] },
            { type: 'Z', points: [] },
          ],
        }),
      );
      holePath.setPaints(
        createPaintStack({
          fill: [
            { type: PaintType.Solid, attrs: { r: 0, g: 128, b: 255, a: 0.8 } },
          ],
        }),
      );

      const glyphRun = renderer.createGlyphRun();
      glyphRun.setGlyphs({
        id: 'text-1',
        version: 1,
        items: [
          {
            x: 0,
            y: 16,
            glyph: {
              key: 'Inter:65:16',
              fontFamily: 'Inter',
              glyphId: 65,
              fontSize: 16,
              version: 1,
              commands: [
                { type: 'M', points: [{ x: 0, y: 0 }] },
                { type: 'L', points: [{ x: 8, y: -12 }] },
                { type: 'L', points: [{ x: 16, y: 0 }] },
                { type: 'Z', points: [] },
              ],
            },
          },
        ],
      });
      glyphRun.setPaints(
        createPaintStack({
          fill: [
            { type: PaintType.Solid, attrs: { r: 20, g: 20, b: 20, a: 1 } },
          ],
        }),
      );

      group.insert(rectShape);
      group.insert(holePath);
      group.insert(glyphRun);
      renderer.contentRoot.insert(group);

      const label = renderer.createTextLabel();
      label.setState({
        transform: [1, 0, 0, 1, 12, 8],
        visible: true,
        opacity: 1,
      });
      label.setLabel({
        text: 'Frame 1',
        fontSize: 12,
        color: { r: 100, g: 100, b: 100, a: 1 },
        charset: 'unicode',
      });
      renderer.guideRoot.insert(label);

      expect(() => renderer.commitFrame()).not.toThrow();
    });

    test('enforces same-renderer ownership and supports node reparenting without destruction', () => {
      const foreignPath = otherRenderer.createPath();
      expect(() => renderer.contentRoot.insert(foreignPath)).toThrow();

      const g1 = renderer.createGroup();
      const g2 = renderer.createGroup();
      const p = renderer.createPath();
      p.setGeometry(
        createEllipseGeometry({
          id: 'ell-1',
          version: 1,
          width: 40,
          height: 40,
        }),
      );

      g1.insert(p);
      renderer.contentRoot.insert(g1);
      renderer.contentRoot.insert(g2);

      // Move p from g1 to g2 without destroying it
      g2.insert(p);
      renderer.commitFrame();

      // remove() detaches without destroying; re-inserting still succeeds
      g2.remove(p);
      g1.insert(p);
      renderer.commitFrame();

      // destroy() is idempotent
      p.destroy();
      p.destroy();
    });
  },
);

describe('Backend-specific contract guarantees', () => {
  test('CanvasRenderer reuses pooled offscreen surfaces and reference-counts shared geometry cache', async () => {
    const backend = new CanvasRenderBackend({
      createCanvas: createHeadlessCanvasFactory(),
    });
    const renderer = (await backend.createRenderer({
      onInvalidate: () => {},
    })) as CanvasRenderer;
    renderer.resize(400, 300, 1);

    const sharedGeo = createRectGeometry({
      id: 'shared-rect',
      version: 1,
      width: 50,
      height: 50,
    });
    const p1 = renderer.createPath();
    const p2 = renderer.createPath();
    p1.setGeometry(sharedGeo);
    p2.setGeometry(sharedGeo);
    expect(renderer.geometryCacheSize).toBe(1);

    // Destroying one shape must not evict shared geometry still used by p2
    p1.destroy();
    expect(renderer.geometryCacheSize).toBe(1);
    p2.destroy();
    expect(renderer.geometryCacheSize).toBe(0);

    // Isolated group reuses offscreen surface across frames
    const isoGroup = renderer.createGroup();
    isoGroup.setIsolated(true);
    isoGroup.setState({ opacity: 0.5 });
    const child = renderer.createPath();
    child.setGeometry(sharedGeo);
    child.setPaints(
      createPaintStack({
        fill: [{ type: PaintType.Solid, attrs: { r: 255, g: 0, b: 0, a: 1 } }],
      }),
    );
    isoGroup.insert(child);
    renderer.contentRoot.insert(isoGroup);

    renderer.commitFrame();
    renderer.commitFrame();
    renderer.commitFrame();
    expect(renderer.offscreenPoolCreatedCount).toBe(1);

    renderer.destroy();
  });

  test('SvgRenderer manages clipPath defs with ref-counting and serializes evenodd & isolated opacity', async () => {
    const backend = new SvgRenderBackend();
    const renderer = (await backend.createRenderer({
      onInvalidate: () => {},
    })) as SvgRenderer;
    renderer.resize(300, 200, 1);

    const clipGeo = createRectGeometry({
      id: 'frame-clip',
      version: 1,
      width: 100,
      height: 100,
    });
    const g1 = renderer.createGroup();
    const g2 = renderer.createGroup();
    g1.setClip(clipGeo);
    g2.setClip(clipGeo);
    g1.setIsolated(true);
    g1.setState({ opacity: 0.4 });
    expect(renderer.clipDefCount).toBe(1);

    const hole = renderer.createPath();
    hole.setGeometry(
      createPathGeometry({
        id: 'p-hole',
        version: 1,
        fillRule: 'evenodd',
        commands: [
          { type: 'M', points: [{ x: 0, y: 0 }] },
          { type: 'L', points: [{ x: 20, y: 0 }] },
          { type: 'L', points: [{ x: 20, y: 20 }] },
          { type: 'Z', points: [] },
        ],
      }),
    );
    hole.setPaints(
      createPaintStack({
        fill: [{ type: PaintType.Solid, attrs: { r: 10, g: 20, b: 30, a: 1 } }],
      }),
    );
    g1.insert(hole);
    renderer.contentRoot.insert(g1);
    renderer.contentRoot.insert(g2);
    renderer.commitFrame();

    const svgStr = renderer.toSvgString();
    expect(svgStr).toContain('<clipPath');
    expect(svgStr).toContain('opacity="0.4"');
    expect(svgStr).toContain('fill-rule="evenodd"');

    // Releasing g1 keeps shared clipPath def alive for g2
    g1.destroy();
    expect(renderer.clipDefCount).toBe(1);
    g2.destroy();
    expect(renderer.clipDefCount).toBe(0);

    renderer.destroy();
  });

  test('PixiRenderer updates transform without rebuilding path geometry', async () => {
    const runtime = new HeadlessPixiRuntime();
    const backend = new PixiRenderBackend({ runtime });
    const renderer = (await backend.createRenderer({
      onInvalidate: () => {},
    })) as PixiRenderer;
    renderer.resize(300, 200, 1);

    const shape = renderer.createPath() as PixiPathShape;
    shape.setGeometry(
      createRectGeometry({ id: 'r1', version: 1, width: 80, height: 60 }),
    );
    shape.setPaints(
      createPaintStack({
        fill: [
          { type: PaintType.Solid, attrs: { r: 0, g: 200, b: 100, a: 1 } },
        ],
      }),
    );
    renderer.contentRoot.insert(shape);
    renderer.commitFrame();

    const graphicsNode = shape.graphicsNode as HeadlessPixiGraphics;
    expect(graphicsNode.rebuildCount).toBe(1);

    // Dragging (transform-only) must not rebuild geometry
    for (let i = 1; i <= 10; i++) {
      shape.setState({ transform: [1, 0, 0, 1, i * 5, i * 3] });
      renderer.commitFrame();
    }
    expect(graphicsNode.rebuildCount).toBe(1);
    expect(graphicsNode.matrix).toEqual([1, 0, 0, 1, 50, 30]);

    renderer.destroy();
  });

  test('computePathCommandsBounds computes tight bezier bounds via @suika/geo', () => {
    // Cubic bezier from (0,0) to (100,0) with control points at y=100 has exact maxY = 75
    const cubicBounds = computePathCommandsBounds([
      { type: 'M', points: [{ x: 0, y: 0 }] },
      {
        type: 'C',
        points: [
          { x: 0, y: 100 },
          { x: 100, y: 100 },
          { x: 100, y: 0 },
        ],
      },
    ]);
    expect(cubicBounds.minX).toBeCloseTo(0);
    expect(cubicBounds.maxX).toBeCloseTo(100);
    expect(cubicBounds.minY).toBeCloseTo(0);
    expect(cubicBounds.maxY).toBeCloseTo(75);

    // Quadratic bezier from (0,0) to (100,0) with control point at (50,100) has exact maxY = 50
    const quadBounds = computePathCommandsBounds([
      { type: 'M', points: [{ x: 0, y: 0 }] },
      {
        type: 'Q',
        points: [
          { x: 50, y: 100 },
          { x: 100, y: 0 },
        ],
      },
    ]);
    expect(quadBounds.minX).toBeCloseTo(0);
    expect(quadBounds.maxX).toBeCloseTo(100);
    expect(quadBounds.minY).toBeCloseTo(0);
    expect(quadBounds.maxY).toBeCloseTo(50);
  });

  test('CanvasRenderer culls offscreen nodes and hits content layer cache on guide-only updates (1,000 shapes)', async () => {
    const backend = new CanvasRenderBackend({
      createCanvas: createHeadlessCanvasFactory(),
      enableContentCache: true,
    });
    const renderer = (await backend.createRenderer({
      onInvalidate: () => {},
    })) as CanvasRenderer;
    renderer.resize(800, 600, 1);
    renderer.setViewport({
      viewMatrix: [1, 0, 0, 1, 0, 0],
      zoom: 1,
      backgroundColor: '#ffffff',
      imageSmoothing: true,
    });

    const paint = createPaintStack({
      fill: [{ type: PaintType.Solid, attrs: { r: 66, g: 133, b: 244, a: 1 } }],
    });

    // 1,000 rects laid out on a 100x10 grid spanning 10,000px x 1,000px
    const shapes = [];
    for (let i = 0; i < 1000; i++) {
      const col = i % 100;
      const row = Math.floor(i / 100);
      const shape = renderer.createPath();
      shape.setGeometry(
        createRectGeometry({
          id: `perf-rect-${i}`,
          version: 1,
          width: 60,
          height: 60,
        }),
      );
      shape.setPaints(paint);
      shape.setState({ transform: [1, 0, 0, 1, col * 100, row * 100] });
      renderer.contentRoot.insert(shape);
      shapes.push(shape);
    }

    // First frame renders content and culls offscreen nodes
    renderer.commitFrame();
    expect(renderer.contentDraws).toBe(1);
    expect(renderer.contentCacheHits).toBe(0);
    expect(renderer.lastFrameCulled).toBeGreaterThan(900);

    // 20 guide-only updates (hover/selection box) must hit content cache every time
    const hoverBox = renderer.createPath();
    renderer.guideRoot.insert(hoverBox);
    for (let step = 0; step < 20; step++) {
      hoverBox.setGeometry(
        createRectGeometry({
          id: 'guide-hover',
          version: step + 1,
          x: step * 10,
          y: step * 5,
          width: 60,
          height: 60,
        }),
      );
      renderer.commitFrame();
    }
    expect(renderer.contentDraws).toBe(1);
    expect(renderer.contentCacheHits).toBe(20);

    // Dragging one content shape invalidates content cache once without rebuilding geometries
    const cacheSizeBefore = renderer.geometryCacheSize;
    shapes[0].setState({ transform: [1, 0, 0, 1, 25, 25] });
    renderer.commitFrame();
    expect(renderer.contentDraws).toBe(2);
    expect(renderer.geometryCacheSize).toBe(cacheSizeBefore);

    renderer.destroy();
  });
});
