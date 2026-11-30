# ctxlint

[![npm](https://img.shields.io/npm/v/@falco-studios/ctxlint)](https://www.npmjs.com/package/@falco-studios/ctxlint) [![CI](https://github.com/Falco-Studios/ctxlint/actions/workflows/ci.yml/badge.svg)](https://github.com/Falco-Studios/ctxlint/actions/workflows/ci.yml) [![license](https://img.shields.io/npm/l/@falco-studios/ctxlint)](LICENSE) ![dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)

**Your `CLAUDE.md` says `npm run lint`. That script was deleted three months ago. Your agent doesn't know that.**

`ctxlint` checks agent context files (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, Cursor rules, Copilot instructions) against the repository they describe. It catches paths that moved, scripts that were renamed, imports that broke, and rules that can never apply, before your coding agent wastes a turn on them.

```console
$ npx @falco-studios/ctxlint

CLAUDE.md
  14:12  error  Path "src/lib/auth.ts" does not exist (found "src/server/auth.ts")  missing-path
  22:5   error  Script "lint" is not defined in package.json (did you mean "lint:fix"?)  missing-script
  31:1   error  Import "@docs/architecture.md" points to a missing file  broken-import

.cursor/rules/react.mdc
  3:1    warn   Glob "app/**/*.jsx" matches no files; this rule will never be applied  unmatched-glob

✖ 4 problems (3 errors, 1 warning) in 3 context files
```

Zero dependencies, runs offline, no API keys, no LLM calls. It reads files and checks them against your repo, the way a type checker checks imports.

## Why

Context files are code that nobody compiles. They're written once, then the repo moves on:

- a folder gets renamed and the instructions keep pointing at the old one,
- `npm run test:unit` becomes `npm run test`, but the agent keeps trying the old name,
- an `@import` in `CLAUDE.md` silently stops resolving,
- a Cursor rule's `globs:` no longer matches anything, so the rule never fires,
- the file grows to 15k tokens and gets sent with every single request.

Each of these costs agent turns, tokens and wrong edits. `ctxlint` makes them a CI failure instead.

## Usage

```bash
npx @falco-studios/ctxlint              # lint the current repo
npx @falco-studios/ctxlint path/to/repo
npx @falco-studios/ctxlint --list       # show which files would be checked
npx @falco-studios/ctxlint --rules      # show all rules
```

Or install it once and use the short `ctxlint` command:

```bash
npm install -g @falco-studios/ctxlint
ctxlint
```

| Option | |
|---|---|
| `--format pretty\|json\|github` | Output format. Defaults to `github` inside GitHub Actions. |
| `--max-warnings <n>` | Fail when there are more than `n` warnings. |
| `--max-tokens <n>` | Token budget per file for `token-budget` (default 4000). |
| `--quiet` | Errors only. |

Exit code `0` means no errors, `1` means errors (or too many warnings), `2` means bad usage or config.

## Files checked

| Tool | Files |
|---|---|
| Claude Code | `CLAUDE.md` (any directory), `CLAUDE.local.md`, `.claude/rules/**/*.md` |
| Codex, Jules, Amp and others ([AGENTS.md](https://agents.md)) | `AGENTS.md` (any directory) |
| Gemini CLI | `GEMINI.md` |
| Cursor | `.cursor/rules/**/*.mdc`, `.cursorrules` |
| GitHub Copilot | `.github/copilot-instructions.md`, `.github/instructions/**/*.instructions.md` |
| Windsurf | `.windsurfrules` |

`node_modules`, build output and other generated directories are skipped. Add more files with the `files` config option.

## Rules

| Rule | Default | What it catches |
|---|---|---|
| `missing-path` | error | A path in `inline code` or a `[link](target)` that doesn't exist. Suggests where a file with the same name lives now. |
| `missing-file` | off | Opt-in. A bare filename like `` `vite.config.ts` `` that exists nowhere in the repo. Off by default because bare names are often conventions or runtime files. |
| `missing-script` | error | `npm run x`, `npm test`, `pnpm x`, `yarn x`, `bun run x` where `x` isn't defined in the nearest `package.json` (or any workspace package). Follows `cd dir && …` and `cd` lines in code blocks. |
| `missing-make-target` | error | `make x` where the Makefile has no target `x`. |
| `broken-import` | error | A Claude Code `@path/to/file` import that doesn't resolve. |
| `unmatched-glob` | warn | A Cursor rule whose `globs:` match no file, so the rule never activates. |
| `token-budget` | warn | A file larger than the token budget (~4 chars per token). |
| `empty-file` | warn | A context file with no content. |

### How it avoids false positives

Context files are prose, so ctxlint is deliberately conservative:

- Commands are only recognised at the start of a code span or shell code block (or after `&&`, `;`, `|`). "Make sure to…" is never `make`.
- Code blocks in `ts`, `json` and other non-shell languages are not scanned for paths or commands.
- URLs, globs (`src/**/*.ts`), placeholders (`<pkg>/x.ts`), absolute and home paths, `@scope/packages` and module specifiers like `react-dom/client` are ignored.
- Workspace-scoped commands (`pnpm --filter`, `npm -w`, `yarn workspace`) are skipped instead of guessed.
- Paths written relative to a package (`runtime/x.py` for `src/pkg/runtime/x.py`) are accepted when a matching file exists.
- Lone directory names (`cli/`) and uncommitted dot-dirs (`.cache/x.json`) are ignored.
- Negated mentions ("do **not** create `src/x.ts`", "this repo has **no** `aw.json`") are skipped.
- In monorepos, a script counts as defined if any workspace package defines it; `pnpm tsx` runs a dependency binary, not a script.
- `.env*` files and build output directories are ignored by default.

ctxlint is tested against the context files of real open-source repositories to keep false positives near zero.

If something is still wrong, please [open an issue](https://github.com/Falco-Studios/ctxlint/issues) with the snippet.

## Configuration

`.ctxlintrc.json` in the repo root, or a `"ctxlint"` key in `package.json`:

```json
{
  "rules": {
    "missing-file": "warn",
    "token-budget": "error"
  },
  "maxTokens": 6000,
  "ignorePaths": ["generated/**", "examples/**"],
  "files": ["docs/agents/*.md"]
}
```

### Inline suppression

```markdown
<!-- ctxlint-disable-next-line missing-path -->
The legacy client lived in `src/legacy/client.ts`.

<!-- ctxlint-disable -->           ← whole file, all rules
<!-- ctxlint-disable token-budget --> ← whole file, one rule
```

## CI

### GitHub Actions

One line with the bundled action:

```yaml
      - uses: Falco-Studios/ctxlint@v1
```

Or call it directly:

```yaml
name: ctxlint
on: [pull_request]
jobs:
  ctxlint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 22
      - run: npx @falco-studios/ctxlint
```

Inside GitHub Actions the output switches to annotations automatically, so problems show up inline on the pull request diff.

### pre-commit / lint-staged

```json
{
  "lint-staged": {
    "{CLAUDE,AGENTS,GEMINI}.md": "ctxlint"
  }
}
```

## API

```js
import { lint, formatPretty } from '@falco-studios/ctxlint';

const result = lint('.');
console.log(result.diagnostics); // [{ file, line, column, rule, severity, message }]
```

## Contributing

Bug reports with a failing snippet are the most useful contribution. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT
