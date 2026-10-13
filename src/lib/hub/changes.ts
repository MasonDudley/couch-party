/** Track writes during upkeep without serializing untouched drawings or replays.
 * The input is the store's detached JSON snapshot; callers persist its raw form.
 */
export function trackChanges<T extends object>(state: T) {
  let changed = false;
  const proxies = new WeakMap<object, object>();
  const originals = new WeakMap<object, object>();
  const wrap = (target: object): object => {
    const cached = proxies.get(target);
    if (cached) return cached;
    const proxy = new Proxy(target, {
      get(obj, key) {
        const value = Reflect.get(obj, key);
        return value !== null && typeof value === "object" ? wrap(value) : value;
      },
      set(obj, key, value) {
        const raw = value !== null && typeof value === "object" ? originals.get(value) ?? value : value;
        if (!Object.is(Reflect.get(obj, key), raw) || !Reflect.has(obj, key)) changed = true;
        return Reflect.set(obj, key, raw);
      },
      deleteProperty(obj, key) {
        if (Reflect.has(obj, key)) changed = true;
        return Reflect.deleteProperty(obj, key);
      },
    });
    proxies.set(target, proxy);
    originals.set(proxy, target);
    return proxy;
  };
  return { state: wrap(state) as T, changed: () => changed };
}
