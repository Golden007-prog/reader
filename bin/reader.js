#!/usr/bin/env node
/**
 *   reader <dir> [--port 8734] [--frame-port 8735] [--no-browser] [--open <file>] [--day-starts 04:00] [--host <address> --allow-host <name>] [--review-host <name>] [--tailscale]
 *   reader export <file>... [--out <file>] [--no-draw]
 *   reader --version
 *
 * Serve a directory of markdown for reading and editing in the browser, or
 * save documents in it as HTML (src/export-cli.js).
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createServer, listenFrames } from '../src/server.js';
import { dayStart } from '../src/dates.js';
import { version } from '../src/version.js';
import { tailnetNames, serve, unserve } from '../src/tailscale.js';
import { addressOf } from '../static/app/address.js';

const USAGE = `usage: reader <dir> [--port 8734] [--frame-port 8735] [--no-browser]
                     [--open <file>] [--day-starts <time>]
                     [--host <addr> --allow-host <name>] [--review-host <name>]
                     [--tailscale]
       reader export <file>... [--out <file>] [--no-draw]
       reader --version

  <dir>          the content directory to serve (default: current directory)
  --port <n>     port to listen on (default: 8734, or the next free one)
  --frame-port <n>
                 port the preview frames are served on where the browser
                 can't have them at frames.localhost: Safari, or another
                 device (default: the port after --port's, or a free one)
  --no-browser   don't open a browser tab
  --open <file>  open this file first (path relative to <dir>)
  --day-starts <time>
                 when the day starts for what Today lists, like 04:00, so a
                 late night still counts as the day before (default: midnight)
  --host <addr>  address to listen on (default: 127.0.0.1); 0.0.0.0 for every
                 network this machine is on. There is no sign-in: whoever can
                 reach it can read and write <dir>
  --allow-host <name>
                 a name or address other devices reach this machine by, as
                 the browser will send it; repeat for more than one
  --review-host <name>
                 a name or origin (https://name) a reviewer reaches this
                 machine by, which reaches nothing but where a review copy
                 sends its review back; repeat for more than one
  --tailscale    share both ports on this machine's tailnet as well, with
                 tailscale serve, at its tailnet name; taken off again when
                 reader stops. There is no sign-in: anyone on the tailnet
                 can read and write <dir>
  --version      print reader's version: v0.0.2, or v0.0.2+abc1234 from a
                 checkout that isn't at that release
`;

function parseArgs(argv) {
  const opts = { dir: null, port: null, framePort: null, browser: true, open: null, host: '127.0.0.1', allowHosts: [], reviewHosts: [], dayStarts: 0, tailscale: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      process.stdout.write(USAGE);
      process.exit(0);
    } else if (a === '--version') {
      // Said at once, as --help is, whatever else is asked for.
      return { ...opts, version: true };
    } else if (a === '--port' || a === '-p') {
      opts.port = portNumber(argv[++i]);
    } else if (a.startsWith('--port=')) {
      opts.port = portNumber(a.slice('--port='.length));
    } else if (a === '--frame-port') {
      opts.framePort = portNumber(argv[++i]);
    } else if (a.startsWith('--frame-port=')) {
      opts.framePort = portNumber(a.slice('--frame-port='.length));
    } else if (a === '--tailscale') {
      opts.tailscale = true;
    } else if (a === '--dev') {
      opts.dev = true;
    } else if (a === '--no-browser') {
      opts.browser = false;
    } else if (a === '--open') {
      opts.open = argv[++i];
    } else if (a === '--host' || a === '--allow-host' || a === '--review-host') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) fail(`${a} needs a value`);
      if (a === '--host') opts.host = value;
      else if (a === '--review-host') opts.reviewHosts.push(value);
      else opts.allowHosts.push(value);
    } else if (a === '--day-starts' || a.startsWith('--day-starts=')) {
      opts.dayStarts = dayStart(a === '--day-starts' ? argv[++i] : a.slice('--day-starts='.length));
      if (opts.dayStarts === null) fail('--day-starts must be a time like 04:00');
    } else if (a.startsWith('-')) {
      fail(`unknown option ${a}\n\n${USAGE}`);
    } else if (!opts.dir) {
      opts.dir = a;
    } else {
      fail(`unexpected argument ${a}\n\n${USAGE}`);
    }
  }
  for (const [name, port] of [['--port', opts.port], ['--frame-port', opts.framePort]]) {
    if (port !== null && (!Number.isInteger(port) || port < 0 || port > 65535)) fail(`${name} must be a number`);
  }
  if (opts.port !== null && opts.port !== 0 && opts.port === opts.framePort) fail('--port and --frame-port must differ');
  // tailscale serve passes the tailnet's requests on to 127.0.0.1.
  if (opts.tailscale && opts.host !== '127.0.0.1') fail('--tailscale serves from 127.0.0.1, so it goes without --host');
  return opts;
}

// Digits only: Number() takes '' and ' ' for 0, which is any free port.
function portNumber(value) {
  return /^\d+$/.test(value ?? '') ? Number(value) : NaN;
}

function fail(msg) {
  process.stderr.write(`reader: ${msg}\n`);
  process.exit(1);
}

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
  } catch {
    /* the URL is printed anyway */
  }
}

