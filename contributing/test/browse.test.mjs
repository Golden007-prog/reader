// browse.mjs, checked without a browser. With --plan it says what it would do,
// a line for each run and each step, and starts nothing, so a test can read
// that. To add one: write the steps a review would, as `steps(t, [...])`, run
// `browse(t, file, stepsFile, '--browser', …, '--plan')`, and match the lines
// it prints, or its exit status for a mistake. What does need a browser, a
// click landing or a shot being taken, isn't tested here (gh-81's review).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { CONTRIBUTING, scratch } from './setup.mjs';

// The checkout these tests are in: browse.mjs needs one with bin/reader.js.
const REPO = path.resolve(CONTRIBUTING, '..');
const BROWSE = path.join(CONTRIBUTING, 'lib', 'browse.mjs');

// A note to browse, and `list` written as its steps file: { file, stepsFile }.
function steps(t, list) {
  const dir = scratch(t);
  const file = path.join(dir, 'note.md');
  fs.writeFileSync(file, '# A note\n');
  const stepsFile = path.join(dir, 'steps.json');
  fs.writeFileSync(stepsFile, JSON.stringify(list));
  return { file, stepsFile };
}

// browse.mjs run with these arguments: { status, out, lines }.
function browse(file, stepsFile, ...args) {
  const r = spawnSync(process.execPath, [BROWSE, file, '--steps', stepsFile, '--repo', REPO, ...args], { encoding: 'utf8', timeout: 20000 });
  const out = r.stdout + r.stderr;
  return { status: r.status, out, lines: out.trim().split('\n') };
}

test('without a file, its steps, or a checkout of reader, it says how to run it', (t) => {
  const { file, stepsFile } = steps(t, [{ click: '#x' }]);
  for (const args of [[BROWSE, '--steps', stepsFile, '--repo', REPO], [BROWSE, file, '--repo', REPO], [BROWSE, file, '--steps', stepsFile, '--repo', scratch(t)]]) {
    const r = spawnSync(process.execPath, args, { encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /^usage: browse\.mjs <file\.md> --steps <steps\.json> --repo <reader checkout>/);
  }
});

test('a browser or a theme it doesn\'t know is refused, naming what it does', (t) => {
  const { file, stepsFile } = steps(t, [{ click: '#x' }]);
  const odd = browse(file, stepsFile, '--browser', 'chrome', '--plan');
  assert.equal(odd.status, 2);
  assert.match(odd.out, /^--browser is one of chromium, firefox, webkit, safari, or all, not chrome$/m);
  const dim = browse(file, stepsFile, '--theme', 'dim', '--plan');
  assert.equal(dim.status, 2);
  assert.match(dim.out, /^--theme is one of light, dark, not dim$/m);
  assert.equal(browse(file, stepsFile, '--zoom', '9', '--plan').status, 2, '--zoom is from 1 to 4');
});

test('one browser is one run, Chromium unless it\'s named', (t) => {
  const { file, stepsFile } = steps(t, [{ click: '#x' }]);
  assert.deepEqual(browse(file, stepsFile, '--plan').lines.filter((l) => /^(run|skip)/.test(l)), ['run   Chromium']);
  assert.deepEqual(browse(file, stepsFile, '--browser', 'webkit', '--theme', 'dark', '--plan').lines.filter((l) => /^(run|skip)/.test(l)), ['run   WebKit, dark']);
});

test('--browser all and --theme light,dark are a run for each browser in each theme', (t) => {
  const { file, stepsFile } = steps(t, [{ click: '#x' }]);
  const { status, lines } = browse(file, stepsFile, '--browser', 'all', '--theme', 'light,dark', '--plan');
  assert.equal(status, 0);
  assert.deepEqual(lines.filter((l) => l.startsWith('run')), [
    'run   Chromium, light', 'run   Chromium, dark',
    'run   Firefox, light', 'run   Firefox, dark',
    'run   WebKit, light', 'run   WebKit, dark',
    'run   Safari Technology Preview, light', 'run   Safari Technology Preview, dark',
  ]);
  // A list names just those.
  assert.deepEqual(browse(file, stepsFile, '--browser', 'firefox,safari', '--plan').lines.filter((l) => l.startsWith('run')), [
    'run   Firefox', 'run   Safari Technology Preview',
  ]);
});

test('--zoom and --forced-colors are Playwright\'s: Safari is skipped among others, and refused alone', (t) => {
  const { file, stepsFile } = steps(t, [{ click: '#x' }]);
  const { status, lines } = browse(file, stepsFile, '--browser', 'chromium,safari', '--forced-colors', '--plan');
  assert.equal(status, 0);
  assert.deepEqual(lines.filter((l) => /^(run|skip)/.test(l)), [
    'run   Chromium',
    'skip  Safari Technology Preview: --zoom and --forced-colors are Playwright\'s, not Safari\'s',
  ]);
  const alone = browse(file, stepsFile, '--browser', 'safari', '--zoom', '2', '--plan');
  assert.equal(alone.status, 2);
  assert.match(alone.out, /^--zoom and --forced-colors are for Playwright's browsers, not safari$/m);
});

test('each step acts in the app, the page\'s frame with "frame": true, or the frame it names', (t) => {
  const { file, stepsFile } = steps(t, [
    { click: '#workBtn' },
    { wait: '.gm-doc', frame: true },
    { click: '.slide', frame: 'stage' },
    { work: true },
  ]);
  const { status, lines } = browse(file, stepsFile, '--plan');
  assert.equal(status, 0);
  assert.deepEqual(lines.filter((l) => l.startsWith('step')), [
    'step  1 click "#workBtn" in the app',
    'step  2 wait ".gm-doc" in #preview',
    'step  3 click ".slide" in #stage',
    'step  4 work in the app',
  ]);
});

test('a step naming no action, or two, stops it before anything starts', (t) => {
  for (const [list, said] of [
    [[{ click: '#x' }, { frame: true }], /^step 2 names no action; each is one of work, click, tap, drag, type, press, wait, until, eval, console, shot, sleep$/m],
    [[{ click: '#x', eval: '1' }], /^step 1 names more than one action, click and eval;/m],
  ]) {
    const { file, stepsFile } = steps(t, list);
    // Not --plan: it's refused before reader or a browser would start.
    const { status, out } = browse(file, stepsFile, '--browser', 'chromium');
    assert.equal(status, 2, out);
    assert.match(out, said);
    assert.doesNotMatch(out, /reader open at/);
  }
});

// A day folder of items, each { 'gh-N/steps-x.json': steps file, 'gh-N/try-x.md': text }.
function day(t, files) {
  const dir = scratch(t);
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), typeof body === 'string' ? body : JSON.stringify(body));
  }
  return dir;
}
const browseDay = (dir, ...args) => {
  const r = spawnSync(process.execPath, [BROWSE, '--day', dir, '--repo', REPO, ...args], { encoding: 'utf8', timeout: 20000 });
  const out = r.stdout + r.stderr;
  return { status: r.status, out, lines: out.trim().split('\n') };
};

