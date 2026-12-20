// Drives reader in a browser through a list of steps, for a review's checks:
// clicks, taps, drags (touch or mouse), typing, waiting, and screenshots.
// Every step has a time limit, and the whole run has one, and whatever happens,
// even a failed step or Ctrl-C, the browser session, safaridriver and reader
// are ended. It runs the branch's own reader on a scratch copy of the file's
// folder, so nothing it clicks writes to a file that matters.
//
//   node browse.mjs <file.md> --steps <steps.json> --repo <reader checkout>
//        [--browser chromium|webkit|firefox|safari|all, or a list: chromium,safari]
//        [--theme light|dark|light,dark] [--phone] [--zoom 2] [--forced-colors] [--dev] [--out <dir>]
//        [--step-timeout 8000] [--timeout 120000] [--plan]
//
// --theme chooses reader's own Theme (static/theme.js) before the first step,
// so Safari gets it too, where Playwright's colorScheme doesn't reach, and the
// shots say it: <browser>-dark-<name>.png. Without it, it's the system's.
//
// More than one browser or theme (all is Chromium, Firefox, WebKit and Safari
// Technology Preview) runs the steps in each, one after another, each run on
// its own as one browser's would be. One that can't start, as Safari inside
// the sandbox, is said and skipped, and the rest still run. Then it writes
// <out>/index.md, a reader page with each shot under its name, a column for
// each browser, and a row of them for each theme. It exits 1 if a browser
// failed a step, and 4, for one browser, if it couldn't start.
//
// --zoom 2 lays the page out as the browser's 200% would: half the window, at
// twice the pixels. --forced-colors is the system's colours, as Windows' contrast
// themes give. Both are Playwright's, so not for safari. --dev starts reader in
// dev mode, so a `$reader/` link opens reader's own files (gh-263).
//
// safari is Safari Technology Preview, never the Safari you use: its own
// safaridriver and its own windows. Once only, it needs
//   "/Applications/Safari Technology Preview.app/Contents/MacOS/safaridriver" --enable
// and Develop > Allow Remote Automation in Safari Technology Preview.
// It can't run inside Claude Code's sandbox, where safaridriver can't listen.
//
// --plan says what it would do and starts nothing, no reader and no browser:
// a line for each run, `run   Chromium, dark` or `skip  …: why`, then a line
// for each step, `step  2 click "#x" in #preview`, where it acts, the app or a
// frame. Its tests read it (contributing/test/browse.test.mjs). Every step is
// checked before anything starts, with or without --plan: one that names no
// action, or more than one, stops it with 2.
//
// A steps file may also say how it's run, as an object with its steps under
// "steps", so it can be run again without the command that ran it:
//   { "try": "try-cards.md", "browser": "all", "theme": "light,dark",
//     "phone": false, "zoom": 1, "forced-colors": false, "dev": false, "steps": [ … ] }
// "try" is the file it opens, relative to the steps file, and the rest are the
// options above; what's given on the command line wins. Then
//   node browse.mjs --day <day folder> --repo <reader checkout> [--plan]
// runs every steps file in a day folder (steps*.json, anywhere in it) as it
// says, each one's shots and page in the shots/ beside it: Playwright's
// browsers first, then Safari's runs together at the end, after one warning.
// A steps file that doesn't say its try file is listed, and it exits 1.
//
// Steps are a JSON array, each one an object with one action. `frame: true`
// means inside the rendered page (#preview); without it, the app around it.
//   { "work": true }                          into Work, as a workbook opens
//   { "click": "#workBtn" }                   a mouse click
//   { "tap": ".cell", "frame": true }         a touch tap (a click in Safari)
//   { "drag": [".a", ".b"], "frame": true, "touch": true, "moves": 12 }
//   { "drag": [[10, 20], [200, 20]] }         from and to, as points on the screen
//   { "drag": [{ "at": "svg", "x": 0.4, "y": 0.4 }, { "at": "svg", "x": 0.75, "y": 0.4 },
//              { "at": "svg", "x": 0.75, "y": 0.75 }], "frame": true, "touch": true }
//      a place in an element, as fractions of its width and height from its top
//      left; a drag goes through every point given, in order
//   { "type": "walk", "into": "#filter" }     typing, into an element first if given
//   { "press": "Enter" }
//   { "wait": ".gm-doc", "frame": true }      until it's there
//   { "until": "document.title !== ''", "frame": true }   until it's true
//   { "eval": "document.querySelectorAll('.done').length", "frame": true }  prints it
//   { "console": true }                       the console's errors since the last, from the app and its frames (not Safari)
//   { "shot": "after-drag" }                  <out>/<browser>[-phone][-zoom2][-forced]-<name>.png
//   { "sleep": 300 }
// Each step may also have "timeout" in ms. It stops at the first step that fails,
// takes a shot named failed, and exits 1.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';

const STP = '/Applications/Safari Technology Preview.app/Contents/MacOS/safaridriver';
const BROWSERS = ['chromium', 'firefox', 'webkit', 'safari'];
const NAMES = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit', safari: 'Safari Technology Preview' };
const THEMES = ['light', 'dark'];
// A run that couldn't start: its browser, or reader, never got as far as a step.
const NOT_STARTED = 4;
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };
// How a run is seen, which a steps file can say for itself and the command line overrides.
const RUN_KEYS = ['browser', 'theme', 'phone', 'zoom', 'forced-colors', 'dev'];
const RUN_DEFAULTS = { browser: 'chromium', theme: undefined, phone: false, zoom: '1', 'forced-colors': false, dev: false };

