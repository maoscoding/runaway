import {
  ACTIVITY_LABELS,
  DURATION_OPTIONS,
  FORMAT_INFO,
  RACE_CUTOFF_OPTIONS,
  challengeStatus,
  defaultRules,
  durationLabel,
  formatChallengeTime,
} from './challenge';
import { buildLeaderboard } from './scoring';
import type {
  ActivityType,
  Challenge,
  ChallengeDuration,
  ChallengeEntry,
  ChallengeFormat,
  Participant,
  Run,
  StartMode,
  Units,
} from './types';
import { formatDistance, metresPerUnit } from './units';

// ---------------------------------------------------------------------------
// 1v1 invites and results
// ---------------------------------------------------------------------------

export type DuelInviteState = 'pending' | 'expired' | 'accepted' | 'declined' | 'cancelled';

/** A 1v1 that was declined, cancelled or never accepted in time never happened: keep it out of lists. */
export function isDeadDuel(challenge: Challenge, now: Date = new Date()): boolean {
  if (challenge.kind !== 'duel') return false;
  const state = duelInviteState(challenge, now);
  return state === 'declined' || state === 'cancelled' || state === 'expired';
}

/** A scheduled invite that nobody accepted before its start time has expired. */
export function duelInviteState(challenge: Challenge, now: Date = new Date()): DuelInviteState {
  const status = challenge.inviteStatus ?? 'accepted';
  if (
    status === 'pending' &&
    challenge.startMode === 'scheduled' &&
    challenge.startsAt &&
    Date.parse(challenge.startsAt) <= now.getTime()
  ) {
    return 'expired';
  }
  return status;
}

/** Everything needed to score one 1v1. */
export interface DuelData {
  challenge: Challenge;
  participants: Participant[];
  runs: Run[];
  entries: ChallengeEntry[];
}

/**
 * Where a 1v1 stands, from one person's side.
 * live: accepted and not decided yet (including not started). won / lost / draw: decided.
 */
export type DuelState = 'pending' | 'expired' | 'declined' | 'cancelled' | 'live' | 'won' | 'lost' | 'draw';

/**
 * A 1v1 is decided once its time is up, or (Race to Distance) as soon as someone reaches the distance.
 * A tie for first is a draw, which counts for nobody.
 */
export function duelState(duel: DuelData, meId: string, now: Date = new Date()): DuelState {
  const invite = duelInviteState(duel.challenge, now);
  if (invite !== 'accepted') return invite;
  const status = challengeStatus(duel.challenge, now);
  if (status === 'not_started' || status === 'scheduled') return 'live';
  const board = buildLeaderboard(duel.challenge, duel.participants, duel.runs, duel.entries);
  const timeUp = status === 'provisional' || status === 'final';
  const raceWon = duel.challenge.format === 'race_to' && board.some((s) => s.finishedAt);
  if (!timeUp && !raceWon) return 'live';
  const leaders = board.filter((s) => s.rank === 1);
  if (leaders.length !== 1) return 'draw';
  return leaders[0].userId === meId ? 'won' : 'lost';
}

/** Waiting for an answer, or accepted and still going: there can only be one of these per pair. */
export function isDuelOpen(state: DuelState): boolean {
  return state === 'pending' || state === 'live';
}

export function isDuelDecided(state: DuelState): state is 'won' | 'lost' | 'draw' {
  return state === 'won' || state === 'lost' || state === 'draw';
}

export interface HeadToHead {
  /** Your wins and theirs. Draws don't count. */
  mine: number;
  theirs: number;
  /** The open 1v1 between you, if any. */
  open?: Challenge;
  /** Decided 1v1s, newest first. */
  history: { challenge: Challenge; state: 'won' | 'lost' | 'draw' }[];
}

/** The scoreboard between you and one friend, from your 1v1s only. */
export function headToHead(duels: DuelData[], meId: string, now: Date = new Date()): HeadToHead {
  const out: HeadToHead = { mine: 0, theirs: 0, history: [] };
  const newestFirst = [...duels].sort((a, b) => b.challenge.createdAt.localeCompare(a.challenge.createdAt));
  for (const duel of newestFirst) {
    const state = duelState(duel, meId, now);
    if (isDuelOpen(state)) out.open ??= duel.challenge;
    if (!isDuelDecided(state)) continue;
    if (state === 'won') out.mine++;
    if (state === 'lost') out.theirs++;
    out.history.push({ challenge: duel.challenge, state });
  }
  return out;
}

/** The other person in a 1v1. */
export function duelOpponentOf(challenge: Challenge, meId: string): string | undefined {
  return challenge.creatorId === meId ? challenge.opponentId : challenge.creatorId;
}

export const START_MODE_LABELS: Record<StartMode, string> = {
  now: 'Start now',
  manual: 'Start later',
  scheduled: 'Pick a time',
  on_accept: 'Start on acceptance',
};

