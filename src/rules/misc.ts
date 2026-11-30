import fs from 'node:fs';
import path from 'node:path';
import type { Rule } from '../types.js';
import { globToRegExp } from '../util.js';

const IMPORT = /(^|\s)@((?:\.{1,2}\/)?[\w\-][\w.\-/]*\.[A-Za-z0-9]+)(?=$|[\s,;:)!?]|\.(?:\s|$))/g;

export const brokenImport: Rule = {
  id: 'broken-import',
  defaultSeverity: 'error',
  description: 'A Claude `@path/to/file` import in CLAUDE.md points to a file that does not exist.',
  check(ctx) {
    if (ctx.file.kind !== 'claude') return;
    const fileDir = path.dirname(ctx.file.absPath);
    for (const span of ctx.file.doc.proseLines) {
      for (const m of span.text.matchAll(IMPORT)) {
        const target = m[2]!.replace(/[.]+$/, '');
        if (fs.existsSync(path.resolve(fileDir, target))) continue;
        ctx.report({
          line: span.line,
          column: m.index! + m[1]!.length + 1,
          message: `Import "@${target}" points to a missing file`,
        });
      }
    }
  },
};

export const tokenBudget: Rule = {
  id: 'token-budget',
  defaultSeverity: 'warn',
  description: 'The file is larger than the configured token budget (estimated at ~4 characters per token).',
  check(ctx) {
    const tokens = Math.ceil(ctx.file.text.length / 4);
    if (tokens <= ctx.config.maxTokens) return;
    ctx.report({
      line: 1,
      column: 1,
      message: `~${tokens} tokens exceeds the budget of ${ctx.config.maxTokens}; this file is sent with every request, consider trimming or splitting it`,
    });
  },
};

function parseGlobs(lines: string[], startLine: number): { pattern: string; line: number }[] {
  const out: { pattern: string; line: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^globs\s*:\s*(.*)$/.exec(lines[i]!);
    if (!m) continue;
    const value = m[1]!.trim();
    const line = startLine + i;
    const push = (s: string) => {
      const p = s.trim().replace(/^['"]|['"]$/g, '').trim();
      if (p) out.push({ pattern: p, line });
    };
    if (value.startsWith('[')) {
      value.replace(/^\[|\]$/g, '').split(',').forEach(push);
    } else if (value) {
      value.split(',').forEach(push);
    } else {
      for (let j = i + 1; j < lines.length; j++) {
        const item = /^\s*-\s*(.+)$/.exec(lines[j]!);
        if (!item) break;
        const p = item[1]!.trim().replace(/^['"]|['"]$/g, '');
        if (p) out.push({ pattern: p, line: startLine + j });
      }
    }
  }
  return out;
}

export const unmatchedGlob: Rule = {
  id: 'unmatched-glob',
  defaultSeverity: 'warn',
  description: 'A Cursor rule (.mdc) `globs:` pattern matches no file, so the rule never activates.',
  check(ctx) {
    if (ctx.file.kind !== 'cursor' || !ctx.file.doc.frontmatter) return;
    const { lines, startLine } = ctx.file.doc.frontmatter;
    for (const { pattern, line } of parseGlobs(lines, startLine)) {
      const p = pattern.replace(/^\.\//, '').replace(/^\//, '');
      const res = [globToRegExp(p)];
      if (!p.includes('/')) res.push(globToRegExp('**/' + p));
      if (ctx.repo.files.some((f) => res.some((r) => r.test(f)))) continue;
      ctx.report({ line, column: 1, message: `Glob "${pattern}" matches no files; this rule will never be applied` });
    }
  },
};

export const emptyFile: Rule = {
  id: 'empty-file',
  defaultSeverity: 'warn',
  description: 'The context file has no content besides whitespace or frontmatter.',
  check(ctx) {
    const { doc } = ctx.file;
    const hasContent =
      doc.inlineCode.length > 0 ||
      doc.fenceLines.length > 0 ||
      doc.proseLines.some((s) => s.text.replace(/<!--.*?-->/g, '').trim());
    if (hasContent) return;
    ctx.report({ line: 1, column: 1, message: 'File is empty' });
  },
};
