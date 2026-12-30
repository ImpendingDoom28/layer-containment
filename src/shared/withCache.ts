// Wrap a pure function in a WeakMap cache keyed by reference identity. The
// wrapped function must be deterministic for a given argument set.
export const withCache = <
  Key extends object,
  Rest extends unknown[],
  Ret,
>(
  fn: (key: Key, ...rest: Rest) => Ret
): ((key: Key, ...rest: Rest) => Ret) => {
  const cache = new WeakMap<Key, Map<string, Ret>>();

  return (key: Key, ...rest: Rest): Ret => {
    const argKey = rest.join("|");
    let inner = cache.get(key);
    if (!inner) {
      inner = new Map<string, Ret>();
      cache.set(key, inner);
    }
    if (inner.has(argKey)) return inner.get(argKey) as Ret;

    const value = fn(key, ...rest);
    inner.set(argKey, value);
    return value;
  };
};
