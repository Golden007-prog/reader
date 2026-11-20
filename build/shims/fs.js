/**
 * `node:fs`, in the browser bundle (build/index.js): what reader's modules
 * read of their own files, a feature its stylesheet and icons, answered
 * from the files the build put in (`reader:files`), by the module's
 * `reader:/` address. Only reading is here; the renderer writes nothing.
 */

import { FILES, DIRS } from 'reader:files';

const pathOf = (url) => (typeof url === 'string' ? url : url.pathname).replace(/^reader:/, '');

function missing(url, call) {
  const e = new Error(`ENOENT: no such file or directory, ${call} '${pathOf(url)}'`);
  e.code = 'ENOENT';
  return e;
}

export function readFileSync(url) {
  const text = FILES[pathOf(url)];
  if (text == null) throw missing(url, 'open');
  return text;
}

export function readdirSync(url) {
  const names = DIRS[pathOf(url).replace(/\/?$/, '/')];
  if (!names) throw missing(url, 'scandir');
  return names.slice();
}

export function existsSync(url) {
  const p = pathOf(url);
  return p in FILES || p.replace(/\/?$/, '/') in DIRS;
}

export default { readFileSync, readdirSync, existsSync };
