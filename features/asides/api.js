/**
 * `reader/asides`, reader's public API for reading and writing asides
 * (gh-318, gh-315), so code that adds one writes it as reader reads it.
 * The feature's own entry point, as it's the one to know its syntax.
 * Changing one is a breaking change (CONTRIBUTING.md).
 *
 *   import { declareReviewer, writeAside, readAsides, readKey, STYLES } from 'reader/asides';
 *   let { src, alias } = declareReviewer(source, 'Maria');
 *   let line;
 *   ({ src, line } = writeAside(src, { line: 41, alias, text: 'Which dog?' }));   // line: 42, where it went
 *   readAsides(src);   // [{ line: 42, text: 'Which dog?', by: { who: { name: 'Maria', ... }, ... }, ... }]
 *
 * `blankComments(src)` is the source as an export carries it (gh-317): its
 * HTML comments blanked line for line, as the page drops them, fenced code
 * and the front matter left as written. A server that places asides by the
 * text of their lines blanks with it, to read the lines as the page did.
 */

export { declareReviewer, writeAside, readAsides, readKey } from './write.js';
export { STYLES } from '../mark.js';
export { blankComments } from '../source.js';
