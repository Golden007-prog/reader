// round-end.mjs: the end of a round, from the files. A day folder is written with
// tree(), the script run on it, and the index and items read back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { read, run, scratch, settings, tree } from './setup.mjs';

const SCRIPT = 'review-round/scripts/round-end.mjs';

const item = (n, title, reviewed, more = '') => [
  '---', `title: gh-${n} ${title}`, 'reviewer #: Ada', 'reviewer c: Claude', '---', '',
  '- [ ] Send to Claude', '', `# [${reviewed ? 'x' : ' '}] Review`, 'progress:[]', '', '## Changes', '', `Did gh-${n}.`, more, '',
].join('\n');

const index = ({ look = [], done = [], send = ' ' } = {}) => [
  '---', 'title: Review 2026-11-22', '---', '',
  'A batch.', '', `- [${send}] Send to Claude`, '',
  '## Please look', 'progress:[]', '', 'Start with the first.', '',
  ...look.flatMap(([n, t, s]) => [`### gh-${n} ${t}`, '', `- [ ] [Its file](gh-${n}/review.md), gh:acme/reader#${n}[gh-${n}]: ${s}.`, '']),
  '## Done, nothing to look at', 'progress:[]', '',
  ...done,
  '',
  '## [ ] Before merging', 'progress:[]', '', '- [ ] Then: push, open the PR, merge it.', '',
].join('\n');

function day(t, files) {
  const dir = scratch(t);
  const env = settings(dir);
  const at = tree(path.join(env.READER_MEETINGS, '2026-11-22'), files);
  return { env, at, go: () => run(SCRIPT, [at], env) };
}

test('an item whose file says Review is done is ticked and moved to Done, with its title', (t) => {
  const { at, go } = day(t, {
    'review.md': index({ look: [[21, 'Pages fold', 'waiting on your look'], [22, 'Cards wrap', 'waiting on Safari']] }),
    'gh-21/review.md': item(21, 'Pages fold', true),
    'gh-22/review.md': item(22, 'Cards wrap', false),
  });
  const r = go();
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /^done {2}gh-21: .*rewrite its line/m);
  const text = read(at, 'review.md');
  const [look, done] = text.split('## Done, nothing to look at');
  assert.doesNotMatch(look, /gh-21/);
  assert.match(look, /### gh-22 Cards wrap\n\n- \[ \] \[Its file\]\(gh-22\/review\.md\)/);
  assert.match(done, /^- \[x\] \[Its file\]\(gh-21\/review\.md\), gh:acme\/reader#21\[gh-21\] Pages fold\. waiting on your look\.$/m);
  // Nothing else moved, and no blank lines piled up where it was.
  assert.match(text, /## Before merging|## \[ \] Before merging/);
  assert.doesNotMatch(look, /\n\n\n/);
});

test('an item in Done whose Review is unticked again goes back to Please look, unticked, with what\'s new to fill', (t) => {
  const { at, go } = day(t, {
    'review.md': index({ done: ['- [x] [Its file](gh-21/review.md), gh:acme/reader#21[gh-21] Pages fold. Done: folds.', '- [x] gh:acme/reader#30[gh-30] A typo. Checked.'] }),
    'gh-21/review.md': item(21, 'Pages fold', false),
  });
  const r = go();
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /^back {2}gh-21:/m);
  const [look, done] = read(at, 'review.md').split('## Done, nothing to look at');
  assert.match(look, /### gh-21 Pages fold\n\n- \[ \] \[Its file\]\(gh-21\/review\.md\), gh:acme\/reader#21\[gh-21\]: <fill: what's new since it was done>\./);
  assert.doesNotMatch(done, /gh-21/);
  // A Done line with no file of its own is left alone.
  assert.match(done, /#30\[gh-30\] A typo/);
});

test('a second run changes nothing', (t) => {
  const { at, go } = day(t, {
    'review.md': index({ look: [[21, 'Pages fold', 'waiting']] }),
    'gh-21/review.md': item(21, 'Pages fold', true),
  });
  go();
  const once = read(at, 'review.md');
  const r = go();
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /^nothing to change$/m);
  assert.equal(read(at, 'review.md'), once);
});

test('a Send box is unticked once nothing in what it\'s about waits on the AI, and kept while something does', (t) => {
  const answered = item(21, 'Pages fold', false, '~# Why fold?\n~~c So a long page reads.').replace('- [ ] Send', '- [x] Send');
  const open = item(22, 'Cards wrap', false, '~# Why wrap?').replace('- [ ] Send', '- [x] Send');
  const { at, go } = day(t, {
    'review.md': index({ look: [[21, 'Pages fold', 'w'], [22, 'Cards wrap', 'w']], send: 'x' }),
    'gh-21/review.md': answered,
    'gh-22/review.md': open,
  });
  const r = go();
  assert.equal(r.status, 0, r.out);
  assert.match(read(at, 'gh-21/review.md'), /^- \[ \] Send to Claude$/m);
  assert.match(r.out, /^sent {2}2026-11-22\/gh-21\/review\.md:7: answered, unticked$/m);
  // gh-22's aside waits, so its box stays, and so does the day's, which is about everything.
  assert.match(read(at, 'gh-22/review.md'), /^- \[x\] Send to Claude$/m);
  assert.match(read(at, 'review.md'), /^- \[x\] Send to Claude$/m);
  assert.match(r.out, /^still 2026-11-22\/gh-22\/review\.md:7: 1 waiting/m);
  assert.match(r.out, /^still 2026-11-22\/review\.md:7: 1 waiting/m);
});

test('without a day folder it says how to run it', (t) => {
  const r = run(SCRIPT, [scratch(t)], settings(scratch(t)));
  assert.equal(r.status, 2);
  assert.match(r.out, /^usage: round-end\.mjs <day folder>/);
});