/**
 * A steps file: a list of steps, or an object saying how it's run, which
 * --day needs, its try file relative to it:
 *   { "try": "try-cards.md", "browser": "all", "theme": "light,dark",
 *     "phone": false, "zoom": 1, "forced-colors": false, "dev": false, "steps": [...] }
 * -> { steps, try, run }, `try` resolved, `run` only the keys it gave; steps
 * null when it's neither.
 */
function stepsFile(p) {
  const read = JSON.parse(fs.readFileSync(p, 'utf8'));
  if (Array.isArray(read)) return { steps: read, try: null, run: {} };
  if (!read || typeof read !== 'object' || !Array.isArray(read.steps)) return { steps: null, try: null, run: {} };
  const run = {};
  for (const k of RUN_KEYS) {
    if (read[k] == null) continue;
    run[k] = Array.isArray(read[k]) ? read[k].join(',') : typeof read[k] === 'boolean' ? read[k] : String(read[k]);
  }
  return { steps: read.steps, try: typeof read.try === 'string' ? path.resolve(path.dirname(p), read.try) : null, run };
}

const USAGE = `usage: browse.mjs <file.md> --steps <steps.json> --repo <reader checkout> [--browser chromium|webkit|firefox|safari|all] [--theme light|dark|light,dark] [--phone] [--zoom 2] [--forced-colors] [--dev] [--out <dir>] [--plan]
       browse.mjs --steps <steps.json> --repo <reader checkout> …, when the steps file names its try file
       browse.mjs --day <day folder> --repo <reader checkout> [--plan]`;

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    steps: { type: 'string' },
    day: { type: 'string' },
    repo: { type: 'string', default: process.cwd() },
    // No defaults for how it's seen: what isn't given comes from the steps file, then RUN_DEFAULTS.
    browser: { type: 'string' },
    theme: { type: 'string' },
    phone: { type: 'boolean' },
    zoom: { type: 'string' },
    'forced-colors': { type: 'boolean' },
    dev: { type: 'boolean' },
    out: { type: 'string', default: 'shots' },
    'step-timeout': { type: 'string', default: '8000' },
    timeout: { type: 'string', default: '120000' },
    plan: { type: 'boolean', default: false },
  },
});
const repo = path.resolve(opt.repo);
if (opt.day) await runDay();
// A steps file may say how it's run (stepsFile), and the command line overrides it.
const spec = opt.steps && fs.existsSync(opt.steps) ? stepsFile(opt.steps) : null;
for (const k of RUN_KEYS) opt[k] ??= spec?.run[k] ?? RUN_DEFAULTS[k];
const file = positionals[0] ? path.resolve(positionals[0]) : spec?.try ?? null;
if (!file || !opt.steps || !fs.existsSync(path.join(repo, 'bin/reader.js'))) {
  console.error(USAGE);
  process.exit(2);
}
const browsers = opt.browser === 'all' ? BROWSERS : opt.browser.split(',');
const themes = opt.theme ? opt.theme.split(',') : [null];
// The same, for the shots page's defaults, where `browsers` and `themes` are its own.
const runBrowsers = browsers;
const runThemes = themes;
for (const [what, asked, known] of [['--browser', browsers, BROWSERS], ['--theme', themes.filter(Boolean), THEMES]]) {
  const odd = asked.filter((a) => !known.includes(a));
  if (odd.length) {
    console.error(`${what} is one of ${known.join(', ')}${what === '--browser' ? ', or all' : ''}, not ${odd.join(', ')}`);
    process.exit(2);
  }
}
if (!spec.steps) {
  console.error(`${opt.steps} is neither a list of steps nor { "steps": [...] } with how it's run`);
  process.exit(2);
}
const steps = spec.steps;
const ACTIONS = ['work', 'click', 'tap', 'drag', 'type', 'press', 'wait', 'until', 'eval', 'console', 'shot', 'sleep'];
// Each step names one action, checked before anything starts.
for (const [i, s] of steps.entries()) {
  const acts = ACTIONS.filter((a) => s && typeof s === 'object' && a in s);
  if (acts.length !== 1) {
    console.error(`step ${i + 1} ${acts.length ? `names more than one action, ${acts.join(' and ')}` : 'names no action'}; each is one of ${ACTIONS.join(', ')}`);
    process.exit(2);
  }
}
const STEP_MS = Number(opt['step-timeout']);
const zoom = Number(opt.zoom);
if (!(zoom >= 1 && zoom <= 4)) {
  console.error(`--zoom is from 1 to 4, not ${opt.zoom}`);
  process.exit(2);
}
if (opt.browser === 'safari' && (zoom !== 1 || opt['forced-colors'])) {
  console.error('--zoom and --forced-colors are for Playwright\'s browsers, not safari');
  process.exit(2);
}
if (opt.plan) plan();
if (browsers.length > 1 || themes.length > 1) await runEach();
const label = labelOf(opt.browser, opt.theme);
fs.mkdirSync(opt.out, { recursive: true });

