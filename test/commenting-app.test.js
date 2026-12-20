import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { app, globals } from './dom.js';

// A branch in `mode: commenting` in reader's own Edit and Work: reader is the
// writer's own, so it's held to only on a review copy or a live page (gh-324),
// and here, even with who's writing declared as its reviewer, it's a file as
// any other.

mock.timers.enable({ apis: ['setTimeout'] });

const BRANCH = '---\nreviewer m: Maria\nmode: commenting\n---\n\n- [ ] A box.\n';
const window = globals(app());
globalThis.fetch = async (url) => {
  const ask = String(url);
  const out = ask.startsWith('/api/info') ? { name: 'notes', root: '/notes', writer: 'Maria' }
    : ask.startsWith('/api/tree') ? { files: [{ path: 'a.maria.md', type: 'md', mtime: 1 }] }
    : ask.startsWith('/api/render') ? { css: '', body: '<div class="gm-doc"><p>A</p></div>', title: 'A', deck: false }
    : { text: BRANCH, mtime: 1 };
  return { ok: true, json: async () => out };
};

const { el, state } = await import('../static/app/state.js');
const { applyEdit } = await import('../static/app/editing.js');
Object.defineProperty(el.preview, 'contentWindow', { value: { postMessage() {} } });
await import('../static/app/main.js');
const { open } = await import('../static/app/files.js');
const settled = async () => {
  for (let i = 0; i < 5; i++) await new Promise(setImmediate);
};
await settled();

test('in reader, a branch for commenting takes typing and ticks, even from who it declares a reviewer', async () => {
  await open('a.maria.md');
  await settled();
  assert.equal(state.writer, 'Maria');
  assert.equal(el.editor.readOnly, state.working, 'Edit takes typing');
  window.document.execCommand = () => false;
  applyEdit({ edits: [{ from: 5, to: 6, before: ['- [ ] A box.'], after: ['- [x] A box.'] }], undo: true });
  assert.equal(el.editor.value, BRANCH.replace('- [ ] A box.', '- [x] A box.'), 'ticked');
  applyEdit({ edits: [{ from: 5, to: 6, before: ['- [x] A box.'], after: ['- [x] A boxed.'] }] });
  assert.match(el.editor.value, /^- \[x\] A boxed\.$/m, 'its text changed');
  assert.doesNotMatch(window.document.body.textContent, /This branch is for commenting/, 'no toast');
});
