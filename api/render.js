/**
 * `reader/render`, reader's public API for drawing a page (gh-318): what
 * another package may import, and what a tagged reader promises to keep.
 * Changing one is a breaking change (CONTRIBUTING.md).
 *
 *   import { render } from 'reader/render';
 *   const { css, body, title } = render(source, { file: 'blog/my-post.md' });
 *
 * `FEATURES` is every feature reader draws with, in order, so another
 * package can draw with only some of them (gh-141):
 *
 *   const draw = makeRenderer(FEATURES.filter((f) => f.name !== 'puzzles'));
 *
 * `ready(src)` resolves once the code languages `src`'s fences name can be
 * highlighted. Bundled for a browser with `reader/build`, only the common
 * ones come in the bundle, and the rest load as a page needs them; a fence
 * in one not loaded yet is drawn plain. In Node it has nothing to wait for.
 *
 *   await ready(source);
 *   const { body } = render(source);
 */

export { render, makeRenderer, titleOf } from '../src/render.js';
export { FEATURES } from '../features/index.js';
export { ready } from '../build/ready.js';
