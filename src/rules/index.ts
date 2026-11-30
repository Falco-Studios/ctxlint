import type { Rule } from '../types.js';
import { missingPath, missingFile } from './paths.js';
import { missingScript, missingMakeTarget } from './commands.js';
import { brokenImport, tokenBudget, unmatchedGlob, emptyFile } from './misc.js';

export const rules: Rule[] = [
  missingPath,
  missingFile,
  missingScript,
  missingMakeTarget,
  brokenImport,
  unmatchedGlob,
  tokenBudget,
  emptyFile,
];
