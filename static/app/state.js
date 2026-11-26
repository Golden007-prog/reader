/**
 * What every part of the app shares: the page's elements, the open file and
 * what's known of it on disk, and the deck being presented.
 */

import { commentingAs } from './commenting.js';



const $ = (id) => document.getElementById(id);
export const el = {
  rootName: $('rootName'), crumb: $('crumb'), copyPath: $('copyPath'), copyFile: $('copyFile'), copyToday: $('copyToday'), saveState: $('saveState'),
  sidebarToggle: $('sidebarToggle'), helpToggle: $('helpToggle'), help: $('help'),
  version: $('version'), helpVersion: $('helpVersion'), theme: $('theme'),
  split: $('split'), sidebar: $('sidebar'), filter: $('filter'), files: $('files'),
  todayBtn: $('todayBtn'), filesNote: $('filesNote'), filesSays: $('filesSays'),
  newBtn: $('newBtn'), startBtn: $('startBtn'), importBtn: $('importBtn'), crumbs: $('crumbs'), newForm: $('newForm'), newName: $('newName'),
  preview: $('preview'), pdfView: $('pdfView'), empty: $('empty'),
  editor: $('editor'), gutter: $('gutter'), gutterToggle: $('gutterToggle'),
  conflict: $('conflict'), reloadBtn: $('reloadBtn'), overwriteBtn: $('overwriteBtn'),
  dirtyDot: $('dirtyDot'), counts: $('counts'), cursor: $('cursor'), measure: $('measure'), toast: $('toast'),
  workBtn: $('workBtn'), presentBtn: $('presentBtn'), presentWrap: $('presentWrap'), fitPop: $('fitPop'),
  pages: $('pages'), pageBack: $('pageBack'), pageNext: $('pageNext'), pageDots: $('pageDots'), pageCount: $('pageCount'), pageDone: $('pageDone'),
  goto: $('goto'), gotoInput: $('gotoInput'), gotoList: $('gotoList'),
  deck: $('deck'), stage: $('stage'), deckNotes: $('deckNotes'), deckBy: $('deckBy'), deckDone: $('deckDone'), deckCount: $('deckCount'), deckSays: $('deckSays'), bar: $('bar'),
  deckFoot: $('deckFoot'), deckBack: $('deckBack'), deckNext: $('deckNext'), deckLeave: $('deckLeave'), overview: $('overview'),
};

export const RENDER_DELAY = 100;
export const AUTOSAVE_DELAY = 1000;

export const state = {
  rootName: '',
  root: '',
  files: [],
  today: null,          // the date it is, by the server: which files Today lists
  dayStarts: 0,         // when the server's day starts, in minutes after midnight (`--day-starts`), for the page's Today (gh-269)
  writer: '',           // who's writing, the first word of `git config user.name`, for an aside written from the page (gh-320)
  starts: new Map(),    // the folders with a series of dated files, by the server, each by its folder: where today's is, or how to start it
  dir: '',              // the folder the file list shows
  group: null,          // or the versions of this file in it, by name
  todayShown: false,    // or, over those, the files dated today, wherever they are
  outline: false,       // or, below either, the open file's outline
  current: null,        // { path, type }
  saved: '',            // text as last written to / read from disk
  mtime: null,          // disk mtime that `saved` corresponds to
  conflict: false,
  worked: false,        // the unsaved edits include some the page's inputs made
  renderSeq: 0,         // drops out-of-order render responses
  openSeq: 0,           // drops superseded file opens
  saving: Promise.resolve(),
  previewReady: null,
  working: false,       // work mode: rendered full width, filled in but not edited
  anchors: null,        // { path, lines }: the line of each heading's id, by the file's last render
};

// The slides being presented, if any. See "presenting" below.
export const deck = {
  open: false,
  slides: [],           // [{ body, notes, line }]
  css: '',
  title: '',            // the deck's own, from its front matter or its file's name
  meta: {},
  end: null,            // when the talk should end, by its plan
  index: 0,
  reveal: 0,            // how many of this slide's steps are showing
  notes: false,         // the notes strip under the slide
  scale: 1,             // the slides' text size, by ⌘+ and ⌘−
  stageReady: null,
  channel: null,        // talks to the speaker view
  returnTo: null,       // what had focus before Present
};

/** What the app remembers between visits, `null` where storage can't be had. */
export function remembered(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

/** Remembers `value` at `key`, if storage can be had. */
export function remember(key, value) {
  try { localStorage.setItem(key, value); } catch { /* ignore */ }
}

/** Where a path is in reader's own folder, which the server reads in dev mode only, and never writes (gh-263). */
export const SOURCE = '$reader/';
export const isSource = (p) => typeof p === 'string' && p.startsWith(SOURCE);

/**
 * Whether the open file is read here, never written: reader's own, from
 * `$reader/` (gh-263). Set once, where a file is opened (files.js), and what
 * the editor, saving, the page's edits and the copy buttons all go by.
 */
export const readOnly = () => Boolean(state.current?.readOnly);

/**
 * Whether the open file is a branch for commenting that who's writing
 * reviews (commenting.js, gh-324): they add asides to it, and nothing else.
 */
export const commenting = () => state.current?.type === 'md' && Boolean(commentingAs(el.editor.value, state.writer));

/** The editor takes typing only in Edit, with no deck open, on a file that's written, and not by its reviewer while it's for commenting. */
export function lockEditor() {
  el.editor.readOnly = state.working || deck.open || readOnly() || commenting();
}

export const dirty = () => state.current?.type === 'md' && !readOnly() && el.editor.value !== state.saved;
