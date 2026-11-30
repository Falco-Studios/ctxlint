import fs from 'node:fs';
import path from 'node:path';
import type { ContextKind } from './types.js';

/** Directories that are never walked: dependencies, build output, VCS internals. */
export const SKIP_DIRS = new Set([
  '.git', '.hg', '.svn', 'node_modules', 'bower_components', 'vendor',
  'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache',
  '.parcel-cache', 'coverage', 'target', '.venv', 'venv', '__pycache__',
  '.tox', '.mypy_cache', '.pytest_cache', '.gradle', '.idea', '.vercel',
]);

export interface RepoIndex {
  /** All walked files, repo-relative with forward slashes. */
  files: string[];
  /** basename -> repo-relative paths */
  byBase: Map<string, string[]>;
  /** All directories that contain walked files, repo-relative. */
  dirs: string[];
  /** Names of every walked directory (any depth). */
  dirNames: Set<string>;
}

/** True when some file or directory in the repo ends with `rel` (e.g. `runtime/x.py` matches `src/pkg/runtime/x.py`). */
export function hasSuffixMatch(repo: RepoIndex, rel: string): boolean {
  const target = rel.replace(/\/$/, '');
  const suffix = '/' + target;
  const hit = (p: string) => p === target || p.endsWith(suffix);
  return repo.files.some(hit) || repo.dirs.some(hit);
}

export function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

export function walk(root: string): string[] {
  const out: string[] = [];
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) stack.push(r);
      } else if (e.isFile() || e.isSymbolicLink()) {
        out.push(r);
      }
    }
  }
  return out.sort();
}

export function buildIndex(root: string): RepoIndex {
  const files = walk(root);
  const byBase = new Map<string, string[]>();
  const dirSet = new Set<string>();
  for (const f of files) {
    const base = f.slice(f.lastIndexOf('/') + 1);
    const list = byBase.get(base);
    if (list) list.push(f);
    else byBase.set(base, [f]);
    for (let i = f.indexOf('/'); i !== -1; i = f.indexOf('/', i + 1)) dirSet.add(f.slice(0, i));
  }
  const dirs = [...dirSet].sort();
  const dirNames = new Set(dirs.map((d) => d.slice(d.lastIndexOf('/') + 1)));
  return { files, byBase, dirs, dirNames };
}

/** Which kind of agent context file a repo-relative path is, if any. */
export function contextKind(rel: string): ContextKind | null {
  const base = rel.slice(rel.lastIndexOf('/') + 1);
  if (base === 'CLAUDE.md' || base === 'CLAUDE.local.md') return 'claude';
  if (rel.startsWith('.claude/rules/') && base.endsWith('.md')) return 'claude';
  if (base === 'AGENTS.md') return 'agents';
  if (base === 'GEMINI.md') return 'gemini';
  if (base === '.cursorrules' || base === '.windsurfrules') return 'rules';
  if (rel.startsWith('.cursor/rules/') && base.endsWith('.mdc')) return 'cursor';
  if (rel === '.github/copilot-instructions.md') return 'copilot';
  if (rel.startsWith('.github/instructions/') && base.endsWith('.instructions.md')) return 'copilot';
  return null;
}
