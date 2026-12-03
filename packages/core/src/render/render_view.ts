import {
  type CreateRendererOptions,
  type RenderBackend,
  RenderDirty,
  type Renderer,
  type RenderViewport,
} from '@suika/render';

import { type SuikaGraphics } from '../graphics/graphics/graphics';

export interface RenderViewFrameHooks {
  onBeforeCommit?: (view: RenderView) => void;
  onAfterCommit?: (view: RenderView) => void;
}

export interface RenderViewScheduleAdapter {
  requestFrame: (cb: () => void) => number;
  cancelFrame: (id: number) => void;
}

const defaultScheduleAdapter: RenderViewScheduleAdapter = {
  requestFrame: (cb: () => void) => {
    if (typeof requestAnimationFrame === 'function') {
      return requestAnimationFrame(cb);
    }
    return setTimeout(cb, 16) as unknown as number;
  },
  cancelFrame: (id: number) => {
    if (typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(id);
      return;
    }
    clearTimeout(id);
  },
};

/**
 * Per-window/output view context that owns a Renderer, page mounting,
 * a coalesced RenderDirty queue, and single-RAF frame scheduling.
 */
export class RenderView {
  readonly id: string;
  readonly renderer: Renderer;

  private mountedPage: SuikaGraphics | null = null;
  private dirtyQueue = new Map<SuikaGraphics, RenderDirty>();
  private rafId: number | null = null;
  private needsCommit = false;
  private destroyed = false;
  private readonly scheduler: RenderViewScheduleAdapter;
  private readonly hooks: RenderViewFrameHooks;

  constructor(
    renderer: Renderer,
    options?: {
      scheduler?: RenderViewScheduleAdapter;
      hooks?: RenderViewFrameHooks;
    },
  ) {
    this.id = renderer.id;
    this.renderer = renderer;
    this.scheduler = options?.scheduler ?? defaultScheduleAdapter;
    this.hooks = options?.hooks ?? {};
  }

  static async create(
    backend: RenderBackend,
    options?: {
      container?: HTMLElement;
      scheduler?: RenderViewScheduleAdapter;
      hooks?: RenderViewFrameHooks;
    },
  ): Promise<RenderView> {
    let viewRef: RenderView | null = null;
    const rendererOptions: CreateRendererOptions = {
      container: options?.container,
      onInvalidate: () => {
        viewRef?.requestRender();
      },
    };
    const renderer = await backend.createRenderer(rendererOptions);
    const view = new RenderView(renderer, {
      scheduler: options?.scheduler,
      hooks: options?.hooks,
    });
    viewRef = view;
    return view;
  }

  getMountedPage(): SuikaGraphics | null {
    return this.mountedPage;
  }

  mountPage(page: SuikaGraphics): void {
    if (this.destroyed) {
      return;
    }
    if (this.mountedPage === page) {
      return;
    }
    this.unmountPage();
    this.mountedPage = page;
    page.mount(this, this.renderer.contentRoot);
    this.requestRender();
  }

  unmountPage(): void {
    if (!this.mountedPage) {
      return;
    }
    const prev = this.mountedPage;
    this.mountedPage = null;
    prev.unmount(this.id);
    this.dirtyQueue.clear();
    this.requestRender();
  }

  markDirty(graphics: SuikaGraphics, dirty: RenderDirty): void {
    if (this.destroyed || dirty === RenderDirty.None) {
      return;
    }
    const prev = this.dirtyQueue.get(graphics) ?? RenderDirty.None;
    this.dirtyQueue.set(graphics, prev | dirty);
    this.requestRender();
  }

  setViewport(viewport: RenderViewport): void {
    if (this.destroyed) {
      return;
    }
    this.renderer.setViewport(viewport);
    this.requestRender();
  }

  resize(width: number, height: number, dpr: number): void {
    if (this.destroyed) {
      return;
    }
    this.renderer.resize(width, height, dpr);
    this.requestRender();
  }

  requestRender(): void {
    if (this.destroyed) {
      return;
    }
    this.needsCommit = true;
    if (this.rafId !== null) {
      return;
    }
    this.rafId = this.scheduler.requestFrame(() => {
      this.rafId = null;
      this.flushFrame();
    });
  }

  /**
   * Synchronously drains the current dirty batch and commits a frame if needed.
   * New mutations generated during sync are captured in the next batch.
   */
  flushFrame(): boolean {
    if (this.destroyed) {
      return false;
    }
    if (this.rafId !== null) {
      this.scheduler.cancelFrame(this.rafId);
      this.rafId = null;
    }
    if (!this.needsCommit && this.dirtyQueue.size === 0) {
      return false;
    }

    // Take current batch; mutations during sync enter a fresh map.
    const batch = this.dirtyQueue;
    this.dirtyQueue = new Map();
    this.needsCommit = false;

    // 1. Structure updates first (mount/move/order/unmount)
    //    Live nodes moved out of a parent migrate before old parents clean up.
    for (const [graphics, dirty] of batch) {
      if (
        (dirty & RenderDirty.Structure) !== 0 &&
        graphics.isMountedInView(this.id)
      ) {
        graphics.syncShape(this.id, RenderDirty.Structure);
      }
    }

    // 2. Non-structure incremental updates (transform, geometry, paint, state, layout)
    for (const [graphics, dirty] of batch) {
      const restDirty = dirty & ~RenderDirty.Structure;
      if (restDirty !== RenderDirty.None && graphics.isMountedInView(this.id)) {
        graphics.syncShape(this.id, restDirty);
      }
    }

    // 3. Overlay / auxiliary sync hook
    this.hooks.onBeforeCommit?.(this);

    // 4. Backend commit
    this.renderer.commitFrame();

    this.hooks.onAfterCommit?.(this);
    return true;
  }

  get hasPendingWork(): boolean {
    return this.needsCommit || this.dirtyQueue.size > 0;
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    if (this.rafId !== null) {
      this.scheduler.cancelFrame(this.rafId);
      this.rafId = null;
    }
    if (this.mountedPage) {
      this.mountedPage.unmount(this.id);
      this.mountedPage = null;
    }
    this.dirtyQueue.clear();
    this.needsCommit = false;
    this.renderer.destroy();
  }
}