/** What a run's shots are named with: its browser, how it's seen, and its theme. */
function labelOf(browser, theme, f = opt) {
  const z = Number(f.zoom ?? 1);
  return `${browser}${f.phone ? '-phone' : ''}${z !== 1 ? `-zoom${f.zoom}` : ''}${f['forced-colors'] ? '-forced' : ''}${theme ? `-${theme}` : ''}`;
}

/** The element a step acts in: the app, null; `"frame": true`, the page's #preview; a name, that frame, `"frame": "stage"` for Present's. */
function frameOf(s) {
  if (!s?.frame) return null;
  return typeof s.frame === 'string' ? `#${s.frame}` : '#preview';
}

/** Each run asked for, a browser in a theme, and why it's skipped, if it is. */
function runsOf() {
  return browsers.flatMap((browser) => themes.map((theme) => ({
    browser,
    theme,
    name: `${NAMES[browser]}${theme ? `, ${theme}` : ''}`,
    skip: browser === 'safari' && (zoom !== 1 || opt['forced-colors']) ? "--zoom and --forced-colors are Playwright's, not Safari's" : null,
  })));
}

/** --plan: what it would do, starting nothing; then it exits. */
function plan() {
  for (const r of runsOf()) console.log(r.skip ? `skip  ${r.name}: ${r.skip}` : `run   ${r.name}`);
  for (const [i, s] of steps.entries()) {
    const act = ACTIONS.find((a) => a in s);
    console.log(`step  ${i + 1} ${act}${act === 'work' ? '' : ` ${JSON.stringify(s[act])}`} in ${frameOf(s) ?? 'the app'}`);
  }
  process.exit(0);
}

/**
 * Each browser and theme asked for, a run of this script each, one after
 * another, then the page of their shots; it exits as they went.
 */
async function runEach() {
  const self = new URL(import.meta.url).pathname;
  const passOn = ['--steps', opt.steps, '--repo', repo, '--out', opt.out, '--step-timeout', opt['step-timeout'], '--timeout', opt.timeout,
    ...(opt.phone ? ['--phone'] : []), ...(zoom !== 1 ? ['--zoom', opt.zoom] : []), ...(opt['forced-colors'] ? ['--forced-colors'] : []), ...(opt.dev ? ['--dev'] : [])];
  const outcome = new Map();
  for (const { browser, theme, name: run, skip } of runsOf()) {
    if (skip) {
      console.log(`skip  ${run}: ${skip}`);
      outcome.set(`${browser} ${theme}`, 'skipped: not for Safari');
      continue;
    }
    console.log(`----  ${run}`);
    const { status } = spawnSync(process.execPath, [self, file, ...passOn, '--browser', browser, ...(theme ? ['--theme', theme] : [])], { stdio: 'inherit' });
    const how = status === 0 ? 'ok' : status === NOT_STARTED ? "skipped: it couldn't start" : 'failed a step';
    if (status === NOT_STARTED) console.log(`skip  ${run}: it couldn't start, so the others ran without it`);
    outcome.set(`${browser} ${theme}`, how);
  }
  const page = path.join(opt.out, 'index.md');
  fs.mkdirSync(opt.out, { recursive: true });
  fs.writeFileSync(page, shotsPage(outcome));
  console.log(`page  ${page}`);
  const failed = [...outcome.values()].some((how) => how === 'failed a step');
  process.exit(failed ? 1 : 0);
}

/** The reader page of every run's shots: each shot by its name, a column to a browser, a row of them to a theme. */
function shotsPage(outcome, { tryFile = file, stepsPath = opt.steps, list = steps, out = opt.out, browsers = runBrowsers, themes = runThemes, f = opt } = {}) {
  const names = [...new Set([...list.filter((s) => 'shot' in s).map((s) => String(s.shot)), 'failed'])];
  const has = (browser, theme, name) => fs.existsSync(path.join(out, `${labelOf(browser, theme, f)}-${name}.png`));
  const lines = ['---', `title: Shots of ${path.basename(tryFile)}`, '---', ''];
  lines.push(`Steps: \`${path.basename(stepsPath)}\`.`);
  for (const theme of themes) {
    for (const browser of browsers) lines.push(`- ${NAMES[browser]}${theme ? `, ${theme}` : ''}: ${outcome.get(`${browser} ${theme}`)}`);
  }
  for (const name of names) {
    if (!browsers.some((b) => themes.some((t) => has(b, t, name)))) continue;
    lines.push('', `## ${name}`);
    for (const theme of themes) {
      if (theme) lines.push('', `### ${theme[0].toUpperCase()}${theme.slice(1)}`);
      lines.push('', '::: columns');
      for (const browser of browsers) {
        const shot = `${labelOf(browser, theme, f)}-${name}.png`;
        lines.push(`+++ ${NAMES[browser]}`, has(browser, theme, name)
          ? `![${NAMES[browser]}${theme ? `, ${theme}` : ''}: ${name}](${shot})`
          : `No shot: ${outcome.get(`${browser} ${theme}`) ?? 'not run'}.`);
      }
      lines.push(':::');
    }
  }
  return `${lines.join('\n')}\n`;
}

