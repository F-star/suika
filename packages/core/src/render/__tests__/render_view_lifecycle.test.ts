import { PaintType, type Renderer } from '@suika/render';
import {
  type CanvasFactory,
  type CanvasLike,
  CanvasRenderBackend,
} from '@suika/render-canvas';
import {
  type HeadlessPixiGraphics,
  HeadlessPixiRuntime,
  type PixiGroupShape,
  type PixiPathShape,
  PixiRenderBackend,
} from '@suika/render-pixi';

import {
  SuikaCanvas,
  SuikaDocument,
  SuikaEllipse,
  SuikaFrame,
  SuikaLine,
  SuikaPath,
  SuikaRect,
  SuikaRegularPolygon,
  SuikaStar,
} from '../../graphics';
import { GlyphGeometryCache } from '../../graphics/text/glyph_cache';
import { exportPageImageWithBackend } from '../offscreen_export';
import { RenderView, type RenderViewScheduleAdapter } from '../render_view';

const createManualScheduler = () => {
  let seq = 1;
  const callbacks = new Map<number, () => void>();
  const adapter: RenderViewScheduleAdapter = {
    requestFrame: (cb: () => void) => {
      const id = seq++;
      callbacks.set(id, cb);
      return id;
    },
    cancelFrame: (id: number) => {
      callbacks.delete(id);
    },
  };
  const tick = () => {
    const list = [...callbacks.values()];
    callbacks.clear();
    for (const cb of list) {
      cb();
    }
  };
  return { adapter, tick, pendingCount: () => callbacks.size };
};

const createDocAndPage = () => {
  const doc = new SuikaDocument({
    id: 'doc-1',
    objectName: 'Document',
    width: 0,
    height: 0,
  });
  const page1 = new SuikaCanvas(
    { id: 'page-1', objectName: 'Page 1' },
    { doc },
  );
  const page2 = new SuikaCanvas(
    { id: 'page-2', objectName: 'Page 2' },
    { doc },
  );
  doc.addGraphics(doc);
  doc.addGraphics(page1);
  doc.addGraphics(page2);
  doc.insertChild(page1);
  doc.insertChild(page2);
  return { doc, page1, page2 };
};

