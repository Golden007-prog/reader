/**
 * The file list, a folder at a time, and opening and creating files.
 * versions.js works out which files are versions of which, and manage.js
 * branches, renames and deletes them. One level below the open file is its
 * outline (outline.js).
 */

import { el, state, remembered, remember, isSource, lockEditor } from './state.js';
import { api, exportUrl, contentUrl } from './api.js';
import { saveFirst, setConflict } from './saving.js';
import { exportDocument } from './exporting.js';
import { showPdf } from './pdf.js';
import { renderNow, showPreview, showEmpty } from './render.js';
import { scheduleGutter } from './lines.js';
import { paramsFor, writeAddress, writeHeading, clearAddress } from './address.js';
import { setSaveState, updateCounts, toast } from './status.js';
import { updatePresentable } from './deck.js';
import { openIn, listSeen, showList, toggleDrawer } from './modes.js';
import { folderView, filtered, findGroup, groupOf, hasFolder, dirOf, splitPath } from './versions.js';
import { branch, rename, trash, promote, merge, copyLiveLink } from './manage.js';
import { drawOutline, entryKey, pickKey } from './outline.js';
import { startToday } from './starting.js';
import { drawCopy } from './copying.js';
import { goToHeading } from './goto.js';
import { ICONS, icon } from './icons.js';
import { newReview, seeReview } from './reviewing.js';

const LONG_PRESS = 500;

export async function loadTree() {
  const { files, today: day, starts } = await api('GET', '/api/tree');
  state.files = files;
  state.today = day;
  state.starts = new Map((starts ?? []).map((s) => [s.dir, s]));
  drawTree();
}

/**
 * One folder at a time, its files by name and then the folders under it;
 * or one file's versions; or the open file's outline; or, while filtering,
 * every match in one flat list.
 */
export function drawTree() {
  // A name being edited stays put; the list is drawn again when it's done.
  if (el.sidebar.querySelector('.renaming')) return;
  // Redrawn under the keyboard (the list reloads when the window gets focus),
  // the row that had focus keeps it; one of a row's actions, found again by
  // its row and its kind (trash, export, ...), keeps it too.
  const at = el.files.contains(document.activeElement) ? document.activeElement : null;
  const kind = at?.matches('.row-action') ? [...at.classList].find((c) => c !== 'row-action') : null;
  const had = kind ? at.closest('li').querySelector(':scope > .entry, :scope > .file, :scope > .folder') : at;
  const same = had && (had.dataset.entry ? `.entry[data-entry="${CSS.escape(had.dataset.entry)}"]`
    : had.dataset.group ? `.group[data-group="${CSS.escape(had.dataset.group)}"]`
    : had.dataset.path ? `.file[data-path="${CSS.escape(had.dataset.path)}"]`
    : had.dataset.dir ? `.folder[data-dir="${CSS.escape(had.dataset.dir)}"]` : null);
  drawRows();
  const row = same && el.files.querySelector(same);
  // An action that's gone from its row leaves focus on the row.
  ((kind && row?.closest('li').querySelector(`.row-action.${CSS.escape(kind)}`)) || row)?.focus();
}

function drawRows() {
  const q = el.filter.value.trim().toLowerCase();
  while (!hasFolder(state.files, state.dir)) state.dir = dirOf(state.dir);
  if (state.group && !findGroup(state.files, state.dir, state.group)) state.group = null;
  el.files.replaceChildren();
  el.todayBtn.setAttribute('aria-pressed', String(state.todayShown));
  el.filesNote.textContent = '';
  if (!q) el.filesSays.textContent = '';
  // Today and a filter list from every folder, so where the list is (the
  // crumbs) gives way to what it found, which names the list too.
  if (state.todayShown || q) el.files.setAttribute('aria-labelledby', 'foundName');
  else el.files.removeAttribute('aria-labelledby');
  drawCrumbs(!q && !state.todayShown);
  drawStart();
  drawCopy();

  if (state.todayShown) return drawToday(q);
  if (q) {
    const rows = filtered(state.files, q);
    for (const row of rows) el.files.append(rowItem(row, { dir: row.dir }));
    return drawFound(`“${el.filter.value.trim()}” · ${count(rows.length, 'file') || 'no files'}`, 'Clear the filter', clearFilter);
  }
  if (state.outline && state.current?.type === 'md') return drawOutline();
  if (state.group) {
    const group = findGroup(state.files, state.dir, state.group);
    for (const v of group.versions) el.files.append(versionItem(group, v));
    return;
  }
  const { rows, folders } = folderView(state.files, state.dir);
  for (const row of rows) el.files.append(rowItem(row));
  for (const name of folders) el.files.append(folderItem(name));
}

