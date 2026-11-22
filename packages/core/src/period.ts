import type { Cohort, Period } from './types';

const PERIOD_RE = /^(\d{4})(0[1-9]|1[0-2])$/;

function index(period: Period): number {
  const match = PERIOD_RE.exec(period);
  if (!match) throw new Error(`Invalid period "${period}", expected YYYYMM`);
  return Number(match[1]) * 12 + (Number(match[2]) - 1);
}

function fromIndex(i: number): Period {
  const year = Math.floor(i / 12);
  const month = (i % 12) + 1;
  return `${year}${String(month).padStart(2, '0')}`;
}

export function period(year: number, month: number): Period {
  return fromIndex(year * 12 + (month - 1));
}

export function addMonths(p: Period, n: number): Period {
  return fromIndex(index(p) + n);
}

/** Whole months from `from` to `to` (positive when `to` is later). */
export function monthsBetween(from: Period, to: Period): number {
  return index(to) - index(from);
}

export function comparePeriods(a: Period, b: Period): number {
  return index(a) - index(b);
}

export function cohortOf(p: Period): Cohort {
  const month = index(p) % 12;
  const year = Math.floor(index(p) / 12);
  return `${year}Q${Math.floor(month / 3) + 1}`;
}

export function yearOf(p: Period): number {
  return Math.floor(index(p) / 12);
}

export function periodOfDate(isoDate: string): Period {
  const [y, m] = isoDate.split('-');
  if (!y || !m) throw new Error(`Invalid ISO date "${isoDate}"`);
  return period(Number(y), Number(m));
}

/** Every period from `from` to `to`, inclusive. */
export function periodRange(from: Period, to: Period): Period[] {
  const out: Period[] = [];
  for (let i = index(from); i <= index(to); i++) out.push(fromIndex(i));
  return out;
}
