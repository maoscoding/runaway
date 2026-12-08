import type {
  ActivityType,
  Challenge,
  ChallengeEntry,
  ChallengeDuration,
  ChallengeFormat,
  ChallengeRules,
  ChatMessage,
  Comment,
  Mood,
  Participant,
  Reaction,
  ReactionEmoji,
  Run,
  StartMode,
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
  description?: string;
  format: ChallengeFormat;
  rules: ChallengeRules;
  /** null = no time limit (Race to Distance only). */
  duration: ChallengeDuration | null;
  /** now: starts immediately. manual: waits for the creator to press Start. scheduled: starts at startsAt. */
  startMode: StartMode;
  /** Required when startMode is "scheduled". */
  startsAt?: string;
  timeZone: string;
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
  startsAt?: string;
  endsAt?: string;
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
  /** Testing sign-in: a guest account with just a name, kept on this device only. */
  signInAsGuest(displayName: string): Promise<void>;
  /** Emails a one-time sign-in code (new emails get an account). */
  signInWithEmail(email: string): Promise<void>;
  /** Signs in with the code from that email. */
  verifyEmailCode(email: string, code: string): Promise<void>;
  signOut(): Promise<void>;

  listMyChallenges(): Promise<Challenge[]>;
  /** Challenges you're active in, with your participant row (for "does this run count?"). */
  listMyMemberships(): Promise<{ challenge: Challenge; participant: Participant }[]>;
  getChallenge(id: string): Promise<ChallengeDetail>;
  createChallenge(input: NewChallengeInput): Promise<Challenge>;
  /** Creator only: starts a challenge now, whether it was "Start later" or scheduled for later. */
  startChallenge(challengeId: string): Promise<Challenge>;
  /** Creator only: removes someone from the challenge. They can't rejoin with the invite. */
  removeParticipant(challengeId: string, userId: string): Promise<void>;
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

  /** Group chat inside a challenge. Members only: anyone else gets an error. Oldest first. */
  listMessages(challengeId: string): Promise<ChatMessage[]>;
  sendMessage(challengeId: string, body: string): Promise<ChatMessage>;
  /** Calls onMessage for each new message from anyone. Returns an unsubscribe function. */
  subscribeToMessages(challengeId: string, onMessage: (message: ChatMessage) => void): () => void;
}