/**
 * The files dated today, from every folder, as a filter's matches are listed,
 * each with its folder, and the filter narrows them further. Under them, the
 * series waiting for today's (src/dates.js), each to be started from here.
 * Nothing dated today, and none waiting, is said, rather than left an empty list.
 */
function drawToday(q) {
  const rows = filtered(state.files.filter((f) => f.date === state.today), q);
  for (const row of rows) {
    const li = rowItem(row, { dir: row.dir });
    li.querySelector('.file').setAttribute('aria-describedby', 'todayName filesKeys');
    el.files.append(li);
  }
  const waiting = [...state.starts.values()].filter((s) => s.waiting && (!q || s.from.toLowerCase().includes(q)))
    .sort((a, b) => a.dir.localeCompare(b.dir));
  if (waiting.length) {
    const head = Object.assign(document.createElement('li'), { className: 'files-head', textContent: "Start today's" });
    head.id = 'waitingName';
    el.files.append(head, ...waiting.map(waitingItem));
  }
  if (!rows.length && !waiting.length) el.filesNote.textContent = q ? `Nothing dated today matches “${q}”.` : 'Nothing is dated today.';
  const found = [count(rows.length, 'file'), waiting.length ? `${waiting.length} to start` : ''].filter(Boolean).join(', ');
  drawFound(['Today', q && `“${el.filter.value.trim()}”`, found || (q ? 'nothing' : 'nothing yet')].filter(Boolean).join(' · '), 'Leave Today', leaveToday);
}

/**
 * The filter typed in: the list drawn again, and what it found said, as it's
 * seen above the list, unless the list's own note says it already.
 */
export function filterTyped() {
  drawTree();
  const q = el.filter.value.trim();
  el.filesSays.textContent = q && !el.filesNote.textContent ? el.crumbs.querySelector('.found-name')?.textContent ?? '' : '';
}

const count = (n, what) => (n ? `${n} ${what}${n === 1 ? '' : 's'}` : '');

/**
 * In the crumbs' place, for a list drawn from every folder (Today, a filter):
 * what it found, and an × that goes back to the folder it was over.
 */
function drawFound(said, leave, onLeave) {
  el.crumbs.hidden = false;
  el.crumbs.classList.add('found');
  const name = Object.assign(document.createElement('span'), { id: 'foundName', className: 'found-name', textContent: said });
  const x = Object.assign(document.createElement('button'), { type: 'button', className: 'leave', title: leave });
  x.setAttribute('aria-label', leave);
  x.innerHTML = icon('close');
  x.addEventListener('click', onLeave);
  el.crumbs.replaceChildren(name, x);
}

/** The ×, with a filter typed: the filter cleared, and the folder listed again, the filter still to type in. */
function clearFilter() {
  el.filter.value = '';
  drawTree();
  el.filter.focus();
}

/** A series waiting for today's, by its folder and the file it'd start from, which starts it, and stays in Today. */
function waitingItem(start) {
  const li = document.createElement('li');
  const b = button('folder waiting', start.dir || state.rootName, `from ${splitPath(start.from).name}`);
  b.dataset.dir = start.dir;
  b.setAttribute('aria-describedby', 'waitingName filesKeys');
  b.title = `Start today's ${splitPath(start.to).name} from ${start.date}.`;
  b.insertAdjacentHTML('beforeend', `<span class="go">${icon('start-today')}</span>`);
  b.addEventListener('click', () => startToday(start.dir, b, { inToday: true }));
  li.append(b);
  return li;
}

