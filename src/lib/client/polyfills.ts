// Minimal, feature-detected ES2019–ES2023 polyfills for older Smart TVs
// (Chrome 69+, Safari 12.1+, iOS 12.2+). Modern browsers execute only a dozen
// property checks (<0.1ms) and never download core-js (~110 KB).

export function installPolyfills(root: typeof globalThis = globalThis) {
  if (typeof globalThis === "undefined") {
    Object.defineProperty(Object.prototype, "__cp_g__", {
      configurable: true,
      get() {
        return this;
      },
    });
    const g = (globalThis as unknown) ?? ({} as Record<string, unknown>).__cp_g__;
    delete (Object.prototype as Record<string, unknown>).__cp_g__;
    if (g && typeof (g as Record<string, unknown>).globalThis === "undefined") {
      (g as Record<string, unknown>).globalThis = g;
    }
  }

  if (typeof root.queueMicrotask !== "function") {
    root.queueMicrotask = (cb: VoidFunction) => {
      Promise.resolve()
        .then(cb)
        .catch((err) => {
          setTimeout(() => {
            throw err;
          }, 0);
        });
    };
  }

  const Obj = root.Object;
  if (typeof Obj.hasOwn !== "function") {
    Obj.hasOwn = (obj: object, prop: PropertyKey) =>
      Object.prototype.hasOwnProperty.call(obj, prop);
  }

  if (typeof Obj.fromEntries !== "function") {
    Obj.fromEntries = function fromEntries<T = unknown>(
      entries: Iterable<readonly [PropertyKey, T]>,
    ): { [k: string]: T } {
      const out: Record<PropertyKey, T> = {};
      for (const [k, v] of entries) {
        out[k] = v;
      }
      return out as { [k: string]: T };
    };
  }

  const ArrProto = root.Array.prototype;
  if (typeof ArrProto.at !== "function") {
    Object.defineProperty(ArrProto, "at", {
      configurable: true,
      writable: true,
      value: function at<T>(this: T[], index: number): T | undefined {
        const len = this.length >>> 0;
        const rel = Math.trunc(Number(index)) || 0;
        const k = rel >= 0 ? rel : len + rel;
        return k < 0 || k >= len ? undefined : this[k];
      },
    });
  }

  if (typeof ArrProto.findLast !== "function") {
    Object.defineProperty(ArrProto, "findLast", {
      configurable: true,
      writable: true,
      value: function findLast<T>(
        this: T[],
        predicate: (value: T, index: number, array: T[]) => unknown,
        thisArg?: unknown,
      ): T | undefined {
        for (let i = (this.length >>> 0) - 1; i >= 0; i--) {
          const val = this[i];
          if (predicate.call(thisArg, val, i, this)) return val;
        }
        return undefined;
      },
    });
  }

  if (typeof ArrProto.flat !== "function") {
    Object.defineProperty(ArrProto, "flat", {
      configurable: true,
      writable: true,
      value: function flat<T>(this: T[], depth = 1): unknown[] {
        const maxDepth = Number.isNaN(Number(depth)) ? 0 : Math.trunc(Number(depth));
        const out: unknown[] = [];
        const walk = (arr: unknown[], d: number) => {
          for (let i = 0; i < arr.length; i++) {
            if (!(i in arr)) continue;
            const item = arr[i];
            if (d > 0 && Array.isArray(item)) walk(item, d - 1);
            else out.push(item);
          }
        };
        walk(this, maxDepth);
        return out;
      },
    });
  }

  if (typeof ArrProto.flatMap !== "function") {
    Object.defineProperty(ArrProto, "flatMap", {
      configurable: true,
      writable: true,
      value: function flatMap<T, U>(
        this: T[],
        callback: (value: T, index: number, array: T[]) => U | readonly U[],
        thisArg?: unknown,
      ): U[] {
        const out: U[] = [];
        for (let i = 0; i < this.length; i++) {
          if (!(i in this)) continue;
          const mapped = callback.call(thisArg, this[i], i, this);
          if (Array.isArray(mapped)) out.push(...(mapped as U[]));
          else out.push(mapped as U);
        }
        return out;
      },
    });
  }

  const StrProto = root.String.prototype;
  if (typeof StrProto.at !== "function") {
    Object.defineProperty(StrProto, "at", {
      configurable: true,
      writable: true,
      value: function at(this: string, index: number): string | undefined {
        const s = String(this);
        const rel = Math.trunc(Number(index)) || 0;
        const k = rel >= 0 ? rel : s.length + rel;
        return k < 0 || k >= s.length ? undefined : s.charAt(k);
      },
    });
  }

  if (typeof StrProto.replaceAll !== "function") {
    Object.defineProperty(StrProto, "replaceAll", {
      configurable: true,
      writable: true,
      value: function replaceAll(
        this: string,
        search: string | RegExp,
        replacement: string | ((substring: string, ...args: unknown[]) => string),
      ): string {
        const s = String(this);
        if (search instanceof RegExp) {
          if (!search.global) {
            throw new TypeError("String.prototype.replaceAll called with a non-global RegExp");
          }
          return s.replace(search, replacement as string);
        }
        const needle = String(search);
        if (needle === "") {
          if (typeof replacement === "function") {
            let out = replacement("", 0, s);
            for (let i = 0; i < s.length; i++) {
              out += s[i] + replacement("", i + 1, s);
            }
            return out;
          }
          const rep = String(replacement);
          return rep + s.split("").join(rep) + rep;
        }
        if (typeof replacement === "function") {
          let out = "";
          let pos = 0;
          while (true) {
            const idx = s.indexOf(needle, pos);
            if (idx === -1) return out + s.slice(pos);
            out += s.slice(pos, idx) + replacement(needle, idx, s);
            pos = idx + needle.length;
          }
        }
        const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return s.replace(new RegExp(escaped, "g"), replacement);
      },
    });
  }

  const Prom = root.Promise;
  if (typeof Prom.allSettled !== "function") {
    Prom.allSettled = function allSettled<T>(
      values: Iterable<T | PromiseLike<T>>,
    ): Promise<PromiseSettledResult<Awaited<T>>[]> {
      return Prom.all(
        Array.from(values, (v) =>
          Prom.resolve(v).then(
            (value): PromiseFulfilledResult<Awaited<T>> => ({ status: "fulfilled", value }),
            (reason): PromiseRejectedResult => ({ status: "rejected", reason }),
          ),
        ),
      );
    } as typeof Promise.allSettled;
  }

  if (typeof Prom.any !== "function") {
    Prom.any = function any<T>(values: Iterable<T | PromiseLike<T>>): Promise<Awaited<T>> {
      return new Prom((resolve, reject) => {
        const list = Array.from(values);
        if (list.length === 0) {
          reject(new Error("All promises were rejected"));
          return;
        }
        const errors: unknown[] = new Array(list.length);
        let rejected = 0;
        list.forEach((v, i) => {
          Prom.resolve(v).then(resolve, (err) => {
            errors[i] = err;
            rejected++;
            if (rejected === list.length) {
              const agg = new Error("All promises were rejected") as Error & { errors: unknown[] };
              agg.name = "AggregateError";
              agg.errors = errors;
              reject(agg);
            }
          });
        });
      });
    } as typeof Promise.any;
  }
}
