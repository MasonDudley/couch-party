export function trackChanges<T extends object>(state: T) {
  let changed = false;
  const proxies = new WeakMap<object, object>();
  const originals = new WeakMap<object, object>();
  const unwrap = (value: unknown): unknown => {
    if (value === null || typeof value !== "object") return value;
    const direct = originals.get(value);
    if (direct) return direct;
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        const u = unwrap(value[i]);
        if (u !== value[i]) value[i] = u;
      }
      return value;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const rec = value as Record<string, unknown>;
      for (const k of Object.keys(rec)) {
        const u = unwrap(rec[k]);
        if (u !== rec[k]) rec[k] = u;
      }
    }
    return value;
  };
  const wrap = (target: object): object => {
    const cached = proxies.get(target);
    if (cached) return cached;
    const proxy = new Proxy(target, {
      get(obj, key) {
        const value = Reflect.get(obj, key);
        return value !== null && typeof value === "object" ? wrap(value) : value;
      },
      set(obj, key, value) {
        const raw = unwrap(value);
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