function drawCrumbs(shown) {
  const parts = state.dir ? state.dir.split('/') : [];
  el.crumbs.hidden = !shown || (!parts.length && !state.group && !state.outline);
  el.crumbs.classList.remove('found');
  el.crumbs.replaceChildren();
  if (el.crumbs.hidden) return;
  const steps = [{ label: state.rootName, dir: '', group: null }];
  parts.forEach((part, i) => steps.push({ label: part, dir: parts.slice(0, i + 1).join('/'), group: null }));
  if (state.group) steps.push({ label: state.group, dir: state.dir, group: state.group });
  if (state.outline && state.current) steps.push({ label: splitPath(state.current.path).name.replace(/\.(md|markdown)$/i, '') });
  steps.forEach((s, i) => {
    if (i) el.crumbs.append(Object.assign(document.createElement('span'), { className: 'sep', textContent: '›' }));
    const b = document.createElement('button');
    b.textContent = s.label;
    if (i === steps.length - 1) b.setAttribute('aria-current', 'location');
    else b.addEventListener('click', () => go(s.dir, s.group));
    el.crumbs.append(b);
  });
}

function button(cls, name, sub) {
  const b = document.createElement('button');
  b.className = cls;
  // What the arrows, F2 and ⌘⌫ do here, read after the row's name.
  b.setAttribute('aria-describedby', 'filesKeys');
  const n = document.createElement('span');
  n.className = 'name';
  n.textContent = name;
  b.append(n);
  if (sub) {
    const s = document.createElement('span');
    s.className = 'sub';
    s.textContent = sub;
    b.append(s);
  }
  return b;
}

/** A row's mark that a review was sent back to one of `files`, not opened since (reviewing.js). */
function arrived(b, files) {
  if (!files.some(newReview)) return;
  const mark = document.createElement('span');
  mark.className = 'arrived';
  // A dot, its words for a screen reader and the pointer.
  mark.textContent = 'review in';
  mark.title = 'A review came back, not yet opened';
  // At the name's upper right: the two in a line of their own, over the row's sub.
  const name = b.querySelector('.name');
  const line = document.createElement('span');
  line.className = 'name-line';
  name.replaceWith(line);
  line.append(name, mark);
}

/** A file, or a file and its versions, which opens the main one. */
function rowItem(row, { dir = '' } = {}) {
  const li = document.createElement('li');
  if (row.kind === 'file') {
    const f = row.file;
    const b = button('file', row.name, [dir, f.type === 'pdf' ? 'pdf' : ''].filter(Boolean).join(' · '));
    arrived(b, [f]);
    fileButton(b, f.path);
    li.append(b, actions([
      f.type === 'md' && action('branch', 'Branch: copy as another version', () => branch(f.path)),
      f.type === 'md' && exportLink(f.path),
      trashAction(f.path),
    ]), outlineInto(f));
    return li;
  }
  const b = button('file group', row.name, [dir, `${row.versions.length} versions`].filter(Boolean).join(' · '));
  arrived(b, row.versions.map((v) => v.file));
  fileButton(b, row.opens.path);
  b.dataset.group = row.name;
  b.dataset.dir = row.dir;
  if (row.versions.some((v) => v.file.path === state.current?.path)) markNow(b);
  const into = action('into', `Versions of ${row.name}`, () => go(row.dir, row.name));
  into.textContent = '›';
  li.append(b, actions([
    row.opens.type === 'md' && action('branch', 'Branch: copy as another version', () => branch(row.opens.path)),
  ]), into);
  return li;
}

function versionItem(group, v) {
  const li = document.createElement('li');
  const when = new Date(v.file.mtime).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const b = button('file', v.variant || 'main', [when, v.file.type === 'pdf' ? 'pdf' : ''].filter(Boolean).join(' · '));
  arrived(b, [v.file]);
  fileButton(b, v.file.path);
  const md = v.file.type === 'md';
  li.append(b, actions([
    md && v.file.live?.live && action('link', `Copy the link to ${v.variant || 'this'}'s live review page, live until ${v.file.live.until}`, () => copyLiveLink(v.file.path)),
    md && v.variant && action('merge', `Merge ${v.variant} into the main version`, () => merge(v.file.path)),
    md && v.variant && action('promote', `Make ${v.variant} the main version`, () => promote(v.file.path, group.name)),
    md && action('branch', 'Branch: copy as another version', () => branch(v.file.path)),
    md && exportLink(v.file.path),
    trashAction(v.file.path),
  ]), outlineInto(v.file));
  return li;
}

