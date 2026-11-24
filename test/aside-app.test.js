import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { app, globals } from './dom.js';

// An aside written from the page, as the app takes it (gh-320): the page
// is sent the file and who's writing, and the aside's edit is written,
// not the page worked, so a page past its time still saves it.
// (features/asides/composer.test.js has the composer itself.)

mock.timers.enable({ apis: ['setTimeout'] });

const window = globals(app());
globalThis.fetch = async (url) => {
  const ask = String(url);
  const out = ask.startsWith('/api/info') ? { name: 'notes', root: '/notes', writer: 'Josh' }
    : ask.startsWith('/api/tree') ? { files: [{ path: 'a.md', type: 'md', mtime: 1 }] }
    : ask.startsWith('/api/render') ? { css: '', body: '<div class="gm-doc"><p>A</p></div>', title: 'A', deck: false }
    : { text: '# A\n', mtime: 1 };
  return { ok: true, json: async () => out };
};

const { el, state } = await import('../static/app/state.js');
const { applyEdit } = await import('../static/app/editing.js');
const sent = [];
Object.defineProperty(el.preview, 'contentWindow', { value: { postMessage: (m) => sent.push(m) } });
await import('../static/app/main.js');
window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'ready' }, source: el.preview.contentWindow }));
const settled = () => new Promise(setImmediate);
await settled();
const renders = () => sent.filter((m) => m.type === 'render');

test('the page is drawn with the file as the editor holds it, and who\'s writing', () => {
  assert.ok(renders().length);
  const m = renders().at(-1);
  assert.equal(m.source, '# A\n');
  assert.equal(m.source, el.editor.value);
  assert.equal(m.writer, 'Josh');
});

test('an aside\'s edit is written without the page being worked; a box\'s still is', () => {
  // happy-dom has no execCommand, so the edit is made by setRangeText.
  window.document.execCommand = () => false;
  state.worked = false;
  applyEdit({ edits: [{ from: 0, to: 1, before: ['# A'], after: ['# A', '~ Mine.'] }], undo: true, worked: false });
  assert.equal(el.editor.value, '# A\n~ Mine.\n');
  assert.equal(state.worked, false);
  applyEdit({ edits: [{ from: 1, to: 2, before: ['~ Mine.'], after: ['~ [x] Mine.'] }], undo: true });
  assert.equal(state.worked, true);
});
