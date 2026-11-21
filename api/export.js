/**
 * `reader/export`, reader's public API for a page as one HTML file
 * (gh-318), as `reader export` writes it. Changing it is a breaking change
 * (CONTRIBUTING.md).
 *
 *   import { exportHtml } from 'reader/export';
 *   const { name, html, missing } = exportHtml(content, 'blog/my-post.md');
 *
 * `content` is the directory the file is in: `read(rel)`, giving
 * `{ text }`, and, for the images the page names, each by its path from
 * the directory's root, `bytes(rel)`, giving them, or else `statFile(rel)`,
 * giving `{ abs }`, its path on disk.
 *
 * A page that runs, as a server serves it or a review copy (#68), asks for
 * more (gh-317), each left out unless given:
 *
 *   exportHtml(content, 'blog/my-post.md', {
 *     source: true,                     // its source, comments blanked, as JSON in #reader-source:
 *     version: commit,                  //   { file, src, version, send }
 *     send: '/margin/send',             //   where its asides go, as the page's script reads it
 *     scripts: [{ src: '/margin/preview.js' }, { src: '/margin/margin.js', module: true }],
 *     stylesheets: ['/margin/margin.css'],
 *     policy: { script: ["'self'"], style: ["'self'"], connect: ["'self'"] },   // and frame, font, img
 *     lines: true,                      // each line's data-line, as the preview's
 *     live: true,                       // drawn as the preview is, for its scripts to work
 *     images: 'linked',                 // each image left its address, not put in
 *   });
 *
 * With scripts or stylesheets, its own stylesheet is `<style id="theme">`.
 * The preview's scripts, `dist/preview.js`, run on such a page as on their
 * own, as it names no app (`Preview.alone`): no `<base>` or `<meta
 * name="app">` is needed, a link is followed as a link, and ⌘P and ⌘S are
 * the browser's. A script of the page's draws it again by posting `render`
 * to the window, as the app does to its frame.
 */

export { exportHtml } from '../src/export.js';
