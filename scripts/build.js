#!/usr/bin/env node
/**
 * `npm run build`: the renderer in a browser, and the preview frame's
 * scripts, written into dist/ (build/index.js). `--out <dir>` writes them
 * elsewhere; `--minify` makes them small.
 */

import path from 'node:path';
import { bundle } from '../build/index.js';

const args = process.argv.slice(2);
const at = args.indexOf('--out');
const outdir = at >= 0 ? path.resolve(args[at + 1]) : undefined;
const written = await bundle({ outdir, minify: args.includes('--minify') });
console.log(`wrote ${written.length} files into ${path.relative(process.cwd(), outdir ?? path.resolve('dist')) || '.'}: ${written.join(', ')}`);
