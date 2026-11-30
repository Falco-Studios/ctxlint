import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lint, mergeConfig, parseDoc, formatGithub } from '../src/index.js';
import { scriptName } from '../src/commands.js';
import { globToRegExp } from '../src/util.js';

function repo(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ctxlint-'));
  for (const [rel, content] of Object.entries(files)) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  }
  return root;
}

function run(files: Record<string, string>, config?: unknown) {
  const root = repo(files);
  return lint(root, { config: mergeConfig(config) }).diagnostics;
}

const ids = (ds: { rule: string }[]) => ds.map((d) => d.rule);
const pkg = (scripts: Record<string, string>) => JSON.stringify({ name: 'x', scripts });

// ---------------------------------------------------------------- discovery

test('discovers all supported context files', () => {
  const root = repo({
    'CLAUDE.md': '# a',
    'packages/web/CLAUDE.md': '# b',
    'AGENTS.md': '# c',
    'GEMINI.md': '# d',
    '.cursorrules': 'e',
    '.cursor/rules/style.mdc': '---\ndescription: x\n---\nf',
    '.github/copilot-instructions.md': 'g',
    '.github/instructions/ts.instructions.md': 'h',
    'node_modules/pkg/CLAUDE.md': 'ignored',
    'docs/README.md': 'not a context file',
  });
  const files = lint(root).files.map((f) => f.relPath).sort();
  assert.deepEqual(files, [
    '.cursor/rules/style.mdc',
    '.cursorrules',
    '.github/copilot-instructions.md',
    '.github/instructions/ts.instructions.md',
    'AGENTS.md',
    'CLAUDE.md',
    'GEMINI.md',
    'packages/web/CLAUDE.md',
  ]);
});

// ---------------------------------------------------------------- missing-path

test('missing-path: reports stale paths, accepts existing ones', () => {
  const ds = run({
    'src/app.ts': '',
    'CLAUDE.md': 'Entry is `src/app.ts`, helpers in `src/old/helpers.ts`.\nSee `./src/app.ts:12` too.',
  });
  assert.deepEqual(ids(ds), ['missing-path']);
  assert.equal(ds[0]!.line, 1);
  assert.equal(ds[0]!.column, 36);
  assert.match(ds[0]!.message, /src\/old\/helpers\.ts/);
});

test('missing-path: suggests where a moved file lives now', () => {
  const ds = run({ 'lib/new/helpers.ts': '', 'CLAUDE.md': '`src/helpers.ts`' });
  assert.match(ds[0]!.message, /found "lib\/new\/helpers\.ts"/);
});

test('missing-path: ignores module specifiers, URLs, globs, placeholders and commands', () => {
  const ds = run({
    'src/x.ts': '',
    'package.json': pkg({ build: 'tsc' }),
    'CLAUDE.md': [
      'Import from `react-dom/client` and `@scope/pkg/sub`.',
      'Visit `https://example.com/a/b.md`.',
      'Tests match `src/**/*.test.ts` and live in `<pkg>/test.ts`.',
      'Run `npm run build` then `git commit -m "fix: x/y.ts"`.',
      'Absolute `/etc/hosts.conf` and home `~/.claude/settings.json` are not repo paths.',
      'Env goes in `.env.local` / `config/.env`.',
    ].join('\n'),
  });
  assert.deepEqual(ds, []);
});

test('missing-path: checks directories that exist only partially', () => {
  const ds = run({ 'src/a.ts': '', 'CLAUDE.md': 'Components live in `src/components/` and `src/hooks`.' });
  assert.deepEqual(ids(ds), ['missing-path', 'missing-path']);
});

test('missing-path: accepts paths relative to an implied package dir', () => {
  const ds = run({
    'src/pkg/runtime/process.py': '',
    'src/pkg/ui/menus/x.py': '',
    'CLAUDE.md': 'See `runtime/process.py` and `ui/menus/`.\nAlso `runtime/gone.py`.',
  });
  assert.deepEqual(ds.map((d) => d.message), ['Path "runtime/gone.py" does not exist']);
});

