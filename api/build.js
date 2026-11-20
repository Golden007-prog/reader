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
 *   await esbuild.build({ entryPoints: ['margin.js'], bundle: true, plugins: [readerPlugin()] });
 */

export { readerPlugin, bundle } from '../build/index.js';
