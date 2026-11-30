# Contributing to ctxlint

Thanks for helping! ctxlint lives or dies by its false-positive rate, so the most valuable contributions are:

1. **False positives:** a snippet from a real context file that ctxlint flags but shouldn't.
2. **False negatives:** something stale that ctxlint should have caught.
3. **New file formats:** another agent tool's instruction file we don't discover yet.

When filing an issue, include the smallest Markdown snippet and the relevant repo layout (`package.json` scripts, file paths) that reproduces it.

## Development

```bash
npm install
npm test          # builds with tsc, then runs node --test
npm run selfcheck # runs ctxlint on this repo
```

Requirements: Node.js 20+. There are no runtime dependencies, so please keep it that way.

## Adding a rule

1. Create the rule in `src/rules/` (see `misc.ts` for small examples). A rule gets the parsed document (`inlineCode`, `fenceLines`, `links`, `proseLines`, `frontmatter`) and a repo index, and calls `ctx.report()`.
2. Register it in `src/rules/index.ts`.
3. Add tests in `test/lint.test.ts`, covering **both** what it should catch and what it must ignore.
4. Document it in the README rules table.

Prefer missing a problem over reporting a wrong one: a linter that cries wolf gets turned off.

## Commit style

Short imperative subject lines (`Add missing-make-target rule`, `Fix @import with trailing period`). One logical change per pull request.
