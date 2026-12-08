import { runEnd, type Comparator, type ScoringFn } from './shared';

/**
 * Most runs that count (each one at least the challenge's minimum distance) wins.
 * Ties go to more total distance, then to whoever reached their final count first.
 */
const score: ScoringFn = (_challenge, runsByUser) =>
  [...runsByUser.entries()].map(([userId, runs]) => {
    const total = runs.reduce((sum, r) => sum + r.distanceM, 0);
    const last = runs.at(-1);
    return {
      userId,
      value: runs.length,
      totalDistanceM: total,
      runsCounted: runs.length,
      finishedAt: last ? new Date(runEnd(last)).toISOString() : undefined,
    };
  });

const compare: Comparator = (a, b) =>
  b.value - a.value || b.totalDistanceM - a.totalDistanceM || reachedAt(a) - reachedAt(b);

function reachedAt(s: { finishedAt?: string }): number {
  return s.finishedAt ? Date.parse(s.finishedAt) : Number.MAX_SAFE_INTEGER;
}

export const scoreMostActivities = { score, compare };
