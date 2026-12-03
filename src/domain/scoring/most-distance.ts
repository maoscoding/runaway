import { runEnd, totalsTieBreak, type Comparator, type ScoringFn } from './shared';

/** Highest total distance in the window wins. finishedAt = when the final total was reached. */
const score: ScoringFn = (_challenge, runsByUser) =>
  [...runsByUser.entries()].map(([userId, runs]) => {
    const total = runs.reduce((sum, r) => sum + r.distanceM, 0);
    const last = runs.at(-1);
    return {
      userId,
      value: total,
      totalDistanceM: total,
      runsCounted: runs.length,
      finishedAt: last ? new Date(runEnd(last)).toISOString() : undefined,
    };
  });

const compare: Comparator = (a, b) => b.value - a.value || totalsTieBreak(a, b);

export const scoreMostDistance = { score, compare };