/**
 * --day <day folder>: every steps file in it that says its try file (stepsFile),
 * run as it says, so a day's checks are re-run with one command. Playwright's
 * browsers go first, then every Safari run together at the end, as Safari
 * takes the front: warnSafari warns once for runs back to back. Each steps
 * file's shots go in shots/ beside it, with its page, index.md, or
 * index-<what>.md when two share the folder. A steps file that doesn't say
 * how it's run is listed, and makes it exit 1, as a check that can't be re-run
 * shouldn't pass unseen. --plan lists the runs and starts nothing.
 */
async function runDay() {
  const day = path.resolve(opt.day);
  if (!fs.existsSync(day) || !fs.existsSync(path.join(repo, 'bin/reader.js'))) {
    console.error(USAGE);
    process.exit(2);
  }
  const rel = (p) => path.relative(day, p).split(path.sep).join('/');
  const found = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (/^(\..*|shots|node_modules)$/.test(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/^steps.*\.json$/.test(e.name)) found.push(p);
    }
  })(day);
  found.sort();
  const checks = [];
  const unrun = [];
  for (const p of found) {
    let spec;
    try { spec = stepsFile(p); } catch (e) { unrun.push(`${rel(p)}: ${e.message}`); continue; }
    if (!spec.steps) { unrun.push(`${rel(p)}: it's neither a list of steps nor { "steps": [...] }`); continue; }
    if (!spec.try) { unrun.push(`${rel(p)}: it doesn't say its try file; write it as { "try": "try-<what>.md", "browser": "all", "steps": [...] }`); continue; }
    if (!fs.existsSync(spec.try)) { unrun.push(`${rel(p)}: its try file, ${rel(spec.try)}, isn't there`); continue; }
    const f = { ...RUN_DEFAULTS, ...spec.run };
    const bs = f.browser === 'all' ? BROWSERS : f.browser.split(',');
    const ts = f.theme ? f.theme.split(',') : [null];
    const odd = [...bs.filter((b) => !BROWSERS.includes(b)), ...ts.filter((t) => t && !THEMES.includes(t))];
    if (odd.length) { unrun.push(`${rel(p)}: it names ${odd.join(', ')}, which isn't a browser or theme browse knows`); continue; }
    checks.push({ p, spec, f, bs, ts, out: path.join(path.dirname(p), 'shots'), outcome: new Map() });
  }
  const sharing = new Map();
  for (const c of checks) sharing.set(c.out, (sharing.get(c.out) ?? 0) + 1);
  for (const c of checks) {
    const what = path.basename(c.p, '.json').replace(/^steps-?/, '') || 'steps';
    c.page = path.join(c.out, sharing.get(c.out) > 1 ? `index-${what}.md` : 'index.md');
  }
  const runs = checks.flatMap((c) => c.bs.flatMap((browser) => c.ts.map((theme) => ({
    c,
    browser,
    theme,
    name: `${rel(c.p)}: ${NAMES[browser]}${theme ? `, ${theme}` : ''}`,
    skip: browser === 'safari' && (Number(c.f.zoom) !== 1 || c.f['forced-colors']) ? "--zoom and --forced-colors are Playwright's, not Safari's" : null,
  }))));
  // Safari's last, together; the sort is stable, so each keeps its order.
  runs.sort((a, b) => (a.browser === 'safari') - (b.browser === 'safari'));
  for (const u of unrun) console.log(`skip  ${u}`);
  if (opt.plan) {
    for (const r of runs) console.log(r.skip ? `skip  ${r.name}: ${r.skip}` : `run   ${r.name}`);
    process.exit(0);
  }
  const self = new URL(import.meta.url).pathname;
  for (const r of runs) {
    const key = `${r.browser} ${r.theme}`;
    if (r.skip) {
      console.log(`skip  ${r.name}: ${r.skip}`);
      r.c.outcome.set(key, 'skipped: not for Safari');
      continue;
    }
    console.log(`----  ${r.name}`);
    const { status } = spawnSync(process.execPath, [self, '--steps', r.c.p, '--repo', repo, '--out', r.c.out, '--browser', r.browser,
      ...(r.theme ? ['--theme', r.theme] : []), '--step-timeout', opt['step-timeout'], '--timeout', opt.timeout], { stdio: 'inherit' });
    r.c.outcome.set(key, status === 0 ? 'ok' : status === NOT_STARTED ? "skipped: it couldn't start" : 'failed a step');
  }
  let failed = unrun.length > 0;
  for (const c of checks) {
    fs.mkdirSync(c.out, { recursive: true });
    fs.writeFileSync(c.page, shotsPage(c.outcome, { tryFile: c.spec.try, stepsPath: c.p, list: c.spec.steps, out: c.out, browsers: c.bs, themes: c.ts, f: c.f }));
    const bad = [...c.outcome.values()].some((how) => how === 'failed a step');
    failed ||= bad;
    console.log(`${bad ? 'FAIL' : 'ok  '}  ${rel(c.p)}: ${[...c.outcome].map(([k, how]) => `${k.replace(/ (null|undefined)$/, '')} ${how}`).join('; ')}; page ${rel(c.page)}`);
  }
  if (unrun.length) console.log(`${unrun.length} steps file${unrun.length > 1 ? 's' : ''} couldn't be run, listed above`);
  process.exit(failed ? 1 : 0);
}

