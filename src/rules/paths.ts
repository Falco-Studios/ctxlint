import fs from 'node:fs';
import path from 'node:path';
import type { Rule, RuleContext } from '../types.js';
import { globToRegExp, matchesAny } from '../util.js';
import { hasSuffixMatch } from '../repo.js';
import { isNegatedLine } from '../markdown.js';

const EXT = /\.(?:[cm]?[jt]sx?|json|jsonc|json5|md|mdx|mdc|rst|ya?ml|toml|py|pyi|rb|go|rs|java|kt|kts|swift|m|mm|c|cc|cpp|cxx|h|hh|hpp|cs|fs|php|sh|bash|zsh|ps1|psm1|bat|cmd|css|scss|sass|less|html?|vue|svelte|astro|sql|prisma|graphql|gql|proto|txt|lock|env|ini|cfg|conf|xml|csv|ipynb|tf|tfvars|lua|dart|ex|exs|erl|zig|nix|gradle|properties|plist|svg|png|jpe?g|gif|webp|ico)$/i;

const KNOWN_NAMES = new Set([
  'Dockerfile', 'Makefile', 'GNUmakefile', 'Procfile', 'Gemfile', 'Rakefile',
  'Jenkinsfile', 'Justfile', 'justfile', 'Vagrantfile', 'Brewfile', 'LICENSE', 'CODEOWNERS',
]);

/** "Next.js", "Three.js" etc. are technologies, not files. */
const TECH_JS = new Set([
  'node.js', 'next.js', 'nuxt.js', 'vue.js', 'react.js', 'angular.js', 'ember.js', 'express.js',
  'nest.js', 'three.js', 'chart.js', 'd3.js', 'p5.js', 'anime.js', 'alpine.js', 'solid.js',
  'preact.js', 'deno.js', 'bun.js', 'htmx.js', 'svelte.js', 'knockout.js', 'backbone.js',
  'socket.io', 'moment.js', 'day.js', 'video.js', 'pixi.js', 'babylon.js', 'phaser.js', 'tone.js',
  'matter.js', 'paper.js', 'fabric.js', 'leaflet.js', 'highlight.js', 'prism.js', 'marked.js',
  'require.js', 'mithril.js', 'stimulus.js', 'lit.js', 'electron.js', 'gatsby.js', 'remix.js',
]);

function normalize(raw: string): string | null {
  let t = raw.trim().replace(/\\/g, '/');
  t = t.replace(/(?::\d+){1,2}$/, '').replace(/#L\d+(?:-L?\d+)?$/, '');
  if (!t || t.length > 200) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return null; // URL, scheme or drive letter
  if (/^[/~\-@$%]/.test(t)) return null; // absolute, home, flag, package scope, variable
  if (!/^[\w.\-/[\]()+@]+$/.test(t)) return null; // spaces, globs, placeholders, calls
  while (t.startsWith('./')) t = t.slice(2);
  if (!t || /^\.+\/?$/.test(t)) return null;
  return t;
}

function existsFrom(bases: string[], rel: string): boolean {
  return bases.some((b) => fs.existsSync(path.resolve(b, rel)));
}

function suggestion(ctx: RuleContext, rel: string): string {
  const base = rel.replace(/\/$/, '').split('/').pop()!;
  const hits = ctx.repo.byBase.get(base);
  if (!hits?.length) return '';
  const shown = hits.slice(0, 2).map((h) => `"${h}"`).join(' or ');
  return ` (found ${shown})`;
}

function ignoreGlobs(ctx: RuleContext): RegExp[] {
  return ctx.config.ignorePaths.map(globToRegExp);
}

export const missingPath: Rule = {
  id: 'missing-path',
  defaultSeverity: 'error',
  description: 'A path in inline code or a link does not exist in the repo.',
  check(ctx) {
    const fileDir = path.dirname(ctx.file.absPath);
    const ignore = ignoreGlobs(ctx);

    for (const span of ctx.file.doc.inlineCode) {
      const t = normalize(span.text);
      if (!t || !t.includes('/')) continue;
      if (matchesAny(t, ignore)) continue;
      const trailing = t.endsWith('/');
      const segments = t.replace(/\/$/, '').split('/');
      const base = segments[segments.length - 1]!;
      const first = segments[0]!;
      // A lone `cli/` or `latest/` is usually a concept or generated dir, not a reference.
      if (segments.length === 1) continue;
      const looksLikeFile = EXT.test(base) || KNOWN_NAMES.has(base);
      if (!looksLikeFile && !trailing) {
        // `react-dom/client` is a module specifier, `src/components` is a dir.
        if (first !== '..' && !existsFrom([fileDir, ctx.root], first)) continue;
      }
      // `.cache/x.json`, `.myapp/settings.json`: runtime/user-local dirs that are never committed.
      if (first.startsWith('.') && first !== '..' && !ctx.repo.dirNames.has(first)) continue;
      if (existsFrom([fileDir, ctx.root], t)) continue;
      // Docs often use paths relative to an implied package dir (`runtime/x.py` for `src/pkg/runtime/x.py`).
      if (first !== '..' && hasSuffixMatch(ctx.repo, t)) continue;
      if (isNegatedLine(ctx.file.doc, span.line)) continue;
      ctx.report({ line: span.line, column: span.column, message: `Path "${t}" does not exist${suggestion(ctx, t)}` });
    }

    for (const span of ctx.file.doc.links) {
      let t = span.text;
      if (/^[a-z][a-z0-9+.-]*:/i.test(t) || t.startsWith('#') || t.startsWith('//')) continue;
      t = t.replace(/[?#].*$/, '');
      try {
        t = decodeURIComponent(t);
      } catch {
        /* keep raw */
      }
      if (!t) continue;
      const rel = t.startsWith('/') ? t.slice(1) : t;
      if (matchesAny(rel.replace(/^\.\//, ''), ignore)) continue;
      const base = t.startsWith('/') ? ctx.root : fileDir;
      if (fs.existsSync(path.resolve(base, rel))) continue;
      if (isNegatedLine(ctx.file.doc, span.line)) continue;
      ctx.report({ line: span.line, column: span.column, message: `Link target "${span.text}" does not exist${suggestion(ctx, rel)}` });
    }
  },
};

export const missingFile: Rule = {
  id: 'missing-file',
  defaultSeverity: 'warn',
  defaultOff: true,
  description: 'A bare filename in inline code matches no file anywhere in the repo (opt-in: bare names are often conventions or runtime files).',
  check(ctx) {
    const fileDir = path.dirname(ctx.file.absPath);
    const ignore = ignoreGlobs(ctx);
    for (const span of ctx.file.doc.inlineCode) {
      const t = normalize(span.text);
      if (!t || t.includes('/')) continue;
      if (!EXT.test(t) && !KNOWN_NAMES.has(t)) continue;
      if (TECH_JS.has(t.toLowerCase())) continue;
      if (matchesAny(t, ignore)) continue;
      if (ctx.repo.byBase.has(t)) continue;
      if (existsFrom([fileDir, ctx.root], t)) continue;
      if (isNegatedLine(ctx.file.doc, span.line)) continue;
      ctx.report({ line: span.line, column: span.column, message: `File "${t}" was not found anywhere in the repo` });
    }
  },
};
