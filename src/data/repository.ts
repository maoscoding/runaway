import type {
  ActivityType,
  Challenge,
  ChallengeEntry,
  ChallengeDuration,
  ChallengeFormat,
  ChallengeRules,
  ChatMessage,
  Comment,
  DirectMessage,
  Mood,
  Participant,
  Reaction,
  ReactionEmoji,
  Relation,
  ReportReason,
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

/** Someone's info page: who they are, how you're connected, and your 1v1s with them (newest first). */
export interface PersonDetail {
  user: User;
  relation: Relation;
  duels: ChallengeDetail[];
}

/** One row in the Messages tab: a one-to-one chat with a friend, or a challenge's group chat. */
export type Conversation =
  | {
      kind: 'direct';
      /** The other person's id. */
      id: string;
      user: User;
      isFriend: boolean;
      last?: DirectMessage;
      /** The last message's time, or when you became friends. Newest first in the list. */
      lastAt: string;
    }
  | {
      kind: 'challenge';
      /** The challenge's id. */
      id: string;
      challenge: Challenge;
      last?: ChatMessage;
      lastSenderName?: string;
      lastAt: string;
    };

export interface FriendRequests {
  /** People who asked to be your friend. */
  incoming: User[];
  /** People you asked, who haven't answered yet. */
  outgoing: User[];
}

export interface BlockedPerson {
  userId: string;
  displayName: string;
  blockedAt: string;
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
  /** Challenges you're active in, with your participant row (for "does this run count?"). 1v1s only once accepted. */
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
  /** commenters: the people who wrote the comments, for their names and pictures. */
  getRun(id: string): Promise<{ run: Run; user: User; reactions: Reaction[]; comments: Comment[]; commenters: User[] }>;
  listFeed(): Promise<FeedItem[]>;
  listMyRuns(): Promise<Run[]>;
  react(runId: string, emoji: ReactionEmoji): Promise<void>;
  comment(runId: string, body: string): Promise<void>;

  /** Group chat inside a challenge. Members only: anyone else gets an error. Oldest first. */
  listMessages(challengeId: string): Promise<ChatMessage[]>;
  sendMessage(challengeId: string, body: string): Promise<ChatMessage>;
  /** Calls onMessage for each new message from anyone. Returns an unsubscribe function. */
  subscribeToMessages(challengeId: string, onMessage: (message: ChatMessage) => void): () => void;

  // Friends. A friend code is letters and numbers, case sensitive; a new one replaces the old.
  getMyFriendCode(): Promise<string>;
  newFriendCode(): Promise<string>;
  /** "accepted" when they had already sent you a request, so you're now friends. */
  sendFriendRequestByCode(code: string): Promise<'sent' | 'accepted'>;
  /** "Add friend" on the page of someone you share a challenge with. */
  sendFriendRequestTo(userId: string): Promise<'sent' | 'accepted'>;
  respondToFriendRequest(userId: string, accept: boolean): Promise<void>;
  /** Takes back a request you sent that hasn't been answered. */
  cancelFriendRequest(userId: string): Promise<void>;
  removeFriend(userId: string): Promise<void>;
  listFriendRequests(): Promise<FriendRequests>;
  getPerson(userId: string): Promise<PersonDetail>;
  /** Ends the friendship and hides you from each other everywhere. */
  block(userId: string): Promise<void>;
  unblock(userId: string): Promise<void>;
  listBlocked(): Promise<BlockedPerson[]>;
  report(userId: string, reason: ReportReason, details?: string): Promise<void>;

  // Messages tab
  listConversations(): Promise<Conversation[]>;
  /** One-to-one chat with a friend, oldest first. */
  listDirectMessages(userId: string): Promise<DirectMessage[]>;
  sendDirectMessage(userId: string, body: string): Promise<DirectMessage>;
  /** Calls onMessage for each new message between you and this person. Returns an unsubscribe function. */
  subscribeToDirectMessages(userId: string, onMessage: (message: DirectMessage) => void): () => void;
  /** Double tap: likes a message, or takes the like back. */
  toggleMessageLike(kind: 'direct' | 'challenge', messageId: string): Promise<void>;
  /** Calls onChange when anyone likes or unlikes a message you can see. Returns an unsubscribe function. */
  subscribeToLikes(onChange: () => void): () => void;

  // 1v1 challenges, sent as a card in the chat
  createDuel(opponentId: string, input: NewChallengeInput): Promise<Challenge>;
  respondToDuel(challengeId: string, accept: boolean): Promise<void>;
  /** The sender takes back an invite that hasn't been answered. */
  cancelDuel(challengeId: string): Promise<void>;
  /** Every 1v1 between you and this person, newest first. */
  listDuelsWith(userId: string): Promise<ChallengeDetail[]>;
}
