import type { Challenge, Run, Standing } from '../types';

export type ScoreRow = Omit<Standing, 'rank' | 'gapToAbove'>;

/**
 * Each format is a small scoring function: qualifying runs in, ranking out.
 * Adding a format later means adding one function, not changing the schema.
 */
export type ScoringFn = (challenge: Challenge, runsByUser: Map<string, Run[]>) => ScoreRow[];

/** Sort comparator: negative when a ranks above b, 0 when they are tied. */
export type Comparator = (a: ScoreRow, b: ScoreRow) => number;

/** The moment a run finished, used for "earliest to reach" tie-breaks. */
export function runEnd(run: Run): number {
  return Date.parse(run.startTime) + run.durationS * 1000;
}

/** Shared tie-break for totals: fewer runs wins (more per run), then earliest to reach the final total. */
export const totalsTieBreak: Comparator = (a, b) => a.runsCounted - b.runsCounted || reachedAt(a) - reachedAt(b);

function reachedAt(s: ScoreRow): number {
  return s.finishedAt ? Date.parse(s.finishedAt) : Number.MAX_SAFE_INTEGER;
}