test('a steps file that says how it\'s run needs no file and no options: it opens its try file, in its browsers and themes', (t) => {
  const dir = day(t, {
    'try-cards.md': '# Cards\n',
    'steps-cards.json': { try: 'try-cards.md', browser: 'chromium,webkit', theme: ['dark'], steps: [{ click: '#x' }] },
  });
  const r = spawnSync(process.execPath, [BROWSE, '--steps', path.join(dir, 'steps-cards.json'), '--repo', REPO, '--plan'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split('\n').filter((l) => /^(run|skip)/.test(l)), ['run   Chromium, dark', 'run   WebKit, dark']);
  // The command line wins.
  const over = spawnSync(process.execPath, [BROWSE, '--steps', path.join(dir, 'steps-cards.json'), '--repo', REPO, '--browser', 'firefox', '--plan'], { encoding: 'utf8' });
  assert.deepEqual(over.stdout.trim().split('\n').filter((l) => l.startsWith('run')), ['run   Firefox, dark']);
});

test('--day runs every steps file in the day as it says, Safari\'s together at the end', (t) => {
  const dir = day(t, {
    'gh-1/try-a.md': '# A\n',
    'gh-1/steps-a.json': { try: 'try-a.md', browser: 'chromium,safari', steps: [{ click: '#x' }] },
    'gh-2/try-b.md': '# B\n',
    'gh-2/steps.json': { try: 'try-b.md', browser: 'all', theme: 'light', steps: [{ wait: '.gm-doc', frame: true }] },
  });
  const { status, lines } = browseDay(dir, '--plan');
  assert.equal(status, 0, lines.join('\n'));
  assert.deepEqual(lines.filter((l) => /^(run|skip)/.test(l)), [
    'run   gh-1/steps-a.json: Chromium',
    'run   gh-2/steps.json: Chromium, light',
    'run   gh-2/steps.json: Firefox, light',
    'run   gh-2/steps.json: WebKit, light',
    'run   gh-1/steps-a.json: Safari Technology Preview',
    'run   gh-2/steps.json: Safari Technology Preview, light',
  ]);
});

test('--day lists a steps file that doesn\'t say its try file, or names one that isn\'t there, and exits 1 for it', (t) => {
  const dir = day(t, {
    'gh-1/steps-old.json': [{ click: '#x' }],
    'gh-2/steps.json': { try: 'try-gone.md', steps: [{ click: '#x' }] },
    'gh-3/try-c.md': '# C\n',
    'gh-3/steps.json': { try: 'try-c.md', zoom: 2, browser: 'safari,webkit', steps: [{ click: '#x' }] },
  });
  const plan = browseDay(dir, '--plan');
  assert.match(plan.out, /^skip {2}gh-1\/steps-old\.json: it doesn't say its try file;/m);
  assert.match(plan.out, /^skip {2}gh-2\/steps\.json: its try file, gh-2\/try-gone\.md, isn't there$/m);
  // A zoomed check is Playwright's: Safari is skipped, WebKit runs.
  assert.match(plan.out, /^run {3}gh-3\/steps\.json: WebKit$/m);
  assert.match(plan.out, /^skip {2}gh-3\/steps\.json: Safari Technology Preview: --zoom and --forced-colors/m);
  // Not --plan, with nothing runnable but what's skipped: it says so and fails, starting no browser.
  const only = day(t, { 'gh-1/steps-old.json': [{ click: '#x' }] });
  const r = browseDay(only);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /1 steps file couldn't be run, listed above/);
});

test('--day without a day folder says how to run it', (t) => {
  const r = browseDay(path.join(scratch(t), 'nowhere'));
  assert.equal(r.status, 2);
  assert.match(r.out, /browse\.mjs --day <day folder> --repo <reader checkout>/);
});