/** Into the open file's outline, from its row. */
function outlineInto(f) {
  if (f.type !== 'md' || state.current?.path !== f.path) return '';
  const into = action('into', 'Outline', showOutline);
  into.textContent = '›';
  return into;
}

/** What can be done to a row, shown when it's hovered, focused or open. */
function actions(list) {
  const span = document.createElement('span');
  span.className = 'actions';
  span.append(...list.filter(Boolean));
  return span;
}

function folderItem(name) {
  const li = document.createElement('li');
  const dir = state.dir ? `${state.dir}/${name}` : name;
  const b = button('folder', name);
  b.dataset.dir = dir;
  b.addEventListener('click', () => go(dir, null));
  li.append(b);
  return li;
}

/**
 * Beside New, which makes a file from nothing, the button that makes today's
 * from the latest of the folder being shown, if that's a series of dated
 * files. Once today's is there, it opens that, as New does a file that's there.
 * Anywhere else it's gray, and not gone, so that New and the filter stay where
 * they are, and it can still say why: aria-disabled, as a disabled button would
 * have no tooltip or long press. In a file's outline the folder is still what
 * it's of, but Today and a file's versions list files that aren't what it'd
 * start from, so there it waits.
 */
function startNow() {
  return state.todayShown || state.group ? null : state.starts.get(state.dir);
}

function drawStart() {
  const start = startNow();
  const b = el.startBtn;
  const kind = start?.open ? 'open-today' : 'start-today';
  if (b.dataset.kind !== kind) b.innerHTML = icon(kind);
  b.dataset.kind = kind;
  b.setAttribute('aria-disabled', String(!start));
  b.setAttribute('aria-label', start?.open ? "Open today's" : "Start today's");
  if (start) b.title = start.open ? `Open today's, ${splitPath(start.open).name} (⌘⌥⇧N).` : `Start today's from ${start.date} (⌘⌥⇧N).`;
  else if (state.starts.has(state.dir)) b.title = "Start today's, back in the folder (⌘⌥⇧N).";
  else b.title = "Start today's, once this folder has a file with a date in its name (⌘⌥⇧N).";
}

/** Starts today's file in the folder being shown, or opens it if it's there. */
export function pressStart() {
  const start = startNow();
  if (!start) return;
  if (start.open) open(start.open);
  else startToday(state.dir, el.startBtn);
}

/** The two buttons have only an icon to go by, so a finger held on one says what a tooltip would. */
export function setUpSideIcons() {
  el.newBtn.innerHTML = icon('new-file');
  el.importBtn.innerHTML = icon('review');
  for (const b of [el.newBtn, el.startBtn, el.importBtn]) onLongPress(b, () => toast(b.title));
}

// A long press, one at a time.
const press = { timer: null, held: false };

/** A finger held on `b` says something, as a tooltip would, and doesn't press it. */
export function onLongPress(b, say) {
  const hold = () => {
    clearTimeout(press.timer);
    if (!press.held) say();
    press.held = true;
  };
  b.addEventListener('pointerdown', (e) => {
    press.held = false;
    clearTimeout(press.timer);
    if (e.pointerType === 'touch') press.timer = setTimeout(hold, LONG_PRESS);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(type, () => clearTimeout(press.timer));
  // A phone's own long press, which may get there first, is this one too.
  b.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    hold();
  });
  b.addEventListener('click', (e) => {
    if (!press.held) return;
    press.held = false;
    e.stopImmediatePropagation();
  }, { capture: true });
}

function fileButton(b, p) {
  b.dataset.path = p;
  b.title = `${p} (double-click to rename)`;
  if (state.current?.path === p) markNow(b);
  b.addEventListener('click', () => {
    if (state.current?.path !== p) open(p);
    else if (followFound(p)) drawTree();
  });
}

/**
 * A file picked from what Today or a filter found: the list is over its own
 * folder now, under them, so that leaving them lands where the file is.
 * Says whether it was.
 */