if (process.argv[2] === 'export') {
  const { main } = await import('../src/export-cli.js');
  try {
    await main(process.argv.slice(3));
  } catch (err) {
    fail(err.message);
  }
  process.exit(0);
}

const LOCAL = new Set(['127.0.0.1', 'localhost', '::1']);
const EVERYWHERE = new Set(['0.0.0.0', '::']);

const opts = parseArgs(process.argv.slice(2));
if (opts.version) {
  process.stdout.write(`${(await version()).label}\n`);
  process.exit(0);
}
const dir = path.resolve(opts.dir || '.');
if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) fail(`not a directory: ${dir}`);

// The address to print and open: the one listened on, or, listening on
// every network, this machine's own. An address listened on is one the
// browser may name, though it isn't loopback.
const at = EVERYWHERE.has(opts.host) ? '127.0.0.1' : opts.host.includes(':') ? `[${opts.host}]` : opts.host;
const allowHosts = LOCAL.has(opts.host) || EVERYWHERE.has(opts.host) ? [...opts.allowHosts] : [...opts.allowHosts, at];

// Asked about before listening, so that reader answers to the tailnet's
// names for this machine, and refuses at once if it can't share there.
let tailnet = null;
if (opts.tailscale) {
  try {
    tailnet = tailnetNames();
  } catch (err) {
    fail(err.message);
  }
  allowHosts.push(...tailnet.names);
}

// --dev, which only `npm run dev` (scripts/dev.js) and the contributing
// browser checks pass, so it isn't in the usage: `$reader/…` links open
// reader's own files (gh-263); and, from `npm run dev` alone, which says so in
// READER_RESTARTS, the page notices when it's started again (gh-208).
let made;
try {
  made = createServer({
    root: dir, allowHosts, reviewHosts: opts.reviewHosts, dayStarts: opts.dayStarts,
    dev: Boolean(opts.dev), restarts: Boolean(opts.dev) && process.env.READER_RESTARTS === '1',
  });
} catch (err) {
  fail(`--review-host: ${err.message}`);
}
const { server, content } = made;

// Without --port, count up from 8734 so each directory gets its own instance
// and the URLs stay about the same from run to run.
const DEFAULT_PORT = 8734;
const MAX_TRIES = 50;
let port = opts.port ?? DEFAULT_PORT;

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && opts.port === null && port < DEFAULT_PORT + MAX_TRIES - 1) {
    server.listen(++port, opts.host);
    return;
  }
  if (err.code === 'EADDRINUSE') {
    fail(
      opts.port === null
        ? `ports ${DEFAULT_PORT}-${port} are all busy; pick one with --port.`
        : `port ${port} is busy; pick another with --port, or leave it off to use a free one.`
    );
  }
  fail(err.message);
});

server.listen(port, opts.host);

// The preview frames' second port beside it, before the address is printed:
// the one asked for, or the next after the app's, or else any that's free.
server.on('listening', async () => {
  const { port } = server.address();
  try {
    await listenFrames(made, opts.framePort ?? port + 1, { anyPort: opts.framePort === null });
  } catch (err) {
    fail(err.code === 'EADDRINUSE'
      ? `port ${opts.framePort} is busy; pick another with --frame-port, or leave it off to use a free one.`
      : err.message);
  }
  // Both ports on the tailnet, the frames' too, at the same numbers, so
  // they're as far apart there as here. Taken off on the way out.
  const shared = [];
  if (tailnet) {
    process.on('exit', () => shared.forEach(unserve));
    try {
      for (const p of [port, made.frames.address().port]) if (serve(tailnet.dns, p)) shared.push(p);
    } catch (err) {
      fail(err.message);
    }
  }
  // The file's address, as the app writes it (static/app/address.js).
  const address = opts.open ? addressOf(opts.open).slice(1) : '';
  const url = `http://${at}:${port}/${address}`;
  const count = content.list().length;
  console.log(`\n  reader — ${content.root}`);
  console.log(`  ${count} file${count === 1 ? '' : 's'}`);
  console.log(`  ${url}`);
  for (const name of opts.allowHosts) console.log(`  http://${name}:${port}/${address}`);
  for (const name of opts.reviewHosts) console.log(`  ${name.includes('://') ? name : `http://${name}:${port}`}, for reviews sent back, and nothing else`);
  if (tailnet) {
    console.log(`  http://${tailnet.dns}:${port}/${address}`);
    console.log(`\n  shared on your tailnet with no sign-in: anyone on it can read and`);
    console.log('  write these files.');
  }
  if (!LOCAL.has(opts.host)) {
    console.log(`\n  listening on ${opts.host} with no sign-in: anyone who can reach this`);
    console.log('  machine can read and write these files. Keep it to a network you trust.');
    if (!opts.allowHosts.length && EVERYWHERE.has(opts.host)) {
      console.log('  Other devices are refused until their name for it is given with --allow-host.');
    }
  }
  console.log('  ctrl-c to stop\n');
  if (opts.browser) openBrowser(url);
});

// SIGTERM is how a container or a service manager stops it.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log('\nstopped');
    process.exit(0);
  });
}
