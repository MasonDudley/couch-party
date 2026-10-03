// Tailwind 4 emits modern CSS (cascade layers, color-mix, @property, dvh,
// range media queries). Smart TV browsers are often Chromium 69–94, so we
// lower the output for them after Tailwind runs. Targets come from the
// "browserslist" field in package.json.

/** Small fixes postcss-preset-env doesn't cover. */
const done = new WeakSet();
const tvCompat = () => ({
  postcssPlugin: "tv-compat",
  AtRule: {
    // Tailwind ships its @property defaults inside an @supports that only
    // matches old Safari/Firefox. Old Chromium needs them too, so unwrap it.
    supports(rule) {
      if (rule.params.includes("margin-trim") || rule.params.includes("-moz-orient")) {
        rule.replaceWith(rule.nodes);
      }
    },
  },
  Declaration(decl) {
    if (done.has(decl)) return;
    done.add(decl);
    // dvh (Chromium 108+): add a vh fallback first.
    if (/\ddvh\b/.test(decl.value) && !decl.prev()?.value?.includes("vh")) {
      decl.cloneBefore({ value: decl.value.replace(/(\d)dvh\b/g, "$1vh") });
    }
    // inset shorthands (Chromium 87+) → physical properties, using the same
    // 1–4 value rules as margin.
    const parts = decl.value.split(/\s+(?![^(]*\))/);
    const [t, r = t, b = t, l = r] = parts;
    const expanded = {
      inset: { top: t, right: r, bottom: b, left: l },
      "inset-block": { top: t, bottom: parts[1] ?? t },
      "inset-inline": { left: t, right: parts[1] ?? t },
    }[decl.prop];
    if (expanded) {
      for (const [prop, value] of Object.entries(expanded)) decl.cloneBefore({ prop, value });
    }
  },
});
tvCompat.postcss = true;

const config = {
  plugins: [
    "@tailwindcss/postcss",
    tvCompat,
    [
      "postcss-preset-env",
      {
        stage: 2,
        features: {
          "cascade-layers": true,
          "media-query-ranges": true,
          "is-pseudo-class": true,
          "color-mix": true,
          "oklab-function": true,
          "nesting-rules": false,
          "custom-properties": false,
        },
      },
    ],
  ],
};

export default config;
