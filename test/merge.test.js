/**
 * Merging a branch into the file it's a branch of (#27, src/merge.js): all
 * of the branch but what was only for it, line by line with the main
 * version when that's changed since, and the branch to the trash.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContent } from '../src/content.js';
import { mergeInto } from '../src/merge.js';
import { createServer } from '../src/server.js';

const MAIN = `---
title: A story
reviewer m: Maria
---

The dog ran down the lane.
It was a fast dog, and a lazy one.

<!-- a note to myself: cut the ending -->

The end.
`;

const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

/** A folder with story.md and `names`, each a branch of it, as branching makes them. */
function folder(...names) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-merge-'));
  dirs.push(dir);
  fs.writeFileSync(path.join(dir, 'story.md'), MAIN);
  const content = createContent(dir);
  for (const n of names) content.branch('story.md', n);
  const file = (n) => path.join(dir, n);
  const edit = (n, from, to) => {
    const text = fs.readFileSync(file(n), 'utf8');
    assert.ok(text.includes(from), from);
    fs.writeFileSync(file(n), text.replace(from, to));
  };
  return { dir, content, file, edit, read: (n) => fs.readFileSync(file(n), 'utf8') };
}

test('a branch merges into its main version without what was only for it, and goes to the trash', () => {
  const { content, file, edit, read } = folder('story.draft.md');
  edit('story.draft.md', 'reviewer m: Maria\n', 'reviewer m: Maria\nmode: commenting\nlive-until: 2026-11-27\n');
  edit('story.draft.md', 'The end.\n', 'The end, for now.\n\n::: unmerged\nRead it once, then mark what drags.\n:::\n');
  edit('story.draft.md', 'a lazy one.\n', 'a lazy one.\n~m [ ] Which lane?\n');
  const out = mergeInto(content, 'story.draft.md');
  assert.equal(out.path, 'story.md');
  assert.equal(out.merged, 'story.draft.md');
  assert.equal(fs.existsSync(file('story.draft.md')), false, 'the branch is in the trash');
  assert.ok(fs.existsSync(path.join(content.trashRoot, out.trash)));
  assert.equal(read('story.md'), MAIN.replace('The end.', 'The end, for now.').replace('a lazy one.\n', 'a lazy one.\n~m [ ] Which lane?\n'),
    'its edits and asides, its comment kept, without its keys or its unmerged block');
  assert.throws(() => mergeInto(content, 'story.draft.md'), 'a branch merges once');
});

test('a branch whose main version has changed since is merged with it, line by line', () => {
  const { content, edit, read } = folder('story.draft.md');
  edit('story.md', 'down the lane.', 'down the long lane.');
  edit('story.draft.md', 'The end.', 'The end, for now.');
  mergeInto(content, 'story.draft.md');
  assert.equal(read('story.md'), MAIN.replace('down the lane.', 'down the long lane.').replace('The end.', 'The end, for now.'));
});

test('two branches of one file, changing different sentences, merge one after the other', () => {
  const { content, edit, read } = folder('story.jack.md', 'story.maria.md');
  edit('story.jack.md', 'down the lane.', 'down the lane!');
  edit('story.maria.md', 'The end.', 'The very end.');
  mergeInto(content, 'story.jack.md');
  mergeInto(content, 'story.maria.md');
  assert.equal(read('story.md'), MAIN.replace('down the lane.', 'down the lane!').replace('The end.', 'The very end.'));
});

test('a branch that changed the same line as its main version since is not merged, saying where, and stays', () => {
  const { content, file, edit } = folder('story.draft.md');
  edit('story.md', 'The end.', 'The end, at last.');
  edit('story.draft.md', 'The end.', 'The end, for now.');
  assert.throws(() => mergeInto(content, 'story.draft.md'), /story\.md and story\.draft\.md both changed line 11 of story\.md, so they can't be merged yet/);
  assert.ok(fs.existsSync(file('story.draft.md')));
});

test('only a branch merges, into a main version that is there', () => {
  const { content, file, edit } = folder('story.draft.md');
  assert.throws(() => mergeInto(content, 'story.md'), /doesn't say what it's a branch of/);
  edit('story.draft.md', 'branch-of: story.md@', 'branch-of: gone.md@');
  assert.throws(() => mergeInto(content, 'story.draft.md'), /gone\.md, which story\.draft\.md is a branch of, isn't there/);
  assert.ok(fs.existsSync(file('story.draft.md')));
});

test('POST /api/merge merges a branch, and says why it won\'t', async () => {
  const { dir, edit, read } = folder('story.draft.md');
  edit('story.draft.md', 'The end.', 'The end, for now.');
  const { server } = createServer({ root: dir, writer: 'Josh' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const post = (p) => fetch(`http://127.0.0.1:${server.address().port}/api/merge`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: p }) });
  try {
    const ok = await post('story.draft.md');
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).path, 'story.md');
    assert.match(read('story.md'), /The end, for now\./);
    const refused = await post('story.md');
    assert.ok(refused.status >= 400);
    assert.match((await refused.json()).error, /doesn't say what it's a branch of/);
  } finally {
    server.close();
  }
});
