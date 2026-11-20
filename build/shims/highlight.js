/**
 * `highlight.js`, in the browser bundle (build/index.js): its common
 * languages, as `highlight.js/lib/common` has them, and the rest loaded
 * as a page needs them, each a chunk of its own beside the bundle.
 *
 * `render` stays synchronous, so a fence in a language not loaded yet is
 * drawn as one highlight.js doesn't know, plain. `ready(src)` loads every
 * language the source's fences name, and those they embed, after which it
 * draws as reader does in Node:
 *
 *   await ready(src);
 *   const { body } = render(src);
 */

import hljs from 'highlight.js/lib/common';
import { NAMES, NEEDS, LOAD } from 'reader:highlight';

export default hljs;

// A fence's opening line, in a list or a quote too: its language.
const FENCE = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)*(?:`{3,}|~{3,})[ \t]*([^\s{`]+)/gm;

const loading = new Map();

function load(name) {
  if (!loading.has(name)) loading.set(name, LOAD[name]().then((m) => hljs.registerLanguage(name, m.default ?? m)));
  return loading.get(name);
}

/**
 * The languages `src`'s fences name that the bundle doesn't carry, and
 * those they embed.
 */
export function languagesIn(src) {
  const names = new Set();
  const add = (name) => {
    if (!LOAD[name] || names.has(name)) return;
    names.add(name);
    (NEEDS[name] ?? []).forEach(add);
  };
  for (const m of String(src).matchAll(FENCE)) add(NAMES[m[1].toLowerCase()]);
  return [...names];
}

/** Loads the languages `src`'s fences name, so `render` highlights them. */
export async function ready(src) {
  await Promise.all(languagesIn(src).map(load));
}
