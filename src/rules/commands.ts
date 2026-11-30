import fs from 'node:fs';
import path from 'node:path';
import type { Rule } from '../types.js';
import type { RepoIndex } from '../repo.js';
import { extractCommands, scriptRef } from '../commands.js';
import { isNegatedLine } from '../markdown.js';
import { closest, findUp, isInside } from '../util.js';

interface Pkg {
  scripts: Record<string, string>;
  deps: Set<string>;
}

function readPkg(pkgPath: string): Pkg | null {
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (!pkg || typeof pkg !== 'object') return null;
    const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
    const deps = new Set<string>();
    for (const key of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
      if (pkg[key] && typeof pkg[key] === 'object') for (const d of Object.keys(pkg[key])) deps.add(d.split('/').pop()!);
    }
    return { scripts, deps };
  } catch {
    return null;
  }
}

/** Every package.json in the repo (workspaces), read once per lint run. */
const workspaceCache = new WeakMap<RepoIndex, Pkg[]>();
function workspacePkgs(root: string, repo: RepoIndex): Pkg[] {
  let pkgs = workspaceCache.get(repo);
  if (!pkgs) {
    pkgs = repo.files
      .filter((f) => f === 'package.json' || f.endsWith('/package.json'))
      .map((f) => readPkg(path.join(root, f)))
      .filter((p): p is Pkg => p !== null);
    workspaceCache.set(repo, pkgs);
  }
  return pkgs;
}

export const missingScript: Rule = {
  id: 'missing-script',
  defaultSeverity: 'error',
  description: 'An `npm run` / `pnpm` / `yarn` / `bun run` command names a script that no package.json defines.',
  check(ctx) {
    const fileDir = path.dirname(ctx.file.absPath);
    for (const cmd of extractCommands(ctx.file.doc, fileDir)) {
      const ref = scriptRef(cmd.argv);
      if (!ref) continue;
      if (!isInside(ctx.root, cmd.cwd)) continue;
      if (cmd.inline && isNegatedLine(ctx.file.doc, cmd.line)) continue;
      const invocation = cmd.argv.join(' ');
      const pkgPath = findUp(cmd.cwd, ctx.root, ['package.json']);
      if (!pkgPath) {
        ctx.report({ line: cmd.line, column: cmd.column, message: `"${invocation}" is documented but no package.json was found` });
        continue;
      }
      const pkg = readPkg(pkgPath);
      if (!pkg || ref.name in pkg.scripts) continue;

      // Monorepos document package-level scripts once ("run from within a package").
      const workspace = workspacePkgs(ctx.root, ctx.repo);
      if (workspace.some((p) => ref.name in p.scripts)) continue;
      // `pnpm tsx file.ts` runs a dependency's binary, not a script.
      if (ref.implicit && (pkg.deps.has(ref.name) || workspace.some((p) => p.deps.has(ref.name)))) continue;

      const rel = path.relative(ctx.root, pkgPath).split(path.sep).join('/');
      const hint = closest(ref.name, Object.keys(pkg.scripts));
      ctx.report({
        line: cmd.line,
        column: cmd.column,
        message: `Script "${ref.name}" is not defined in ${rel}${hint ? ` (did you mean "${hint}"?)` : ''}`,
      });
    }
  },
};

const MAKEFILES = ['GNUmakefile', 'makefile', 'Makefile'];

function makeTargets(src: string): Set<string> {
  const targets = new Set<string>();
  for (const m of src.matchAll(/^([^\s#:=%][^:=#]*?)\s*::?(?!=)/gm)) {
    for (const t of m[1]!.split(/\s+/)) if (t && !t.startsWith('.')) targets.add(t);
  }
  return targets;
}

export const missingMakeTarget: Rule = {
  id: 'missing-make-target',
  defaultSeverity: 'error',
  description: 'A `make <target>` command names a target the Makefile does not define.',
  check(ctx) {
    const fileDir = path.dirname(ctx.file.absPath);
    for (const cmd of extractCommands(ctx.file.doc, fileDir)) {
      if (cmd.argv[0] !== 'make') continue;
      if (cmd.argv.some((a) => /^(?:-C|-f|--directory|--file|--makefile)(?:=.*)?$/.test(a))) continue;
      const target = cmd.argv.slice(1).find((a) => !a.startsWith('-') && !a.includes('='));
      if (!target || !/^[\w.\-/]+$/.test(target)) continue;
      if (!isInside(ctx.root, cmd.cwd)) continue;
      if (cmd.inline && isNegatedLine(ctx.file.doc, cmd.line)) continue;
      const mf = findUp(cmd.cwd, ctx.root, MAKEFILES);
      if (!mf) {
        ctx.report({ line: cmd.line, column: cmd.column, message: `"make ${target}" is documented but there is no Makefile` });
        continue;
      }
      const src = fs.readFileSync(mf, 'utf8');
      if (/^-?s?include\s/m.test(src)) continue; // targets may come from included files
      const targets = makeTargets(src);
      if (targets.has(target)) continue;
      const hint = closest(target, targets);
      ctx.report({
        line: cmd.line,
        column: cmd.column,
        message: `Make target "${target}" is not defined${hint ? ` (did you mean "${hint}"?)` : ''}`,
      });
    }
  },
};
