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
 */

export { render, makeRenderer, titleOf } from '../src/render.js';
export { FEATURES } from '../features/index.js';
