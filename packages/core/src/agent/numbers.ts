/**
 * The number check (Phase 4, task 3; docs/architecture.md, "The checked explanation"): which numbers a
 * text states, and whether each one is a number an agent action returned. After Qorren's
 * (`app/src/rovo/numbers.ts`), with Credenza's names and figures. Pure, so the `save-explanation`
 * action, the finding page and the tests share one function.
 *
 * Not figures, so never checked: dates and times (Dec 2, 2026; 2026-12-02; 12/02/2026; 3:14 PM),
 * years from 1990 to 2039 and quarters used as names (the 2024 cohort, all 2023 loans, 2024 Q3, 2023-2024;
 * but not "2050 loans"), policy versions (UL-v3, v3), Jira keys and exception numbers (LEO-396,
 * CRX-2024-00012), ids (a finding's UUID), links, a numbered list's markers (`1.`), ordinals (2nd) and
 * "step 2". Words with digits inside (A1, Q3) are codes. Numbers spelled out in words are not read.
 *
 * Everything else with digits is a figure, a range's two ends (4.1-5.2%) included. A figure with a
 * magnitude (5k, $1.2m, 3bn) is read at its full size. It is checked when an action returned the same
 * number (commas and the sign aside), or, for a percentage, points or a number written with decimals,
 * when it is a returned number in the same unit rounded to fewer decimals (27.8% or 28% for 27.75%,
 * but not 6% for a lift of 5.81). A count must be exact. When in doubt a number is read as a figure:
 * a figure marked "not checked" that was right is seen by a person, one skipped is not.
 */

const MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?';

/** What a count of things looks like after a number: "2050 loans" is a count, not a year. */
const COUNT_NOUN = /^\s+(?:loans?|borrowers?|accounts?|defaults?|exceptions?|tickets?|issues?|pages?|applications?|records?|rows?|cases?)\b/i;
/** Except after "the", "all", "these" or "those": "the 2024 loans" and "all 2023 loans" are the year's. */
const THE_BEFORE = /\b(?:the|all|these|those)\s+$/i;

/** A year used as a name, unless it reads as a count. */
const YEAR = /(?<![\w,.-])(?:199\d|20[0-3]\d)(?:\s?Q[1-4])?(?![\w-]|[.,]\d|\s?%)/g;
const isYear = (text: string, start: number, end: number) => !COUNT_NOUN.test(text.slice(end)) || THE_BEFORE.test(text.slice(Math.max(0, start - 12), start));

