/**
 * Review copies from the file list (gh-68): a
 * branch in `mode: commenting` is exported as a review copy, its row's
 * Export, and the copy a reviewer sends back as a file is imported here,
 * by the Import beside New, its asides taken into its branch
 * (src/review.js). Nothing is written but the branch.
 *
 * A review that came back, sent or imported, marks the branch's row until
 * it's opened in this browser (`newReview`).
 */

import { api } from './api.js';
import { toast } from './status.js';
import { el, state, remembered, remember } from './state.js';
import { loadTree, open, reveal } from './files.js';
import { saveFirst } from './saving.js';

const SEEN = 'reader:review-seen:';

/** Whether the file `f` of the tree has a review sent back to it that this browser hasn't opened since. */
export function newReview(f) {
  return Boolean(f?.arrived) && (remembered(SEEN + f.path) ?? '') < f.arrived;
}

/** The file `f` opened: its review, if one came, seen. */
export function seeReview(f) {
  if (newReview(f)) remember(SEEN + f.path, f.arrived);
}

/** Imports the review copy `file`, as the server checks it, and opens the branch it went into. */
export async function importCopy(file) {
  try {
    const html = await file.text();
    // The branch it goes into may be open, with edits not saved yet.
    if (state.current && !(await saveFirst())) throw new Error('not saved, so not imported');
    const out = await api('POST', '/api/import', { html });
    await loadTree();
    reveal(out.path);
    await open(out.path);
    const n = (k, one) => `${k} ${one}${k === 1 ? '' : 's'}`;
    const took = [out.asides && n(out.asides, 'aside'), out.answers && n(out.answers, 'answer')].filter(Boolean).join(' and ');
    toast(`took ${took || 'nothing'} from ${file.name} into ${out.path}`);
  } catch (err) {
    toast(`import: ${err.message}`, true);
  }
}

export function setUpReviews() {
  const pick = document.getElementById('importFile');
  el.importBtn.addEventListener('click', () => pick.click());
  pick.addEventListener('change', () => {
    const [file] = pick.files;
    pick.value = '';
    if (file) importCopy(file);
  });
}
