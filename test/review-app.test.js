import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app, globals } from './dom.js';

// The writer's side of a review sent back: the row of a branch one came to
// says so until it's opened, Import takes a copy sent back as a file, and a
// branch's row merges it.

const window = globals(app());
const ARRIVED = '2026-11-23T20:00:00.000Z';
const posts = [];
globalThis.fetch = async (url, { method = 'GET', body } = {}) => {
  const ask = String(url);
  const said = body && JSON.parse(body);
  if (method === 'POST') posts.push({ ask, said });
  const out = ask.startsWith('/api/info') ? { name: 'notes', root: '/notes' }
    : ask.startsWith('/api/tree') ? { today: '2026-11-23', starts: [], files: [
      { path: 'story.md', type: 'md', mtime: 1, date: null },
      { path: 'story.maria.md', type: 'md', mtime: 2, date: null, arrived: ARRIVED },
      { path: 'notes.md', type: 'md', mtime: 1, date: null },
    ] }
    : ask === '/api/import' ? { path: 'story.maria.md', copy: 'c'.repeat(22), asides: 2 }
    : ask === '/api/merge' ? { path: 'story.md', merged: 'story.maria.md', trash: 't' }
    : ask.startsWith('/api/render') ? { css: '', body: '<div class="gm-doc"></div>', title: 'A', deck: false }
    : { text: '# A\n', mtime: 1 };
  return { ok: true, json: async () => out };
};

const { el } = await import('../static/app/state.js');
Object.defineProperty(el.preview, 'contentWindow', { value: { postMessage() {} } });
await import('../static/app/main.js');
const { go, loadTree, open } = await import('../static/app/files.js');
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

test('Import, beside New, sends the picked review copy to be imported, and opens the branch it went into', async () => {
  const { importCopy } = await import('../static/app/reviewing.js');
  assert.equal(el.importBtn.getAttribute('aria-label'), 'Import a review copy');
  assert.match(el.importBtn.innerHTML, /<svg/);
  await importCopy({ name: 'story.maria.maria.review.html', text: async () => '<html>a copy</html>' });
  await settled();
  assert.deepEqual(posts.find((x) => x.ask === '/api/import'), { ask: '/api/import', said: { html: '<html>a copy</html>' } });
});

test('a version that is a branch can be merged from its row, beside the star', async () => {
  await loadTree();
  go('', 'story', { focus: false });
  const row = [...el.files.querySelectorAll('li')].find((li) => li.querySelector('.name')?.textContent === 'maria');
  const merge = row.querySelector('.row-action.merge');
  assert.equal(merge.getAttribute('aria-label'), 'Merge maria into the main version');
  assert.ok(merge.nextElementSibling.matches('.row-action.promote'));
  assert.equal(row.querySelector('.row-action.review'), null, 'no Send for review any more');
  merge.click();
  await settled();
  assert.deepEqual(posts.find((x) => x.ask === '/api/merge'), { ask: '/api/merge', said: { path: 'story.maria.md' } });
});
