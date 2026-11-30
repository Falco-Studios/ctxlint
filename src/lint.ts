import fs from 'node:fs';
import path from 'node:path';
import type { Config, ContextFile, Diagnostic, LintResult, Rule } from './types.js';
import { parseDoc, isDisabled } from './markdown.js';
import { buildIndex, contextKind } from './repo.js';
import { loadConfig } from './config.js';
import { rules as allRules } from './rules/index.js';
import { globToRegExp } from './util.js';

export interface LintOptions {
  /** Overrides the config found in the repo. */
  config?: Config;
  rules?: Rule[];
}

export function lint(rootDir: string, options: LintOptions = {}): LintResult {
  const root = path.resolve(rootDir);
  const config = options.config ?? loadConfig(root).config;
  const rules = options.rules ?? allRules;
  const repo = buildIndex(root);

  const extra = config.files.map(globToRegExp);
  const files: ContextFile[] = [];
  for (const rel of repo.files) {
    const kind = contextKind(rel) ?? (extra.some((r) => r.test(rel)) ? 'agents' : null);
    if (!kind) continue;
    const absPath = path.join(root, rel);
    const text = fs.readFileSync(absPath, 'utf8');
    files.push({ absPath, relPath: rel, kind, text, doc: parseDoc(text) });
  }

  const diagnostics: Diagnostic[] = [];
  for (const file of files) {
    for (const rule of rules) {
      const severity = config.rules[rule.id] ?? (rule.defaultOff ? 'off' : rule.defaultSeverity);
      if (severity === 'off') continue;
      rule.check({
        root,
        file,
        config,
        repo,
        report(d) {
          if (isDisabled(file.doc, d.line, rule.id)) return;
          diagnostics.push({
            file: file.relPath,
            line: d.line,
            column: d.column ?? 1,
            rule: rule.id,
            severity,
            message: d.message,
          });
        },
      });
    }
  }

  diagnostics.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column);
  return { root, files, diagnostics };
}