/** The details behind the ⓘ on a challenge card: format, win condition, length, start and rules. */
export function challengeDetailLines(challenge: Challenge, units: Units): string[] {
  const { rules } = challenge;
  const lines = [`Format: ${FORMAT_INFO[challenge.format].name}`];
  if (challenge.format === 'race_to' && rules.targetM) {
    lines.push(
      `Win: first to ${formatDistance(rules.targetM, units, 1)}.` +
        (challenge.duration ? ' If the cutoff comes first, most distance wins.' : ''),
    );
  } else {
    lines.push(`Win: ${FORMAT_INFO[challenge.format].blurb}`);
  }
  lines.push(`${challenge.format === 'race_to' ? 'Cutoff' : 'Duration'}: ${durationLabel(challenge.duration)}`);
  if (challenge.startsAt) {
    lines.push(`Starts: ${formatChallengeTime(challenge, challenge.startsAt)}`);
  } else if (challenge.startMode === 'on_accept') {
    lines.push('Starts: as soon as it is accepted');
  } else {
    lines.push(`Starts: when ${challenge.kind === 'duel' ? 'the sender' : 'the creator'} presses Start`);
  }
  if (challenge.endsAt) lines.push(`Ends: ${formatChallengeTime(challenge, challenge.endsAt)}`);
  lines.push(`Runs that count: ${formatDistance(rules.minDistanceM, units, 1)} or more`);
  lines.push(`Activities: ${rules.activityTypes.map((a) => ACTIVITY_LABELS[a]).join(', ')}`);
  if (rules.requireStravaLink) lines.push('Each run needs a Strava activity link.');
  if (challenge.description) lines.push(`Note: ${challenge.description}`);
  return lines;
}

// ---------------------------------------------------------------------------
// The New challenge form's settings, and "Copy last settings"
// ---------------------------------------------------------------------------

/** The settings on the New challenge form that "Copy last settings" copies (not the name or description). */
export interface ChallengeSettings {
  format: ChallengeFormat;
  /** Race to Distance: the distance, as typed in your units. */
  target: string;
  /** Race to Distance: a RACE_CUTOFF_OPTIONS key, or "custom". */
  cutoffKey: string;
  /** Other formats: a DURATION_OPTIONS key, or "custom". */
  durationKey: string;
  customAmount: string;
  customUnit: 'hours' | 'days';
  startMode: StartMode;
  /** Minimum run distance, as typed in your units. */
  minRun: string;
  activities: ActivityType[];
  requireStravaLink: boolean;
}

export const DEFAULT_SETTINGS: ChallengeSettings = {
  format: 'most_distance',
  target: '100',
  cutoffKey: 'none',
  durationKey: '7d',
  customAmount: '21',
  customUnit: 'days',
  startMode: 'now',
  minRun: '1',
  activities: defaultRules('most_distance').activityTypes,
  requireStravaLink: false,
};

/** Metres -> "5" or "2.5" in your units, for a text box. */
function distanceText(metres: number, units: Units): string {
  return String(Math.round((metres / metresPerUnit(units)) * 100) / 100);
}

const sameDuration = (a: ChallengeDuration | null, b: ChallengeDuration | null) =>
  a === b || (!!a && !!b && a.unit === b.unit && a.count === b.count);

/** The form's settings for a challenge made earlier: what "Copy last settings" fills in. */
export function settingsFromChallenge(challenge: Challenge, units: Units): ChallengeSettings {
  const isRace = challenge.format === 'race_to';
  const options = isRace ? RACE_CUTOFF_OPTIONS : DURATION_OPTIONS;
  const preset = options.find((o) => sameDuration(o.duration, challenge.duration));
  const d = challenge.duration;
  // Custom is hours or days; a number of months (never offered as custom) becomes days.
  const custom =
    !preset && d
      ? d.unit === 'hours'
        ? { customUnit: 'hours' as const, customAmount: String(d.count) }
        : { customUnit: 'days' as const, customAmount: String(d.unit === 'months' ? d.count * 30 : d.count) }
      : { customUnit: DEFAULT_SETTINGS.customUnit, customAmount: DEFAULT_SETTINGS.customAmount };
  const key = preset?.key ?? (d ? 'custom' : 'none');
  return {
    format: challenge.format,
    target: isRace && challenge.rules.targetM ? distanceText(challenge.rules.targetM, units) : DEFAULT_SETTINGS.target,
    cutoffKey: isRace ? key : DEFAULT_SETTINGS.cutoffKey,
    durationKey: isRace ? DEFAULT_SETTINGS.durationKey : key,
    ...custom,
    startMode: challenge.startMode ?? 'now',
    minRun: distanceText(challenge.rules.minDistanceM, units),
    activities: [...challenge.rules.activityTypes],
    requireStravaLink: challenge.rules.requireStravaLink,
  };
}

const num = (s: string) => Number(s.trim().replace(',', '.'));
const sameNumber = (a: string, b: string) => a.trim() === b.trim() || num(a) === num(b);

/**
 * Whether two sets of form settings would make the same challenge. Only settings that matter
 * for the chosen format are compared, and "5" equals "5.0". Drives the "Copy last settings" switch:
 * it shows on exactly when the form matches the last challenge.
 */
export function sameSettings(a: ChallengeSettings, b: ChallengeSettings): boolean {
  if (a.format !== b.format || a.startMode !== b.startMode || a.requireStravaLink !== b.requireStravaLink) return false;
  if (!sameNumber(a.minRun, b.minRun)) return false;
  if (a.activities.length !== b.activities.length || a.activities.some((x) => !b.activities.includes(x))) return false;
  const isRace = a.format === 'race_to';
  if (isRace && !sameNumber(a.target, b.target)) return false;
  const keyA = isRace ? a.cutoffKey : a.durationKey;
  const keyB = isRace ? b.cutoffKey : b.durationKey;
  if (keyA !== keyB) return false;
  if (keyA === 'custom' && (a.customUnit !== b.customUnit || !sameNumber(a.customAmount, b.customAmount))) return false;
  return true;
}