// Everything to end, last started first. end() runs each once, whatever fails.
const enders = [];
let ending = null;
function end() {
  ending ??= (async () => {
    for (const e of enders.reverse()) {
      await Promise.race([Promise.resolve().then(e), new Promise((r) => setTimeout(r, 5000))]).catch(() => {});
    }
  })();
  return ending;
}
const quit = (code, why) => {
  if (why) console.log(why);
  end().finally(() => process.exit(code));
};
process.on('SIGINT', () => quit(130, 'stopped: interrupted'));
process.on('SIGTERM', () => quit(143, 'stopped: terminated'));
setTimeout(() => quit(3, `stopped: the whole run passed its ${opt.timeout} ms`), Number(opt.timeout)).unref();

const within = (ms, what, p) => {
  let timer;
  return Promise.race([
    p,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what ? `${what}: ` : ''}no answer in ${ms} ms`)), ms); }),
  ]).finally(() => clearTimeout(timer));
};

// The file's folder, copied, as scripts/shots.js does.
function scratchCopy() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-browse-'));
  const from = path.dirname(file);
  const dir = path.join(scratch, path.basename(from));
  fs.cpSync(from, dir, { recursive: true, filter: (at) => at === from || !/^(\..*|node_modules|shots)$/.test(path.basename(at)) });
  enders.push(() => fs.rmSync(scratch, { recursive: true, force: true }));
  return path.join(dir, path.basename(file));
}

const startReader = (copy) => within(15000, 'starting reader', new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [path.join(repo, 'bin/reader.js'), path.dirname(copy), '--port', '0', '--no-browser', '--open', path.basename(copy), ...(opt.dev ? ['--dev'] : [])],
    { stdio: ['ignore', 'pipe', 'pipe'] });
  enders.push(() => child.kill());
  let said = '';
  let complained = '';
  child.stderr.on('data', (c) => { complained += c; });
  child.on('exit', (code) => reject(new Error(`reader stopped, with ${code}: ${complained}`)));
  child.stdout.on('data', (c) => {
    said += c;
    const url = said.match(/http:\S+/)?.[0];
    if (url) resolve(url);
  });
}));

// ---- Playwright: chromium, webkit, firefox --------------------------------

async function playwright(url) {
  const pw = createRequire(path.join(repo, 'package.json'))('playwright');
  const browser = await within(30000, 'starting the browser', pw[opt.browser].launch());
  enders.push(() => browser.close());
  const phone = opt.browser === 'webkit' ? pw.devices['iPhone 14'] : pw.devices['Pixel 7'];
  const size = opt.phone ? PHONE : DESKTOP;
  // Zoomed, the page has the room the window would have at that zoom.
  const viewport = { width: Math.round(size.width / zoom), height: Math.round(size.height / zoom) };
  const seen = { ...(zoom !== 1 ? { deviceScaleFactor: zoom } : {}), ...(opt['forced-colors'] ? { forcedColors: 'active' } : {}) };
  const context = await browser.newContext(opt.phone
    ? { ...phone, viewport, ...seen, ...(opt.browser === 'firefox' ? { isMobile: undefined } : {}) }
    : { viewport, hasTouch: true, ...seen });
  const page = await context.newPage();
  // The console's errors, from the app and its frames, since the last `console` step.
  let errors = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(`${m.location().url.split('/').pop() || 'the page'}: ${m.text()}`); });
  // What the browser says itself, such as a policy's refusals, reaches the console without a console call: Chromium's log has it.
  if (opt.browser === 'chromium') {
    const log = await context.newCDPSession(page);
    log.on('Log.entryAdded', ({ entry }) => { if (entry.level === 'error') errors.push(`${(entry.url ?? '').split('/').pop() || 'the page'}: ${entry.text}`); });
    await log.send('Log.enable');
  }
  await within(15000, 'opening reader', page.goto(url));
  await within(15000, 'reader drawing', page.waitForSelector('#preview'));
  // `"frame": true` is the page's frame, `#preview`; a name is another, `"frame": "stage"` for Present's (frameOf).
  const frameId = (s) => frameOf(s) ?? '#preview';
  const frame = async (s) => (await page.waitForSelector(frameId(s))).contentFrame();
  const where = async (s) => (s.frame ? frame(s) : page);
  const box = async (s, sel, fx = 0.5, fy = 0.5) => {
    const el = await (await where(s)).waitForSelector(sel, { timeout: STEP_MS });
    // A press lands where the element is on the screen, so it's brought there first, as a person would scroll to it.
    await el.scrollIntoViewIfNeeded({ timeout: STEP_MS });
    const b = await el.boundingBox();
    if (!b) throw new Error(`${sel} isn't on the screen`);
    return [b.x + b.width * fx, b.y + b.height * fy];
  };
  const point = (s, p) => (Array.isArray(p) ? p : typeof p === 'object' ? box(s, p.at, p.x, p.y) : box(s, p));
  const cdp = opt.browser === 'chromium' ? await context.newCDPSession(page) : null;

  // A drag: real touch through CDP in Chromium, the mouse, or else pointer
  // events made in the page, which is all Playwright offers WebKit and Firefox.
  async function drag(s) {
    const corners = [];
    for (const p of s.drag) corners.push(await point(s, p));
    const moves = s.moves ?? 10;
    // Every point along the way, `moves` between each corner and the next.
    const path = [corners[0]];
    for (let c = 1; c < corners.length; c++) {
      const [a, b] = [corners[c - 1], corners[c]];
      for (let i = 1; i <= moves; i++) path.push([a[0] + ((b[0] - a[0]) * i) / moves, a[1] + ((b[1] - a[1]) * i) / moves]);
    }
    const [from, to] = [path[0], path.at(-1)];
    if (!s.touch) {
      await page.mouse.move(...from);
      await page.mouse.down();
      for (const p of path.slice(1)) await page.mouse.move(...p);
      await page.mouse.up();
      return 'mouse';
    }
    if (cdp) {
      const touch = (type, [x, y]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      await touch('touchStart', from);
      for (const p of path.slice(1)) await touch('touchMove', p);
      await touch('touchEnd', to);
      return 'real touch, through CDP';
    }
    const f = await frame(s);
    const off = s.frame ? await (await page.$(frameId(s))).boundingBox() : { x: 0, y: 0 };
    const inside = s.frame ? f : page;
    // The browser never saw this pointer, so capturing it would throw: for the
    // drag, capture is stood in for, for this pointer alone. Each event goes in
    // a task of its own, a frame apart, as a finger's do.
    await inside.evaluate(() => {
      const ID = 7;
      const was = { set: Element.prototype.setPointerCapture, release: Element.prototype.releasePointerCapture, has: Element.prototype.hasPointerCapture };
      const d = { ID, was, held: null };
      Element.prototype.setPointerCapture = function (id) { if (id === ID) d.held = this; else was.set.call(this, id); };
      Element.prototype.releasePointerCapture = function (id) { if (id === ID) d.held = null; else was.release.call(this, id); };
      Element.prototype.hasPointerCapture = function (id) { return id === ID ? d.held === this : was.has.call(this, id); };
      window.__browseDrag = d;
    });
    const fire = (type, [x, y]) => inside.evaluate(({ type, x, y }) => {
      const d = window.__browseDrag;
      const el = d.held ?? document.elementFromPoint(x, y) ?? document.body;
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: d.ID, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1 }));
    }, { type, x: x - off.x, y: y - off.y });
    try {
      await fire('pointerdown', from);
      for (const p of path.slice(1)) {
        await new Promise((r) => setTimeout(r, 16));
        await fire('pointermove', p);
      }
      await fire('pointerup', to);
    } finally {
      await inside.evaluate(() => {
        const { was } = window.__browseDrag;
        Object.assign(Element.prototype, { setPointerCapture: was.set, releasePointerCapture: was.release, hasPointerCapture: was.has });
        delete window.__browseDrag;
      }).catch(() => {});
    }
    return 'touch as pointer events made in the page, with capture stood in for: not real touch';
  }

  return {
    async work() {
      await page.waitForFunction(() => document.querySelector('#crumb')?.textContent, null, { timeout: STEP_MS });
      if (!await page.$('#split.work-mode')) await page.locator('#workBtn').dispatchEvent('click');
      await (await frame()).waitForFunction(() => document.querySelector('.gm-doc')?.children.length, null, { timeout: STEP_MS });
    },
    async click(s) { await page.mouse.click(...await point(s, s.click)); },
    async tap(s) { await page.touchscreen.tap(...await point(s, s.tap)); return 'touch tap'; },
    drag,
    async type(s) {
      if (s.into) await (await where(s)).click(s.into, { timeout: STEP_MS });
      await page.keyboard.type(String(s.type));
    },
    async press(s) { await page.keyboard.press(s.press); },
    async wait(s) { await (await where(s)).waitForSelector(s.wait, { timeout: STEP_MS }); },
    // Polled with evaluate, as waitForFunction makes a function of a string,
    // which the page's policy refuses (no 'unsafe-eval'). A frame drawn again
    // meanwhile, as a theme change does, is asked again.
    async until(s) {
      const by = Date.now() + (s.timeout ?? STEP_MS);
      while (!await (await where(s)).evaluate(`!!(${s.until})`).catch(() => false)) {
        if (Date.now() > by) throw new Error(`${s.until}: not true in time`);
        await new Promise((r) => setTimeout(r, 150));
      }
    },
    async eval(s) { return JSON.stringify(await (await where(s)).evaluate(s.eval)); },
    async console() {
      const said = errors;
      errors = [];
      return `${said.length} errors${said.length ? `, the first: ${said.slice(0, 3).join(' | ')}` : ''}`;
    },
    async shot(name) {
      const to = path.join(opt.out, `${label}-${name}.png`);
      await page.screenshot({ path: to });
      return to;
    },
  };
}

