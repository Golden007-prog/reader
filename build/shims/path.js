/**
 * `node:path`, in the browser bundle: POSIX paths, as a page's are, with
 * what reader's renderer asks of them.
 */

function normalize(p) {
  const absolute = p.startsWith('/');
  const out = [];
  for (const part of p.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (out.length && out.at(-1) !== '..') out.pop();
      else if (!absolute) out.push('..');
    } else out.push(part);
  }
  const joined = out.join('/');
  const trailing = p.endsWith('/') && joined ? '/' : '';
  return (absolute ? `/${joined}` : joined || '.') + trailing;
}

const join = (...parts) => normalize(parts.filter((x) => x !== '').join('/') || '.');

function dirname(p) {
  const i = p.replace(/\/+$/, '').lastIndexOf('/');
  if (i < 0) return '.';
  return i === 0 ? '/' : p.slice(0, i);
}

function basename(p, ext) {
  const base = p.replace(/\/+$/, '').split('/').pop();
  return ext && base.endsWith(ext) && base !== ext ? base.slice(0, -ext.length) : base;
}

function extname(p) {
  const base = basename(p);
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i) : '';
}

const isAbsolute = (p) => p.startsWith('/');

export const posix = { sep: '/', normalize, join, dirname, basename, extname, isAbsolute };
posix.posix = posix;
export const sep = '/';
export { normalize, join, dirname, basename, extname, isAbsolute };
export default posix;
