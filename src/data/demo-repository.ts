import { GRACE_PERIOD_MS, defaultRules, eligibility, rematchWindow } from '@/domain/challenge';
import type { Challenge, ChallengeEntry, Comment, Participant, Reaction, Run, User } from '@/domain/types';
import { DEFAULT_UNITS } from '@/domain/units';

import { buildManualRun } from './build-run';
import type { ChallengeDetail, FeedItem, NewChallengeInput, NewRunInput, Repository } from './repository';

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
        format: 'most_distance',
        rules: defaultRules('most_distance'),
        startsAt: weekStart,
        endsAt: new Date(t + 4 * DAY).toISOString(),
        timeZone: tz,
        stakesText: 'Loser buys coffee',
      },
      'sam',
      weekStart,
    );
    const race = this.addChallenge(
      {
        title: 'Race to 50 km',
        format: 'race_to',
        rules: { ...defaultRules('race_to'), targetM: 50_000 },
        startsAt: weekStart,
        endsAt: new Date(t + 11 * DAY).toISOString(),
        timeZone: tz,
      },
      'me',
      weekStart,
    );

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
  }

  private addChallenge(input: NewChallengeInput, creatorId: string, createdAt: string): Challenge {
    const challenge: Challenge = {
      id: this.id('ch'),
      creatorId,
      title: input.title,
      format: input.format,
      rules: input.rules,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      graceEndsAt: new Date(Date.parse(input.endsAt) + GRACE_PERIOD_MS).toISOString(),
      timeZone: input.timeZone,
      stakesText: input.stakesText,
      visibility: 'private',
      createdAt,
    };
    this.challenges.push(challenge);
    this.invites.set(Math.random().toString(36).slice(2, 10), challenge.id);
    return challenge;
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

  async signOut() {
    this.signedIn = false;
  }

  async listMyChallenges() {
    const mine = new Set(this.participants.filter((p) => p.userId === this.meId).map((p) => p.challengeId));
    return this.challenges.filter((c) => mine.has(c.id)).sort((a, b) => b.startsAt.localeCompare(a.startsAt));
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
      users: this.users.filter((u) => userIds.has(u.id)),
      runs: this.runs.filter((r) => userIds.has(r.userId)),
      entries: this.entries.filter((e) => e.challengeId === id),
      inviteCode,
    };
  }

  async createChallenge(input: NewChallengeInput) {
    const challenge = this.addChallenge(input, this.meId, new Date().toISOString());
    this.participants.push({
      challengeId: challenge.id,
      userId: this.meId,
      joinedAt: input.startsAt,
      status: 'active',
    });
    return challenge;
  }

  async rematch(challengeId: string) {
    const old = this.require(
      this.challenges.find((c) => c.id === challengeId),
      'Challenge',
    );
    const window = rematchWindow(old);
    const challenge = this.addChallenge({ ...old, ...window }, this.meId, new Date().toISOString());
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
}
