# ctxlint

Linter that checks agent context files (CLAUDE.md, AGENTS.md, Cursor rules…) against the repo.

- Source: `src/`. Rules live in `src/rules/` and are registered in `src/rules/index.ts`.
- Markdown scanning: `src/markdown.ts`; command extraction: `src/commands.ts`.
- Tests: `test/lint.test.ts` (node:test, builds fixtures in a temp dir).

Commands:
- `npm test` builds and runs all tests
- `npm run selfcheck` lints this repo with the local build

No runtime dependencies. New rules need tests for what they catch and what they must ignore.
