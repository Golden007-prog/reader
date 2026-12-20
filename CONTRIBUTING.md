# Contributing

Node 22.13+.

```console
$ git clone https://github.com/jzheaux/reader && cd reader
$ npm install
$ npm test
$ npm run lint
```

The documentation is in [`docs/`](docs/), written in reader-markdown and
published to <https://jzheaux.github.io/reader/> on each push to `main`. To
see a page as it'll be published, open `docs` in reader, or export it:

```console
$ cd docs && node ../bin/reader.js export *.md
```

A change to what reader-markdown does goes in its page there, with a sample
in a `::: tabs` block, its `+++ Source` and `+++ Rendered` tabs.

To run reader while you change it, `npm run dev`, with reader's own
arguments after `--`:

```console
$ npm run dev -- ~/Documents/notes --port 8734
```

It starts reader again whenever its code changes, in `src/`, `features/`,
`static/` or `bin/`, and the page shows the change by itself: the preview is
drawn again, or, if the app's own files changed, the whole page is loaded
again, on the same file, scrolled where it was, with any edit saved first.
Only reader's code is watched, never the folder it's serving, and it opens no
new browser tab when it starts again. A start that fails, from a mistake
mid-edit, waits for the next change. It also opens `$reader/` links in
reader's own folder ([Links](docs/links.md)); plain `reader` does neither.
Underneath, it runs reader with `--dev`, kept out of `--help` as only it and
the contributing browser checks pass it, and says in `READER_RESTARTS` that
it will start reader again, which is what lets the page watch for it.

## Layout of the code

