import type { World } from "koota";

/**
 * Per-world record registry (object pooling): records are re-copied in place
 * so hot consumers allocate nothing in steady state. One registry per `World`
 * (WeakMap). Records hold live references — consume within a single pass.
 */
export const createWorldRegistry = <Key, Entry, Row>(options: {
  /** Query to refresh from. */
  query: (world: World) => { readEach: (fn: (row: Row) => void) => void };
  /** Stable key (e.g. entity id). */
  key: (row: Row) => Key;
  /** Called once per key, on first appearance. */
  create: (row: Row) => Entry;
  /** Re-copies a record in place on every refresh. */
  update: (entry: Entry, row: Row) => void;
}): {
  /** Rebuilds the registry; consume within your own system pass. */
  refresh: (world: World) => Map<Key, Entry>;
  /** Returns records in a reused list (no steady-state allocation). */
  collect: (world: World, filter?: (entry: Entry) => boolean) => Entry[];
} => {
  const registries = new WeakMap<World, Map<Key, Entry>>();
  const list: Entry[] = [];

  const refresh = (world: World): Map<Key, Entry> => {
    let registry = registries.get(world);
    if (!registry) {
      registry = new Map();
      registries.set(world, registry);
    }
    const seenKeys = new Set<Key>();
    options.query(world).readEach((row) => {
      const key = options.key(row);
      seenKeys.add(key);
      const existing = registry.get(key);
      if (existing) {
        options.update(existing, row);
      } else {
        registry.set(key, options.create(row));
      }
    });
    for (const key of registry.keys()) {
      if (!seenKeys.has(key)) registry.delete(key);
    }
    return registry;
  };

  const collect = (
    world: World,
    filter?: (entry: Entry) => boolean
  ): Entry[] => {
    list.length = 0;
    for (const entry of refresh(world).values()) {
      if (!filter || filter(entry)) list.push(entry);
    }
    return list;
  };

  return { refresh, collect };
};
