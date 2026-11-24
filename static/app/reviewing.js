/**
 * Review copies (#68) from the file list: a document sent to a reviewer as
 * one HTML file that takes their asides (src/review.js), and the review
 * they send back, `story.<reviewer>.review`, brought in as
 * `story.<reviewer>.md`, a version of the document beside the one sent,
 * `story.sent-<date>.md`. Nothing is written into the document itself.
 *
 * A row's Review opens the form under the list's head: who it's for, a
 * reviewer the document declares or a new name, and a way to bring a
 * review back in, whichever copy it's of; and the copies of it still open,
 * each with a Close, after which no review of it is taken (#69).
 *
 * A review its copy's page sent back here (#69) marks the reviewed file's
 * row until it's opened in this browser (`newReview`).
 */

import { api } from './api.js';
import { saveFirst } from './saving.js';
import { toast } from './status.js';
import { exportReviewCopy } from './exporting.js';
import { loadTree, open, reveal } from './files.js';
import { state, remembered, remember } from './state.js';

const $ = (id) => document.getElementById(id);
let path = null;
let back = null;

/** The form, for sending `p` for review; the keyboard goes back to `from` when it closes. */
export async function openReview(p, from) {
  path = p;
  back = from ?? null;
  const form = $('reviewForm');
  $('reviewFor').textContent = `Send ${p.slice(p.lastIndexOf('/') + 1)} to`;
  $('reviewer').value = '';
  form.hidden = false;
  $('reviewer').focus();
  $('reviewCopies').replaceChildren();
  $('reviewCopies').hidden = true;
  try {
    const { reviewers, copies } = await api('GET', `/api/review-copy?path=${encodeURIComponent(p)}`);
    $('reviewers').replaceChildren(...reviewers.map((r) => Object.assign(document.createElement('option'), { value: r.name })));
    drawCopies(copies ?? []);
  } catch {
    $('reviewers').replaceChildren();
  }
}

const day = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** The copies of the form's document still open, each with its Close. */
function drawCopies(copies) {
  const list = $('reviewCopies');
  list.replaceChildren(...copies.map((c) => {
    const li = document.createElement('li');
    const said = document.createElement('span');
    said.textContent = [`${c.reviewer}'s, sent ${day(c.issued)}`, c.arrived ? `came back ${day(c.arrived)}` : c.reviewed ? 'brought back' : ''].filter(Boolean).join(', ');
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'ghost small', textContent: 'Close' });
    b.title = 'Take no more reviews of this copy, sent back or brought in';
    b.setAttribute('aria-label', `Close ${c.reviewer}'s copy, sent ${day(c.issued)}: take no more reviews of it`);
    b.addEventListener('click', () => closeCopy(c));
    li.append(said, b);
    return li;
  }));
  list.hidden = !copies.length;
}

async function closeCopy(c) {
  try {
    await api('POST', '/api/review-copy/close', { copy: c.copy });
    toast(`closed ${c.reviewer}'s copy: no more reviews of it are taken`);
    const { copies } = await api('GET', `/api/review-copy?path=${encodeURIComponent(path)}`);
    drawCopies(copies ?? []);
    if (!$('reviewCopies').hidden) $('reviewCopies').querySelector('button')?.focus();
    else $('reviewer').focus();
  } catch (err) {
    toast(`close: ${err.message}`, true);
  }
}

const SEEN = 'reader:review-seen:';

/** Whether the file `f` of the tree has a review sent back to it that this browser hasn't opened since. */
export function newReview(f) {
  return Boolean(f?.arrived) && (remembered(SEEN + f.path) ?? '') < f.arrived;
}

/** The file `f` opened: its review, if one came, seen. */
export function seeReview(f) {
  if (newReview(f)) remember(SEEN + f.path, f.arrived);
}

function closeReview() {
  $('reviewForm').hidden = true;
  if (back?.isConnected) back.focus();
}

async function send() {
  const reviewer = $('reviewer').value.trim();
  if (!reviewer) return toast('who is it for? Type their name', true);
  if (state.current?.path === path && !(await saveFirst())) return toast('not saved, so not sent', true);
  try {
    const { sent } = await exportReviewCopy(path, reviewer);
    closeReview();
    await loadTree();
    toast(`saved a review copy for ${reviewer}; what was sent is kept as ${sent}`);
  } catch (err) {
    toast(`review copy: ${err.message}`, true);
  }
}

/** Brings in the `.review` file `file`, as the server checks it, and opens what it wrote. */
export async function importReview(file) {
  try {
    let review;
    try {
      review = JSON.parse(await file.text());
    } catch {
      throw new Error(`${file.name} isn't a review`);
    }
    const out = await api('POST', '/api/review', { review });
    closeReview();
    await loadTree();
    reveal(out.path);
    await open(out.path);
    toast(`brought in ${file.name} as ${out.path}`);
  } catch (err) {
    toast(`review: ${err.message}`, true);
  }
}

export function setUpReviews() {
  const form = $('reviewForm');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    send();
  });
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    closeReview();
  });
  $('reviewClose').addEventListener('click', closeReview);
  const pick = $('reviewFile');
  $('reviewImport').addEventListener('click', () => pick.click());
  pick.addEventListener('change', () => {
    const [file] = pick.files;
    pick.value = '';
    if (file) importReview(file);
  });
}
