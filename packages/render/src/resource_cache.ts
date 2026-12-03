/**
 * Reference-counted cache for shared backend resources (e.g. Path2D, textures,
 * SVG defs, glyph meshes). Prevents premature disposal when multiple shapes
 * share the same resource.
 */
export class RefCountedResourceCache<T> {
  private entries = new Map<string, { value: T; refs: number }>();

  constructor(private readonly onDispose?: (value: T, key: string) => void) {}

  acquire(key: string, create: () => T): T {
    const existing = this.entries.get(key);
    if (existing) {
      existing.refs += 1;
      return existing.value;
    }
    const value = create();
    this.entries.set(key, { value, refs: 1 });
    return value;
  }

  get(key: string): T | undefined {
    return this.entries.get(key)?.value;
  }

  getRefCount(key: string): number {
    return this.entries.get(key)?.refs ?? 0;
  }

  release(key: string): boolean {
    const existing = this.entries.get(key);
    if (!existing) {
      return false;
    }
    existing.refs -= 1;
    if (existing.refs <= 0) {
      this.entries.delete(key);
      this.onDispose?.(existing.value, key);
      return true;
    }
    return false;
  }

  clear(): void {
    for (const [key, entry] of this.entries) {
      this.onDispose?.(entry.value, key);
    }
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}
