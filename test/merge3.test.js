/**
 * The three-way merge of lines (src/merge3.js): changes to different lines
 * are taken together; changes to the same lines are a conflict.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { merge3 } from '../src/merge3.js';

const BASE = ['# Part 1', '', 'The dog ran down the lane.', 'It was faster than the rain.', '', 'The end.', ''].join('\n');
const edit = (text, from, to) => {
  assert.ok(text.includes(from), from);
  return text.replace(from, to);
};

test('when only one side changed, its text is the merge', () => {
  const theirs = edit(BASE, 'the lane.', 'the lane!');
  assert.deepEqual(merge3(BASE, BASE, theirs), { text: theirs, conflicts: [] });
  assert.deepEqual(merge3(BASE, theirs, BASE), { text: theirs, conflicts: [] });
});

test('changes to different lines are taken together, an aside added and a word changed elsewhere', () => {
  const ours = edit(BASE, 'The end.', 'The end, for now.');
  const theirs = edit(BASE, 'the lane.\n', 'the lane!\n~m [ ] Which lane?\n');
  const { text, conflicts } = merge3(BASE, ours, theirs);
  assert.deepEqual(conflicts, []);
  assert.equal(text, edit(edit(BASE, 'The end.', 'The end, for now.'), 'the lane.\n', 'the lane!\n~m [ ] Which lane?\n'));
});

test('lines added and taken out on either side, apart, are all kept as they were changed', () => {
  const ours = edit(BASE, '# Part 1\n', '# Part 1\n\nA line at the top.\n');
  const theirs = edit(BASE, 'It was faster than the rain.\n', '');
  const { text, conflicts } = merge3(BASE, ours, theirs);
  assert.deepEqual(conflicts, []);
  assert.equal(text, edit(edit(BASE, '# Part 1\n', '# Part 1\n\nA line at the top.\n'), 'It was faster than the rain.\n', ''));
});

test('the same change on both sides is taken once', () => {
  const both = edit(BASE, 'The end.', 'The very end.');
  assert.deepEqual(merge3(BASE, both, both), { text: both, conflicts: [] });
});

test('different changes to the same line are a conflict, named in each side\'s lines, and the merge keeps ours', () => {
  const ours = edit(BASE, 'the rain.', 'the storm.');
  const theirs = edit(BASE, 'the rain.', 'the wind.');
  const { text, conflicts } = merge3(BASE, ours, theirs);
  assert.equal(text, ours);
  assert.deepEqual(conflicts, [{ base: [3, 4], ours: [3, 4], theirs: [3, 4] }]);
});

test('two sides adding different lines at the same place is a conflict', () => {
  const ours = edit(BASE, 'the lane.\n', 'the lane.\n~ Mine.\n');
  const theirs = edit(BASE, 'the lane.\n', 'the lane.\n~m [ ] Hers.\n');
  assert.equal(merge3(BASE, ours, theirs).conflicts.length, 1);
});

test('CRLF on our side is kept', () => {
  const ours = BASE.replace(/\n/g, '\r\n');
  const theirs = edit(BASE, 'The end.', 'The end!');
  const { text, conflicts } = merge3(BASE.replace(/\n/g, '\r\n'), ours, theirs);
  assert.deepEqual(conflicts, []);
  assert.equal(text, theirs.replace(/\n/g, '\r\n'));
});
