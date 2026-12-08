import { canStartNow, defaultRules, eligibility, initialWindow, rematchWindow, windowFor } from '@/domain/challenge';
import { duelInviteState, duelState, isDeadDuel, isDuelOpen } from '@/domain/duel';
import type {
  Challenge,
  ChallengeEntry,
  ChatMessage,
  Comment,
  DirectMessage,
  Participant,
  Reaction,
  Relation,
  ReportReason,
  Run,
  User,
} from '@/domain/types';
import { DEFAULT_UNITS } from '@/domain/units';

import { buildManualRun } from './build-run';
import type {
  BlockedPerson,
  ChallengeDetail,
  Conversation,
  FeedItem,
  NewChallengeInput,
  NewRunInput,
  Repository,
} from './repository';

const DAY = 24 * 3600 * 1000;

/**
 * In-memory backend with a few sample friends, so the app is usable in Expo Go
 * before a Supabase project exists. Data resets when the app reloads.
 */
export class DemoRepository implements Repository {
  readonly kind = 'demo' as const;

  private meId = 'me';
  private signedIn = true;
  private users: User[];
  private runs: Run[] = [];
  private challenges: Challenge[] = [];
  private participants: Participant[] = [];
  private entries: ChallengeEntry[] = [];
  private reactions: Reaction[] = [];
  private comments: Comment[] = [];
  private invites = new Map<string, string>();
  private messages: ChatMessage[] = [];
  private messageListeners = new Map<string, Set<(m: ChatMessage) => void>>();
  private friendships: { from: string; to: string; status: 'pending' | 'accepted'; createdAt: string }[] = [];
  private friendCodes = new Map<string, string>();
  private blocks: { blocker: string; blocked: string; at: string }[] = [];
  private reports: { from: string; about: string; reason: ReportReason; details?: string }[] = [];
  private directMessages: DirectMessage[] = [];
  private dmListeners = new Set<(m: DirectMessage) => void>();
  private seq = 0;

  constructor(now: Date = new Date()) {
    const created = new Date(now.getTime() - 60 * DAY).toISOString();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';
    this.users = [
      { id: 'me', displayName: 'You', units: DEFAULT_UNITS, timeZone: tz, createdAt: created },
      { id: 'sam', displayName: 'Sam', units: 'km', timeZone: tz, createdAt: created },
      { id: 'priya', displayName: 'Priya', units: 'mi', timeZone: tz, createdAt: created },
      { id: 'tom', displayName: 'Tom', units: 'km', timeZone: tz, createdAt: created },
    ];
    this.seed(now, tz);
  }

  private id(prefix: string) {
    return `${prefix}_${++this.seq}`;
  }

