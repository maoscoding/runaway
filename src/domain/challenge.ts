import type {
  ActivityType,
  Challenge,
  ChallengeFormat,
  ChallengeRules,
  ChallengeStatus,
  Participant,
  Run,
  TrustLevel,
} from './types';

/** Late syncs: a run counts if it started in the window and arrives within this long after the end. */
export const GRACE_PERIOD_MS = 24 * 3600 * 1000;

export const ALL_TRUST_LEVELS: TrustLevel[] = ['verified', 'synced', 'manual_proof', 'manual'];

export const ACTIVITY_LABELS: Record<ActivityType, string> = {
  run: 'Run',
  trail_run: 'Trail run',
  treadmill: 'Treadmill',
  walk: 'Walk',
  hike: 'Hike',
};

export const FORMAT_INFO: Record<ChallengeFormat, { name: string; blurb: string }> = {
  race_to: {
    name: 'Race to X',
    blurb: 'First to reach the distance wins. If nobody makes it, most distance wins.',
  },
  most_distance: {
    name: 'Most distance',
    blurb: 'Highest total distance before the window closes.',
  },
  streak: {
    name: 'Most run days',
    blurb: 'Most days with a run of at least the set distance.',
  },
};

/** Preset windows from the concept doc; "custom" lets the creator pick dates. */
export const WINDOW_PRESETS = [
  { key: '3d', label: '3 days', days: 3 },
  { key: '7d', label: '7 days', days: 7 },
  { key: '14d', label: '2 weeks', days: 14 },
  { key: '30d', label: 'A month', days: 30 },
] as const;

export function defaultRules(format: ChallengeFormat): ChallengeRules {
  return {
    targetM: format === 'race_to' ? 100_000 : undefined,
    streakDayMinM: format === 'streak' ? 2_000 : undefined,
    activityTypes: ['run', 'trail_run', 'treadmill'],
    minDistanceM: 1_000,
    allowManual: true,
    allowedTrust: [...ALL_TRUST_LEVELS],
  };
}

export function challengeStatus(challenge: Challenge, now: Date = new Date()): ChallengeStatus {
  const t = now.getTime();
  if (t < Date.parse(challenge.startsAt)) return 'scheduled';
  if (t < Date.parse(challenge.endsAt)) return 'live';
  if (t < Date.parse(challenge.graceEndsAt)) return 'provisional';
  return 'final';
}

export type IneligibleReason =
  | 'not_participant'
  | 'before_window'
  | 'before_joining'
  | 'after_window'
  | 'arrived_after_grace'
  | 'activity_type'
  | 'too_short'
  | 'manual_not_allowed'
  | 'trust_level';

/**
 * Whether one run counts toward one challenge for one participant.
 * Backdating rule: runs that started before the person joined, or outside the window, never count.
 */
export function eligibility(
  run: Run,
  challenge: Challenge,
  participant: Participant | undefined,
): { counts: true } | { counts: false; reason: IneligibleReason } {
  const fail = (reason: IneligibleReason) => ({ counts: false as const, reason });
  if (!participant || participant.status !== 'active' || participant.userId !== run.userId) {
    return fail('not_participant');
  }
  const start = Date.parse(run.startTime);
  if (start < Date.parse(challenge.startsAt)) return fail('before_window');
  if (start < Date.parse(participant.joinedAt)) return fail('before_joining');
  if (start >= Date.parse(challenge.endsAt)) return fail('after_window');
  if (Date.parse(run.createdAt) > Date.parse(challenge.graceEndsAt)) return fail('arrived_after_grace');

  const { rules } = challenge;
  if (!rules.activityTypes.includes(run.activityType)) return fail('activity_type');
  if (run.distanceM < rules.minDistanceM) return fail('too_short');
  if (run.source === 'manual' && !rules.allowManual) return fail('manual_not_allowed');
  if (!rules.allowedTrust.includes(run.trustLevel)) return fail('trust_level');
  return { counts: true };
}

export function canJoin(challenge: Challenge, now: Date = new Date()): boolean {
  const cutoff = challenge.rules.joinCutoff ?? challenge.endsAt;
  return now.getTime() < Date.parse(cutoff);
}

/** "Rematch": same rules and people, a fresh window of the same length starting now. */
export function rematchWindow(challenge: Challenge, now: Date = new Date()) {
  const length = Date.parse(challenge.endsAt) - Date.parse(challenge.startsAt);
  const startsAt = now.toISOString();
  const endsAt = new Date(now.getTime() + length).toISOString();
  const graceEndsAt = new Date(now.getTime() + length + GRACE_PERIOD_MS).toISOString();
  return { startsAt, endsAt, graceEndsAt };
}

/** "Sunday 23:59 GMT" style label for the end of a challenge, in the challenge's own time zone. */
export function formatEndsAt(challenge: Challenge): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: challenge.timeZone,
    timeZoneName: 'short',
  }).format(new Date(challenge.endsAt));
}

export function timeLeftLabel(challenge: Challenge, now: Date = new Date()): string {
  const status = challengeStatus(challenge, now);
  if (status === 'scheduled') return `Starts in ${durationWords(Date.parse(challenge.startsAt) - now.getTime())}`;
  if (status === 'live') return `${durationWords(Date.parse(challenge.endsAt) - now.getTime())} left`;
  if (status === 'provisional') return 'Provisional result';
  return 'Final result';
}

function durationWords(ms: number): string {
  const hours = Math.max(0, Math.floor(ms / 3_600_000));
  if (hours >= 48) return `${Math.floor(hours / 24)} days`;
  if (hours >= 1) return `${hours} h`;
  return `${Math.max(1, Math.floor(ms / 60_000))} min`;
}
