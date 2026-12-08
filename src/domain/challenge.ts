import { hasStravaLink } from './links';
import type {
  ActivityType,
  Challenge,
  ChallengeDuration,
  ChallengeFormat,
  ChallengeRules,
  ChallengeStatus,
  Participant,
  Run,
  StartMode,
} from './types';

/** Late syncs: a run counts if it started in the window and arrives within this long after the end. */
export const GRACE_PERIOD_MS = 24 * 3600 * 1000;

export const ACTIVITY_LABELS: Record<ActivityType, string> = {
  run: 'Run',
  trail_run: 'Trail run',
  treadmill: 'Treadmill',
  walk: 'Walk',
  hike: 'Hike',
};

export const FORMAT_INFO: Record<ChallengeFormat, { name: string; blurb: string }> = {
  race_to: {
    name: 'Race to Distance',
    blurb: 'First to reach the distance wins. If the cutoff comes first, most distance wins.',
  },
  most_distance: {
    name: 'Most Distance',
    blurb: 'Highest total distance before the time is up.',
  },
  most_activities: {
    name: 'Most Activities',
    blurb: 'Most runs that count before the time is up.',
  },
};

export interface DurationOption {
  key: string;
  label: string;
  /** null = no time limit. */
  duration: ChallengeDuration | null;
}

/** Race to Distance: a cutoff, or none. "Custom" (hours or days) is handled by the form. */
export const RACE_CUTOFF_OPTIONS: DurationOption[] = [
  { key: 'none', label: 'No time limit', duration: null },
  { key: '7d', label: '7 days', duration: { unit: 'days', count: 7 } },
  { key: '1m', label: 'One month', duration: { unit: 'months', count: 1 } },
];

/** Most Distance and Most Activities always have a fixed length. */
export const DURATION_OPTIONS: DurationOption[] = [
  { key: '7d', label: '7 days', duration: { unit: 'days', count: 7 } },
  { key: '14d', label: '14 days', duration: { unit: 'days', count: 14 } },
  { key: '30d', label: '30 days', duration: { unit: 'days', count: 30 } },
];

/** Longest custom duration, in days (or the same in hours). */
export const MAX_CUSTOM_DAYS = 365;

/**
 * A custom duration typed into the form: a whole number of hours or days.
 * Returns the duration, or an error message to show.
 */
export function parseCustomDuration(amount: string, unit: 'hours' | 'days'): ChallengeDuration | string {
  const count = Number(amount.trim());
  const max = unit === 'hours' ? MAX_CUSTOM_DAYS * 24 : MAX_CUSTOM_DAYS;
  if (!amount.trim() || !Number.isInteger(count) || count < 1 || count > max) {
    return `Enter a whole number of ${unit} from 1 to ${max}.`;
  }
  return { unit, count };
}

/** Formats where a challenge may run with no time limit. */
export function allowsNoTimeLimit(format: ChallengeFormat): boolean {
  return format === 'race_to';
}

export function defaultRules(format: ChallengeFormat): ChallengeRules {
  return {
    targetM: format === 'race_to' ? 100_000 : undefined,
    activityTypes: ['run', 'trail_run', 'treadmill'],
    minDistanceM: 1_000,
    requireStravaLink: false,
  };
}

/** The end of a challenge that starts at `startsAt`. "One month" is a calendar month (UTC). */
export function endFor(startsAt: string, duration: ChallengeDuration | null): string | undefined {
  if (!duration) return undefined;
  const d = new Date(startsAt);
  if (duration.unit === 'months') d.setUTCMonth(d.getUTCMonth() + duration.count);
  else if (duration.unit === 'hours') d.setTime(d.getTime() + duration.count * 3600 * 1000);
  else d.setTime(d.getTime() + duration.count * 24 * 3600 * 1000);
  return d.toISOString();
}

/** startsAt, endsAt and graceEndsAt for a challenge starting at `startsAt`. */
export function windowFor(startsAt: string, duration: ChallengeDuration | null) {
  const endsAt = endFor(startsAt, duration);
  const graceEndsAt = endsAt ? new Date(Date.parse(endsAt) + GRACE_PERIOD_MS).toISOString() : undefined;
  return { startsAt, endsAt, graceEndsAt };
}

/**
 * The window a new challenge gets from its start option.
 * manual: no start yet; the creator presses Start later (then windowFor(now) applies).
 * on_accept (1v1 only): no start yet; it starts when the opponent accepts.
 */
export function initialWindow(
  startMode: StartMode,
  duration: ChallengeDuration | null,
  now: Date,
  scheduledAt?: string,
): { startsAt?: string; endsAt?: string; graceEndsAt?: string } {
  // Starts later: when the creator presses Start, or when the opponent accepts a 1v1.
  if (startMode === 'manual' || startMode === 'on_accept') return {};
  if (startMode === 'scheduled') {
    if (!scheduledAt || Number.isNaN(Date.parse(scheduledAt))) throw new Error('Pick a start date and time.');
    if (Date.parse(scheduledAt) <= now.getTime()) throw new Error('Pick a start time in the future.');
    return windowFor(new Date(scheduledAt).toISOString(), duration);
  }
  return windowFor(now.toISOString(), duration);
}

export function durationLabel(duration: ChallengeDuration | null): string {
  if (!duration) return 'No time limit';
  if (duration.unit === 'months') return duration.count === 1 ? 'One month' : `${duration.count} months`;
  if (duration.unit === 'hours') return duration.count === 1 ? '1 hour' : `${duration.count} hours`;
  return duration.count === 1 ? '1 day' : `${duration.count} days`;
}