test('missing-path: ignores lone directory names and uncommitted dot-dirs', () => {
  const ds = run({
    'src/a.ts': '',
    'CLAUDE.md': 'Output goes to `_fresh/` and `latest/`. Settings in `.myapp/settings.json`.',
  });
  assert.deepEqual(ds, []);
});

test('missing-path: resolves relative to the context file first', () => {
  const ds = run({
    'packages/web/src/page.tsx': '',
    'packages/web/CLAUDE.md': 'Edit `src/page.tsx`.',
  });
  assert.deepEqual(ds, []);
});

test('missing-path: checks markdown links but not anchors or external URLs', () => {
  const ds = run({
    'docs/setup.md': '',
    'AGENTS.md': '[setup](docs/setup.md#install) [gone](docs/gone.md) [web](https://x.dev) [top](#top)\n\n[ref]: ./docs/missing.md',
  });
  assert.deepEqual(ds.map((d) => d.message), [
    'Link target "docs/gone.md" does not exist',
    'Link target "./docs/missing.md" does not exist',
  ]);
});

test('missing-path: ignores paths in non-shell code fences', () => {
  const ds = run({ 'CLAUDE.md': '```ts\nimport x from "./src/nope.ts";\n```' });
  assert.deepEqual(ds, []);
});

test('ignorePaths config suppresses matches', () => {
  const ds = run({ 'CLAUDE.md': '`generated/api.ts`' }, { ignorePaths: ['generated/**'] });
  assert.deepEqual(ds, []);
});

// ---------------------------------------------------------------- missing-file

test('missing-file: is opt-in', () => {
  assert.deepEqual(run({ 'CLAUDE.md': '`webpack.config.js`' }), []);
});

test('missing-file: bare filenames are searched across the repo', () => {
  const ds = run({
    'deep/nested/vite.config.ts': '',
    'CLAUDE.md': 'Config is in `vite.config.ts`. Old config `webpack.config.js`. We use `Next.js` and `Node.js`.',
  }, { rules: { 'missing-file': 'warn' } });
  assert.deepEqual(ids(ds), ['missing-file']);
  assert.match(ds[0]!.message, /webpack\.config\.js/);
  assert.equal(ds[0]!.severity, 'warn');
});

// ---------------------------------------------------------------- missing-script

test('missing-script: detects undefined npm/pnpm/yarn/bun scripts', () => {
  const ds = run({
    'package.json': pkg({ build: 'tsc', test: 'node --test', dev: 'vite' }),
    'CLAUDE.md': [
      '- Build: `npm run build`',
      '- Test: `npm test`',
      '- Lint: `npm run lint`',
      '```bash',
      '$ pnpm dev',
      'pnpm install && pnpm typecheck',
      'yarn biuld',
      'bun run format  # formats everything',
      'npm run build # comment is not part of the command',
      '```',
    ].join('\n'),
  });
  assert.deepEqual(
    ds.map((d) => d.message),
    [
      'Script "lint" is not defined in package.json',
      'Script "typecheck" is not defined in package.json',
      'Script "biuld" is not defined in package.json (did you mean "build"?)',
      'Script "format" is not defined in package.json',
    ],
  );
});

test('missing-script: follows `cd dir &&` and nearest package.json', () => {
  const ds = run({
    'package.json': pkg({}),
    'web/package.json': pkg({ dev: 'vite' }),
    'CLAUDE.md': '`cd web && npm run dev`\n\n`cd web && npm run serve`',
  });
  assert.deepEqual(ds.map((d) => `${d.line} ${d.message}`), ['3 Script "serve" is not defined in web/package.json']);
});

test('missing-script: skips workspace-scoped commands', () => {
  const ds = run({
    'package.json': pkg({}),
    'CLAUDE.md': '`pnpm --filter web dev` `npm run build -w app` `yarn workspace web dev`',
  });
  assert.deepEqual(ds, []);
});

