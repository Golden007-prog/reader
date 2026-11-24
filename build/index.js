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
 *   dist/reader.js      the renderer, a module: render, pages, slides, ...,
 *                       with highlight.js's common languages
 *   dist/highlight/...  its other languages, each loaded as a page needs
 *                       it: `await ready(src)` before `render(src)`
 *   dist/preview.js     the preview frame's scripts, in preview.html's order
 *   dist/preview.css    the frame's stylesheet
 *   dist/features/...   what the frame loads when it needs it (mermaid,
 *                       abcjs), where its scripts look for it: serve dist/
 *                       at a site's root
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import hljs from 'highlight.js';
import { FEATURES } from '../features/index.js';
import { fenceNames } from './fences.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SHIMS = Object.fromEntries(['fs', 'url', 'path', 'highlight'].map((m) => [m, fileURLToPath(new URL(`./shims/${m}.js`, import.meta.url))]));
const require = createRequire(import.meta.url);
// The languages highlight.js/lib/common registers, as it names them: in Node
// it shares one highlight.js with every language, so it can't be asked.
const COMMON = new Set([...fs.readFileSync(require.resolve('highlight.js/lib/common'), 'utf8').matchAll(/registerLanguage\('([^']+)'/g)].map((m) => m[1]));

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

/** The name a language is registered by, from any of its names. */
const keyOf = (name) => hljs.listLanguages().find((l) => hljs.getLanguage(l) === hljs.getLanguage(name));

/** The languages a definition embeds, by the names it gives them. */
function embeds(def, seen = new Set()) {
  if (!def || typeof def !== 'object' || seen.has(def)) return [];
  seen.add(def);
  const own = [def.subLanguage ?? []].flat().filter((n) => typeof n === 'string');
  return [...new Set([...own, ...Object.values(def).flatMap((v) => embeds(v, seen))])];
}

/**
 * highlight.js's languages that `highlight.js/lib/common` doesn't carry:
 * each by every name a fence may give it (`NAMES`), the languages it
 * embeds (`NEEDS`), and its file, loaded with `import()` (`LOAD`), which
 * a build that splits makes a chunk of its own. `only`, a set of their
 * names, leaves the rest out.
 */
function otherLanguages(only) {
  const names = {};
  const needs = {};
  const load = [];
  for (const name of hljs.listLanguages().filter((n) => !COMMON.has(n) && (!only || only.has(n))).sort()) {
    const def = hljs.getLanguage(name);
    for (const alias of [name, ...[def.aliases ?? []].flat()]) names[alias.toLowerCase()] ??= name;
    const embedded = embeds(def).map(keyOf).filter((n) => n && n !== name);
    if (embedded.length) needs[name] = embedded;
    load.push(`  ${JSON.stringify(name)}: () => import(${JSON.stringify(require.resolve(`highlight.js/lib/languages/${name}`))}),`);
  }
  return `export const NAMES = ${JSON.stringify(names)};\nexport const NEEDS = ${JSON.stringify(needs)};\nexport const LOAD = {\n${load.join('\n')}\n};\n`;
}

/**
 * The languages `src`'s fences name that `highlight.js/lib/common` doesn't
 * carry, and those they embed, by the names they're registered by.
 */
export function languagesIn(src) {
  const out = new Set();
  const add = (name) => {
    if (!name || COMMON.has(name) || out.has(name)) return;
    out.add(name);
    embeds(hljs.getLanguage(name)).map(keyOf).forEach(add);
  };
  for (const name of fenceNames(src)) add(hljs.getLanguage(name) && keyOf(name));
  return [...out].sort();
}

/**
 * The esbuild plugin that lets reader's modules run in a browser as they
 * are. highlight.js comes with its common languages, and the rest each in
 * a chunk of its own when the build splits (`splitting: true`), or in the
 * bundle when it doesn't. `languages` names the only others to carry, as
 * a page of its own does for the fences it has (`languagesIn`).
 */
export function readerPlugin({ languages } = {}) {
  const only = languages ? new Set(languages) : null;
  return {
    name: 'reader',
    setup(build) {
      build.onResolve({ filter: /^(?:node:)?(?:fs|url|path)$/ }, (a) => ({ path: SHIMS[a.path.replace(/^node:/, '')] }));
      build.onResolve({ filter: /^highlight\.js$/ }, () => ({ path: SHIMS.highlight }));
      build.onResolve({ filter: /^reader:(?:files|highlight)$/ }, (a) => ({ path: a.path.slice('reader:'.length), namespace: 'reader' }));
      build.onLoad({ filter: /^highlight$/, namespace: 'reader' }, () => ({ contents: otherLanguages(only), loader: 'js', resolveDir: ROOT }));
      build.onLoad({ filter: /^files$/, namespace: 'reader' }, () => {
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

/** The frame's scripts as one, each named, joined as they are, as they share its page. */
export function previewScriptsText() {
  return previewScripts().map(([address, file]) => `// ${address}\n${fs.readFileSync(file, 'utf8').replace(/\n*$/, '\n')}`).join(';\n');
}

/**
 * `entry`, a script of a page's own, bundled with what it imports of
 * reader's into one classic script, to be written into the page: with
 * highlight.js's common languages and `languages`, and nothing loaded
 * later. A review copy's (#68).
 */
export async function pageScript(entry, { languages = [], minify = true } = {}) {
  const { outputFiles } = await esbuild.build({
    entryPoints: [entry],
    write: false,
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    minify,
    // Its licences go with it, at its end.
    legalComments: 'eof',
    logLevel: 'warning',
    plugins: [readerPlugin({ languages })],
  });
  return outputFiles[0].text;
}

/** What the frame loads when it needs it, each as `[address, file]`. */
const lazyScripts = () => FEATURES.flatMap((f) => [f.lazy ?? []].flat()).map((file) => [addressOf(file), file]);

/**
 * Writes the bundle into `outdir`: the renderer, the frame's scripts and
 * stylesheet, and what it loads lazily. Returns the files written.
 */
export async function bundle({ outdir = path.join(ROOT, 'dist'), minify = false } = {}) {
  fs.mkdirSync(outdir, { recursive: true });
  // A chunk's name has its hash, so the last build's would stay beside it.
  fs.rmSync(path.join(outdir, 'highlight'), { recursive: true, force: true });
  const { metafile } = await esbuild.build({
    entryPoints: { reader: fileURLToPath(new URL('./entry.js', import.meta.url)) },
    outdir,
    chunkNames: 'highlight/[name]-[hash]',
    splitting: true,
    metafile: true,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify,
    legalComments: 'linked',
    logLevel: 'warning',
    plugins: [readerPlugin()],
  });
  const written = Object.keys(metafile.outputs).filter((f) => f.endsWith('.js')).map((f) => path.relative(outdir, f).split(path.sep).join('/')).sort((a, b) => (a === 'reader.js' ? -1 : b === 'reader.js' ? 1 : a.localeCompare(b)));
  // The frame's scripts share its page, as its <script>s do, so they're
  // joined as they are, each named.
  fs.writeFileSync(path.join(outdir, 'preview.js'), previewScriptsText());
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
