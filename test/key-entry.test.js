import test from 'node:test';
import assert from 'node:assert/strict';
import { readEntry } from '../features/key.js';

test('a key entry reads its name, colour and style, trimmed', () => {
  assert.deepEqual(readEntry('reviewer m:  Maria , teal , dotted '), { kind: 'reviewer', alias: 'm', name: 'Maria', color: 'teal', style: 'dotted' });
  assert.equal(readEntry('topic c:   '), null);
});

test('a key entry with a long run of spaces reads in time growing with its length', () => {
  const t = performance.now();
  readEntry(`topic a: x${' '.repeat(50000)}y`);
  readEntry(`topic a: x${' '.repeat(50000)}, y`);
  assert.ok(performance.now() - t < 100, 'took too long');
});
