import type { SupabaseClient } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';

import { GRACE_PERIOD_MS, eligibility, rematchWindow } from '@/domain/challenge';
import type {
  Attachment,
  Challenge,
  ChallengeEntry,
  Comment,
  Participant,
  Reaction,
  ReactionEmoji,
  Run,
  User,
} from '@/domain/types';

import { buildManualRun } from './build-run';
import type {
  ChallengeDetail,
  FeedItem,
  InvitePreview,
  NewChallengeInput,
  NewRunInput,
  Repository,
} from './repository';

/** Rows come back untyped until we generate DB types with `supabase gen types`. */
type Row = Record<string, any>;

const toUser = (r: Row): User => ({
  id: r.id,
  displayName: r.display_name,
  avatarUrl: r.avatar_url ?? undefined,
  units: r.units,
  timeZone: r.time_zone,
  createdAt: r.created_at,
});

const toAttachment = (r: Row): Attachment => ({
  id: r.id,
  runId: r.run_id,
  kind: r.kind,
  url: r.url,
  previewTitle: r.preview_title ?? undefined,
  previewImageUrl: r.preview_image_url ?? undefined,
  order: r.position,
});

const toRun = (r: Row): Run => ({
  id: r.id,
  userId: r.user_id,
  source: r.source,
  sourceExternalId: r.source_external_id ?? undefined,
  activityType: r.activity_type,
  startTime: r.start_time,
  durationS: r.duration_s,
  distanceM: r.distance_m,
  elevationM: r.elevation_m ?? undefined,
  trustLevel: r.trust_level,
  hasRoute: Boolean(r.route_polyline),
  deviceName: r.device_name ?? undefined,
  note: r.note ?? undefined,
  mood: r.mood ?? undefined,
  attachments: ((r.attachments as Row[] | undefined) ?? []).map(toAttachment).sort((a, b) => a.order - b.order),
  createdAt: r.created_at,
});

const toChallenge = (r: Row): Challenge => ({
  id: r.id,
  groupId: r.group_id ?? undefined,
  creatorId: r.creator_id,
  title: r.title,
  format: r.format,
  rules: r.rules,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  graceEndsAt: r.grace_ends_at,
  timeZone: r.time_zone,
  stakesText: r.stakes_text ?? undefined,
  coverUrl: r.cover_url ?? undefined,
  visibility: r.visibility,
  rematchOf: r.rematch_of ?? undefined,
  createdAt: r.created_at,
});

const toParticipant = (r: Row): Participant => ({
  challengeId: r.challenge_id,
  userId: r.user_id,
  joinedAt: r.joined_at,
  status: r.status,
});

const toEntry = (r: Row): ChallengeEntry => ({
  challengeId: r.challenge_id,
  runId: r.run_id,
  status: r.status,
  excludedReason: r.excluded_reason ?? undefined,
});

