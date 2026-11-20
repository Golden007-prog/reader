/**
 * The renderer in a browser (gh-202): the same `render(source)` the app
 * runs, bundled with esbuild, and the preview frame's scripts beside it.
 *
 * reader's modules read a little of Node: a feature reads its stylesheet,
 * and its icons, with `fs.readFileSync(new URL('./x.css', import.meta.url))`;
 * puzzles lists its kinds with `fs.readdirSync`; and a page's title comes of
 * its file's name by `path`. None of them knows where it runs. The build does
 * the work: each module's `import.meta.url` is its own file's, as
 * `reader:/features/tasks/index.js`, and `node:fs`, `node:url` and
 * `node:path` are shims (build/shims/) that read from the files the build
 * puts in, every stylesheet and icon of features/ and src/, and the names
 * in each of their folders.
 *
 *   dist/reader.js      the renderer, a module: render, pages, slides, ...
 *   dist/preview.js     the preview frame's scripts, in preview.html's order
 *   dist/preview.css    the frame's stylesheet
 *   dist/features/...   what the frame loads when it needs it (mermaid,
 *                       abcjs), where its scripts look for it: serve dist/
 *                       at a site's root
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { FEATURES } from '../features/index.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SHIMS = Object.fromEntries(['fs', 'url', 'path'].map((m) => [m, fileURLToPath(new URL(`./shims/${m}.js`, import.meta.url))]));

// What a module of reader's may read of its own, put in the bundle as text.
const TEXT = /\.(?:css|svg)$/;
// Where reader's modules are, whose own files the bundle carries.
const OWN = ['features', 'src'];

/** `/features/tasks/tasks.css`, as a module's `reader:/` address names it. */
const addressOf = (abs) => `/${path.relative(ROOT, abs).split(path.sep).join('/')}`;

/**
 * Every stylesheet and icon of reader's own, by its address (`FILES`), and
 * the names in each of their folders, with a trailing `/` (`DIRS`); tests
 * and vendored scripts left out.
 */
export function ownFiles() {
  const FILES = {};
  const DIRS = {};
  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith('.') && !e.name.endsWith('.test.js') && e.name !== 'vendor');
    DIRS[`${addressOf(dir)}/`] = entries.map((e) => e.name).sort();
    for (const e of entries) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) walk(abs);
      else if (TEXT.test(e.name)) FILES[addressOf(abs)] = fs.readFileSync(abs, 'utf8');
    }
  };
  for (const dir of OWN) walk(path.join(ROOT, dir));
  return { FILES, DIRS };
}

/** The esbuild plugin that lets reader's modules run in a browser as they are. */
export function readerPlugin() {
  return {
    name: 'reader',
    setup(build) {
      build.onResolve({ filter: /^(?:node:)?(?:fs|url|path)$/ }, (a) => ({ path: SHIMS[a.path.replace(/^node:/, '')] }));
      build.onResolve({ filter: /^reader:files$/ }, () => ({ path: 'files', namespace: 'reader' }));
      build.onLoad({ filter: /.*/, namespace: 'reader' }, () => {
        const { FILES, DIRS } = ownFiles();
        return { contents: `export const FILES = ${JSON.stringify(FILES)};\nexport const DIRS = ${JSON.stringify(DIRS)};\n`, loader: 'js' };
      });
      // Each module of reader's own knows its own file, as it does in Node.
      build.onLoad({ filter: /\.m?js$/ }, async (a) => {
        if (!a.path.startsWith(ROOT) || a.path.includes(`${path.sep}node_modules${path.sep}`)) return undefined;
        const text = await fs.promises.readFile(a.path, 'utf8');
        if (!text.includes('import.meta.url')) return undefined;
        return { contents: text.replaceAll('import.meta.url', JSON.stringify(`reader:${addressOf(a.path)}`)), loader: 'js' };
      });
    },
  };
}

/**
 * The preview frame's scripts, as `preview.html` names them, the features'
 * where it says `<!-- scripts -->`, each as `[address, file]`.
 */
export function previewScripts() {
  const html = fs.readFileSync(path.join(ROOT, 'static/preview.html'), 'utf8');
  const own = (src) => [src, path.join(ROOT, 'static', src)];
  const features = FEATURES.flatMap((f) => [f.preview ?? []].flat()).map((file) => [addressOf(file), file]);
  return html.split('<!-- scripts -->').flatMap((part, i) => [
    ...(i ? features : []),
    ...[...part.matchAll(/<script src="\/([^"]+)"><\/script>/g)].map((m) => own(m[1])),
  ]);
}

/** What the frame loads when it needs it, each as `[address, file]`. */
const lazyScripts = () => FEATURES.flatMap((f) => [f.lazy ?? []].flat()).map((file) => [addressOf(file), file]);

/**
 * Writes the bundle into `outdir`: the renderer, the frame's scripts and
 * stylesheet, and what it loads lazily. Returns the files written.
 */
export async function bundle({ outdir = path.join(ROOT, 'dist'), minify = false } = {}) {
  fs.mkdirSync(outdir, { recursive: true });
  await esbuild.build({
    entryPoints: [fileURLToPath(new URL('./entry.js', import.meta.url))],
    outfile: path.join(outdir, 'reader.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify,
    legalComments: 'linked',
    logLevel: 'warning',
    plugins: [readerPlugin()],
  });
  const written = ['reader.js'];
  // The frame's scripts share its page, as its <script>s do, so they're
  // joined as they are, each named.
  const scripts = previewScripts().map(([address, file]) => `// ${address}\n${fs.readFileSync(file, 'utf8').replace(/\n*$/, '\n')}`);
  fs.writeFileSync(path.join(outdir, 'preview.js'), scripts.join(';\n'));
  fs.copyFileSync(path.join(ROOT, 'static/preview.css'), path.join(outdir, 'preview.css'));
  written.push('preview.js', 'preview.css');
  for (const [address, file] of lazyScripts()) {
    const to = path.join(outdir, ...address.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(file, to);
    written.push(address.slice(1));
  }
  if (fs.existsSync(path.join(outdir, 'reader.js.LEGAL.txt'))) written.push('reader.js.LEGAL.txt');
  return written;
}
