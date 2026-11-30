import path from 'node:path';
import type { ParsedDoc, Span } from './markdown.js';

export interface Command {
  argv: string[];
  /** Absolute directory the command would run in (follows `cd x && ...` and `cd x` lines in a code block). */
  cwd: string;
  line: number;
  column: number;
  /** True for inline code spans (prose context), false for fenced code lines. */
  inline: boolean;
}

/** Fence languages whose lines are treated as shell commands. */
const SHELL_LANGS = new Set(['', 'sh', 'bash', 'zsh', 'shell', 'console', 'terminal', 'powershell', 'ps1', 'pwsh', 'cmd', 'bat', 'fish']);

const PROMPT = /^(?:\$|>|PS>|PS [^>]*>|%)\s+/;

function unquote(s: string): string {
  return s.replace(/^(['"])(.*)\1$/, '$2');
}

/**
 * Pull shell-ish commands out of inline code and shell fences. A command is
 * only recognised at the start of a code span/line or after `&&`, `||`, `;`
 * or `|`, so prose like "make sure" is never mistaken for `make`.
 */
export function extractCommands(doc: ParsedDoc, fileDir: string): Command[] {
  const out: Command[] = [];
  const blockCwd = new Map<number, string>();

  const scan = (span: Span, inline: boolean) => {
    const text = span.text.trim().replace(PROMPT, '').replace(/\s+#.*$/, '');
    if (!text || text.startsWith('#')) return;
    let cwd = span.block !== undefined ? blockCwd.get(span.block) ?? fileDir : fileDir;
    for (const seg of text.split(/\s*(?:&&|\|\||;|\|)\s*/)) {
      const argv = seg.trim().split(/\s+/).filter(Boolean).map(unquote);
      if (!argv.length) continue;
      if (argv[0] === 'cd') {
        const target = argv[1];
        if (target && !/[$~%]/.test(target)) cwd = path.resolve(cwd, target);
        continue;
      }
      out.push({ argv, cwd, line: span.line, column: span.column, inline });
    }
    // A bare `cd dir` line changes the directory for the rest of the block.
    if (span.block !== undefined && /^cd\s+\S+$/.test(text)) blockCwd.set(span.block, cwd);
  };

  for (const span of doc.inlineCode) scan(span, true);
  for (const span of doc.fenceLines) if (SHELL_LANGS.has(span.lang ?? '')) scan(span, false);
  return out;
}

const SCOPED_FLAG = /^(?:--filter|-F|--workspace|-w|--workspaces|-ws|--prefix|-C|--cwd|--dir|--recursive|-r|--if-present)(?:=.*)?$/;

const BUILTINS: Record<string, Set<string>> = {
  pnpm: new Set(['add', 'audit', 'bin', 'config', 'create', 'dedupe', 'deploy', 'dlx', 'env', 'exec', 'fetch', 'i', 'import', 'init', 'install', 'install-test', 'it', 'licenses', 'link', 'list', 'ls', 'outdated', 'pack', 'patch', 'patch-commit', 'prune', 'publish', 'rebuild', 'remove', 'rm', 'root', 'server', 'setup', 'store', 'un', 'uninstall', 'unlink', 'up', 'update', 'upgrade', 'why', 'self-update', 'approve-builds', 'version', 'help', 'catalog']),
  yarn: new Set(['add', 'audit', 'autoclean', 'bin', 'cache', 'config', 'constraints', 'create', 'dedupe', 'dlx', 'exec', 'explain', 'generate-lock-entry', 'global', 'help', 'import', 'info', 'init', 'install', 'licenses', 'link', 'list', 'login', 'logout', 'node', 'npm', 'outdated', 'owner', 'pack', 'patch', 'patch-commit', 'plugin', 'policies', 'publish', 'rebuild', 'remove', 'search', 'set', 'tag', 'team', 'unlink', 'unplug', 'up', 'upgrade', 'upgrade-interactive', 'version', 'versions', 'why', 'workspace', 'workspaces']),
  bun: new Set(['add', 'build', 'create', 'exec', 'i', 'init', 'install', 'link', 'outdated', 'patch', 'pm', 'publish', 'remove', 'repl', 'rm', 'test', 'unlink', 'update', 'upgrade', 'x', 'audit', 'info', 'why']),
};

export interface ScriptRef {
  name: string;
  /** `pnpm dev` (implicit) can also run a dependency's binary; `pnpm run dev` cannot. */
  implicit: boolean;
}

/** If argv invokes a package.json script, return its name. */
export function scriptRef(argv: string[]): ScriptRef | null {
  const [pm, sub, ...rest] = argv;
  if (pm !== 'npm' && pm !== 'pnpm' && pm !== 'yarn' && pm !== 'bun') return null;
  if (argv.some((a) => SCOPED_FLAG.test(a))) return null;
  if (!sub || sub.startsWith('-')) return null;

  let name: string | undefined;
  let implicit = false;
  if (sub === 'run' || sub === 'run-script' || sub === 'rum' || sub === 'urn') {
    name = rest.find((a) => !a.startsWith('-'));
  } else if (pm === 'npm') {
    if (sub === 'test' || sub === 't' || sub === 'tst') name = 'test';
    else return null;
  } else {
    if (BUILTINS[pm]!.has(sub)) return null;
    if (pm === 'bun' && /[./\\]/.test(sub)) return null; // `bun file.ts`
    name = sub;
    implicit = true;
  }
  if (!name || /[$<>{}*[\]]/.test(name)) return null;
  return { name, implicit };
}

/** Convenience wrapper returning just the script name. */
export function scriptName(argv: string[]): string | null {
  return scriptRef(argv)?.name ?? null;
}
