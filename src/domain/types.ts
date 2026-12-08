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

export type ChallengeFormat = 'race_to' | 'most_distance' | 'most_activities';

/**
 * not_started: created with "Start later" and waiting for the creator to press Start.
 * scheduled: has a start time in the future.
 */
export type ChallengeStatus = 'not_started' | 'scheduled' | 'live' | 'provisional' | 'final';

/**
 * How a new challenge starts: right away, by the creator pressing Start, at a set date and time,
 * or (1v1 only) as soon as the opponent accepts.
 */
export type StartMode = 'now' | 'manual' | 'scheduled' | 'on_accept';

/** group: joined with an invite code. duel: a 1v1 sent to a friend in a chat. */
export type ChallengeKind = 'group' | 'duel';

/** Where a 1v1 invite stands. "expired" is worked out by duelInviteState(), never stored. */
export type DuelInviteStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

/** How long a challenge runs once it starts. null on a challenge means no time limit (Race to Distance only). */
export interface ChallengeDuration {
  unit: 'hours' | 'days' | 'months';
  count: number;
}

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
  activityTypes: ActivityType[];
  /** Runs shorter than this never count ("stop junk entries"). */
  minDistanceM: number;
  /**
   * Creator switch: a run only counts if it has a Strava activity link attached.
   * The app only checks that the link is a Strava activity link; friends check the stats themselves.
   */
  requireStravaLink: boolean;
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
  description?: string;
  /** How long it runs once started. null = no time limit (Race to Distance only). */
  duration: ChallengeDuration | null;
  /** Unset until the challenge starts (created with "Start later" and not started yet). */
  startsAt?: string;
  /** Unset while not started, or when there is no time limit. */
  endsAt?: string;
  /** Runs that started in the window may still arrive until this time. Unset when endsAt is. */
  graceEndsAt?: string;
  /** The creator's IANA time zone, shown on the card ("ends Sunday 23:59 GMT"). */
  timeZone: string;
  coverUrl?: string;
  visibility: 'private' | 'group';
  rematchOf?: string;
  createdAt: string;
  kind: ChallengeKind;
  /** 1v1 only: the friend it was sent to. */
  opponentId?: string;
  /** 1v1 only. */
  inviteStatus?: DuelInviteStatus;
  /** The start option it was made with (unset on older challenges). */
  startMode?: StartMode;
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
  /** The score in the format's own unit: metres for distance formats, a count for most_activities. */
  value: number;
  totalDistanceM: number;
  runsCounted: number;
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

/** A message in a challenge's group chat. Only the challenge's members can read or send them. */
export interface ChatMessage {
  id: string;
  challengeId: string;
  userId: string;
  body: string;
  createdAt: string;
  /** People who double-tapped to like it. */
  likedBy: string[];
}

/**
 * A one-to-one message between friends.
 * text: a normal message. duel_invite: a 1v1 challenge card (body is its title).
 * duel_update: the answer to an invite; body is "accepted", "declined" or "cancelled".
 */
export interface DirectMessage {
  id: string;
  senderId: string;
  recipientId: string;
  kind: 'text' | 'duel_invite' | 'duel_update';
  body: string;
  challengeId?: string;
  createdAt: string;
  /** People who double-tapped to like it. */
  likedBy: string[];
}

/** How you're connected to someone. */
export type Relation = 'self' | 'friend' | 'request_received' | 'request_sent' | 'none';

export const REPORT_REASONS = [
  'Dangerous, violent or graphic content',
  'Harassment or bullying',
  'Hateful content',
  'Impersonation, scam or spam',
  'Fake runs or cheating',
  'Misleading information',
  'Sexual content or nudity',
  'Sexual content involving minors',
  'Suicide, self-harm or eating disorders',
  'Something else',
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];