/** Spans that hold digits but are not figures, masked in this order; some only when `keep` says so. */
const NOT_FIGURES: readonly (RegExp | { re: RegExp; keep: (text: string, start: number, end: number) => boolean })[] = [
  /\bhttps?:\/\/\S+/g,
  // A finding's id, and hex ids cut short with an ellipsis.
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
  /\b[0-9a-f]{4,}(?:-[0-9a-f]+)*(?:\.{2,}|…)/gi,
  // Codes: a Jira key (LEO-396), an exception number (CRX-2024-00012), a policy version (UL-v3).
  /\b[A-Za-z][A-Za-z0-9_]*-(?:[A-Za-z]*\d[A-Za-z0-9]*)(?:-[A-Za-z0-9]+)*/g,
  /\bv\d+(?:\.\d+)*\b/gi,
  /\bversion\s+\d+(?:\.\d+)*/gi,
  // Dates and times.
  /(?<![\w-])\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:\s?UTC|Z)?)?/g,
  /(?<![\w./-])\d{1,2}([/-])\d{1,2}\1(?:19|20)?\d{2}(?![\w./-])/g,
  /(?<![\w-])\d{1,2}:\d{2}(?::\d{2})?(?:\s?(?:AM|PM|am|pm))?/g,
  new RegExp(`\\b${MONTH}\\s\\d{1,2}(?!\\d)(?:st|nd|rd|th)?(?:,?\\s\\d{4})?`, 'g'),
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s${MONTH}(?:,?\\s\\d{4})?`, 'g'),
  new RegExp(`\\b${MONTH}\\s\\d{4}\\b`, 'g'),
  // A year or a quarter used as a name: the 2024 cohort, 2024 Q3, Q3 2024, 2024Q3.
  /\bQ[1-4]\s?(?:19|20)\d{2}\b/g,
  /(?<![\w,.-])(?:199\d|20[0-3]\d)\s?[-\u2013]\s?(?:199\d|20[0-3]\d)(?![\w-]|[.,]\d|\s?%)/g,
  { re: YEAR, keep: isYear },
  // Ordinals and the drill-down's steps: 2nd, step 2, steps 1 and 2.
  /(?<![\w.,])\d+(?:st|nd|rd|th)\b/g,
  /\bsteps?\s+\d+(?:(?:\s*,\s*|\s+(?:and|&|or|to)\s+)\d+)*/gi,
  // A numbered list's markers ("1. The segment", "2) Its policy"), as chat answers write them.
  /^[ \t>#*_-]*\d{1,2}[.)](?=\s)/gm,
];

const NUMBER = /-?\d[\d,]*(?:\.\d+)?/g;
const GROUPED = /^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
/** Letters that may follow a figure directly: 2.4x, 9.6pp, 25bps, 12mo, and a magnitude (5k, 1.2m, 3bn). */
const UNIT_SUFFIX = /^(?:x|pp|bps?|mos?|yrs?|k|m|mn|bn)\b/i;
const MAGNITUDE: Readonly<Record<string, number>> = { k: 1e3, m: 1e6, mn: 1e6, bn: 1e9 };
/** A word after a number that says it is a range's first end: 4.1-5.2%. */
const RANGE_END = /^-\d/;
/** Words after a hyphen that are a unit, not a code: 12-month. */
const HYPHEN_UNIT = /^-(?:months?|years?|points?|percent|day)\b/i;

/** The unit a figure is written in: rounding only counts between numbers in the same one. */
export type NumberUnit = '' | '%' | 'pp' | 'bps' | 'x';

const UNITS: readonly (readonly [RegExp, NumberUnit])[] = [
  [/^\s?(?:pp\b|points?\b|percentage\s+points?\b|-points?\b)/i, 'pp'],
  [/^\s?(?:%|percent\b|per\s?cent\b|-percent\b)/i, '%'],
  [/^\s?bps?\b/i, 'bps'],
  [/^x\b/i, 'x'],
];

/** The unit written after a number. */
export function unitAfter(after: string): NumberUnit {
  for (const [re, unit] of UNITS) if (re.test(after)) return unit;
  return '';
}

export interface NumberToken {
  /** As written, such as `1,234` or `-9.58`. */
  raw: string;
  /** Canonical and without a sign: no grouping commas, no trailing zeros (`1234`, `9.58`). */
  value: string;
  start: number;
  end: number;
  /** Whether a rounding of a returned number counts: written with decimals, or as a percentage or points. */
  rounds: boolean;
  unit: NumberUnit;
}

/** `1,080.500` → `1080.5`; `7.0000` → `7`; `-0` → `0`; `-9.58` → `9.58`. */
export function canonical(raw: string): string {
  let s = raw.replace(/,/g, '').replace(/^[-+]/, '');
  if (s.includes('.')) s = s.replace(/\.?0+$/, '');
  s = s.replace(/^0+(?=\d)/, '');
  return s === '' ? '0' : s;
}

function masked(text: string): string {
  let out = text;
  for (const rule of NOT_FIGURES) {
    const { re, keep } = rule instanceof RegExp ? { re: rule, keep: undefined } : rule;
    const current = out;
    out = current.replace(re, (m: string, ...rest: unknown[]) => {
      const at = rest.find((r): r is number => typeof r === 'number') ?? 0;
      return keep && !keep(current, at, at + m.length) ? m : ' '.repeat(m.length);
    });
  }
  return out;
}

/** `1.2` and `m` → `1200000`: a figure with a magnitude, at its full size. */
function scaled(value: string, suffix: string): string {
  const factor = MAGNITUDE[suffix.toLowerCase()];
  if (!factor) return value;
  const [whole = '0', places = ''] = value.split('.');
  const digits = Math.log10(factor);
  return canonical(`${whole}${places.padEnd(digits, '0').slice(0, digits)}${places.length > digits ? `.${places.slice(digits)}` : ''}`);
}

/** The figures a text states, in order. */
export function numbersIn(text: string): NumberToken[] {
  const source = masked(text);
  const tokens: NumberToken[] = [];
  for (const m of source.matchAll(NUMBER)) {
    let raw = m[0];
    let start = m.index ?? 0;
    // A hyphen straight after a number is a range (4.1-5.2%): the second end is a figure, without a sign.
    if (raw.startsWith('-') && start > 0 && /\d/.test(source[start - 1]!)) {
      raw = raw.slice(1);
      start += 1;
    }
    const before = start > 0 ? source[start - 1]! : '';
    // A hyphen after a letter or digit is part of a code, not a minus sign; a digit after a letter is a code.
    if (/[A-Za-z0-9_#.]/.test(before)) continue;
    raw = raw.replace(/,+$/, '');
    // "3,4" or "10,20": a list, not a grouped number. Take the first part; the rest are picked up below.
    if (raw.includes(',') && !GROUPED.test(raw)) raw = raw.split(',')[0]!;
    if (raw === '-' || raw === '') continue;
    const end = start + raw.length;
    const after = source.slice(end);
    if (/^[A-Za-z]/.test(after) && !UNIT_SUFFIX.test(after)) continue;
    if (/^-[A-Za-z0-9]/.test(after) && !HYPHEN_UNIT.test(after) && !RANGE_END.test(after)) continue;
    tokens.push(token(raw, start, after));
  }
  return withListTails(source, tokens);
}

function token(raw: string, start: number, after: string): NumberToken {
  // A range's first end takes the unit written after the second: 4.1-5.2% is two percentages.
  const range = /^[-\u2013]\s?(\d[\d,]*(?:\.\d+)?)/.exec(after);
  const unit = unitAfter(range ? after.slice(range[0].length) : after);
  const magnitude = /^(k|m|mn|bn)\b/i.exec(after);
  return {
    raw,
    value: magnitude ? scaled(canonical(raw), magnitude[1]!) : canonical(raw),
    start,
    end: start + raw.length,
    rounds: !magnitude && (raw.includes('.') || unit === '%' || unit === 'pp'),
    unit,
  };
}

/** A list such as "10,20" left its later parts out of `numbersIn`; pick them up. */
function withListTails(source: string, tokens: NumberToken[]): NumberToken[] {
  const out = [...tokens];
  for (const t of tokens) {
    let i = t.end;
    while (source[i] === ',' && /\d/.test(source[i + 1] ?? '')) {
      const m = /^\d+(?:\.\d+)?/.exec(source.slice(i + 1));
      if (!m) break;
      const start = i + 1;
      out.push(token(m[0], start, source.slice(start + m[0].length)));
      i = start + m[0].length;
    }
  }
  const seen = new Set<number>();
  return out.filter((t) => (seen.has(t.start) ? false : (seen.add(t.start), true))).sort((a, b) => a.start - b.start);
}

/** Fields that hold ids or keys (`pageIds`, `findingId`, `key`), whose digits are never figures. */
const ID_FIELD = /^(?:ids?|keys?)$|(?:Ids?|Keys?)$/;

/** The strings and finite numbers anywhere inside a value (an action's items): keys, and fields of ids, left out. */
export function textsIn(value: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 8) return out;
  if (typeof value === 'string') out.push(value);
  else if (typeof value === 'number' && Number.isFinite(value)) out.push(String(value));
  else if (Array.isArray(value)) for (const v of value) textsIn(v, out, depth + 1);
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) if (!ID_FIELD.test(k)) textsIn(v, out, depth + 1);
  return out;
}

/** A number an action returned, with what it came from. */
export interface NumberSource<T> {
  /** Canonical, as `canonical` writes it. */
  value: string;
  /** Whether a rounding of it counts: true for the figures and summaries code wrote, false for raw details. */
  rounding: boolean;
  /** The unit it was written in; a rounding counts only in the same one. */
  unit: NumberUnit;
  ref: T;
}

export interface CheckedNumber<T> {
  /** As written in the text. */
  raw: string;
  /** The returned number it matched; absent when no action returned it. */
  ref?: T;
}

export interface CheckedSegment<T> {
  text: string;
  /** Set on a figure: whether it matched, and what. */
  number?: CheckedNumber<T>;
}

export interface CheckedText<T> {
  /** The text cut at each figure, in order, so a page can mark the ones that didn't match. */
  segments: CheckedSegment<T>[];
  /** Every figure that matched, in order. */
  checked: CheckedNumber<T>[];
  /** Figures that didn't, as written, each once, in order. */
  unchecked: string[];
}

const placesOf = (value: string) => (value.includes('.') ? value.split('.')[1]!.length : 0);

/** The first source the token matches: an exact value first, then a rounding, in the sources' order. */
export function matchNumber<T>(t: Pick<NumberToken, 'value' | 'rounds' | 'unit'>, sources: readonly NumberSource<T>[]): NumberSource<T> | undefined {
  const exact = sources.find((s) => s.value === t.value);
  if (exact || !t.rounds) return exact;
  const places = placesOf(t.value);
  const n = Number(t.value);
  return sources.find((s) => s.rounding && s.unit === t.unit && placesOf(s.value) > places && Number(Number(s.value).toFixed(places)) === n);
}

/** Splits a text at the figures it states, and matches each against the numbers the actions returned. */
export function checkNumbers<T>(text: string, sources: readonly NumberSource<T>[]): CheckedText<T> {
  const segments: CheckedSegment<T>[] = [];
  const checked: CheckedNumber<T>[] = [];
  const unchecked: string[] = [];
  let at = 0;
  for (const t of numbersIn(text)) {
    const match = matchNumber(t, sources);
    const number: CheckedNumber<T> = match ? { raw: t.raw, ref: match.ref } : { raw: t.raw };
    if (match) checked.push(number);
    else if (!unchecked.includes(t.raw)) unchecked.push(t.raw);
    if (t.start > at) segments.push({ text: text.slice(at, t.start) });
    segments.push({ text: text.slice(t.start, t.end), number });
    at = t.end;
  }
  if (at < text.length) segments.push({ text: text.slice(at) });
  return { segments, checked, unchecked };
}