function followFound(p) {
  if (!state.todayShown && !el.filter.value.trim()) return false;
  const group = groupOf(state.files, p);
  state.dir = dirOf(p);
  state.group = group && group.opens.path !== p ? group.name : null;
  state.outline = false;
  remember(`reader:dir:${state.root}`, state.dir);
  return true;
}

/** The open file's row, or the row of versions it's one of; the list is drawn again whenever that changes. */
function markNow(b) {
  b.classList.add('now');
  b.setAttribute('aria-current', 'true');
}

/** Double-clicking a row's name edits it. */
export function onListDoubleClick(e) {
  const b = e.target.closest('.file');
  if (!b) return;
  e.preventDefault();
  rename(b.dataset.path, { group: b.dataset.group || null });
}

function action(cls, title, onClick) {
  const b = document.createElement('button');
  b.className = `row-action ${cls}`;
  if (ICONS[cls]) b.innerHTML = icon(cls);
  b.title = title;
  b.setAttribute('aria-label', title);
  b.addEventListener('click', onClick);
  return b;
}

/** A row's trash can; the open file's says its key. */
function trashAction(p) {
  const b = action('trash', 'Move to the trash', () => trash(p));
  if (state.current?.path === p) b.title = 'Move to the trash (⌘⌥⌫)';
  return b;
}

/** Show a folder, or one file's versions in it, or the open file's outline below them; and remember the folder. */
export function go(dir, group = null, { focus = true, outline = false } = {}) {
  const from = { dir: state.dir, group: state.group, outline: state.outline };
  state.dir = dir;
  state.group = group;
  state.outline = outline;
  state.todayShown = false;
  remember(`reader:dir:${state.root}`, dir);
  drawTree();
  if (!focus) return;
  if (outline) return (el.files.querySelector('.entry.at') || rows()[0])?.focus();
  // Going up lands on the folder or the file just left.
  const back = from.group && !group ? `.group[data-group="${CSS.escape(from.group)}"]`
    : childOn(dir, from.dir) ? `.folder[data-dir="${CSS.escape(childOn(dir, from.dir))}"]`
    : null;
  ((back && el.files.querySelector(back)) || el.files.querySelector('.now') || rowsIn(el.files)[0])?.focus();
}

/** The folder in `dir` that leads to `below`, if `below` is under it. */
function childOn(dir, below) {
  const prefix = dir ? `${dir}/` : '';
  if (below === dir || !below.startsWith(prefix)) return null;
  return prefix + below.slice(prefix.length).split('/')[0];
}

/** The open file's outline, below the folder or versions it's listed in. */
export function showOutline() {
  if (state.current?.type !== 'md') return;
  const group = groupOf(state.files, state.current.path);
  go(dirOf(state.current.path), group && group.opens.path !== state.current.path ? group.name : null, { outline: true });
}

/**
 * The Today button: the files dated today in the list, or, with them showing
 * already, back to the folder they were over. A list that can't be seen is
 * opened first, so the button never seems to do nothing, and pressed again
 * then it shows them rather than leaving them unseen.
 */
export function pressToday() {
  const seen = listSeen();
  if (state.todayShown && seen) return leaveToday();
  if (!seen) showList();
  el.filter.value = '';
  state.todayShown = true;
  drawTree();
  (el.files.querySelector('.now') || rowsIn(el.files)[0])?.focus();
}

/** Back out of Today, to the folder, versions or outline it was over. */
function leaveToday() {
  el.filter.value = '';
  go(state.dir, state.group, { outline: state.outline });
}

export function up() {
  if (state.todayShown) leaveToday();
  else if (state.outline) go(state.dir, state.group);
  else if (state.group) go(state.dir, null);
  else if (state.dir) go(dirOf(state.dir), null);
}

export function rememberedDir() {
  return remembered(`reader:dir:${state.root}`) || '';
}

/** Show the folder `p` is in, and its versions if it isn't the one its row opens. */
export function reveal(p) {
  // reader's own file, `$reader/…`, isn't in the list, so there's nowhere to show it (gh-263).
  if (isSource(p)) return;
  const group = groupOf(state.files, p);
  go(dirOf(p), group && group.opens.path !== p ? group.name : null, { focus: false });
}

