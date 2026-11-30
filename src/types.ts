import type { ParsedDoc } from './markdown.js';
import type { RepoIndex } from './repo.js';

export type Severity = 'error' | 'warn';
export type RuleSetting = Severity | 'off';

export type ContextKind = 'claude' | 'agents' | 'gemini' | 'cursor' | 'copilot' | 'rules';

export interface Diagnostic {
  /** Path relative to the repo root, always with forward slashes. */
  file: string;
  line: number;
  column: number;
  rule: string;
  severity: Severity;
  message: string;
}

export interface Config {
  rules: Record<string, RuleSetting>;
  /** Estimated-token budget per context file before `token-budget` fires. */
  maxTokens: number;
  /** Globs (repo-relative) for referenced paths that should never be reported. */
  ignorePaths: string[];
  /** Extra globs of files to treat as context files. */
  files: string[];
}

export interface ContextFile {
  absPath: string;
  relPath: string;
  kind: ContextKind;
  text: string;
  doc: ParsedDoc;
}

export interface RuleContext {
  root: string;
  file: ContextFile;
  config: Config;
  repo: RepoIndex;
  report(d: { line: number; column?: number; message: string }): void;
}

export interface Rule {
  id: string;
  defaultSeverity: Severity;
  /** Opt-in rule: only runs when enabled in config. */
  defaultOff?: boolean;
  description: string;
  check(ctx: RuleContext): void;
}

export interface LintResult {
  root: string;
  files: ContextFile[];
  diagnostics: Diagnostic[];
}