export function challengeStatus(challenge: Challenge, now: Date = new Date()): ChallengeStatus {
  const t = now.getTime();
  if (!challenge.startsAt) return 'not_started';
  if (t < Date.parse(challenge.startsAt)) return 'scheduled';
  if (!challenge.endsAt || t < Date.parse(challenge.endsAt)) return 'live';
  if (challenge.graceEndsAt && t < Date.parse(challenge.graceEndsAt)) return 'provisional';
  return 'final';
}

export type IneligibleReason =
  | 'not_participant'
  | 'not_started'
  | 'duel_not_accepted'
  | 'before_window'
  | 'before_joining'
  | 'after_window'
  | 'arrived_after_grace'
  | 'activity_type'
  | 'too_short'
  | 'strava_link_required';

/** Why a run doesn't count, in words for the run screen. */
export const INELIGIBLE_LABELS: Record<IneligibleReason, string> = {
  not_participant: "You're not in this challenge.",
  not_started: "The challenge hasn't started yet.",
  duel_not_accepted: "This 1v1 hasn't been accepted.",
  before_window: 'You finished it before the challenge started.',
  before_joining: 'You finished it before you joined.',
  after_window: 'It started after the challenge ended.',
  arrived_after_grace: 'It was logged too long after the challenge ended.',
  activity_type: "This challenge doesn't count that activity type.",
  too_short: 'It is shorter than the minimum distance for this challenge.',
  strava_link_required: 'This challenge needs a Strava activity link on the run.',
};

/**
 * Whether one run counts toward one challenge for one participant.
 * Backdating rule: a run counts if it finished after the challenge started and after the
 * person joined, and started before the end. So a run you've just finished counts in a
 * challenge you created or joined while you were out, but older runs never do.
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
  if (challenge.kind === 'duel' && challenge.inviteStatus !== 'accepted') return fail('duel_not_accepted');
  if (!challenge.startsAt) return fail('not_started');
  const start = Date.parse(run.startTime);
  const end = start + run.durationS * 1000;
  if (end < Date.parse(challenge.startsAt)) return fail('before_window');
  if (end < Date.parse(participant.joinedAt)) return fail('before_joining');
  if (challenge.endsAt && start >= Date.parse(challenge.endsAt)) return fail('after_window');
  if (challenge.graceEndsAt && Date.parse(run.createdAt) > Date.parse(challenge.graceEndsAt)) {
    return fail('arrived_after_grace');
  }

  const { rules } = challenge;
  if (!rules.activityTypes.includes(run.activityType)) return fail('activity_type');
  if (run.distanceM < rules.minDistanceM) return fail('too_short');
  if (rules.requireStravaLink && !hasStravaLink(run.attachments)) return fail('strava_link_required');
  return { counts: true };
}

/** The creator can start a challenge that hasn't started yet, including starting a scheduled one early. */
export function canStartNow(challenge: Challenge, now: Date = new Date()): boolean {
  const status = challengeStatus(challenge, now);
  return status === 'not_started' || status === 'scheduled';
}

export function canJoin(challenge: Challenge, now: Date = new Date()): boolean {
  const cutoff = challenge.rules.joinCutoff ?? challenge.endsAt;
  return !cutoff || now.getTime() < Date.parse(cutoff);
}

/** "Rematch": same rules, length and people, starting now. */
export function rematchWindow(challenge: Challenge, now: Date = new Date()) {
  return windowFor(now.toISOString(), challenge.duration);
}

/** "Sunday 23:59 GMT" style label for the start or end of a challenge, in the challenge's own time zone. */
export function formatChallengeTime(challenge: Challenge, iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: challenge.timeZone,
    timeZoneName: 'short',
  }).format(new Date(iso));
}

/** "Sunday 23:59 GMT" style label for the end of a challenge, in the challenge's own time zone. */
export function formatEndsAt(challenge: Challenge): string | undefined {
  return challenge.endsAt ? formatChallengeTime(challenge, challenge.endsAt) : undefined;
}

export function timeLeftLabel(challenge: Challenge, now: Date = new Date()): string {
  const status = challengeStatus(challenge, now);
  if (status === 'not_started') return 'Not started yet';
  if (status === 'scheduled') return `Starts in ${durationWords(Date.parse(challenge.startsAt!) - now.getTime())}`;
  if (status === 'live') {
    return challenge.endsAt ? `${durationWords(Date.parse(challenge.endsAt) - now.getTime())} left` : 'No time limit';
  }
  if (status === 'provisional') return 'Provisional result';
  return 'Final result';
}

/**
 * What the big countdown on a challenge counts down to: the start of a scheduled challenge,
 * or the end of a live one. null when there's nothing to count down to.
 */
export function countdownTarget(
  challenge: Challenge,
  now: Date = new Date(),
): { label: 'Starts in' | 'Ends in'; at: string } | null {
  const status = challengeStatus(challenge, now);
  if (status === 'scheduled') return { label: 'Starts in', at: challenge.startsAt! };
  if (status === 'live' && challenge.endsAt) return { label: 'Ends in', at: challenge.endsAt };
  return null;
}

/** Splits a time span into whole days, hours, minutes and seconds (never negative). */
export function countdownParts(ms: number): { days: number; hours: number; minutes: number; seconds: number } {
  const total = Math.max(0, Math.floor(ms / 1000));
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

function durationWords(ms: number): string {
  const hours = Math.max(0, Math.floor(ms / 3_600_000));
  if (hours >= 48) return `${Math.floor(hours / 24)} days`;
  if (hours >= 1) return `${hours} h`;
  return `${Math.max(1, Math.floor(ms / 60_000))} min`;
}