/**
 * A link the preview was asked to follow, to a markdown file: opened here if
 * it's one of ours, at the heading its `#` names, if it names one (gh-244).
 * `href` is the link's address, or `#id` alone for the open file's own.
 */
export async function follow(href) {
  const root = new URL(contentUrl(''), location.href);
  const url = new URL(href, state.current ? new URL(contentUrl(state.current.path), root) : root);
  const p = url.origin === root.origin && url.pathname.startsWith(root.pathname)
    ? url.pathname.slice(root.pathname.length).split('/').map(decodeURIComponent).join('/')
    : null;
  // reader's own markdown, `$reader/…`, isn't listed, and the server says if it can't be read.
  const ours = isSource(p) ? /\.(md|markdown)$/i.test(p) : state.files.some((f) => f.path === p && f.type === 'md');
  if (!p || !ours) return toast(`no file ${p ?? url.pathname} here`, true);
  let id = '';
  try { id = decodeURIComponent(url.hash.slice(1)); } catch { /* not a heading's */ }
  if (p !== state.current?.path) {
    reveal(p);
    await open(p);
    if (p !== state.current?.path) return;
  }
  // The heading named in the address, as GitHub does, once it's gone to.
  if (id && await goToHeading(id)) writeHeading(id);
}

const rowsIn = (list) => [...list.querySelectorAll('.file, .folder, .entry')];
const rows = () => rowsIn(el.files);