// ---- Safari Technology Preview, through WebDriver -------------------------

const freePort = () => new Promise((resolve) => {
  // On 127.0.0.1, where reader listens too: a port free on :: may be reader's.
  const srv = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = srv.address();
    srv.close(() => resolve(port));
  });
});

// Safari Technology Preview takes the front while it's driven, and with it whatever
// the contributor is typing; nothing hands the front back (see the 2026-11-18 retro).
// So it says so first, a notification and 5 seconds, once for runs back to back:
// not again within two minutes of the last, which a stamp in the temp folder keeps.
const WARNED = path.join(os.tmpdir(), 'reader-browse-safari-warned');
async function warnSafari() {
  try { if (Date.now() - fs.statSync(WARNED).mtimeMs < 120000) return touch(); } catch { /* never warned */ }
  spawnSync('osascript', ['-e', 'display notification "Safari Technology Preview takes the front in 5 seconds, for a check." with title "reader: Safari check"']);
  console.log('note  Safari Technology Preview takes the front in 5 seconds');
  await new Promise((r) => setTimeout(r, 5000));
  touch();
}
function touch() { try { fs.writeFileSync(WARNED, ''); } catch { /* warns again next time */ } }

async function safari(url) {
  if (!fs.existsSync(STP)) throw new Error('Safari Technology Preview is not installed');
  await warnSafari();
  const port = await freePort();
  // Ending the session doesn't quit the browser it started in automation mode,
  // so whichever of those wasn't running before this run is ended with it.
  const automation = () => spawnSync('pgrep', ['-f', 'Safari Technology Preview.*--automation'], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
  const before = new Set(automation());
  enders.push(() => { for (const pid of automation()) if (!before.has(pid)) try { process.kill(Number(pid)); } catch { /* already gone */ } });
  const driver = spawn(STP, ['-p', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
  enders.push(() => driver.kill());
  const base = `http://127.0.0.1:${port}`;
  const call = async (method, at, body, ms = STEP_MS) => {
    const res = await fetch(base + at, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(ms) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${method} ${at}: ${json.value?.message ?? `${res.status} from ${res.headers.get('server') ?? 'an unnamed server'} on ${base}`}`);
    return json.value;
  };
  for (let i = 0; ; i++) {
    // It's up once safaridriver itself answers, not whatever else might be on the port.
    try {
      const r = await fetch(`${base}/status`, { signal: AbortSignal.timeout(1000) });
      if (!/safaridriver/.test(r.headers.get('server') ?? '')) throw new Error(`port ${port} answered by ${r.headers.get('server') ?? 'something else'}`);
      break;
    } catch (e) {
      if (i > 40) throw new Error(`safaridriver didn't start: ${e.message}`, { cause: e });
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  // Its own safaridriver drives only Safari Technology Preview; naming it as browserName is refused.
  const made = await call('POST', '/session', { capabilities: {} }, 30000)
    .catch((e) => { throw new Error(`${e.message}\n  Once only: "${STP}" --enable, and Develop > Allow Remote Automation in Safari Technology Preview`); });
  const s0 = `/session/${made.sessionId}`;
  enders.push(() => call('DELETE', s0, null, 5000));
  const size = opt.phone ? PHONE : DESKTOP;
  await call('POST', `${s0}/window/rect`, { x: 0, y: 0, ...size });
  await call('POST', `${s0}/url`, { url }, 15000);

  // An element is kept as the reference object safaridriver gave, whatever its key.
  const idOf = (ref) => Object.values(ref)[0];
  let inFrame = false;
  const into = async (frame) => {
    if (frame === inFrame) return;
    if (inFrame) {
      await call('POST', `${s0}/frame/parent`, {});
      inFrame = false;
    }
    if (frame) {
      // Until reader has put its page in the frame, the frame holds a blank
      // document, and Safari stays in that one, so go in only once the page is there.
      const until = Date.now() + STEP_MS;
      for (;;) {
        const ref = await find('#preview', false);
        await call('POST', `${s0}/frame`, { id: ref });
        if (await call('POST', `${s0}/execute/sync`, { script: "return location.href !== 'about:blank' && document.readyState === 'complete'", args: [] })) break;
        await call('POST', `${s0}/frame/parent`, {});
        if (Date.now() > until) throw new Error(`the page's frame didn't load in ${STEP_MS} ms`);
        await new Promise((r) => setTimeout(r, 150));
      }
      inFrame = true;
    }
  };
  async function find(sel, frame, ms = STEP_MS) {
    if (frame !== undefined && frame !== inFrame) await into(frame);
    const until = Date.now() + ms;
    for (;;) {
      try { return await call('POST', `${s0}/element`, { using: 'css selector', value: sel }); } catch (e) {
        if (Date.now() > until) throw new Error(`${sel}: not found in ${ms} ms`, { cause: e });
        await new Promise((r) => setTimeout(r, 150));
      }
    }
  }
  const script = async (s, js, args = []) => {
    await into(!!s.frame);
    return call('POST', `${s0}/execute/sync`, { script: js, args });
  };
  const poll = async (s, js) => {
    const until = Date.now() + (s.timeout ?? STEP_MS);
    // A frame drawn again meanwhile, as a theme change does, is asked again.
    while (!await script(s, `return !!(${js})`).catch(() => false)) {
      if (Date.now() > until) throw new Error(`${js}: not true in time`);
      await new Promise((r) => setTimeout(r, 150));
    }
  };
  // A pointer action from one place to another. Safari on a Mac has no touch,
  // so a touch drag here is the mouse, and it says so.
  // An element origin is its centre, so a fraction of it is an offset from there.
  const at = async (s, p) => {
    if (Array.isArray(p)) return { x: Math.round(p[0]), y: Math.round(p[1]), origin: 'viewport' };
    const sel = typeof p === 'object' ? p.at : p;
    // The frame is drawn again once a press writes its line back, and Safari
    // then presses in the frame it had, which takes nothing: go in afresh.
    if (s.frame) {
      await call('POST', `${s0}/frame`, { id: null });
      inFrame = false;
    }
    const ref = await find(sel, !!s.frame);
    // An action's element must be in view, or the press lands on nothing, so it's brought there first.
    await script(s, "arguments[0].scrollIntoView({ block: 'center', inline: 'nearest' })", [ref]);
    if (typeof p !== 'object') return { x: 0, y: 0, origin: ref };
    const r = await call('GET', `${s0}/element/${idOf(ref)}/rect`);
    return { x: Math.round(r.width * ((p.x ?? 0.5) - 0.5)), y: Math.round(r.height * ((p.y ?? 0.5) - 0.5)), origin: ref };
  };
  const pointer = async (s, points, moves = 10) => {
    const spots = [];
    for (const p of points) spots.push(await at(s, p));
    const actions = [{ type: 'pointerMove', duration: 0, ...spots[0] }, { type: 'pointerDown', button: 0 }];
    // WebDriver moves in a straight line over a move's duration, so each leg is one move.
    for (const spot of spots.slice(1)) actions.push({ type: 'pointerMove', duration: 30 * moves, ...spot });
    actions.push({ type: 'pointerUp', button: 0 });
    await call('POST', `${s0}/actions`, { actions: [{ type: 'pointer', id: 'p', parameters: { pointerType: 'mouse' }, actions }] });
    await call('DELETE', `${s0}/actions`);
  };
  return {
    async work() {
      await poll({}, "document.querySelector('#crumb')?.textContent");
      await script({}, "if (!document.querySelector('#split.work-mode')) document.querySelector('#workBtn').click()");
      await poll({ frame: true }, "document.querySelector('.gm-doc')?.children.length");
    },
    async click(s) { await pointer(s, [s.click]); },
    async tap(s) { await pointer(s, [s.tap]); return 'a click: Safari on a Mac has no touch'; },
    async drag(s) {
      await pointer(s, s.drag, s.moves ?? 10);
      return s.touch ? 'the mouse: Safari on a Mac has no touch' : 'mouse';
    },
    async type(s) {
      const ref = s.into ? await find(s.into, !!s.frame) : await call('GET', `${s0}/element/active`);
      await call('POST', `${s0}/element/${idOf(ref)}/value`, { text: String(s.type) });
    },
    async press(s) {
      const keys = { Enter: '\uE007', Tab: '\uE004', Escape: '\uE00C', Backspace: '\uE003', ArrowLeft: '\uE012', ArrowUp: '\uE013', ArrowRight: '\uE014', ArrowDown: '\uE015' };
      // "Shift+Tab", as Playwright takes it: modifiers held down around the key.
      const mods = { Shift: '\uE008', Control: '\uE009', Alt: '\uE00A', Meta: '\uE03D' };
      const parts = s.press.split('+');
      const k = keys[parts.at(-1)] ?? parts.at(-1);
      const held = parts.slice(0, -1).map((m) => mods[m] ?? m);
      const actions = [...held.map((v) => ({ type: 'keyDown', value: v })), { type: 'keyDown', value: k }, { type: 'keyUp', value: k }, ...held.reverse().map((v) => ({ type: 'keyUp', value: v }))];
      await call('POST', `${s0}/actions`, { actions: [{ type: 'key', id: 'k', actions }] });
    },
    async wait(s) { await find(s.wait, !!s.frame, s.timeout ?? STEP_MS); },
    async until(s) { await poll(s, s.until); },
    async eval(s) { return JSON.stringify(await script(s, `return (${s.eval})`)); },
    async console() { throw new Error("the console is read through Playwright's browsers, not Safari's driver"); },
    async shot(name) {
      const to = path.join(opt.out, `${label}-${name}.png`);
      fs.writeFileSync(to, Buffer.from(await call('GET', `${s0}/screenshot`, null, 15000), 'base64'));
      return to;
    },
  };
}

// ---- the run ---------------------------------------------------------------

// The theme, chosen in the app as the help does, and the page drawn again in it.
const theming = opt.theme ? [
  { eval: `Theme.choose('${opt.theme}')` },
  { until: `document.documentElement.classList.contains('gm-dark') === ${opt.theme === 'dark'} || !!document.querySelector('.gm-bg')`, frame: true },
] : [];
let code = 0;
let started = false;
try {
  const url = await startReader(scratchCopy());
  const b = await (opt.browser === 'safari' ? safari(url) : playwright(url));
  started = true;
  console.log(`ok    ${label}: reader open at ${url}`);
  for (const [i, s] of [...theming, ...steps].entries()) {
    const act = ACTIONS.find((a) => a in s);
    const what = `${i + 1} ${act} ${act === 'work' ? '' : JSON.stringify(s[act])}${s.frame ? ' (in the page)' : ''}`;
    try {
      if (!act) throw new Error(`no action; one of ${ACTIONS.join(', ')}`);
      const said = act === 'sleep'
        ? await new Promise((r) => setTimeout(r, s.sleep))
        : await within(s.timeout ?? STEP_MS, null, act === 'shot' ? b.shot(s.shot) : b[act](s));
      console.log(`ok    ${what}${said ? `: ${said}` : ''}`);
    } catch (e) {
      console.log(`FAIL  ${what}: ${e.message}`);
      await within(10000, 'the failure shot', b.shot('failed')).then((to) => console.log(`      shot: ${to}`)).catch(() => {});
      code = 1;
      break;
    }
  }
} catch (e) {
  console.log(`FAIL  ${e.message}`);
  code = started ? 1 : NOT_STARTED;
}
await end();
process.exit(code);
