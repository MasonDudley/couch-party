const done = new WeakSet();
const tvCompat = () => ({
  postcssPlugin: "tv-compat",
  AtRule: {
    supports(rule) {
      if (rule.params.includes("margin-trim") || rule.params.includes("-moz-orient")) {
        rule.replaceWith(rule.nodes);
      }
    },
  },
  Declaration(decl) {
    if (done.has(decl)) return;
    done.add(decl);
    if (/\ddvh\b/.test(decl.value) && !decl.prev()?.value?.includes("vh")) {
      decl.cloneBefore({ value: decl.value.replace(/(\d)dvh\b/g, "$1vh") });
    }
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
