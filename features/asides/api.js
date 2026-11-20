/**
 * `reader/asides`, reader's public API for reading and writing asides
 * (gh-318, gh-315), so code that adds one writes it as reader reads it.
 * The feature's own entry point, as it's the one to know its syntax.
 * Changing one is a breaking change (CONTRIBUTING.md).
 *
 *   import { declareReviewer, writeAside, readAsides } from 'reader/asides';
 *   let { src, alias } = declareReviewer(source, 'Maria');
 *   src = writeAside(src, { line: 41, alias, text: 'Which dog?' });
 *   readAsides(src);   // [{ line: 42, text: 'Which dog?', by: { who: { name: 'Maria', ... }, ... }, ... }]
 */

export { declareReviewer, writeAside, readAsides } from './write.js';
