/**
 * `reader/build`, reader's public API for drawing in a browser (gh-202): the
 * esbuild plugin that lets reader's modules run in a page as they are, so
 * another package's own esbuild bundles them with its code, and `bundle`,
 * which writes reader's own `dist/`. Changing one is a breaking change
 * (CONTRIBUTING.md).
 *
 * The package brings its own esbuild, which reader names as an optional
 * peer dependency.
 *
 *   import * as esbuild from 'esbuild';
 *   import { readerPlugin } from 'reader/build';
 *   await esbuild.build({
 *     entryPoints: ['margin.js'], outdir: 'dist', bundle: true,
 *     format: 'esm', splitting: true,   // so highlight.js's rarer languages are chunks of their own
 *     plugins: [readerPlugin()],
 *   });
 *
 * Without `splitting: true` (which needs `format: 'esm'` and `outdir`),
 * every language highlight.js has goes back into the one file: it works,
 * but is no smaller. Either way, `await ready(src)` from `reader/render`
 * before `render(src)`, so a page's languages are there to highlight it.
 */

export { readerPlugin, bundle } from '../build/index.js';
