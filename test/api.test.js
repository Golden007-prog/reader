/**
 * reader's public API (gh-318): each entry point `package.json` exports,
 * imported by its package name as another package would, with the names it
 * promises, and nothing else of reader's to be had.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const API = {
  'reader/render': ['FEATURES', 'makeRenderer', 'ready', 'render', 'titleOf'],
  'reader/export': ['exportHtml'],
  'reader/asides': ['STYLES', 'blankComments', 'declareReviewer', 'readAsides', 'readKey', 'writeAside'],
  'reader/build': ['bundle', 'readerPlugin'],
};

test('package.json exports the public API, and only it', () => {
  const { exports } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(exports).map((k) => `reader${k.slice(1)}`), Object.keys(API));
});

for (const [name, names] of Object.entries(API)) {
  test(`${name} is imported by its package name, with exactly ${names.join(', ')}`, async () => {
    const mod = await import(name);
    assert.deepEqual(Object.keys(mod).sort(), names);
    for (const n of names) assert.equal(typeof mod[n], n === 'FEATURES' || n === 'STYLES' ? 'object' : 'function', n);
  });
}

test('a path outside the exports can\'t be imported', async () => {
  for (const name of ['reader', 'reader/src/render.js', 'reader/features/asides/write.js', 'reader/api/render.js', 'reader/features/asides/api.js', 'reader/build/index.js', 'reader/package.json']) {
    await assert.rejects(import(name), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' }, name);
  }
});

test('the API draws a page, exports it, and writes an aside that reads back', async () => {
  const { render, titleOf, ready } = await import('reader/render');
  // In Node every language is there already: nothing to wait for.
  assert.equal(await ready('```haskell\nmain = pure ()\n```\n'), undefined);
  const { exportHtml } = await import('reader/export');
  const { declareReviewer, writeAside, readAsides, blankComments } = await import('reader/asides');
  assert.equal(blankComments('Said.\n<!-- unsaid -->\nSaid.\n'), 'Said.\n\nSaid.\n');

  const declared = declareReviewer('# A post\n\nThe lazy dog.\n', 'Maria');
  const { src } = writeAside(declared.src, { line: declared.src.split('\n').indexOf('The lazy dog.'), alias: declared.alias, words: 'lazy', text: 'Which dog?' });
  const [aside] = readAsides(src);
  assert.equal(aside.by.who.name, 'Maria');
  assert.equal(aside.select.text, 'lazy');
  assert.equal(aside.line, src.split('\n').indexOf('~à[lazy] Which dog?'));

  const { body } = render(src);
  assert.match(body, /Which dog\?/);
  assert.equal(titleOf({}, 'blog/my-post.md'), 'my-post');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-api-'));
  fs.writeFileSync(path.join(dir, 'my-post.md'), src);
  const content = { read: (rel) => ({ text: fs.readFileSync(path.join(dir, rel), 'utf8') }), statFile: (rel) => ({ abs: path.join(dir, rel) }) };
  const { name, html } = exportHtml(content, 'my-post.md');
  assert.equal(name, 'my-post.html');
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /Which dog\?/);
  fs.rmSync(dir, { recursive: true });
});
