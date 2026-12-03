import type { Comparator, ScoringFn } from './shared';

/**
 * "Most runs / streak": the score is the number of days, in the challenge's
 * time zone, with at least one run of streakDayMinM or more.
 * Ties go to the longest unbroken daily streak, then total distance.
 */
const score: ScoringFn = (challenge, runsByUser) => {
  const dayMin = challenge.rules.streakDayMinM ?? 0;
  const toDay = dayKeyFormatter(challenge.timeZone);
  return [...runsByUser.entries()].map(([userId, runs]) => {
    const days = new Set(runs.filter((r) => r.distanceM >= dayMin).map((r) => toDay(r.startTime)));
    const total = runs.reduce((sum, r) => sum + r.distanceM, 0);
    return {
      userId,
      value: days.size,
      totalDistanceM: total,
      runsCounted: runs.length,
      longestStreak: longestStreak([...days]),
    };
  });
};

const compare: Comparator = (a, b) =>
  b.value - a.value || (b.longestStreak ?? 0) - (a.longestStreak ?? 0) || b.totalDistanceM - a.totalDistanceM;

export const scoreStreak = { score, compare };

/** Returns a function mapping an ISO time to "YYYY-MM-DD" in the given time zone. */
export function dayKeyFormatter(timeZone: string): (iso: string) => string {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  return (iso) => fmt.format(new Date(iso));
}

export function longestStreak(dayKeys: string[]): number {
  const sorted = [...new Set(dayKeys)].sort();
  let best = 0;
  let current = 0;
  let prev: number | undefined;
  for (const key of sorted) {
    const day = Date.parse(`${key}T00:00:00Z`) / 86_400_000;
    current = prev !== undefined && day - prev === 1 ? current + 1 : 1;
    best = Math.max(best, current);
    prev = day;
  }
  return best;
}
