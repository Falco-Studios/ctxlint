import type { Diagnostic, LintResult } from './types.js';

export type Format = 'pretty' | 'json' | 'github';

const useColor = (stream: NodeJS.WriteStream) =>
  !process.env.NO_COLOR && (Boolean(process.env.FORCE_COLOR) || stream.isTTY === true);

function paint(on: boolean) {
  const wrap = (code: number) => (s: string) => (on ? `\x1b[${code}m${s}\x1b[0m` : s);
  return { red: wrap(31), yellow: wrap(33), green: wrap(32), dim: wrap(2), bold: wrap(1), underline: wrap(4) };
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export function formatPretty(result: LintResult, color = useColor(process.stdout)): string {
  const c = paint(color);
  const { files, diagnostics } = result;
  if (!files.length) {
    return c.dim('No agent context files found (CLAUDE.md, AGENTS.md, GEMINI.md, .cursor/rules/*.mdc, .cursorrules, .github/copilot-instructions.md).') + '\n';
  }
  if (!diagnostics.length) {
    return c.green('✔') + ` ${plural(files.length, 'context file')} checked, no problems\n`;
  }

  const byFile = new Map<string, Diagnostic[]>();
  for (const d of diagnostics) {
    const list = byFile.get(d.file);
    if (list) list.push(d);
    else byFile.set(d.file, [d]);
  }

  let out = '';
  for (const [file, list] of byFile) {
    out += '\n' + c.underline(file) + '\n';
    const posWidth = Math.max(...list.map((d) => `${d.line}:${d.column}`.length));
    for (const d of list) {
      const pos = `${d.line}:${d.column}`.padEnd(posWidth);
      const sev = d.severity === 'error' ? c.red('error') : c.yellow('warn ');
      out += `  ${c.dim(pos)}  ${sev}  ${d.message}  ${c.dim(d.rule)}\n`;
    }
  }
  const errors = diagnostics.filter((d) => d.severity === 'error').length;
  const warnings = diagnostics.length - errors;
  const mark = errors ? c.red('✖') : c.yellow('⚠');
  out += `\n${mark} ${c.bold(plural(diagnostics.length, 'problem'))} (${plural(errors, 'error')}, ${plural(warnings, 'warning')}) in ${plural(files.length, 'context file')}\n`;
  return out;
}

export function formatJson(result: LintResult): string {
  return JSON.stringify(
    { files: result.files.map((f) => f.relPath), diagnostics: result.diagnostics },
    null,
    2,
  ) + '\n';
}

function escapeData(s: string): string {
  return s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function escapeProp(s: string): string {
  return escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

/** GitHub Actions workflow commands: annotations show inline on the PR diff. */
export function formatGithub(result: LintResult): string {
  return result.diagnostics
    .map((d) => {
      const level = d.severity === 'error' ? 'error' : 'warning';
      return `::${level} file=${escapeProp(d.file)},line=${d.line},col=${d.column},title=${escapeProp(`ctxlint (${d.rule})`)}::${escapeData(d.message)}`;
    })
    .join('\n') + (result.diagnostics.length ? '\n' : '') + formatPretty(result, false);
}

export function format(result: LintResult, kind: Format): string {
  if (kind === 'json') return formatJson(result);
  if (kind === 'github') return formatGithub(result);
  return formatPretty(result);
}
