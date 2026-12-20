/**
 * `node:url`, in the browser bundle: a module's own file, `reader:/…`, as
 * the path a page serves it at (`/features/tasks/preview.js`), as the
 * server does (src/server.js).
 */

export function fileURLToPath(url) {
  return new URL(url).pathname;
}

export function pathToFileURL(p) {
  return new URL(`reader:${p}`);
}

export default { fileURLToPath, pathToFileURL };
