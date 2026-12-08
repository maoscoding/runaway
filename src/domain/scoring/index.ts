import { eligibility } from '../challenge';
import type { Challenge, ChallengeEntry, ChallengeFormat, Participant, Run, Standing } from '../types';
import { scoreMostActivities } from './most-activities';
import { scoreMostDistance } from './most-distance';
import type { Comparator, ScoringFn } from './shared';
import { scoreRaceTo } from './race-to';

const FORMATS: Record<ChallengeFormat, { score: ScoringFn; compare: Comparator }> = {
  race_to: scoreRaceTo,
  most_distance: scoreMostDistance,
  most_activities: scoreMostActivities,
};

/**
 * Builds the leaderboard for a challenge from all of its participants' runs.
 * Runs that a creator excluded (entries with status "excluded") are left out.
 */
export function buildLeaderboard(
  challenge: Challenge,
  participants: Participant[],
  runs: Run[],
  entries: ChallengeEntry[] = [],
): Standing[] {
  const excluded = new Set(entries.filter((e) => e.status === 'excluded').map((e) => e.runId));
  const byUserId = new Map(participants.map((p) => [p.userId, p]));
  const runsByUser = new Map<string, Run[]>();
  for (const p of participants) if (p.status === 'active') runsByUser.set(p.userId, []);

  for (const run of runs) {
    if (excluded.has(run.id)) continue;
    if (!eligibility(run, challenge, byUserId.get(run.userId)).counts) continue;
    runsByUser.get(run.userId)?.push(run);
  }
  for (const list of runsByUser.values()) list.sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));

  const format = FORMATS[challenge.format];
  const sorted = format.score(challenge, runsByUser).sort(format.compare);

  return sorted.map((s, i) => {
    // Equal rows (same score and same tie-breaks) share a rank.
    let rank = i + 1;
    for (let j = i - 1; j >= 0 && format.compare(sorted[j], s) === 0; j--) rank = j + 1;
    const above = i > 0 ? sorted[i - 1] : undefined;
    return { ...s, rank, gapToAbove: above ? Math.max(0, above.value - s.value) : undefined };
  });
}

export type { Comparator, ScoringFn } from './shared';
