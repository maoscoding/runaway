import type {
  ActivityType,
  Challenge,
  ChallengeEntry,
  ChallengeFormat,
  ChallengeRules,
  Comment,
  Mood,
  Participant,
  Reaction,
  ReactionEmoji,
  Run,
  User,
} from '@/domain/types';

export interface NewRunInput {
  activityType: ActivityType;
  startTime: string;
  durationS: number;
  distanceM: number;
  note?: string;
  mood?: Mood;
  /** e.g. a Strava activity URL. Strava is links only. */
  links: string[];
  /** Local image URIs picked on the device. */
  photoUris: string[];
}

export interface NewChallengeInput {
  title: string;
  format: ChallengeFormat;
  rules: ChallengeRules;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  stakesText?: string;
}

export interface FeedItem {
  run: Run;
  user: User;
  reactions: Reaction[];
  commentCount: number;
}

export interface ChallengeDetail {
  challenge: Challenge;
  participants: Participant[];
  users: User[];
  runs: Run[];
  entries: ChallengeEntry[];
  inviteCode?: string;
}

export interface InvitePreview {
  challengeId: string;
  title: string;
  format: ChallengeFormat;
  startsAt: string;
  endsAt: string;
  participantCount: number;
}

/**
 * Everything the screens need from a backend. There are two implementations:
 * DemoRepository (in memory, sample friends, works offline in Expo Go) and
 * SupabaseRepository (real accounts and data). See src/data/index.ts.
 */
export interface Repository {
  readonly kind: 'demo' | 'supabase';

  getMe(): Promise<User | null>;
  updateMe(patch: Partial<Pick<User, 'displayName' | 'units' | 'timeZone' | 'avatarUrl'>>): Promise<User>;
  signInWithEmail(email: string): Promise<void>;
  signOut(): Promise<void>;

  listMyChallenges(): Promise<Challenge[]>;
  getChallenge(id: string): Promise<ChallengeDetail>;
  createChallenge(input: NewChallengeInput): Promise<Challenge>;
  rematch(challengeId: string): Promise<Challenge>;
  previewInvite(code: string): Promise<InvitePreview | null>;
  joinByInvite(code: string): Promise<string>;
  excludeRun(challengeId: string, runId: string, reason: string): Promise<void>;

  logRun(input: NewRunInput): Promise<Run>;
  getRun(id: string): Promise<{ run: Run; user: User; reactions: Reaction[]; comments: Comment[] }>;
  listFeed(): Promise<FeedItem[]>;
  listMyRuns(): Promise<Run[]>;
  react(runId: string, emoji: ReactionEmoji): Promise<void>;
  comment(runId: string, body: string): Promise<void>;
}