test('missing-script: monorepo package scripts, binaries and multi-line cd', () => {
  const ds = run({
    'package.json': pkg({ build: 'turbo build' }),
    'packages/ai/package.json': pkg({ 'test:node': 'vitest' }),
    'examples/demo/package.json': JSON.stringify({ devDependencies: { tsx: '1' }, scripts: { start: 'x' } }),
    'AGENTS.md': [
      'From a package dir: `pnpm test:node`',
      '```bash',
      'cd examples/demo',
      'pnpm tsx src/main.ts',
      'pnpm start',
      'pnpm nope',
      '```',
      '`pnpm run tsx`',
    ].join('\n'),
  });
  assert.deepEqual(ds.map((d) => `${d.line} ${d.message}`), [
    '6 Script "nope" is not defined in examples/demo/package.json',
    '8 Script "tsx" is not defined in package.json',
  ]);
});

test('negated mentions are not reported', () => {
  const ds = run({
    'package.json': pkg({}),
    'src/a.ts': '',
    'CLAUDE.md': [
      'Do not create flat files like `src/stream-text/openai.ts`.',
      'This repo has no `src/config.json`.',
      "Don't run `npm run legacy-build` anymore.",
      'Edit `src/gone.ts`.',
    ].join('\n'),
  });
  assert.deepEqual(ds.map((d) => d.line), [4]);
});

test('missing-script: reports when there is no package.json at all', () => {
  const ds = run({ 'CLAUDE.md': '`npm run build`' });
  assert.match(ds[0]!.message, /no package\.json/);
});

test('scriptName recognises the common forms', () => {
  assert.equal(scriptName(['npm', 'run', 'build']), 'build');
  assert.equal(scriptName(['npm', 'run', '--silent', 'build']), 'build');
  assert.equal(scriptName(['npm', 'install']), null);
  assert.equal(scriptName(['npm', 'start']), null);
  assert.equal(scriptName(['pnpm', 'add', 'zod']), null);
  assert.equal(scriptName(['yarn', 'dev']), 'dev');
  assert.equal(scriptName(['bun', 'test']), null);
  assert.equal(scriptName(['bun', 'index.ts']), null);
  assert.equal(scriptName(['npx', 'vitest']), null);
});

// ---------------------------------------------------------------- missing-make-target

test('missing-make-target: checks targets and ignores prose', () => {
  const ds = run({
    Makefile: '.PHONY: build test\nbuild:\n\tgo build\ntest: build\n\tgo test ./...\nVAR := 1\n',
    'AGENTS.md': 'Make sure to run `make test` and `make lint`.\n```sh\nmake buld\n```',
  });
  assert.deepEqual(ds.map((d) => d.message), [
    'Make target "lint" is not defined',
    'Make target "buld" is not defined (did you mean "build"?)',
  ]);
});

test('missing-make-target: finds the Makefile in a parent directory', () => {
  const ds = run({
    Makefile: 'install:\n\techo ok\n',
    'tests/AGENTS.md': 'Run `make install` then `make install-all`.',
  });
  assert.deepEqual(ds.map((d) => d.message), ['Make target "install-all" is not defined']);
});

// ---------------------------------------------------------------- broken-import

test('broken-import: checks @imports in CLAUDE.md only', () => {
  const ds = run({
    'README.md': '',
    'docs/style.md': '',
    'CLAUDE.md': 'See @README.md and @docs/style.md and @docs/gone.md.\nEmail me at a@b.com, use `@types/node` and @types/node.\nPersonal: @~/.claude/me.md',
    'AGENTS.md': 'See @docs/gone.md',
  });
  assert.deepEqual(ds.map((d) => `${d.file}:${d.line}:${d.column} ${d.message}`), [
    'CLAUDE.md:1:39 Import "@docs/gone.md" points to a missing file',
  ]);
});

// ---------------------------------------------------------------- unmatched-glob

test('unmatched-glob: flags Cursor rule globs that match nothing', () => {
  const ds = run({
    'src/a.tsx': '',
    '.cursor/rules/react.mdc': '---\ndescription: React\nglobs: src/**/*.tsx, *.vue\nalwaysApply: false\n---\nUse hooks.',
    '.cursor/rules/py.mdc': '---\nglobs:\n  - "**/*.py"\n---\nUse ruff.',
  });
  assert.deepEqual(ds.map((d) => `${d.file}:${d.line} ${d.message}`), [
    '.cursor/rules/py.mdc:3 Glob "**/*.py" matches no files; this rule will never be applied',
    '.cursor/rules/react.mdc:3 Glob "*.vue" matches no files; this rule will never be applied',
  ]);
});