const RUN_SELECT = '*, attachments(*)';

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export class SupabaseRepository implements Repository {
  readonly kind = 'supabase' as const;

  constructor(private db: SupabaseClient) {}

  private async myId(): Promise<string> {
    const { data } = await this.db.auth.getSession();
    const id = data.session?.user.id;
    if (!id) throw new Error('Not signed in');
    return id;
  }

  async getMe() {
    const { data } = await this.db.auth.getSession();
    if (!data.session) return null;
    const row = check(await this.db.from('profiles').select('*').eq('id', data.session.user.id).single());
    return toUser(row);
  }

  async updateMe(patch: Partial<Pick<User, 'displayName' | 'units' | 'timeZone' | 'avatarUrl'>>) {
    const id = await this.myId();
    const row = check(
      await this.db
        .from('profiles')
        .update({
          display_name: patch.displayName,
          units: patch.units,
          time_zone: patch.timeZone,
          avatar_url: patch.avatarUrl,
        })
        .eq('id', id)
        .select('*')
        .single(),
    );
    return toUser(row);
  }

  async signInWithEmail(email: string) {
    const { error } = await this.db.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: Linking.createURL('/') },
    });
    if (error) throw new Error(error.message);
  }

  async signOut() {
    await this.db.auth.signOut();
  }

  async listMyChallenges() {
    const id = await this.myId();
    const rows = check(
      await this.db.from('participants').select('challenges(*)').eq('user_id', id).eq('status', 'active'),
    ) as Row[];
    return rows
      .map((r) => r.challenges)
      .filter(Boolean)
      .map(toChallenge)
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  }

  async getChallenge(id: string): Promise<ChallengeDetail> {
    const [challenge, participants, entries, invite] = await Promise.all([
      this.db.from('challenges').select('*').eq('id', id).single().then(check),
      this.db.from('participants').select('*, profiles(*)').eq('challenge_id', id).then(check),
      this.db.from('challenge_entries').select('*').eq('challenge_id', id).then(check),
      this.db.from('invites').select('code').eq('challenge_id', id).limit(1).maybeSingle().then(check),
    ]);
    const c = toChallenge(challenge);
    const userIds = (participants as Row[]).map((p) => p.user_id);
    const runs = check(
      await this.db
        .from('runs')
        .select(RUN_SELECT)
        .in('user_id', userIds)
        .gte('start_time', c.startsAt)
        .lt('start_time', c.endsAt),
    ) as Row[];
    return {
      challenge: c,
      participants: (participants as Row[]).map(toParticipant),
      users: (participants as Row[]).map((p) => toUser(p.profiles)),
      runs: runs.map(toRun),
      entries: (entries as Row[]).map(toEntry),
      inviteCode: (invite as Row | null)?.code,
    };
  }

  async createChallenge(input: NewChallengeInput) {
    const me = await this.myId();
    const row = check(
      await this.db
        .from('challenges')
        .insert({
          creator_id: me,
          title: input.title,
          format: input.format,
          rules: input.rules,
          starts_at: input.startsAt,
          ends_at: input.endsAt,
          grace_ends_at: new Date(Date.parse(input.endsAt) + GRACE_PERIOD_MS).toISOString(),
          time_zone: input.timeZone,
          stakes_text: input.stakesText,
        })
        .select('*')
        .single(),
    );
    check(await this.db.from('participants').insert({ challenge_id: row.id, user_id: me, joined_at: input.startsAt }));
    check(await this.db.from('invites').insert({ challenge_id: row.id, created_by: me }));
    return toChallenge(row);
  }

  async rematch(challengeId: string) {
    const { challenge } = await this.getChallenge(challengeId);
    const next = await this.createChallenge({ ...challenge, ...rematchWindow(challenge) });
    check(await this.db.from('challenges').update({ rematch_of: challenge.id }).eq('id', next.id));
    // Everyone else gets an inbox invite to the rematch (sent by a server function; see README).
    return next;
  }

  async previewInvite(code: string): Promise<InvitePreview | null> {
    const rows = check(await this.db.rpc('preview_invite', { invite_code: code })) as Row[] | null;
    const r = rows?.[0];
    if (!r) return null;
    return {
      challengeId: r.challenge_id,
      title: r.title,
      format: r.format,
      startsAt: r.starts_at,
      endsAt: r.ends_at,
      participantCount: Number(r.participant_count),
    };
  }

  async joinByInvite(code: string) {
    return check(await this.db.rpc('join_challenge', { invite_code: code })) as string;
  }

  async excludeRun(challengeId: string, runId: string, reason: string) {
    check(
      await this.db
        .from('challenge_entries')
        .upsert({ challenge_id: challengeId, run_id: runId, status: 'excluded', excluded_reason: reason }),
    );
  }

  async logRun(input: NewRunInput) {
    const me = await this.myId();
    const photoUrls = await Promise.all(input.photoUris.map((uri, i) => this.uploadPhoto(me, uri, i)));
    const draft = buildManualRun(
      { ...input, photoUris: photoUrls },
      { runId: 'new', userId: me, now: new Date().toISOString() },
    );

    const row = check(
      await this.db
        .from('runs')
        .insert({
          user_id: me,
          source: 'manual',
          activity_type: draft.activityType,
          start_time: draft.startTime,
          duration_s: draft.durationS,
          distance_m: draft.distanceM,
          trust_level: draft.trustLevel,
          note: draft.note,
          mood: draft.mood,
        })
        .select('*')
        .single(),
    );
    if (draft.attachments.length) {
      check(
        await this.db
          .from('attachments')
          .insert(draft.attachments.map((a) => ({ run_id: row.id, kind: a.kind, url: a.url, position: a.order }))),
      );
    }
    const run = toRun({ ...row, attachments: [] });
    run.attachments = draft.attachments.map((a) => ({ ...a, runId: run.id }));
    await this.enterRunInChallenges(run);
    return run;
  }

  /** Adds the run to every live challenge it qualifies for. A server function should own this later. */
  private async enterRunInChallenges(run: Run) {
    const rows = check(
      await this.db.from('participants').select('*, challenges(*)').eq('user_id', run.userId).eq('status', 'active'),
    ) as Row[];
    const entries = rows
      .filter((r) => r.challenges && eligibility(run, toChallenge(r.challenges), toParticipant(r)).counts)
      .map((r) => ({ challenge_id: r.challenge_id, run_id: run.id, counted_value: run.distanceM }));
    if (entries.length) check(await this.db.from('challenge_entries').insert(entries));
  }

  private async uploadPhoto(userId: string, uri: string, index: number): Promise<string> {
    const body = await (await fetch(uri)).arrayBuffer();
    const path = `${userId}/${Date.now()}-${index}.jpg`;
    check(await this.db.storage.from('run-photos').upload(path, body, { contentType: 'image/jpeg' }));
    // Bucket is private; store the path and sign it when displaying.
    return path;
  }

  async getRun(id: string) {
    const [run, reactions, comments] = await Promise.all([
      this.db.from('runs').select(`${RUN_SELECT}, profiles(*)`).eq('id', id).single().then(check),
      this.db.from('reactions').select('*').eq('run_id', id).then(check),
      this.db.from('comments').select('*').eq('run_id', id).order('created_at').then(check),
    ]);
    return {
      run: toRun(run),
      user: toUser((run as Row).profiles),
      reactions: (reactions as Row[]).map(toReaction),
      comments: (comments as Row[]).map(toComment),
    };
  }

  async listFeed(): Promise<FeedItem[]> {
    // RLS limits this to runs from people who share a challenge, group or friendship with you.
    const rows = check(
      await this.db
        .from('runs')
        .select(`${RUN_SELECT}, profiles(*), reactions(*), comments(count)`)
        .order('start_time', { ascending: false })
        .limit(50),
    ) as Row[];
    return rows.map((r) => ({
      run: toRun(r),
      user: toUser(r.profiles),
      reactions: ((r.reactions as Row[]) ?? []).map(toReaction),
      commentCount: r.comments?.[0]?.count ?? 0,
    }));
  }

  async listMyRuns() {
    const me = await this.myId();
    const rows = check(
      await this.db.from('runs').select(RUN_SELECT).eq('user_id', me).order('start_time', { ascending: false }),
    ) as Row[];
    return rows.map(toRun);
  }

  async react(runId: string, emoji: ReactionEmoji) {
    const me = await this.myId();
    const existing = check(
      await this.db.from('reactions').select('id').match({ run_id: runId, user_id: me, emoji }).maybeSingle(),
    ) as Row | null;
    if (existing) check(await this.db.from('reactions').delete().eq('id', existing.id));
    else check(await this.db.from('reactions').insert({ run_id: runId, user_id: me, emoji }));
  }

  async comment(runId: string, body: string) {
    const me = await this.myId();
    check(await this.db.from('comments').insert({ run_id: runId, user_id: me, body }));
  }
}

const toReaction = (r: Row): Reaction => ({
  id: r.id,
  runId: r.run_id,
  userId: r.user_id,
  emoji: r.emoji,
  createdAt: r.created_at,
});

const toComment = (r: Row): Comment => ({
  id: r.id,
  runId: r.run_id,
  userId: r.user_id,
  body: r.body,
  createdAt: r.created_at,
});
