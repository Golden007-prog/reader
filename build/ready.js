/**
 * `ready(src)`: in the browser bundle, loads the languages `src`'s fences
 * name that it doesn't carry (build/shims/highlight.js), so that `render`
 * highlights them. Node has every language, so here it has nothing to do.
 */

import * as highlight from 'highlight.js';

export function ready(src) {
  return Promise.resolve(highlight.ready?.(src));
}