/** Arrows move down the list; → goes into a folder, a file's versions or the open file's outline, ← back out. */
export function onListKey(e) {
  if (e.target.matches('input')) return;
  if (state.outline && pickKey(e)) return e.preventDefault();
  const at = document.activeElement;
  if (at?.matches('.entry') && entryKey(e, at)) return e.preventDefault();
  const list = rows();
  // From one of a row's actions, the arrows go on from its row.
  const i = list.indexOf(list.includes(at) ? at : at?.closest('li')?.querySelector('.file, .folder, .entry'));
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    list[Math.min(list.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  } else if (e.key === 'ArrowRight' && at?.matches('.folder, .group')) {
    e.preventDefault();
    go(at.dataset.dir, at.dataset.group || null);
  } else if (e.key === 'ArrowRight' && at?.matches('.file')) {
    e.preventDefault();
    (state.current?.path === at.dataset.path ? Promise.resolve() : open(at.dataset.path)).then(showOutline);
  } else if (e.key === 'F2' && at?.matches('.file')) {
    e.preventDefault();
    rename(at.dataset.path, { group: at.dataset.group || null });
  } else if (e.key === 'Backspace' && e.metaKey && at?.matches('.file:not(.group)')) {
    e.preventDefault();
    trash(at.dataset.path);
  } else if ((e.key === 'ArrowLeft' || e.key === 'Backspace') && !e.metaKey && (state.todayShown || !el.filter.value.trim()) && list.includes(at)) {
    e.preventDefault();
    up();
  }
}

/**
 * Saves the document as an HTML file, as it is on disk: what's unsaved is
 * saved first. The link itself leads to the file with nothing drawn in it.
 */
function exportLink(p) {
  const a = document.createElement('a');
  a.className = 'row-action export';
  a.href = exportUrl(p);
  a.download = '';
  a.title = 'Export as HTML';
  a.setAttribute('aria-label', `Export ${p} as HTML`);
  a.innerHTML = icon('export');
  a.addEventListener('click', async (e) => {
    e.preventDefault();
    if (state.current?.path === p && !(await saveFirst())) return toast('not saved, so not exported', true);
    try {
      await exportDocument(p);
    } catch (err) {
      toast(`export: ${err.message}`, true);
    }
  });
  return a;
}

export function visiblePaths() {
  return [...el.files.querySelectorAll('.file')].map((b) => b.dataset.path);
}

/** The files in the folder or versions shown, or that the outline is shown below. */
function listedPaths() {
  if (state.todayShown || !state.outline || el.filter.value.trim()) return visiblePaths();
  if (state.group) return findGroup(state.files, state.dir, state.group)?.versions.map((v) => v.file.path) ?? [];
  return folderView(state.files, state.dir).rows.map((r) => (r.kind === 'file' ? r.file.path : r.opens.path));
}

export function step(delta) {
  const paths = listedPaths();
  if (!paths.length) return;
  const i = paths.indexOf(state.current?.path);
  const next = paths[Math.min(paths.length - 1, Math.max(0, i + delta))];
  if (next && next !== state.current?.path) open(next);
}

export async function open(p) {
  const seq = ++state.openSeq;
  const kept = await saveFirst();
  if (seq !== state.openSeq) return;
  // Opening another file would put its text over edits that are nowhere else.
  if (!kept) return toast('not saved, so still open: reload it or overwrite it first', true);

  const entry = state.files.find((f) => f.path === p);
  const type = entry?.type || (/\.pdf$/i.test(p) ? 'pdf' : 'md');
  if (newReview(entry)) {
    seeReview(entry);
    drawTree();
  }
  setConflict(false);

  if (type === 'pdf') {
    state.current = { path: p, type, readOnly: isSource(p) };
    state.saved = '';
    el.editor.value = '';
    showPdf(p);
  } else {
    let file;
    try {
      file = await api('GET', `/api/file?path=${encodeURIComponent(p)}`);
    } catch (err) {
      return toast(err.message, true);
    }
    if (seq !== state.openSeq) return;
    state.current = { path: p, type, readOnly: isSource(p) };
    state.saved = file.text;
    state.mtime = file.mtime;
    state.worked = false;
    el.editor.value = file.text;
    el.editor.disabled = false;
    lockEditor();
    el.editor.scrollTop = 0;
    el.editor.setSelectionRange(0, 0);
    // A workbook opens in Work, slides in Edit, a document as last chosen.
    openIn(file.text);
    showPreview();
    renderNow({ resetScroll: true });
  }

  if (followFound(p)) {
  // The outline shown is the open file's, wherever it's listed.
  } else if (state.outline && type === 'md') {
    const group = groupOf(state.files, p);
    state.dir = dirOf(p);
    state.group = group && group.opens.path !== p ? group.name : null;
  } else state.outline = false;
  // The address keeps how the file is set to be seen while it's the one named.
  writeAddress(p, paramsFor(p));
  document.title = `${p} — ${state.rootName}`;
  el.crumb.textContent = p;
  el.copyPath.hidden = false;
  setSaveState('');
  updateCounts();
  scheduleGutter();
  updatePresentable();
  drawTree();
  el.files.querySelector('.file.now')?.scrollIntoView({ block: 'nearest' });
}

/** Leave nothing open, `msg` where the page was: the header, title, address and counts name no file. */
export function closeFile(msg) {
  state.current = null;
  state.saved = '';
  setConflict(false);
  el.editor.value = '';
  clearAddress();
  document.title = 'reader';
  el.crumb.textContent = '';
  el.copyPath.hidden = true;
  setSaveState('');
  updateCounts();
  scheduleGutter();
  updatePresentable();
  drawTree();
  showEmpty(msg);
}

/** A name no file has in the folder `prefix` says: `untitled.md`, then `untitled-2.md`. */
function untitled(prefix) {
  const taken = new Set(state.files.map((f) => f.path));
  let name = 'untitled.md';
  for (let n = 2; taken.has(prefix + name); n++) name = `untitled-${n}.md`;
  return name;
}

/** The New button: its form, or, shown already, away again. A list that can't be seen is opened first, the form in it. */
export function pressNew() {
  const seen = listSeen();
  if (!el.newForm.hidden && seen) {
    el.newForm.hidden = true;
    return;
  }
  if (!seen) showList();
  showNewForm();
}

/** The New form, filled in for a new file in the folder being shown. */
export function showNewForm() {
  const prefix = state.dir ? `${state.dir}/` : '';
  el.newForm.hidden = false;
  el.newName.value = `${prefix}${untitled(prefix)}`;
  el.newName.focus();
  el.newName.setSelectionRange(prefix.length, el.newName.value.length - 3);
}

export async function createFile(name) {
  try {
    const out = await api('POST', '/api/new', { name });
    el.newForm.hidden = true;
    await loadTree();
    reveal(out.path);
    await open(out.path);
    toggleDrawer(false);
    if (!out.created) toast(`${out.path} already exists — opened it`);
    el.editor.focus();
  } catch (err) {
    toast(err.message, true);
  }
}
