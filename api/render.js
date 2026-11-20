/**
 * `reader/render`, reader's public API for drawing a page (gh-318): what
 * another package may import, and what a tagged reader promises to keep.
 * Changing one is a breaking change (CONTRIBUTING.md).
 *
 *   import { render } from 'reader/render';
 *   const { css, body, title } = render(source, { file: 'blog/my-post.md' });
 */

export { render, makeRenderer, titleOf } from '../src/render.js';