  private seed(now: Date, tz: string) {
    const t = now.getTime();
    const weekStart = new Date(t - 3 * DAY).toISOString();
    const weekly = this.addChallenge(
      {
        title: 'Most distance this week',
        description: 'Winner picks the next route.',
        format: 'most_distance',
        rules: defaultRules('most_distance'),
        duration: { unit: 'days', count: 7 },
        startMode: 'scheduled',
        timeZone: tz,
      },
      'sam',
      weekStart,
      windowFor(weekStart, { unit: 'days', count: 7 }),
    );
    const race = this.addChallenge(
      {
        title: 'Race to 50 km',
        format: 'race_to',
        rules: { ...defaultRules('race_to'), targetM: 50_000 },
        duration: null,
        startMode: 'scheduled',
        timeZone: tz,
      },
      'me',
      weekStart,
      windowFor(weekStart, null),
    );
    // Created with "Start later", so you can try the Start button in demo mode.
    const later = this.addChallenge(
      {
        title: 'Most runs in January',
        description: 'Start it when everyone has joined.',
        format: 'most_activities',
        rules: { ...defaultRules('most_activities'), requireStravaLink: true },
        duration: { unit: 'days', count: 30 },
        startMode: 'manual',
        timeZone: tz,
      },
      'me',
      now.toISOString(),
      {},
    );
    for (const uid of ['me', 'priya', 'tom']) {
      this.participants.push({ challengeId: later.id, userId: uid, joinedAt: now.toISOString(), status: 'active' });
    }

    const chat: [string, number, string][] = [
      ['sam', 2.8, 'Right, who is actually running this week? 👀'],
      ['priya', 2.7, 'Me. parkrun Saturday, watch out'],
      ['tom', 1.4, 'Hills nearly killed me today'],
      ['sam', 0.8, '10k done. Your move'],
    ];
    for (const [userId, daysAgo, body] of chat) {
      this.messages.push({
        id: this.id('msg'),
        challengeId: weekly.id,
        userId,
        body,
        createdAt: new Date(t - daysAgo * DAY).toISOString(),
        likedBy: [],
      });
    }

    for (const uid of ['me', 'sam', 'priya', 'tom']) {
      this.participants.push({ challengeId: weekly.id, userId: uid, joinedAt: weekStart, status: 'active' });
    }
    for (const uid of ['me', 'sam']) {
      this.participants.push({ challengeId: race.id, userId: uid, joinedAt: weekStart, status: 'active' });
    }

    const sample: [string, number, number, Partial<Run>][] = [
      ['sam', 2.6, 8200, { mood: 'steady', note: 'Canal loop before work' }],
      ['priya', 2.2, 5000, { mood: 'pb', note: 'parkrun PB!', attachments: [] }],
      ['me', 1.9, 6400, { mood: 'easy' }],
      ['tom', 1.5, 3100, { mood: 'brutal', note: 'Hills. Never again.' }],
      ['sam', 0.9, 10100, { mood: 'brutal' }],
      ['priya', 0.4, 7300, { activityType: 'trail_run' }],
    ];
    for (const [userId, daysAgo, distanceM, extra] of sample) {
      const startTime = new Date(t - daysAgo * DAY).toISOString();
      const run: Run = {
        id: this.id('run'),
        userId,
        source: 'manual',
        activityType: 'run',
        startTime,
        durationS: Math.round((distanceM / 1000) * 320),
        distanceM,
        trustLevel: 'manual',
        hasRoute: false,
        attachments: [],
        createdAt: new Date(Date.parse(startTime) + 3600_000).toISOString(),
        ...extra,
      };
      if (userId === 'priya' && run.note === 'parkrun PB!') {
        run.attachments = [
          { id: `${run.id}-l0`, runId: run.id, kind: 'link', url: 'https://www.parkrun.org.uk/', order: 0 },
        ];
        run.trustLevel = 'manual_proof';
      }
      this.runs.push(run);
    }
    this.reactions.push({
      id: this.id('rx'),
      runId: this.runs[1].id,
      userId: 'sam',
      emoji: 'fire',
      createdAt: now.toISOString(),
    });
    this.seedSocial(now, tz);
  }

