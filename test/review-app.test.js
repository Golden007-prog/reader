import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app, globals } from './dom.js';

// The writer's side of a review sent back (#69): the row of a file one came
// to says so until it's opened, and the review form closes a copy.

const window = globals(app());
const ARRIVED = '2026-11-23T20:00:00.000Z';
let copies = [{ copy: 'c'.repeat(22), reviewer: 'Maria', sent: 'story.sent-2026-11-23.md', issued: '2026-11-23T19:00:00.000Z', sends: true, reviewed: 'story.maria.md', arrived: ARRIVED }];
const posts = [];
globalThis.fetch = async (url, { method = 'GET', body } = {}) => {
  const ask = String(url);
  const said = body && JSON.parse(body);
  if (method === 'POST') posts.push({ ask, said });
  if (ask === '/api/review-copy/close') copies = copies.filter((c) => c.copy !== said.copy);
  const out = ask.startsWith('/api/info') ? { name: 'notes', root: '/notes' }
    : ask.startsWith('/api/tree') ? { today: '2026-11-23', starts: [], files: [
      { path: 'story.md', type: 'md', mtime: 1, date: null },
      { path: 'story.maria.md', type: 'md', mtime: 2, date: null, arrived: ARRIVED },
      { path: 'notes.md', type: 'md', mtime: 1, date: null },
    ] }
    : ask.startsWith('/api/review-copy/close') ? { copy: said.copy, open: false }
    : ask.startsWith('/api/review-copy') ? { reviewers: [{ alias: 'm', name: 'Maria' }], copies }
    : ask.startsWith('/api/render') ? { css: '', body: '<div class="gm-doc"></div>', title: 'A', deck: false }
    : { text: '# A\n', mtime: 1 };
  return { ok: true, json: async () => out };
};

const { el } = await import('../static/app/state.js');
Object.defineProperty(el.preview, 'contentWindow', { value: { postMessage() {} } });
await import('../static/app/main.js');
const { go, loadTree, open } = await import('../static/app/files.js');
const { openReview } = await import('../static/app/reviewing.js');
const settled = async () => {
  for (let i = 0; i < 5; i++) await new Promise(setImmediate);
};
await settled();

const marks = () => [...el.files.querySelectorAll('.arrived')].map((m) => m.closest('button').querySelector('.name').textContent);

test('the row of a file a review was sent back to says "review in" until it\'s opened here', async () => {
  window.localStorage.clear();
  await loadTree();
  go('', null, { focus: false });
  assert.deepEqual(marks(), ['story'], 'its versions\' row');
  go('', 'story', { focus: false });
  assert.deepEqual(marks(), ['maria']);
  await open('story.maria.md');
  await settled();
  assert.deepEqual(marks(), []);
  await loadTree();
  go('', null, { focus: false });
  assert.deepEqual(marks(), [], 'and stays seen');
});

test('the review form lists the copies still open, and Close takes no more reviews of one', async () => {
  await openReview('story.md');
  await settled();
  const list = window.document.getElementById('reviewCopies');
  assert.equal(list.hidden, false);
  const [row] = list.querySelectorAll('li');
  assert.match(row.textContent, /^Maria's, sent Nov 23, came back Nov 2[34]Close$/);
  const close = row.querySelector('button');
  assert.match(close.getAttribute('aria-label'), /^Close Maria's copy/);
  close.click();
  await settled();
  assert.deepEqual(posts.at(-1), { ask: '/api/review-copy/close', said: { copy: 'c'.repeat(22) } });
  assert.equal(list.hidden, true);
  assert.equal(window.document.activeElement, window.document.getElementById('reviewer'));
});
