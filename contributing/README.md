# Working in batches, with an AI

The skills here take a batch of issues from start to merge with an AI that reads the open [Agent Skills](https://agentskills.io/specification) format: each folder is one skill, its `SKILL.md` and its `scripts/`.
They're optional; [CONTRIBUTING.md](../CONTRIBUTING.md#working-in-batches) says how a batch goes.

- `batch-start`: check a batch's issues before work starts.
- `review-open`: lay out the review of a finished batch, in reader-markdown.
- `review-round`: answer each round of the review.
- `review-close`: check that nothing's left, then open the batch's PR into `main`.
- `retro`: a retro of how the review went.

Start each step in a new session: building the batch, `review-open`, each morning or half-day of review rounds, `review-close`, and the retro.
Every call reads the whole conversation again, so a session's calls cost more the longer it runs: on 2026-11-17, one afternoon's calls grew from 197K tokens each to 451K.
What the next session needs is already in the skills, the day's folder and its index, so each step starts by reading the index for where things stand.
`node contributing/review-close/scripts/cost.mjs <review date>` says what a review cost, from Claude Code's logs.

## Set up

```sh
node contributing/link.mjs
```

This links each skill into the git-ignored `.claude/skills/` (Claude Code) and `.agents/skills/` (Codex and others).
It also puts `reader-review` on your PATH, in `npm prefix -g`'s folder as `reader` is, or in `--bin <dir>`'s; `--unlink` takes it all away again.

## Trying a review's reader

```sh
reader-review <dir> [reader's options]
```

From any folder, as `reader <dir>`: it runs the newest `review/YYYY.MM.DD` worktree's `npm run dev`, or main's if there's none, so the page shows each change the batch makes.
`--at <branch>` runs another worktree's, such as `--at main`, and `--which` says which it would run.
reader takes the next free port after 8734, so it and the installed `reader` run side by side.

## Config

Each setting is the first of: `contributing/config.local.json` (git-ignored), an environment variable, what git or `gh` says, and a default.
None needs setting.

| Setting | Variable | Otherwise |
|---|---|---|
| `meetings`: the folder of day folders, one per review date | `READER_MEETINGS` | `.meetings/` in the main checkout |
| `repo`: where the issues are | `READER_REPO` | `gh repo set-default --view`, else `jzheaux/reader` |
| `contributor`: your name in the review files | `READER_CONTRIBUTOR` | the first word of `git config user.name` |
| `ai`: the AI's name in them | `READER_AI` | `Claude` |

```json
{ "meetings": "~/Documents/reader/meetings" }
```

`node contributing/lib/config.mjs` prints what's in use.
`READER_CONFIG` names a file to read in place of `config.local.json`, and `READER_CHECKOUT` a checkout to work on in place of this one; the tests use both.
