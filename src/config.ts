import fs from 'node:fs';
import path from 'node:path';
import type { Config, RuleSetting } from './types.js';

export const DEFAULT_CONFIG: Config = {
  rules: {},
  maxTokens: 4000,
  ignorePaths: ['.env*', '**/.env*', 'node_modules/**', '**/node_modules/**', 'dist/**', 'build/**', 'out/**', '.next/**', 'coverage/**', 'target/**'],
  files: [],
};

const SETTINGS = new Set<RuleSetting>(['error', 'warn', 'off']);

export class ConfigError extends Error {}

/** Load `.ctxlintrc.json` or the `ctxlint` key of package.json from `root`. */
export function loadConfig(root: string): { config: Config; source: string | null } {
  let raw: unknown = null;
  let source: string | null = null;

  const rc = path.join(root, '.ctxlintrc.json');
  if (fs.existsSync(rc)) {
    try {
      raw = JSON.parse(fs.readFileSync(rc, 'utf8'));
    } catch (e) {
      throw new ConfigError(`Could not parse ${rc}: ${(e as Error).message}`);
    }
    source = rc;
  } else {
    const pkg = path.join(root, 'package.json');
    if (fs.existsSync(pkg)) {
      try {
        const data = JSON.parse(fs.readFileSync(pkg, 'utf8'));
        if (data && typeof data.ctxlint === 'object') {
          raw = data.ctxlint;
          source = `${pkg}#ctxlint`;
        }
      } catch {
        /* a broken package.json is reported elsewhere, not a config problem */
      }
    }
  }

  return { config: mergeConfig(raw, source ?? 'config'), source };
}

export function mergeConfig(raw: unknown, source = 'config'): Config {
  const config: Config = {
    rules: { ...DEFAULT_CONFIG.rules },
    maxTokens: DEFAULT_CONFIG.maxTokens,
    ignorePaths: [...DEFAULT_CONFIG.ignorePaths],
    files: [...DEFAULT_CONFIG.files],
  };
  if (raw == null) return config;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new ConfigError(`${source}: expected an object`);
  const r = raw as Record<string, unknown>;

  if (r.rules !== undefined) {
    if (typeof r.rules !== 'object' || r.rules === null) throw new ConfigError(`${source}: "rules" must be an object`);
    for (const [k, v] of Object.entries(r.rules)) {
      if (!SETTINGS.has(v as RuleSetting)) throw new ConfigError(`${source}: rule "${k}" must be "error", "warn" or "off"`);
      config.rules[k] = v as RuleSetting;
    }
  }
  if (r.maxTokens !== undefined) {
    if (typeof r.maxTokens !== 'number' || r.maxTokens <= 0) throw new ConfigError(`${source}: "maxTokens" must be a positive number`);
    config.maxTokens = r.maxTokens;
  }
  for (const key of ['ignorePaths', 'files'] as const) {
    const v = r[key];
    if (v === undefined) continue;
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new ConfigError(`${source}: "${key}" must be an array of strings`);
    config[key].push(...(v as string[]));
  }
  return config;
}