  /** Friends with Sam and Priya, a request from Tom, a 2–1 record against Sam, and an invite from Priya. */
  private seedSocial(now: Date, tz: string) {
    const t = now.getTime();
    const ago = (days: number) => new Date(t - days * DAY).toISOString();
    for (const u of this.users) this.friendCodes.set(u.id, randomFriendCode());
    this.friendships.push(
      { from: 'sam', to: 'me', status: 'accepted', createdAt: ago(50) },
      { from: 'me', to: 'priya', status: 'accepted', createdAt: ago(40) },
      { from: 'tom', to: 'me', status: 'pending', createdAt: ago(0.2) },
    );

    // Finished 1v1s with Sam: you won two, Sam won one.
    const past: [number, number, number][] = [
      [40, 12_000, 9_000],
      [25, 8_000, 15_000],
      [12, 21_000, 20_500],
    ];
    for (const [daysAgo, mine, sams] of past) {
      const startsAt = ago(daysAgo);
      const duel = this.addChallenge(
        {
          title: 'Week of pain',
          format: 'most_distance',
          rules: defaultRules('most_distance'),
          duration: { unit: 'days', count: 7 },
          startMode: 'on_accept',
          timeZone: tz,
        },
        'me',
        startsAt,
        windowFor(startsAt, { unit: 'days', count: 7 }),
        { opponentId: 'sam', inviteStatus: 'accepted' },
      );
      for (const [userId, distanceM] of [
        ['me', mine],
        ['sam', sams],
      ] as const) {
        this.participants.push({ challengeId: duel.id, userId, joinedAt: startsAt, status: 'active' });
        const runStart = new Date(Date.parse(startsAt) + 2 * DAY).toISOString();
        this.runs.push({
          id: this.id('run'),
          userId,
          source: 'manual',
          activityType: 'run',
          startTime: runStart,
          durationS: Math.round((distanceM / 1000) * 330),
          distanceM,
          trustLevel: 'manual',
          hasRoute: false,
          attachments: [],
          createdAt: runStart,
        });
      }
    }
    const dms: [string, string, number, string][] = [
      ['sam', 'me', 1.2, 'Rematch? I want my revenge'],
      ['me', 'sam', 1.1, 'Any time. Bring your legs'],
      ['priya', 'me', 0.3, 'Fancy a quick one?'],
    ];
    for (const [from, to, daysAgo, body] of dms) {
      this.directMessages.push({
        id: this.id('dm'),
        senderId: from,
        recipientId: to,
        kind: 'text',
        body,
        createdAt: ago(daysAgo),
        likedBy: from === 'sam' ? ['me'] : [],
      });
    }

    // Priya has sent you a 1v1 that starts when you accept.
    const invite = this.addChallenge(
      {
        title: 'Race to 20 km',
        format: 'race_to',
        rules: { ...defaultRules('race_to'), targetM: 20_000 },
        duration: { unit: 'days', count: 7 },
        startMode: 'on_accept',
        timeZone: tz,
      },
      'priya',
      ago(0.25),
      {},
      { opponentId: 'me', inviteStatus: 'pending' },
    );
    this.participants.push({ challengeId: invite.id, userId: 'priya', joinedAt: ago(0.25), status: 'active' });
    this.directMessages.push({
      id: this.id('dm'),
      senderId: 'priya',
      recipientId: 'me',
      kind: 'duel_invite',
      body: invite.title,
      challengeId: invite.id,
      createdAt: ago(0.25),
      likedBy: [],
    });
  }

  private addChallenge(
    input: NewChallengeInput,
    creatorId: string,
    createdAt: string,
    window: { startsAt?: string; endsAt?: string; graceEndsAt?: string },
    duel?: Pick<Challenge, 'opponentId' | 'inviteStatus'>,
  ): Challenge {
    const challenge: Challenge = {
      id: this.id('ch'),
      creatorId,
      title: input.title,
      description: input.description,
      format: input.format,
      rules: input.rules,
      duration: input.duration,
      ...window,
      timeZone: input.timeZone,
      visibility: 'private',
      createdAt,
      kind: duel ? 'duel' : 'group',
      startMode: input.startMode,
      ...duel,
    };
    this.challenges.push(challenge);
    // 1v1s are sent in a chat, so they have no invite code.
    if (!duel) this.invites.set(Math.random().toString(36).slice(2, 10), challenge.id);
    return challenge;
  }

  private isMember(challengeId: string, userId = this.meId) {
    return this.participants.some((p) => p.challengeId === challengeId && p.userId === userId && p.status === 'active');
  }

  private user(id: string): User {
    return this.users.find((u) => u.id === id)!;
  }

  private require<T>(value: T | undefined, what: string): T {
    if (value === undefined) throw new Error(`${what} not found`);
    return value;
  }

  async getMe() {
    return this.signedIn ? this.user(this.meId) : null;
  }

  async updateMe(patch: Partial<Pick<User, 'displayName' | 'units' | 'timeZone' | 'avatarUrl'>>) {
    const me = this.user(this.meId);
    Object.assign(me, patch);
    return { ...me };
  }