| | |
| --- | --- |
| `bin/reader.js` | CLI |
| `src/version.js` | which reader this is, from `package.json` (and the commit, in a checkout past its release): for `--version` and the foot of the file list |
| `src/writer.js` | who's writing: the first word of `git config user.name` for the content directory, for an aside written from the page (gh-320) |
| `src/export-cli.js`, `src/browser.js` | `reader export`, and the headless browser it draws with |
| `src/export.js` | a document as one HTML file, to keep, send or print: its stylesheet and images inside it, a deck as its pages |
| `src/review.js`, `build/review.js` | review copies (#68): a document sent to a reviewer as one HTML file that takes their asides, its sent copy kept as `story.sent-<date>.md` and recorded in `.reader/reviews/`; `importReview`, which checks what comes back, and `story.<reviewer>.md` written from it; and the copy's own script, bundled with the renderer (`pageScript`, build/index.js) into the page; served beyond this machine, a copy's token and `receive`, which takes its review sent back to `/api/send-back`, the API's one door open to another origin (#69, src/server.js `sendBack`). What asides takes part in it is the asides feature's `review` (features/asides/review.js) |
| `scripts/dev.js`, `src/dev.js`, `static/app/dev.js` | `npm run dev`: reader started again as its code changes; which start of the server this is, and the app's own files' fingerprint (`/api/dev`); and the page noticing, and drawing the preview again or loading the whole page |
| `scripts/build.js`, `build/` | `npm run build`: the renderer in a browser, `dist/reader.js`, with the preview frame's scripts, `dist/preview.js`. The build gives each module its own `import.meta.url` and stands in for `node:fs`, `node:url` and `node:path` (`build/shims/`) with the stylesheets and icons it puts in, so no feature knows where it runs |
| `scripts/shots.js` | `npm run shots`: screenshots of a page for a review, across browsers, sizes and themes |
| `scripts/shots-report.js` | the `report.html` written beside a run's screenshots: every picture on one page, narrowed by pills, read from their names |
| `action.yml` | the GitHub Action |
| `Dockerfile` | the Docker image, serving `/docs`; its page on Docker Hub is `docs/docker.md` |
| `desktop/` | the desktop app: `main.js` (a window and a server for each folder opened, its frames' second port any free one, and the menus), `folders.js` (the folders opened, each on a port of its own), `electron-builder.yml` (the installers) |
| `src/server.js` | HTTP API and static files, and the preview frames' own origin (`frames.localhost`, or a second port), which serves only what a frame loads |
| `src/tailscale.js` | `reader --tailscale`: both ports served on this machine's tailnet with `tailscale serve`, its names allowed, and taken away again when reader stops |
| `src/content.js` | the content directory: listing, safe paths, saves, backups, the trash, branching, renaming and promoting versions |
| `src/dates.js` | what date a file is, by its `date:` or its own name, and what day it is by a clock: for Today in the file list, and whatever else goes by date; and which folders today's file could be started in, and which of them are waiting for it, setting a file's `date:`, and the date in its name |
| `api/`, `features/asides/api.js` | the public API, the entry points `package.json` `exports`: `reader/render`, `reader/export` and `reader/build`, and `reader/asides`, the asides feature's own (see [below](#the-public-api)) |
| `src/render.js` | markdown → `{css, body}` for the preview: one markdown-it, with every feature, laid out in columns; `makeRenderer(features)` for a test that leaves one out |
| `src/page.js` | what every page has taken off before the features read it: its front matter (less the lines a feature claims, its `matter`) and its HTML comments, with each line left traced back to the file |
| `src/columns.js` | the two-column layout: the speaker's passages beside the notes in the margin about them (`env.margin`, each `{ anchor, render(attrs) }`), under the masthead, its byline's reviewers among it, and what features add to it (`env.masthead`); a part of a deck, without the masthead, and a slide, its opening heading set apart (`layout`) |
| `features/` | one directory per piece of syntax: its markdown-it plugin, CSS, tests and, if it can be clicked, the `preview.js` that makes it so; one built on others names them in its `requires` (`features/index.js`) (so far: `open-until`, `asides`, `fields`, `tasks`, `qa`, `definitions`, `sizes`, `alerts`, `attributions`, `styles`, `columns`, `row`, `grid`, `cards`, `tabs`, `date`, `scripture`, `scripture-lds`, `search`, `rfc`, `pitch`, `timer`, `social`, `math`, `arrows`, `ordinals`, `emoji`, `highlight`, `mermaid`, `headline`, `number`, `badges`, `count`, `progress`, `steps`, `ingredients`, `puzzles`, `fold`, `music`) |
| `src/slides.js` | a `slides`-format deck → rendered slides and their notes |
| `src/pacing.js` | a deck's pacing plan: checkpoints and budgets from the notes, and when each slide should start |
| `src/anchors.js` | each heading's id, made from its words the way GitHub makes them, so a link to `#the-plan` works in reader and on GitHub alike (gh-244) |
| `src/soundfont.js` | the notes a `music` fence plays, fetched from abcjs's website the first time and kept in reader's own cache folder, served to the preview frames (gh-99) |
| `src/fonts.js` | a document's own fonts: `font:` and `title-font:` in the front matter |
| `src/accent.js` | a document's own accent: `accent:` in the front matter, which `src/columns.css` keeps readable in every theme |
| `src/background.js` | what's behind a page or a slide: `background:` in the front matter, or in a slide's notes |
| `src/transition.js` | how one slide gives way to the next: `transition:` in the front matter, or in a slide's notes |
| `static/app/` | the app, a module each: `main.js` (start, events, keys), `files.js` (the file list), `outline.js` and `sections.js` (the open file's outline), `goto.js` (going to a place, `⌃G`), `extracting.js` (taking a part out into a file), `starting.js` (starting today's file from a dated folder's latest), `copying.js` (making a copy of the open file, today's if it's dated), `file-keys.js` (the keys that press the buttons for files: New, Today, a copy, the trash), `versions.js` (folders, and which files are versions of which), `manage.js` (branching, renaming, the trash), `render.js` (the preview), `saving.js`, `editing.js`, `lines.js` (line numbers, copying where you are), `modes.js` (layout, work mode), `sync.js` (scrolling the editor and the preview together), `pages.js` (a deck worked through a page at a time), `dots.js` (a workbook's dots), `done.js` (which pages of a deck are done, by what's tagged on them, and the bar of how many), `html.js` (a page's HTML read in the app without its inline styles, and written back with them), `deck.js` (presenting), `moves.js` (where each key moves the deck), `screens.js` (two-screen presenting), `fit.js` (slides that don't fit), `exporting.js` (saving a document as HTML, and printing it), `reviewing.js` (sending a review copy, and bringing a review back), `sheets.js` (a deck's pages scaled to fill the paper), `pdf.js`, `status.js`, `api.js`, `address.js` (the file in the address, its lines, and how it's set to be seen, `?by=%23`), `state.js`, `icons.js` (the icons a button with no words goes by: the files list's, and the top bar's copies) |
| `static/palette.css` | every colour the app draws with, light and dark, and nowhere else; the speaker view takes them too |
| `static/preview.html` | the sandboxed preview frame, served from the frames' own origin |
| `static/frames.js` | where the app and the speaker view load a preview frame from, by name or by port, tried once a tab; sending a frame a message at its own origin (`Frames.post`); the message that draws a slide in one (`Frames.slide`), and fitting it to what it's in (`Frames.fit`) |
| `static/markdown.js` | reading markdown as written, for the server and the app alike: the front matter, what a document says it is (`type:`, a `document` without one), and which lines are fenced code |
| `static/preview-api.js` | what the frame offers the scripts drawn into it: `Preview.edit` (the edits asked for in one turn go up as one), `Preview.flush`, `Preview.startOver` (every feature clears its answers on the lines given, by `preview:start-over`, and the edits come back, sent nowhere), `Preview.register`, `Preview.wait`, `Preview.fromApp` (whether a message is the app's, from one of the origins the frame's `<meta name="app">` names), `Preview.source` and `Preview.writer` (the file as the editor holds it, and who's writing, sent with each render, for an aside written from the page), `Preview.alone` (whether the page names no app, as a served export doesn't: then what would go up is `Preview.up`'s `preview:up` event on the window, links are followed as links, and the browser's keys are the browser's), `Preview.shut` (an element's attributes set while the page can't be worked, and put back once it can), `Preview.say` (what a key did, to a screen reader, in the frame's one live region, out of sight by the document's `.vh`), and whether the page can be worked (`Preview.workable`) or is a record (`Preview.closed`). Features lend each other nothing there; tasks answers `preview:complete`, sent to a box or a list item, by ticking it, or filling a staged one. Events the frame sends are named for what they mean, not who sent them: `preview:drawn` (something waited on is drawn), `preview:workable` and `preview:closed` (the page's answers changed), `preview:answered` (sent from a question when it's answered, so a choice it's in can be picked) and `preview:unpicked` (sent to a choice no longer picked, to let go of what was answered in it), `preview:current` (what's current on the page changed; the current place carries `aria-current`), and `preview:done`, sent from a thing to be done when it's done or undone, which says which it is in `data-done` and its line in `data-line`. A question, choices of which one's to be picked, says whether it's answered in `data-answered`. A list item that's a step to follow carries `data-steps` |
| `static/tone.js` | a tone that fades, made with Web Audio, for whatever in the preview frame makes a sound: a note played (`pitch:`), a timer run out (`timer:`) |
| `static/progress.js` | how far along something is, a bar and "3 of 11", for `progress:` and whatever else counts what's done |
| `static/preview.js` | the frame itself: rendering, slide steps, fitting a slide, image peeks, shortcuts |
| `static/ink.js` | light text or dark on what's behind a page, by contrast: for the preview frame, and inside an exported page |
| `static/edits.js` | edits the preview asks for, checked against the lines they were drawn from |
| `static/views.js` | kept for the frames, which have no storage of their own: the versions picked in `tabs` and `compare` blocks, and how a document is set to be seen (a recipe's multiple) |
| `static/awake.js` | keeps the screen on while a frame asks: steps under way |
| `static/print.html` | the empty page a document is printed from, out of sight |
| `features/source.js` | for features that read the source as written: each line read before anything else (`readLines`), a placeholder left in the text and turned into tokens once parsed, the page's sections (`sections`), escaping |
| `features/layout.js` | what the `:::` layouts share: each layout's feature declares itself and the words it reads on its fence (`declare`), so one left out is no layout, and a block's panes, by `+++` lines or one to a block, for each to draw |
| `features/choices.js` | choices to pick one of on a line, `( )` and `(x)`, read alike for a field and an answer, with the line each writes when picked (gh-253) |
| `features/blank.js` | a blank to fill in, as any feature draws one (fields, definitions), and whether a page can be worked where it's drawn: not on a slide, not once exported, not once it's a record (`open-until:`) |
| `features/rows.js` | the page cut into rows, each passage beside the notes in the margin about it, whichever feature wrote them; and the block a note is written after (`lastBlockBefore`), where the words an aside chooses are |
| `features/mark.js`, `features/color.js` | a mark, words circled, underlined or highlighted, as styles draws one (`[quick]{circle}`) and asides does (`~a[quick]`); and the colours an author names, in the family's hue for each, as marks and an aside's key draw them |
| `features/fence.js` | what goes with a code fence, after it: its `output` fence and the notes on its marked lines, as highlight draws them and a layout keeps them in the fence's pane |
| `features/names.js` | the colour and generic font names CSS knows, for a style's `{red georgia}` and the front matter's `background:` and `font:` |
| `features/scheme.js` | short links, `scheme:path[label]`, as each scheme's feature declares one (`scripture:`, `rfc:`, `gh:`, `yt:`, ...): read in the text, and as the URL of a `[text](...)` link or a `![alt](...)` image, which shows what the scheme has to show, or else links |
| `features/asides/` | asides: lifted out of the source (`preprocess.js`), who they're from and what they're about (`key.js`), each a note in the page's margin, its cell drawn by the feature (`index.js`) and styled (`asides.css`), and the words they choose, marked last of all (`marks.js`, the feature's `late` plugin) and tied to them by a line (`preview.js`), whose composer writes one from the page, as a record it gives the page's sink (`Asides.setUp`; in reader, `writeAside`'s lines as one edit, gh-320) |
| `features/puzzles/` | puzzle fences: found and wrapped (`index.js`), drawn, played and posted back in the preview (`preview.js`) |
| `features/puzzles/kinds/` | one file per kind of puzzle; a file here is a fence name |
| `static/speaker.html`, `static/speaker.js` | the speaker view for a deck being presented |
| `static/overview.js`, `static/overview.css` | the overview, every slide as a thumbnail to pick from (`O`), shared by the deck and the speaker view |
| `static/spoken.js` | a slide as a screen reader hears it, shared by the deck and the preview frame, so the two say a slide alike |
| `test/dom.js` | a page for the tests of what runs in a browser (happy-dom's), and the preview frame as the server serves it |

Every file in a feature's directory, at any depth, is that feature's own, as a package's are in Java. Nothing outside it refers to one: not another feature, not what features share, not the core (`src/`), not the tests in `test/`, by an import, an `export ... from`, an `import()` or a `new URL(..., import.meta.url)`. What two features share goes at the top of `features/`. A feature's one public part is its descriptor, the default export of its `index.js`, and only `features/index.js` imports it; the rest reach a feature through `FEATURES`. A feature's own tests sit in its directory and may reach `src/` and `test/`. `npm run lint` fails on a reference that breaks this (`eslint.config.js`), so the core and every other feature work without any one of them.

Nor does one feature read another's state. A feature built on another names it in its `requires`, which puts it after that one, and reads that one's tokens in a core rule (`md.core.ruler.push`), which runs after the other's; it also reads the `env` names and token `meta` tags listed in `features/source.js`. It never reads another's placeholders, `MARKS.<name>`, or its own state, which each keeps on `env` under a `Symbol` of its own. Each name on that list says its type, what it holds, and how to read and write it, or that features may only read it. Lint fails on a feature that reads another's `MARKS`, or sets a name on `env` that isn't on that list or that features may only read, as `reader/feature-tangle`, saying which feature did it and what to do instead.

A preview frame is another origin than the app's, but its `<base>` is the app's `/content/`, so that a document's links and images find its files. A script the frame loads late (Mermaid's, say) is named from the frame's own `location`, `new URL('/features/...', location.href)`, never by a bare path, which the `<base>` would send to the app, where the frame's policy won't load it from and the app doesn't serve it. The frames' origin serves only what `preview.html` names, features' `preview` and `lazy` scripts, and the ES modules a feature's script `import()`s itself (`modules`), each with every module it imports, at its place in reader; anything else a frame needs goes there too (`src/server.js`).

PDF.js is vendored in `static/vendor/`, Mermaid in `features/mermaid/vendor/`, and the sites' marks in `features/social/icons/`; their versions and licenses are noted there.

## Screenshots for a review

`npm run shots` takes screenshots of a page as reader shows it, in Chromium, Firefox and WebKit, at a desktop width and a phone size with touch, in light, dark, more contrast and forced colours.
It starts its own reader on a free port, on a scratch copy of the file's folder, so nothing it does writes to the file.
Playwright is a dev dependency only, and `npm test` doesn't need its browsers, so they're installed once, when you first want shots:

```console
$ npx playwright install chromium firefox webkit
$ npm run shots -- test/fixtures/journal.md
# shots/journal.chromium.light.png, shots/journal.webkit.phone.dark.png, ...
```

Each file is named for what it shows: the file, the browser, the size (a desktop goes without saying) and the theme.
`shots/` isn't committed.

Each run also writes `report.html` beside the pictures, covering all of them in that folder, earlier runs' included.
Open it to narrow them down with pills for browser, size, theme and so on: pills in one category mean "or", and in different categories "and".
Click a picture to see it whole, and `←` and `→` step through what's showing.

Everything is 24 pictures, in a few seconds.
A review usually wants fewer, so choose with `--browser`, `--size` and `--theme`, each taking names separated by commas.
`--size` also takes a width in pixels, and a width under 600 is the phone at that width, with its touch.
`--out` keeps a before apart from an after:

```console
$ npm run shots -- test/fixtures/journal.md --size 900,360 --theme light,dark --page all --out shots/before
# ...make the change...
$ npm run shots -- test/fixtures/journal.md --size 900,360 --theme light,dark --page all --out shots/after
```

What's in a shot:

- **The page in Work,** the app's bar included: a workbook opens there, and anything else is taken there.
- **The whole document,** not only what fits on the screen, since the window is made as tall as the document.
  A document past 32000 pixels, which not every browser will draw, comes in parts: `.part1`, `.part2`.
  `--screen` shoots only what's on the screen, as someone would see it.
- **The first page,** of a workbook or a deck, which show a page at a time.
  `--page 3` is that page, and `--page all` is each of them, as `.page1`, `.page2`; the output says when there are more.

To shoot a particular state of a page, `--state` names a module whose default export gets it there.
It's given Playwright's `page`, the app, and `frame`, the document in its preview frame, and runs before each shot:

```js
// ticked.js: npm run shots -- notes.md --state ticked.js
export default async ({ frame }) => {
  await frame.locator('input[type=checkbox]').first().check();
};
```

A combination a browser can't emulate is skipped, and the output says so.
Forced colours are the one so far: WebKit answers the media query but draws the page in its own colours, so there's no `webkit.forced` picture.

Playwright's WebKit is Safari's engine, not Safari.
Safari-only behaviour still needs Safari itself: `safaridriver --enable` once on the machine, and then the real check is through it.

## The desktop app

`desktop/` is reader in a window of its own, for those who'd rather not
run a server: Electron, starting `src/server.js` for each folder opened.
It has its own `package.json`, for Electron and what builds it; what it
ships is this checkout, with the dependencies in the one above.

```console
$ cd desktop && npm install
$ npm start -- ~/Documents/notes      # run it from the checkout
$ npm run dist                        # the installer for this platform, in desktop/dist
```

## Working in batches

This is optional: any change can come as a PR of its own.
A batch is a few issues worked together and reviewed together, with an AI or without, before they go to `main` as one PR.
The skills and scripts in [`contributing/`](contributing/) take an AI through it; see [its README](contributing/README.md) to set them up.

1. **Start.** Choose the issues, and check them: their milestone, open PRs that mention them, and whether each still says what's wanted (`batch-start`).
   The batch goes on `review/YYYY.MM.DD`, named for the day it's reviewed, and each issue on `issue/gh-N` from it.
2. **Work.** Each commit on an issue's branch ends `See gh-N`, and is signed off (`git commit -s`).
   An issue is merged into the review branch with `--no-ff`, its merge commit saying `Closes gh-N`.
3. **Open the review.** The review is laid out in reader-markdown, in a folder for the day: an index of the batch, and a file for each issue to look at (`review-open`).
4. **Review it in rounds.** Write in those files, with `~` asides and ticked boxes, and the AI answers each round (`review-round`).
   A follow-up commit for an issue ends `Polish gh-N`.
5. **Close it.** Once nothing's left open, the review branch goes to `main` as a PR titled `Batch YYYY.MM.DD` (`review-close`).
   A committer merges it with a merge commit, never a squash or a rebase, so each `Closes gh-N` reaches `main` and closes its issue.

Afterwards, a retro of how it went carries what to try next time into the next batch (`retro`).

## The public API

Another package can depend on reader, pinned to a tag
(`"reader": "github:jzheaux/reader#v0.0.6"`), and import what
`package.json` `exports`, each from a file of its own: in `api/`, or a
feature's `api.js` for what's that feature's to know:

| | |
| --- | --- |
| `reader/render` | `render`, `makeRenderer`, `titleOf` and `FEATURES`: markdown to a page, `{ css, body, title }`, with every feature or only some; `ready`, which waits for the code languages a page needs, in a browser |
| `reader/export` | `exportHtml`: a page as one HTML file, as `reader export` writes it, or as a page that runs, with its source, scripts and policy of its own |
| `reader/asides` | `declareReviewer`, `writeAside` and `readAsides`: asides written into a file as reader reads them, and read back; `readKey`, the reviewers and topics a file declares; `STYLES`, the ways to mark words; `blankComments`, the source as an export carries it |
| `reader/build` | `readerPlugin` and `bundle`: reader's modules in another package's esbuild, for a browser, and reader's own `dist/`; the package brings its own esbuild |

These names, what they take and what they give, are what a tag promises;
everything else in reader is its own, and can be renamed or moved in any
change. So changing one of these, or taking one away, is a breaking change:
say so in its commit, and call it out in the release notes. Adding one is a
change to its file, `exports` and `test/api.test.js`, which checks that each
entry point has its names and nothing more, and that nothing outside them
can be imported.

## Releasing

Each version has a milestone, titled with the version, that closes with a
review ([how it's done](REVIEWING.md)). Bumping `package.json` and running the
[Release](.github/workflows/release.yml) workflow are in
[RELEASE.md](RELEASE.md).
