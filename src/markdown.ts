/**
 * A deliberately small Markdown scanner. It does not build an AST; it only
 * finds the pieces ctxlint cares about, with 1-based line/column positions.
 */

export interface Span {
  text: string;
  line: number;
  column: number;
  /** Info string of the enclosing fenced code block (fence lines only). */
  lang?: string;
  /** Index of the enclosing fenced code block (fence lines only). */
  block?: number;
}

const NEGATION = /\b(?:not|no|never|nothing|avoid|instead|rather than|don't|doesn't|isn't|won't|aren't|deprecated|legacy|formerly|removed|deleted|renamed|used to|anymore)\b/i;

/** Lines like "Do not create `src/x.ts`" or "this repo has no `aw.json`" mention paths on purpose. */
export function isNegatedLine(doc: ParsedDoc, line: number): boolean {
  return NEGATION.test(doc.lines[line - 1] ?? '');
}

export type Disabled = Set<string> | 'all';

export interface ParsedDoc {
  lines: string[];
  frontmatter: { lines: string[]; startLine: number } | null;
  /** `code` spans outside fenced blocks. */
  inlineCode: Span[];
  /** Every line inside a fenced code block. */
  fenceLines: Span[];
  /** Targets of [text](target) links and [ref]: target definitions. */
  links: Span[];
  /** Lines outside fences with inline code blanked out (columns preserved). */
  proseLines: Span[];
  disabledLines: Map<number, Disabled>;
  fileDisabled: Disabled | null;
}

const DIRECTIVE = /<!--\s*ctxlint-(disable-next-line|disable)\b(.*?)-->/g;
const FENCE_OPEN = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)/;
const FENCE_CLOSE = /^\s{0,3}(`{3,}|~{3,})\s*$/;
const INLINE_CODE = /(`+)(.+?)\1(?!`)/g;
const LINK = /\[(?:[^\][]|\[[^\]]*\])*\]\(\s*(<[^>]*>|[^\s)]+)/g;
const REF_DEF = /^(\s{0,3}\[[^\]]+\]:\s*)(<[^>]*>|\S+)/;

function merge(a: Disabled | null | undefined, b: Disabled): Disabled {
  if (a === 'all' || b === 'all') return 'all';
  return new Set([...(a ?? []), ...b]);
}

export function parseDoc(text: string): ParsedDoc {
  const lines = text.split(/\r?\n/);
  const doc: ParsedDoc = {
    lines,
    frontmatter: null,
    inlineCode: [],
    fenceLines: [],
    links: [],
    proseLines: [],
    disabledLines: new Map(),
    fileDisabled: null,
  };

  let i = 0;
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, idx) => idx > 0 && l.trim() === '---');
    if (end > 0) {
      doc.frontmatter = { lines: lines.slice(1, end), startLine: 2 };
      i = end + 1;
    }
  }

  let fence: { char: string; len: number; lang: string; block: number } | null = null;
  let blocks = 0;

  for (; i < lines.length; i++) {
    const line = lines[i]!;
    const ln = i + 1;

    if (fence) {
      const close = FENCE_CLOSE.exec(line);
      if (close && close[1]![0] === fence.char && close[1]!.length >= fence.len) {
        fence = null;
      } else {
        doc.fenceLines.push({ text: line, line: ln, column: 1, lang: fence.lang, block: fence.block });
      }
      continue;
    }

    const open = FENCE_OPEN.exec(line);
    if (open) {
      fence = { char: open[1]![0]!, len: open[1]!.length, lang: (open[2] ?? '').toLowerCase(), block: blocks++ };
      continue;
    }

    for (const m of line.matchAll(DIRECTIVE)) {
      const names = m[2]!.trim();
      const rules: Disabled = names ? new Set(names.split(/[\s,]+/).filter(Boolean)) : 'all';
      if (m[1] === 'disable-next-line') {
        doc.disabledLines.set(ln + 1, merge(doc.disabledLines.get(ln + 1), rules));
      } else {
        doc.fileDisabled = merge(doc.fileDisabled, rules);
      }
    }

    let masked = line;
    for (const m of line.matchAll(INLINE_CODE)) {
      const raw = m[2]!;
      const lead = raw.length - raw.trimStart().length;
      doc.inlineCode.push({
        text: raw.trim(),
        line: ln,
        column: m.index! + m[1]!.length + lead + 1,
      });
      masked = masked.slice(0, m.index!) + ' '.repeat(m[0].length) + masked.slice(m.index! + m[0].length);
    }

    for (const m of masked.matchAll(LINK)) {
      const target = m[1]!;
      const offset = m[0].length - target.length;
      doc.links.push({ text: target.replace(/^<|>$/g, ''), line: ln, column: m.index! + offset + 1 });
    }
    const ref = REF_DEF.exec(masked);
    if (ref) {
      doc.links.push({ text: ref[2]!.replace(/^<|>$/g, ''), line: ln, column: ref[1]!.length + 1 });
    }

    doc.proseLines.push({ text: masked, line: ln, column: 1 });
  }

  return doc;
}

export function isDisabled(doc: ParsedDoc, line: number, rule: string): boolean {
  const check = (d: Disabled | null | undefined) => d === 'all' || (d instanceof Set && d.has(rule));
  return check(doc.fileDisabled) || check(doc.disabledLines.get(line));
}
