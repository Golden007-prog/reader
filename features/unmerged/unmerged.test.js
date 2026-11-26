import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../src/render.js';
import { stripUnmerged } from './index.js';

const speaker = (src) => /<div class="gm-speaker">\n([\s\S]*?)<\/div>\n<div(?: class="gm-asides")?>/.exec(render(src).body)[1];

const DOC = 'Before.\n\n::: unmerged\n## Review instructions\n\nScore it **out of 5**.\n:::\n\nAfter.\n';

test('an unmerged block draws what is in it as usual, set apart', () => {
  const html = speaker(DOC);
  assert.match(html, /<aside class="unmerged" aria-label="Only in this branch: not merged">\n<h2[^>]*>Review instructions<\/h2>\n<p>Score it <strong>out of 5<\/strong>.<\/p>\n<\/aside>/);
  assert.match(html, /<p>Before.<\/p>/);
  assert.match(html, /<p>After.<\/p>/);
});

test('its other names are its styles, as on any ::: block', () => {
  assert.match(speaker('::: unmerged red\nHi.\n:::\n'), /<aside class="unmerged"[^>]*>\n<p[^>]*style="[^"]*color[^"]*"/);
});

test('stripUnmerged leaves out the blocks, fences and all, and one blank line where they were', () => {
  assert.equal(stripUnmerged(DOC), 'Before.\n\nAfter.\n');
  assert.equal(stripUnmerged('A.\n::: unmerged\n::: columns\nx\n+++\ny\n:::\n:::\nB.\n'), 'A.\nB.\n');
  assert.equal(stripUnmerged('```\n::: unmerged\n```\n'), '```\n::: unmerged\n```\n');
  assert.equal(stripUnmerged('::: red\nKept.\n:::\n'), '::: red\nKept.\n:::\n');
});
