/**
 * `reader/export`, reader's public API for a page as one HTML file
 * (gh-318), as `reader export` writes it. Changing it is a breaking change
 * (CONTRIBUTING.md).
 *
 *   import { exportHtml } from 'reader/export';
 *   const { name, html, missing } = exportHtml(content, 'blog/my-post.md');
 *
 * `content` is the directory the file is in: `read(rel)`, giving
 * `{ text }`, and `statFile(rel)`, giving `{ abs }`, its path on disk, for
 * the images the page names, each by its path from the directory's root.
 */

export { exportHtml } from '../src/export.js';
