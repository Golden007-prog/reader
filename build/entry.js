/**
 * What the browser bundle (dist/reader.js) offers: the renderer as the app
 * runs it, a document's pages and slides, and its features, for a renderer
 * of only some of them (#141).
 */

export { render, makeRenderer, titleOf } from '../src/render.js';
export { pages, slides, isDeck, isSlides } from '../src/slides.js';
export { FEATURES } from '../features/index.js';
export { ready } from './ready.js';
