import { runEnd, totalsTieBreak, type Comparator, type ScoringFn } from './shared';

/**
 * First to reach the target wins. People who reached it rank by when they did;
 * everyone else ranks by total distance (which is also the result if the deadline passes).
 */
const score: ScoringFn = (challenge, runsByUser) => {
  const target = challenge.rules.targetM ?? Infinity;
  return [...runsByUser.entries()].map(([userId, runs]) => {
    let total = 0;
    let finishedAt: string | undefined;
    for (const run of runs) {
      total += run.distanceM;
      if (!finishedAt && total >= target) finishedAt = new Date(runEnd(run)).toISOString();
    }
    return { userId, value: total, totalDistanceM: total, runsCounted: runs.length, finishedAt };
  });
};

const compare: Comparator = (a, b) => {
  const aDone = a.finishedAt !== undefined;
  const bDone = b.finishedAt !== undefined;
  if (aDone && bDone) return Date.parse(a.finishedAt!) - Date.parse(b.finishedAt!);
  if (aDone !== bDone) return aDone ? -1 : 1;
  return b.value - a.value || totalsTieBreak(a, b);
};

export const scoreRaceTo = { score, compare };