  async signInWithEmail() {
    this.signedIn = true;
  }

  async signInAsGuest(displayName: string) {
    if (displayName) this.user(this.meId).displayName = displayName;
    this.signedIn = true;
  }

  async verifyEmailCode() {
    this.signedIn = true;
  }

  async signOut() {
    this.signedIn = false;
  }

  async listMyChallenges() {
    const mine = new Set(
      this.participants.filter((p) => p.userId === this.meId && p.status === 'active').map((p) => p.challengeId),
    );
    return this.challenges
      .filter((c) => mine.has(c.id) && !isDeadDuel(c))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listMyMemberships() {
    const mine = this.participants.filter((p) => p.userId === this.meId && p.status === 'active');
    return mine
      .map((participant) => ({ challenge: this.challenges.find((c) => c.id === participant.challengeId), participant }))
      .filter((m): m is { challenge: Challenge; participant: Participant } => Boolean(m.challenge))
      .filter(({ challenge }) => challenge.kind !== 'duel' || challenge.inviteStatus === 'accepted')
      .sort((a, b) => b.challenge.createdAt.localeCompare(a.challenge.createdAt));
  }

  async getChallenge(id: string): Promise<ChallengeDetail> {
    const challenge = this.require(
      this.challenges.find((c) => c.id === id),
      'Challenge',
    );
    const participants = this.participants.filter((p) => p.challengeId === id);
    const userIds = new Set(participants.map((p) => p.userId));
    const inviteCode = [...this.invites.entries()].find(([, cid]) => cid === id)?.[0];
    return {
      challenge,
      participants,
      users: this.users.filter((u) => userIds.has(u.id) && !this.isBlocked(this.meId, u.id)),
      runs: this.runs.filter((r) => userIds.has(r.userId)),
      entries: this.entries.filter((e) => e.challengeId === id),
      inviteCode,
    };
  }

  async createChallenge(input: NewChallengeInput) {
    const now = new Date();
    const window = initialWindow(input.startMode, input.duration, now, input.startsAt);
    const challenge = this.addChallenge(input, this.meId, now.toISOString(), window);
    this.participants.push({
      challengeId: challenge.id,
      userId: this.meId,
      joinedAt: now.toISOString(),
      status: 'active',
    });
    return challenge;
  }

  async startChallenge(challengeId: string) {
    const challenge = this.require(
      this.challenges.find((c) => c.id === challengeId),
      'Challenge',
    );
    if (challenge.creatorId !== this.meId) throw new Error('Only the person who made the challenge can start it.');
    if (!canStartNow(challenge)) throw new Error('This challenge has already started.');
    if (challenge.kind === 'duel' && challenge.inviteStatus !== 'accepted') {
      throw new Error('Wait for your opponent to accept first.');
    }
    Object.assign(challenge, windowFor(new Date().toISOString(), challenge.duration));
    return challenge;
  }

  async removeParticipant(challengeId: string, userId: string) {
    const challenge = this.require(
      this.challenges.find((c) => c.id === challengeId),
      'Challenge',
    );
    if (challenge.creatorId !== this.meId) throw new Error('Only the person who made the challenge can remove people.');
    if (userId === challenge.creatorId) throw new Error("You can't remove yourself from your own challenge.");
    const participant = this.require(
      this.participants.find((p) => p.challengeId === challengeId && p.userId === userId && p.status === 'active'),
      'Participant',
    );
    participant.status = 'removed';
  }

  async rematch(challengeId: string) {
    const old = this.require(
      this.challenges.find((c) => c.id === challengeId),
      'Challenge',
    );
    const window = rematchWindow(old);
    const challenge = this.addChallenge({ ...old, startMode: 'now' }, this.meId, new Date().toISOString(), window);
    challenge.rematchOf = old.id;
    for (const p of this.participants.filter((p) => p.challengeId === old.id && p.status === 'active')) {
      this.participants.push({
        challengeId: challenge.id,
        userId: p.userId,
        joinedAt: window.startsAt,
        status: 'active',
      });
    }
    return challenge;
  }

  async previewInvite(code: string) {
    const id = this.invites.get(code);
    const c = id ? this.challenges.find((x) => x.id === id) : undefined;
    if (!c) return null;
    return {
      challengeId: c.id,
      title: c.title,
      format: c.format,
      startsAt: c.startsAt,
      endsAt: c.endsAt,
      participantCount: this.participants.filter((p) => p.challengeId === c.id && p.status === 'active').length,
    };
  }

  async joinByInvite(code: string) {
    const id = this.require(this.invites.get(code), 'Invite');
    const existing = this.participants.find((p) => p.challengeId === id && p.userId === this.meId);
    if (existing?.status === 'removed') throw new Error('You were removed from this challenge.');
    if (!this.participants.some((p) => p.challengeId === id && p.userId === this.meId)) {
      this.participants.push({
        challengeId: id,
        userId: this.meId,
        joinedAt: new Date().toISOString(),
        status: 'active',
      });
    }
    return id;
  }

  async excludeRun(challengeId: string, runId: string, reason: string) {
    this.entries = this.entries.filter((e) => !(e.challengeId === challengeId && e.runId === runId));
    this.entries.push({ challengeId, runId, status: 'excluded', excludedReason: reason });
  }

  async logRun(input: NewRunInput) {
    const run = buildManualRun(input, { runId: this.id('run'), userId: this.meId, now: new Date().toISOString() });
    this.runs.push(run);
    for (const c of this.challenges) {
      const p = this.participants.find((x) => x.challengeId === c.id && x.userId === this.meId);
      if (eligibility(run, c, p).counts) this.entries.push({ challengeId: c.id, runId: run.id, status: 'counted' });
    }
    return run;
  }

  async getRun(id: string) {
    const run = this.require(
      this.runs.find((r) => r.id === id),
      'Run',
    );
    return {
      run,
      user: this.user(run.userId),
      reactions: this.reactions.filter((r) => r.runId === id),
      comments: this.comments.filter((c) => c.runId === id),
      commenters: this.users.filter((u) => this.comments.some((c) => c.runId === id && c.userId === u.id)),
    };
  }

  async listFeed(): Promise<FeedItem[]> {
    return [...this.runs]
      .sort((a, b) => b.startTime.localeCompare(a.startTime))
      .map((run) => ({
        run,
        user: this.user(run.userId),
        reactions: this.reactions.filter((r) => r.runId === run.id),
        commentCount: this.comments.filter((c) => c.runId === run.id).length,
      }));
  }

  async listMyRuns() {
    return this.runs.filter((r) => r.userId === this.meId).sort((a, b) => b.startTime.localeCompare(a.startTime));
  }

  async react(runId: string, emoji: Reaction['emoji']) {
    const existing = this.reactions.findIndex((r) => r.runId === runId && r.userId === this.meId && r.emoji === emoji);
    if (existing >= 0) this.reactions.splice(existing, 1);
    else
      this.reactions.push({ id: this.id('rx'), runId, userId: this.meId, emoji, createdAt: new Date().toISOString() });
  }

  async comment(runId: string, body: string) {
    this.comments.push({ id: this.id('cm'), runId, userId: this.meId, body, createdAt: new Date().toISOString() });
  }

  async listMessages(challengeId: string) {
    if (!this.isMember(challengeId)) throw new Error('Only people in this challenge can see its chat.');
    return this.messages
      .filter((m) => m.challengeId === challengeId && !this.isBlocked(this.meId, m.userId))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async sendMessage(challengeId: string, body: string) {
    if (!this.isMember(challengeId)) throw new Error('Only people in this challenge can post in its chat.');
    const text = body.trim();
    if (!text) throw new Error('Write a message first.');
    const message: ChatMessage = {
      id: this.id('msg'),
      challengeId,
      userId: this.meId,
      body: text.slice(0, 1000),
      createdAt: new Date().toISOString(),
      likedBy: [],
    };
    this.messages.push(message);
    this.messageListeners.get(challengeId)?.forEach((fn) => fn(message));
    return message;
  }

  subscribeToMessages(challengeId: string, onMessage: (message: ChatMessage) => void) {
    const set = this.messageListeners.get(challengeId) ?? new Set();
    set.add(onMessage);
    this.messageListeners.set(challengeId, set);
    return () => {
      set.delete(onMessage);
    };
  }

  // ---------------------------------------------------------------------------
  // Friends
  // ---------------------------------------------------------------------------

  private isBlocked(a: string, b: string) {
    return this.blocks.some((x) => (x.blocker === a && x.blocked === b) || (x.blocker === b && x.blocked === a));
  }

  private friendship(a: string, b: string) {
    return this.friendships.find((f) => (f.from === a && f.to === b) || (f.from === b && f.to === a));
  }

  private areFriends(a: string, b: string) {
    return this.friendship(a, b)?.status === 'accepted';
  }

  private relationTo(userId: string): Relation {
    if (userId === this.meId) return 'self';
    const f = this.friendship(this.meId, userId);
    if (!f) return 'none';
    if (f.status === 'accepted') return 'friend';
    return f.from === this.meId ? 'request_sent' : 'request_received';
  }

  async getMyFriendCode() {
    let code = this.friendCodes.get(this.meId);
    if (!code) this.friendCodes.set(this.meId, (code = randomFriendCode()));
    return code;
  }

  async newFriendCode() {
    const code = randomFriendCode();
    this.friendCodes.set(this.meId, code);
    return code;
  }

  private requestFriend(target: string): 'sent' | 'accepted' {
    if (target === this.meId) throw new Error("That's your own code.");
    const f = this.friendship(this.meId, target);
    if (f?.status === 'accepted') throw new Error("You're already friends.");
    if (f && f.from === target) {
      f.status = 'accepted';
      return 'accepted';
    }
    if (!f)
      this.friendships.push({ from: this.meId, to: target, status: 'pending', createdAt: new Date().toISOString() });
    return 'sent';
  }

  async sendFriendRequestByCode(code: string) {
    const target = [...this.friendCodes.entries()].find(([, c]) => c === code.trim())?.[0];
    if (!target || this.isBlocked(this.meId, target)) {
      throw new Error('No one has that friend code. Codes are case sensitive.');
    }
    return this.requestFriend(target);
  }

  async sendFriendRequestTo(userId: string) {
    if (this.isBlocked(this.meId, userId)) throw new Error("You can't add this person.");
    return this.requestFriend(userId);
  }

  async respondToFriendRequest(userId: string, accept: boolean) {
    const i = this.friendships.findIndex((f) => f.from === userId && f.to === this.meId && f.status === 'pending');
    if (i < 0) throw new Error('That friend request is no longer open.');
    if (accept) this.friendships[i].status = 'accepted';
    else this.friendships.splice(i, 1);
  }

  async cancelFriendRequest(userId: string) {
    this.friendships = this.friendships.filter(
      (f) => !(f.from === this.meId && f.to === userId && f.status === 'pending'),
    );
  }

  async removeFriend(userId: string) {
    this.friendships = this.friendships.filter((f) => f !== this.friendship(this.meId, userId));
  }

  private likeListeners = new Set<() => void>();

  async toggleMessageLike(kind: 'direct' | 'challenge', messageId: string) {
    const list: { id: string; likedBy: string[] }[] = kind === 'direct' ? this.directMessages : this.messages;
    const m = this.require(
      list.find((x) => x.id === messageId),
      'Message',
    );
    m.likedBy = m.likedBy.includes(this.meId) ? m.likedBy.filter((u) => u !== this.meId) : [...m.likedBy, this.meId];
    this.likeListeners.forEach((fn) => fn());
  }

  subscribeToLikes(onChange: () => void) {
    this.likeListeners.add(onChange);
    return () => {
      this.likeListeners.delete(onChange);
    };
  }

  async listFriendRequests() {
    const pending = this.friendships.filter(
      (f) => f.status === 'pending' && (f.from === this.meId || f.to === this.meId),
    );
    return {
      incoming: pending.filter((f) => f.to === this.meId).map((f) => this.user(f.from)),
      outgoing: pending.filter((f) => f.from === this.meId).map((f) => this.user(f.to)),
    };
  }

  async getPerson(userId: string) {
    const user = this.users.find((u) => u.id === userId);
    if (!user || this.isBlocked(this.meId, userId)) throw new Error("This person isn't available.");
    return {
      user,
      relation: this.relationTo(userId),
      duels: userId === this.meId ? [] : await this.listDuelsWith(userId),
    };
  }

  async block(userId: string) {
    if (userId === this.meId) throw new Error("You can't block yourself.");
    if (!this.isBlocked(this.meId, userId)) {
      this.blocks.push({ blocker: this.meId, blocked: userId, at: new Date().toISOString() });
    }
    this.friendships = this.friendships.filter((f) => f !== this.friendship(this.meId, userId));
    for (const c of this.challenges) {
      const pair = [c.creatorId, c.opponentId];
      if (c.kind === 'duel' && c.inviteStatus === 'pending' && pair.includes(this.meId) && pair.includes(userId)) {
        c.inviteStatus = 'cancelled';
      }
    }
  }

  async unblock(userId: string) {
    this.blocks = this.blocks.filter((b) => !(b.blocker === this.meId && b.blocked === userId));
  }

  async listBlocked(): Promise<BlockedPerson[]> {
    return this.blocks
      .filter((b) => b.blocker === this.meId)
      .map((b) => ({ userId: b.blocked, displayName: this.user(b.blocked).displayName, blockedAt: b.at }));
  }

  async report(userId: string, reason: ReportReason, details?: string) {
    this.reports.push({ from: this.meId, about: userId, reason, details: details?.trim() || undefined });
  }

  // ---------------------------------------------------------------------------
  // Messages tab
  // ---------------------------------------------------------------------------

  private dmsWith(userId: string) {
    return this.directMessages
      .filter(
        (m) =>
          (m.senderId === this.meId && m.recipientId === userId) ||
          (m.senderId === userId && m.recipientId === this.meId),
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async listConversations() {
    const out: Conversation[] = [];
    for (const user of this.users) {
      if (user.id === this.meId || this.isBlocked(this.meId, user.id)) continue;
      const isFriend = this.areFriends(this.meId, user.id);
      const last = this.dmsWith(user.id).at(-1);
      if (!isFriend && !last) continue;
      const since = this.friendship(this.meId, user.id)?.createdAt ?? user.createdAt;
      out.push({ kind: 'direct', id: user.id, user, isFriend, last, lastAt: last?.createdAt ?? since });
    }
    for (const c of await this.listMyChallenges()) {
      if (c.kind === 'duel' || !this.isMember(c.id)) continue;
      const last = (await this.listMessages(c.id)).at(-1);
      out.push({
        kind: 'challenge',
        id: c.id,
        challenge: c,
        last,
        lastSenderName: last ? (last.userId === this.meId ? 'You' : this.user(last.userId).displayName) : undefined,
        lastAt: last?.createdAt ?? c.createdAt,
      });
    }
    return out.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  }

  async listDirectMessages(userId: string) {
    if (this.isBlocked(this.meId, userId)) return [];
    return this.dmsWith(userId);
  }

  private pushDm(message: Omit<DirectMessage, 'id' | 'createdAt' | 'likedBy'>): DirectMessage {
    const m: DirectMessage = { ...message, id: this.id('dm'), createdAt: new Date().toISOString(), likedBy: [] };
    this.directMessages.push(m);
    this.dmListeners.forEach((fn) => fn(m));
    return m;
  }

  async sendDirectMessage(userId: string, body: string) {
    if (!this.areFriends(this.meId, userId)) throw new Error('You can only message friends.');
    const text = body.trim();
    if (!text) throw new Error('Write a message first.');
    return this.pushDm({ senderId: this.meId, recipientId: userId, kind: 'text', body: text.slice(0, 1000) });
  }

  subscribeToDirectMessages(userId: string, onMessage: (message: DirectMessage) => void) {
    // Like the real backend: only messages from the other person arrive here.
    const fn = (m: DirectMessage) => {
      if (m.senderId === userId && m.recipientId === this.meId) onMessage(m);
    };
    this.dmListeners.add(fn);
    return () => {
      this.dmListeners.delete(fn);
    };
  }

  // ---------------------------------------------------------------------------
  // 1v1 challenges
  // ---------------------------------------------------------------------------

  async createDuel(opponentId: string, input: NewChallengeInput) {
    if (!this.areFriends(this.meId, opponentId)) throw new Error('You can only challenge friends.');
    const existing = await this.listDuelsWith(opponentId);
    if (existing.some((d) => isDuelOpen(duelState(d, this.meId)))) {
      throw new Error('You already have a 1v1 with them. Finish that one first.');
    }
    const now = new Date();
    const window = initialWindow(input.startMode, input.duration, now, input.startsAt);
    const challenge = this.addChallenge(input, this.meId, now.toISOString(), window, {
      opponentId,
      inviteStatus: 'pending',
    });
    this.participants.push({
      challengeId: challenge.id,
      userId: this.meId,
      joinedAt: now.toISOString(),
      status: 'active',
    });
    this.pushDm({
      senderId: this.meId,
      recipientId: opponentId,
      kind: 'duel_invite',
      body: challenge.title,
      challengeId: challenge.id,
    });
    return challenge;
  }

  private duel(challengeId: string) {
    return this.require(
      this.challenges.find((c) => c.id === challengeId && c.kind === 'duel'),
      'Challenge',
    );
  }

  async respondToDuel(challengeId: string, accept: boolean) {
    const c = this.duel(challengeId);
    if (c.opponentId !== this.meId) throw new Error('Challenge not found');
    const state = duelInviteState(c);
    if (state === 'expired') throw new Error('This invite expired: its start time has passed.');
    if (state !== 'pending') throw new Error('This challenge invite is no longer open.');
    const now = new Date().toISOString();
    if (accept) {
      c.inviteStatus = 'accepted';
      this.participants.push({ challengeId: c.id, userId: this.meId, joinedAt: now, status: 'active' });
      if (c.startMode === 'on_accept') Object.assign(c, windowFor(now, c.duration));
    } else {
      c.inviteStatus = 'declined';
    }
    this.pushDm({
      senderId: this.meId,
      recipientId: c.creatorId,
      kind: 'duel_update',
      body: accept ? 'accepted' : 'declined',
      challengeId: c.id,
    });
  }

  async cancelDuel(challengeId: string) {
    const c = this.duel(challengeId);
    if (c.creatorId !== this.meId) throw new Error('Challenge not found');
    if (c.inviteStatus !== 'pending') throw new Error('This challenge invite is no longer open.');
    c.inviteStatus = 'cancelled';
    this.pushDm({
      senderId: this.meId,
      recipientId: c.opponentId!,
      kind: 'duel_update',
      body: 'cancelled',
      challengeId: c.id,
    });
  }

  async listDuelsWith(userId: string) {
    const pair = (c: Challenge) =>
      (c.creatorId === this.meId && c.opponentId === userId) || (c.creatorId === userId && c.opponentId === this.meId);
    const duels = this.challenges
      .filter((c) => c.kind === 'duel' && pair(c))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return Promise.all(duels.map((c) => this.getChallenge(c.id)));
  }
}

const FRIEND_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

/** Same shape as the server's codes: 8 letters and numbers, case sensitive. */
function randomFriendCode(): string {
  let code = '';
  for (let i = 0; i < 8; i++) code += FRIEND_CODE_ALPHABET[Math.floor(Math.random() * FRIEND_CODE_ALPHABET.length)];
  return code;
}
