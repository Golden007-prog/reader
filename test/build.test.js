/**
 * The renderer in a browser (gh-202): `npm run build`'s bundle, imported as
 * a page would, draws every page of docs/ as reader does in Node.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundle, previewScripts } from '../build/index.js';
import * as node from '../build/entry.js';

const DOCS = new URL('../docs/', import.meta.url);
const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-build-'));
const written = await bundle({ outdir });
const browser = await import(pathToFileURL(path.join(outdir, 'reader.js')).href);
test.after(() => fs.rmSync(outdir, { recursive: true, force: true }));

test('the build writes the renderer, the frame\'s scripts and stylesheet, and what the frame loads lazily', () => {
  for (const f of ['reader.js', 'preview.js', 'preview.css', 'features/mermaid/vendor/mermaid.min.js', 'features/music/vendor/abcjs-basic-min.js']) {
    assert.ok(written.includes(f) && fs.existsSync(path.join(outdir, f)), f);
  }
  assert.deepEqual(Object.keys(browser).sort(), Object.keys(node).sort());
});

test('the renderer needs nothing of Node', () => {
  const js = fs.readFileSync(path.join(outdir, 'reader.js'), 'utf8');
  assert.doesNotMatch(js, /\bfrom\s*["']node:|\brequire\(["'](?:node:)?(?:fs|path|url|crypto|os)["']\)|\bprocess\.(?:env|cwd|argv)\b|\bimport\.meta\b/);
});

test("the frame's scripts are preview.html's, in its order, the features' where it says", () => {
  const js = fs.readFileSync(path.join(outdir, 'preview.js'), 'utf8');
  const names = [...js.matchAll(/^\/\/ (\S+)\n/gm)].map((m) => m[1]);
  assert.deepEqual(names, previewScripts().map(([address]) => address));
  assert.deepEqual(names.slice(0, 3), ['preview-api.js', 'spoken.js', 'tone.js']);
  assert.deepEqual(names.slice(-2), ['ink.js', 'preview.js']);
  assert.ok(names.includes('/features/tasks/preview.js'));
});

const pagesOfDocs = fs.readdirSync(DOCS).filter((f) => f.endsWith('.md')).sort();

test('docs has pages to draw', () => assert.ok(pagesOfDocs.length > 10));

for (const name of pagesOfDocs) {
  test(`docs/${name} is drawn the same in Node and from the bundle`, async () => {
    const src = fs.readFileSync(new URL(name, DOCS), 'utf8');
    await browser.ready(src);
    const read = (rel) => fs.readFileSync(new URL(rel, DOCS), 'utf8');
    for (const options of [{ file: name, read, now: 0 }, { file: name, read, now: 0, lines: true }, { file: name, read, now: 0, for: 'export' }]) {
      const a = node.render(src, options);
      const b = browser.render(src, options);
      assert.equal(b.body, a.body, `body, ${JSON.stringify(options.for ?? options.lines ?? '')}`);
      assert.equal(b.css, a.css, 'css');
      assert.equal(b.title, a.title, 'title');
    }
    assert.deepEqual(browser.pages(src, { file: name, read, now: 0 }), node.pages(src, { file: name, read, now: 0 }));
    if (node.isDeck(src)) assert.deepEqual(browser.slides(src, { file: name, read, now: 0 }), node.slides(src, { file: name, read, now: 0 }));
  });
}

// highlight.js's other languages are chunks of their own, loaded by `ready`.
const UNCOMMON = [
  'Haskell, and Elixir by its alias, in a list and a quote:',
  '',
  '```haskell',
  'main = putStrLn "hello"',
  '```',
  '',
  '- ```ex {numbers}',
  '  IO.puts("hi")',
  '  ```',
  '',
  '> ```erb',
  '> <%= @name %>',
  '> ```',
  '',
].join('\n');

test('the bundle carries only highlight.js\'s common languages, and loads the rest as a page needs them', async () => {
  assert.ok(written.some((f) => /^highlight\/haskell-\w+\.js$/.test(f)), 'haskell is a chunk of its own');
  assert.ok(!written.some((f) => /^highlight\/javascript-/.test(f)), 'javascript is in the bundle');
  const js = fs.readFileSync(path.join(outdir, 'reader.js'), 'utf8');
  assert.ok(js.length < 1.5e6, `reader.js is ${js.length} bytes`);
  const fresh = await import(`${pathToFileURL(path.join(outdir, 'reader.js')).href}?fresh`);
  assert.match(fresh.render(UNCOMMON).body, /<code class="language-haskell">main = putStrLn/, 'plain before it loads');
  await fresh.ready(UNCOMMON);
  assert.equal(fresh.render(UNCOMMON).body, node.render(UNCOMMON).body);
  assert.match(fresh.render(UNCOMMON).body, /class="hljs language-erb"><span class="language-xml">[^]*<span class="language-ruby">/, 'erb, with the ruby it embeds');
  await node.ready(UNCOMMON);
});
