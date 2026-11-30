import fs from 'node:fs';
import path from 'node:path';

function escapeRe(s: string): string {
  return s.replace(/[.+^$()|[\]\\]/g, '\\$&');
}

function globSource(glob: string): string {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else {
          re += '.*';
        }
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else if (c === '{') {
      const end = glob.indexOf('}', i);
      if (end > i) {
        re += '(?:' + glob.slice(i + 1, end).split(',').map(globSource).join('|') + ')';
        i = end;
      } else {
        re += '\\{';
      }
    } else {
      re += escapeRe(c);
    }
  }
  return re;
}

/** Minimal glob matcher: `*`, `**`, `?`, `{a,b}`. Paths use forward slashes. */
export function globToRegExp(glob: string): RegExp {
  return new RegExp('^' + globSource(glob.replace(/^\.\//, '')) + '$');
}

export function matchesAny(rel: string, globs: RegExp[]): boolean {
  return globs.some((g) => g.test(rel) || g.test(rel.replace(/\/$/, '')));
}

export function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]!;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length]!;
}

export function closest(name: string, options: Iterable<string>, maxDistance = 2): string | undefined {
  let best: string | undefined;
  let bestD = maxDistance + 1;
  for (const o of options) {
    const d = levenshtein(name, o);
    if (d < bestD) {
      best = o;
      bestD = d;
    }
  }
  return best;
}

/** True when `child` is `parent` or inside it. */
export function isInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Walk from `start` up to `root` (inclusive) and return the first dir containing one of `names`. */
export function findUp(start: string, root: string, names: string[]): string | null {
  if (!isInside(root, start)) return null;
  let dir = start;
  for (;;) {
    for (const n of names) {
      const p = path.join(dir, n);
      if (fs.existsSync(p)) return p;
    }
    if (path.resolve(dir) === path.resolve(root)) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}
