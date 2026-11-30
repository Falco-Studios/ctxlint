# Changelog

## 0.1.0

Published on npm as `@falco-studios/ctxlint` (the command is still `ctxlint`).

Initial release.

- Discovers CLAUDE.md, AGENTS.md, GEMINI.md, Cursor rules, Copilot instructions and Windsurf rules.
- Rules: `missing-path`, `missing-file` (opt-in), `missing-script`, `missing-make-target`, `broken-import`, `unmatched-glob`, `token-budget`, `empty-file`.
- Output formats: pretty, JSON, GitHub Actions annotations.
- Config via `.ctxlintrc.json` or `package.json#ctxlint`; inline `ctxlint-disable` comments.
