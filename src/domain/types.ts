/**
 * Core domain types for Runaway. These mirror the database tables in
 * supabase/migrations, but use camelCase and ISO-8601 strings for times.
 *
 * Storage rules from the concept doc:
 * - distances in metres, durations in seconds
 * - times in UTC, plus the challenge's own time zone for windows like "this week"
 */

export type Units = 'km' | 'mi';

export type ActivityType = 'run' | 'trail_run' | 'treadmill' | 'walk' | 'hike';

/** Where a run came from. Manual entry is the primary path; sync is optional. */
export type RunSource = 'manual' | 'apple_health' | 'garmin_connect';

export type TrustLevel = 'verified' | 'synced' | 'manual_proof' | 'manual';

export type ChallengeFormat = 'race_to' | 'most_distance' | 'streak';

export type ChallengeStatus = 'draft' | 'scheduled' | 'live' | 'provisional' | 'final';

export type Mood = 'easy' | 'steady' | 'brutal' | 'pb';

export type ReactionEmoji = 'fire' | 'clap' | 'laugh' | 'eyes' | 'skull' | 'respect';

export interface User {
  id: string;
  displayName: string;
  avatarUrl?: string;
  units: Units;
  timeZone: string;
  createdAt: string;
}

export interface Attachment {
  id: string;
  runId: string;
  kind: 'photo' | 'link';
  url: string;
  previewTitle?: string;
  previewImageUrl?: string;
  order: number;
}

export interface Run {
  id: string;
  userId: string;
  source: RunSource;
  sourceExternalId?: string;
  activityType: ActivityType;
  /** ISO-8601, UTC */
  startTime: string;
  durationS: number;
  distanceM: number;
  elevationM?: number;
  trustLevel: TrustLevel;
  hasRoute: boolean;
  deviceName?: string;
  note?: string;
  mood?: Mood;
  attachments: Attachment[];
  createdAt: string;
}

export interface ChallengeRules {
  /** race_to only: the distance to reach. */
  targetM?: number;
  /** streak only: a day counts when it has a run of at least this distance. */
  streakDayMinM?: number;
  activityTypes: ActivityType[];
  /** Runs shorter than this never count ("stop junk entries"). */
  minDistanceM: number;
  /** Creator switch: whether hand-entered runs count at all. */
  allowManual: boolean;
  /** Which trust levels count. Defaults to all four. */
  allowedTrust: TrustLevel[];
  /** Latest time someone may join. Defaults to the end of the window. */
  joinCutoff?: string;
}

export interface Challenge {
  id: string;
  groupId?: string;
  creatorId: string;
  title: string;
  format: ChallengeFormat;
  rules: ChallengeRules;
  startsAt: string;
  endsAt: string;
  /** Runs that started in the window may still arrive until this time. */
  graceEndsAt: string;
  /** The creator's IANA time zone, shown on the card ("ends Sunday 23:59 GMT"). */
  timeZone: string;
  stakesText?: string;
  coverUrl?: string;
  visibility: 'private' | 'group';
  rematchOf?: string;
  createdAt: string;
}

export interface Participant {
  challengeId: string;
  userId: string;
  joinedAt: string;
  status: 'active' | 'left' | 'removed';
}

export interface ChallengeEntry {
  challengeId: string;
  runId: string;
  status: 'counted' | 'flagged' | 'excluded';
  excludedReason?: string;
}

/** One row on a leaderboard. */
export interface Standing {
  userId: string;
  rank: number;
  /** The score in the format's own unit: metres for distance formats, days for streak. */
  value: number;
  totalDistanceM: number;
  runsCounted: number;
  /** streak: longest run of consecutive days. */
  longestStreak?: number;
  /** race_to: when the target was reached. Totals formats: when the final total was reached. */
  finishedAt?: string;
  /** Gap to the person directly above, in the same unit as value. */
  gapToAbove?: number;
}

export interface Reaction {
  id: string;
  runId: string;
  userId: string;
  emoji: ReactionEmoji;
  createdAt: string;
}

export interface Comment {
  id: string;
  runId: string;
  userId: string;
  body: string;
  createdAt: string;
}