// ---------------------------------------------------------------- token-budget / empty-file

test('token-budget: warns above maxTokens', () => {
  const ds = run({ 'CLAUDE.md': 'x'.repeat(4100) }, { maxTokens: 1000 });
  assert.deepEqual(ids(ds), ['token-budget']);
  assert.match(ds[0]!.message, /~1025 tokens/);
});

test('empty-file: flags empty context files', () => {
  assert.deepEqual(ids(run({ 'AGENTS.md': '\n  \n' })), ['empty-file']);
  assert.deepEqual(run({ 'AGENTS.md': '`npx x`' }), []);
});

// ---------------------------------------------------------------- config & directives

test('rules can be turned off or re-levelled', () => {
  const files = { 'CLAUDE.md': '`src/nope.ts` `nope.json`' };
  assert.deepEqual(run(files, { rules: { 'missing-path': 'off' } }), []);
  assert.deepEqual(
    run(files, { rules: { 'missing-path': 'warn', 'missing-file': 'error' } }).map((d) => `${d.rule}:${d.severity}`),
    ['missing-path:warn', 'missing-file:error'],
  );
});

test('inline disable comments', () => {
  const ds = run({
    'CLAUDE.md': [
      '<!-- ctxlint-disable-next-line -->',
      '`src/a.ts`',
      '<!-- ctxlint-disable-next-line missing-file -->',
      '`src/b.ts`',
      '`src/c.ts`',
    ].join('\n'),
  });
  assert.deepEqual(ds.map((d) => d.line), [4, 5]);
  assert.deepEqual(run({ 'CLAUDE.md': '<!-- ctxlint-disable missing-path -->\n`src/a.ts`' }), []);
});

test('mergeConfig validates input', () => {
  assert.throws(() => mergeConfig({ rules: { 'missing-path': 'loud' } }), /must be "error", "warn" or "off"/);
  assert.throws(() => mergeConfig({ maxTokens: -1 }), /positive/);
  assert.throws(() => mergeConfig({ ignorePaths: 'x' }), /array of strings/);
});

test('.ctxlintrc.json is picked up', () => {
  const root = repo({ '.ctxlintrc.json': '{"rules":{"missing-path":"off"}}', 'CLAUDE.md': '`src/x.ts`' });
  assert.deepEqual(lint(root).diagnostics, []);
});

// ---------------------------------------------------------------- helpers & formats

test('parseDoc tracks positions, fences and frontmatter', () => {
  const doc = parseDoc('---\nglobs: x\n---\nA `b` c\n````md\n```\n`inside`\n```\n````\n`d`');
  assert.deepEqual(doc.frontmatter, { lines: ['globs: x'], startLine: 2 });
  assert.deepEqual(doc.inlineCode.map((s) => [s.text, s.line, s.column]), [['b', 4, 4], ['d', 10, 2]]);
  assert.equal(doc.fenceLines.length, 3);
});

test('globToRegExp', () => {
  assert.ok(globToRegExp('src/**/*.ts').test('src/a/b/c.ts'));
  assert.ok(globToRegExp('src/**/*.ts').test('src/c.ts'));
  assert.ok(!globToRegExp('src/*.ts').test('src/a/c.ts'));
  assert.ok(globToRegExp('*.{ts,tsx}').test('a.tsx'));
  assert.ok(globToRegExp('.env*').test('.env.local'));
});

test('github format escapes annotation data', () => {
  const out = formatGithub({
    root: '/',
    files: [],
    diagnostics: [{ file: 'a,b.md', line: 1, column: 2, rule: 'r', severity: 'warn', message: '50%\nx' }],
  });
  assert.match(out, /^::warning file=a%2Cb\.md,line=1,col=2,title=ctxlint \(r\)::50%25%0Ax$/m);
});
