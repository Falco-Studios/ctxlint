#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { lint } from './lint.js';
import { loadConfig, ConfigError } from './config.js';
import { format, type Format } from './format.js';
import { rules } from './rules/index.js';

const HELP = `ctxlint - lint agent context files (CLAUDE.md, AGENTS.md, Cursor rules, Copilot instructions) against your repo

Usage
  ctxlint [dir] [options]

Options
  --format <pretty|json|github>  Output format (default: pretty; "github" when GITHUB_ACTIONS is set)
  --max-warnings <n>             Exit with code 1 when there are more than n warnings
  --max-tokens <n>               Token budget per file (default: 4000)
  --quiet                        Report errors only
  --list                         Print the context files that would be checked
  --rules                        Print all rules
  -v, --version                  Print version
  -h, --help                     Print this help

Exit codes
  0  no errors   1  errors (or too many warnings)   2  invalid usage or config
`;

function version(): string {
  const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  return pkg.version;
}

function fail(msg: string): never {
  process.stderr.write(`ctxlint: ${msg}\n`);
  process.exit(2);
}

function main(argv: string[]): number {
  let dir = '.';
  let fmt: Format = process.env.GITHUB_ACTIONS === 'true' ? 'github' : 'pretty';
  let maxWarnings = Infinity;
  let maxTokens: number | undefined;
  let quiet = false;
  let list = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const [flag, inline] = arg.startsWith('--') && arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined];
    const value = () => inline ?? argv[++i] ?? fail(`${flag} needs a value`);
    switch (flag) {
      case '-h':
      case '--help':
        process.stdout.write(HELP);
        return 0;
      case '-v':
      case '--version':
        process.stdout.write(version() + '\n');
        return 0;
      case '--rules':
        for (const r of rules) process.stdout.write(`${r.id.padEnd(20)} ${(r.defaultOff ? 'off' : r.defaultSeverity).padEnd(5)}  ${r.description}\n`);
        return 0;
      case '--format': {
        const v = value();
        if (v !== 'pretty' && v !== 'json' && v !== 'github') fail(`unknown format "${v}"`);
        fmt = v;
        break;
      }
      case '--max-warnings': {
        const n = Number(value());
        if (!Number.isInteger(n) || n < 0) fail('--max-warnings must be a non-negative integer');
        maxWarnings = n;
        break;
      }
      case '--max-tokens': {
        const n = Number(value());
        if (!Number.isFinite(n) || n <= 0) fail('--max-tokens must be a positive number');
        maxTokens = n;
        break;
      }
      case '--quiet':
        quiet = true;
        break;
      case '--list':
        list = true;
        break;
      default:
        if (arg.startsWith('-')) fail(`unknown option "${arg}" (see --help)`);
        dir = arg;
    }
  }

  const root = path.resolve(dir);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) fail(`"${dir}" is not a directory`);

  let config;
  try {
    config = loadConfig(root).config;
  } catch (e) {
    if (e instanceof ConfigError) fail(e.message);
    throw e;
  }
  if (maxTokens !== undefined) config.maxTokens = maxTokens;

  const result = lint(root, { config });

  if (list) {
    for (const f of result.files) process.stdout.write(`${f.relPath}  (${f.kind})\n`);
    return 0;
  }

  if (quiet) result.diagnostics = result.diagnostics.filter((d) => d.severity === 'error');
  process.stdout.write(format(result, fmt));

  const errors = result.diagnostics.filter((d) => d.severity === 'error').length;
  const warnings = result.diagnostics.length - errors;
  return errors > 0 || warnings > maxWarnings ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