describe('RenderView & SuikaGraphics Shape lifecycle', () => {
  let runtime: HeadlessPixiRuntime;
  let renderer: Renderer;
  let scheduler: ReturnType<typeof createManualScheduler>;
  let view: RenderView;

  beforeEach(async () => {
    runtime = new HeadlessPixiRuntime();
    const backend = new PixiRenderBackend({ runtime });
    renderer = await backend.createRenderer({ onInvalidate: () => {} });
    scheduler = createManualScheduler();
    view = new RenderView(renderer, { scheduler: scheduler.adapter });
  });

  afterEach(() => {
    view.destroy();
  });

  test('lazy mount: constructing graphics does not create Shapes until page is mounted', () => {
    const { doc, page1 } = createDocAndPage();
    const rect = new SuikaRect(
      {
        id: 'rect-1',
        objectName: 'Rect 1',
        width: 100,
        height: 80,
        fill: [{ type: PaintType.Solid, attrs: { r: 255, g: 0, b: 0, a: 1 } }],
      },
      { doc },
    );
    doc.addGraphics(rect);
    page1.insertChild(rect);

    expect(rect.isMountedInView(view.id)).toBe(false);
    expect(runtime.renderCallCount).toBe(0);

    // Mutate before mount: should only update business state
    rect.updateAttrs({ x: 50, y: 60 });
    expect(rect.isMountedInView(view.id)).toBe(false);

    view.mountPage(page1);
    scheduler.tick();

    expect(rect.isMountedInView(view.id)).toBe(true);
    expect(runtime.renderCallCount).toBe(1);
    const shape = rect.getShapeInView(view.id) as PixiPathShape;
    expect(shape.state.transform).toEqual([1, 0, 0, 1, 50, 60]);
  });

  test('dragging updates transform only (including x=0,y=0), reuses Shape, and never rebuilds geometry', () => {
    const { doc, page1 } = createDocAndPage();
    const rect = new SuikaRect(
      {
        id: 'rect-drag',
        objectName: 'Rect Drag',
        width: 120,
        height: 60,
        cornerRadius: 8,
        fill: [{ type: PaintType.Solid, attrs: { r: 10, g: 20, b: 30, a: 1 } }],
      },
      { doc },
    );
    doc.addGraphics(rect);
    page1.insertChild(rect);
    view.mountPage(page1);
    scheduler.tick();

    const initialShape = rect.getShapeInView(view.id) as PixiPathShape;
    const initialGeoVersion = rect.getGeometryVersion();
    const gfxNode = initialShape.graphicsNode as HeadlessPixiGraphics;
    expect(gfxNode.rebuildCount).toBe(1);

    // Continuous drag across multiple frames including moving back to (0, 0)
    const coords = [
      { x: 10, y: 20 },
      { x: 30, y: 40 },
      { x: 0, y: 0 },
    ];
    for (const pt of coords) {
      rect.updateAttrs(pt);
      scheduler.tick();
    }

    expect(rect.getShapeInView(view.id)).toBe(initialShape);
    expect(rect.getGeometryVersion()).toBe(initialGeoVersion);
    expect(gfxNode.rebuildCount).toBe(1);
    expect(initialShape.state.transform).toEqual([1, 0, 0, 1, 0, 0]);
  });

  test('modifying fill does not rebuild business geometry, and multiple updates coalesce into one frame', () => {
    const { doc, page1 } = createDocAndPage();
    const rect = new SuikaRect(
      {
        id: 'rect-paint',
        objectName: 'Rect Paint',
        width: 100,
        height: 100,
        fill: [{ type: PaintType.Solid, attrs: { r: 255, g: 0, b: 0, a: 1 } }],
      },
      { doc },
    );
    doc.addGraphics(rect);
    page1.insertChild(rect);
    view.mountPage(page1);
    scheduler.tick();

    const initialGeoVersion = rect.getGeometryVersion();
    const commitsBefore = runtime.renderCallCount;

    // Multiple mutations in the same frame coalesce into 1 RAF commit
    rect.updateAttrs({ x: 15, y: 25 });
    rect.updateAttrs({ opacity: 0.7 });
    rect.updateAttrs({
      fill: [{ type: PaintType.Solid, attrs: { r: 0, g: 255, b: 0, a: 1 } }],
    });
    expect(scheduler.pendingCount()).toBe(1);

    scheduler.tick();
    expect(runtime.renderCallCount).toBe(commitsBefore + 1);
    expect(rect.getGeometryVersion()).toBe(initialGeoVersion);

    // Idle state must not schedule or commit additional frames
    expect(scheduler.pendingCount()).toBe(0);
    expect(view.flushFrame()).toBe(false);
    expect(runtime.renderCallCount).toBe(commitsBefore + 1);
  });

  test('reparenting and reordering reuse existing Shapes; Frame keeps border topmost and isolated', () => {
    const { doc, page1 } = createDocAndPage();
    const frame = new SuikaFrame(
      {
        id: 'frame-1',
        objectName: 'Frame 1',
        width: 300,
        height: 200,
        resizeToFit: false,
        opacity: 0.6,
        fill: [
          { type: PaintType.Solid, attrs: { r: 255, g: 255, b: 255, a: 1 } },
        ],
        stroke: [{ type: PaintType.Solid, attrs: { r: 0, g: 0, b: 0, a: 1 } }],
        strokeWidth: 2,
      },
      { doc },
    );
    const rect = new SuikaRect(
      {
        id: 'child-rect',
        objectName: 'Child Rect',
        width: 50,
        height: 50,
      },
      { doc },
    );
    doc.addGraphics(frame);
    doc.addGraphics(rect);
    page1.insertChild(frame);
    page1.insertChild(rect);

    view.mountPage(page1);
    scheduler.tick();

    const rectShapeBefore = rect.getShapeInView(view.id);
    const frameRoot = frame.getShapeInView(view.id) as PixiGroupShape;

    // Frame structure: background -> content -> border (topmost) & isolated when opacity < 1
    expect(frameRoot.children.length).toBe(3);
    expect(frameRoot.isolated).toBe(true);

    // Reparent rect from page1 into frame
    frame.insertChild(rect);
    scheduler.tick();

    expect(rect.getShapeInView(view.id)).toBe(rectShapeBefore);
    const contentGroup = frameRoot.children[1] as PixiGroupShape;
    expect(contentGroup.children).toContain(rectShapeBefore);
  });

  test('supports all Phase 2 graphics types, delete/undo, page switch, multi-view isolation, and collab independence', async () => {
    const { doc, page1, page2 } = createDocAndPage();
    const rect = new SuikaRect(
      { id: 'g-rect', objectName: 'R', width: 50, height: 50 },
      { doc },
    );
    const ellipse = new SuikaEllipse(
      { id: 'g-ellipse', objectName: 'E', width: 40, height: 30 },
      { doc },
    );
    const line = new SuikaLine(
      {
        id: 'g-line',
        objectName: 'L',
        width: 80,
        height: 0,
        stroke: [{ type: PaintType.Solid, attrs: { r: 0, g: 0, b: 0, a: 1 } }],
        strokeWidth: 2,
      },
      { doc },
    );
    const poly = new SuikaRegularPolygon(
      { id: 'g-poly', objectName: 'P', width: 60, height: 60, count: 5 },
      { doc },
    );
    const star = new SuikaStar(
      {
        id: 'g-star',
        objectName: 'S',
        width: 60,
        height: 60,
        count: 5,
        starInnerScale: 0.5,
      },
      { doc },
    );
    const path = new SuikaPath(
      {
        id: 'g-path',
        objectName: 'Path',
        width: 50,
        height: 50,
        pathData: [
          {
            closed: true,
            segs: [
              {
                point: { x: 0, y: 0 },
                in: { x: 0, y: 0 },
                out: { x: 0, y: 0 },
              },
              {
                point: { x: 50, y: 0 },
                in: { x: 0, y: 0 },
                out: { x: 0, y: 0 },
              },
              {
                point: { x: 50, y: 50 },
                in: { x: 0, y: 0 },
                out: { x: 0, y: 0 },
              },
            ],
          },
        ],
      },
      { doc },
    );
    // Helper object with noCollectUpdate: true must still trigger render updates
    const handle = new SuikaRect(
      { id: 'g-handle', objectName: 'Handle', width: 8, height: 8 },
      { doc, noCollectUpdate: true },
    );

    const all = [rect, ellipse, line, poly, star, path, handle];
    for (const g of all) {
      doc.addGraphics(g);
      page1.insertChild(g);
    }

    // Flush initial add changes to test collaboration independence
    doc.flushChanges();

    // Mount same page into two independent views (e.g. editor + export view)
    const runtime2 = new HeadlessPixiRuntime();
    const backend2 = new PixiRenderBackend({ runtime: runtime2 });
    const renderer2 = await backend2.createRenderer({ onInvalidate: () => {} });
    const scheduler2 = createManualScheduler();
    const view2 = new RenderView(renderer2, { scheduler: scheduler2.adapter });

    view.mountPage(page1);
    view2.mountPage(page1);
    scheduler.tick();
    scheduler2.tick();

    for (const g of all) {
      expect(g.isMountedInView(view.id)).toBe(true);
      expect(g.isMountedInView(view2.id)).toBe(true);
    }

    // Mutate rect and handle, render view1, verify doc.flushChanges() was NOT consumed by rendering
    rect.updateAttrs({ x: 99 });
    handle.setNoRender(true);
    scheduler.tick();
    scheduler2.tick();

    expect(
      (handle.getShapeInView(view.id) as PixiPathShape).state.visible,
    ).toBe(false);
    const collabChanges = doc.flushChanges();
    expect(collabChanges.update.has('g-rect')).toBe(true);

    // Delete and undo restore
    rect.setDeleted(true);
    scheduler.tick();
    expect(rect.isMountedInView(view.id)).toBe(false);

    rect.setDeleted(false);
    scheduler.tick();
    expect(rect.isMountedInView(view.id)).toBe(true);

    // Page switch unmounts page1 from view1 without affecting view2
    view.mountPage(page2);
    scheduler.tick();
    expect(rect.isMountedInView(view.id)).toBe(false);
    expect(rect.isMountedInView(view2.id)).toBe(true);

    view2.destroy();
    expect(rect.isMountedInView(view2.id)).toBe(false);
  });

  test('SuikaPath pathData edit bumps geometry version and GlyphGeometryCache shares logical-px glyphs', () => {
    const { doc, page1 } = createDocAndPage();
    const path = new SuikaPath(
      {
        id: 'p-edit',
        objectName: 'Path Edit',
        width: 100,
        height: 100,
        pathData: [
          {
            closed: false,
            segs: [
              {
                point: { x: 0, y: 0 },
                in: { x: 0, y: 0 },
                out: { x: 0, y: 0 },
              },
              {
                point: { x: 100, y: 100 },
                in: { x: 0, y: 0 },
                out: { x: 0, y: 0 },
              },
            ],
          },
        ],
      },
      { doc },
    );
    doc.addGraphics(path);
    page1.insertChild(path);
    view.mountPage(page1);
    scheduler.tick();

    const v1 = path.getGeometryVersion();
    // Edit control handle without changing width/height: geometryVersion must still bump
    path.updateAttrs({
      pathData: [
        {
          closed: false,
          segs: [
            { point: { x: 0, y: 0 }, in: { x: 0, y: 0 }, out: { x: 20, y: 0 } },
            {
              point: { x: 100, y: 100 },
              in: { x: -20, y: 0 },
              out: { x: 0, y: 0 },
            },
          ],
        },
      ],
    });
    scheduler.tick();
    expect(path.getGeometryVersion()).toBeGreaterThan(v1);

    // GlyphGeometryCache pre-scales font units into logical px (Y-down) and shares by (fontFamily, glyphId, fontSize)
    const cache = new GlyphGeometryCache();
    const g1 = cache.getOrCreate({
      fontFamily: 'Inter',
      glyphId: 42,
      fontSize: 20,
      unitsPerEm: 1000,
      commands: [
        { type: 'M', x: 100, y: 500 },
        { type: 'L', x: 500, y: 0 },
        { type: 'Z' },
      ],
    });
    const g2 = cache.getOrCreate({
      fontFamily: 'Inter',
      glyphId: 42,
      fontSize: 20,
      unitsPerEm: 1000,
      commands: [],
    });
    expect(g1).toBe(g2);
    expect(cache.size).toBe(1);
    expect(g1.commands[0].points[0]).toEqual({ x: 2, y: -10 });
  });

  test('exportPageImageWithBackend renders offscreen without disturbing active editor view', async () => {
    const { doc, page1 } = createDocAndPage();
    const rect = new SuikaRect(
      {
        id: 'export-rect',
        objectName: 'Export Rect',
        width: 120,
        height: 80,
        fill: [
          { type: PaintType.Solid, attrs: { r: 30, g: 144, b: 255, a: 1 } },
        ],
      },
      { doc },
    );
    doc.addGraphics(rect);
    page1.insertChild(rect);

    view.mountPage(page1);
    scheduler.tick();
    const editorShapeBefore = rect.getShapeInView(view.id);

    const mockCtx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      imageSmoothingEnabled: true,
      save: () => {},
      restore: () => {},
      setTransform: () => {},
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      transform: () => {},
      translate: () => {},
      clearRect: () => {},
      fillRect: () => {},
      beginPath: () => {},
      closePath: () => {},
      rect: () => {},
      roundRect: () => {},
      ellipse: () => {},
      moveTo: () => {},
      lineTo: () => {},
      bezierCurveTo: () => {},
      quadraticCurveTo: () => {},
      arcTo: () => {},
      fill: () => {},
      stroke: () => {},
      clip: () => {},
      setLineDash: () => {},
      drawImage: () => {},
      fillText: () => {},
      measureText: () => ({ width: 0 }),
    } as unknown as CanvasRenderingContext2D;

    const createCanvas: CanvasFactory = (): CanvasLike => ({
      width: 0,
      height: 0,
      style: {},
      getContext: () => mockCtx,
      toBlob: (cb, type) => {
        cb(new Blob(['mock-png'], { type: type ?? 'image/png' }));
      },
    });

    const exportBackend = new CanvasRenderBackend({ createCanvas });
    const blob = await exportPageImageWithBackend(page1, exportBackend, {
      dpr: 2,
      padding: 10,
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('image/png');
    // Active editor view must remain intact and unaffected
    expect(rect.isMountedInView(view.id)).toBe(true);
    expect(rect.getShapeInView(view.id)).toBe(editorShapeBefore);
  });
});
