/**
 * The language each fence of a source names, as written (`js`, `Haskell`):
 * read by the browser bundle's highlight.js (build/shims/highlight.js), to
 * load them, and by the build, to put them in a page's own bundle.
 */

// A fence's opening line, in a list or a quote too: its language.
const FENCE = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)*(?:`{3,}|~{3,})[ \t]*([^\s{`]+)/gm;

export const fenceNames = (src) => [...String(src).matchAll(FENCE)].map((m) => m[1].toLowerCase());
