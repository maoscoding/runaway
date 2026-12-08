import type { SupabaseClient } from '@supabase/supabase-js';

import { eligibility, initialWindow } from '@/domain/challenge';
import { isDeadDuel } from '@/domain/duel';
import type {
  Attachment,
  Challenge,
  ChallengeEntry,
  ChatMessage,
  Comment,
  DirectMessage,
  Participant,
  Reaction,
  ReactionEmoji,
  Relation,
  ReportReason,
  Run,
  User,
} from '@/domain/types';

import { buildManualRun } from './build-run';
import type {
  ChallengeDetail,
  Conversation,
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
  description: r.description ?? undefined,
  rules: r.rules,
  duration: r.duration ?? null,
  startsAt: r.starts_at ?? undefined,
  endsAt: r.ends_at ?? undefined,
  graceEndsAt: r.grace_ends_at ?? undefined,
  timeZone: r.time_zone,
  coverUrl: r.cover_url ?? undefined,
  visibility: r.visibility,
  rematchOf: r.rematch_of ?? undefined,
  createdAt: r.created_at,
  kind: r.kind ?? 'group',
  opponentId: r.opponent_id ?? undefined,
  inviteStatus: r.invite_status ?? undefined,
  startMode: r.start_mode ?? undefined,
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

  async signInAsGuest(displayName: string) {
    // Supabase anonymous sign-in ("Allow anonymous sign-ins" must be on). The profile trigger
    // picks up display_name. The session lives in AsyncStorage, so the account is tied to this phone.
    const { error } = await this.db.auth.signInAnonymously({ options: { data: { display_name: displayName } } });
    if (error) throw new Error(error.message);
  }

  async signInWithEmail(email: string) {
    // A typed code rather than a link: links can't open Expo Go reliably on a friend's phone.
    // The Supabase email templates must show {{ .Token }} (see README, "Supabase setup").
    const { error } = await this.db.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (error) throw new Error(error.message);
  }

  async verifyEmailCode(email: string, code: string) {
    const { error } = await this.db.auth.verifyOtp({ email, token: code, type: 'email' });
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
      .filter((c) => !isDeadDuel(c))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listMyMemberships() {
    const id = await this.myId();
    const rows = check(
      await this.db.from('participants').select('*, challenges(*)').eq('user_id', id).eq('status', 'active'),
    ) as Row[];
    return rows
      .filter((r) => r.challenges)
      .map((r) => ({ challenge: toChallenge(r.challenges), participant: toParticipant(r) }))
      .filter(({ challenge }) => challenge.kind !== 'duel' || challenge.inviteStatus === 'accepted')
      .sort((a, b) => b.challenge.createdAt.localeCompare(a.challenge.createdAt));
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
    let runs: Row[] = [];
    if (c.startsAt) {
      // A run counts if it finished after the start, so also fetch runs that began up to a day earlier;
      // eligibility() makes the exact call.
      const from = new Date(Date.parse(c.startsAt) - 24 * 3600 * 1000).toISOString();
      let query = this.db.from('runs').select(RUN_SELECT).in('user_id', userIds).gte('start_time', from);
      if (c.endsAt) query = query.lt('start_time', c.endsAt);
      runs = check(await query) as Row[];
    }
    return {
      challenge: c,
      participants: (participants as Row[]).map(toParticipant),
      // Someone you blocked (or who blocked you) has no visible profile: leave them out.
      users: (participants as Row[]).filter((p) => p.profiles).map((p) => toUser(p.profiles)),
      runs: runs.map(toRun),
      entries: (entries as Row[]).map(toEntry),
      inviteCode: (invite as Row | null)?.code,
    };
  }

  async createChallenge(input: NewChallengeInput) {
    const me = await this.myId();
    const window = initialWindow(input.startMode, input.duration, new Date(), input.startsAt);
    const row = check(
      await this.db
        .from('challenges')
        .insert({
          creator_id: me,
          title: input.title,
          description: input.description,
          format: input.format,
          rules: input.rules,
          duration: input.duration,
          starts_at: window.startsAt ?? null,
          ends_at: window.endsAt ?? null,
          grace_ends_at: window.graceEndsAt ?? null,
          time_zone: input.timeZone,
          start_mode: input.startMode,
        })
        .select('*')
        .single(),
    );
    check(await this.db.from('participants').insert({ challenge_id: row.id, user_id: me }));
    check(await this.db.from('invites').insert({ challenge_id: row.id, created_by: me }));
    return toChallenge(row);
  }

  async startChallenge(challengeId: string) {
    // The server sets the start to its own clock and works out the end from the duration.
    check(await this.db.rpc('start_challenge', { challenge: challengeId }));
    const row = check(await this.db.from('challenges').select('*').eq('id', challengeId).single());
    return toChallenge(row);
  }

  async removeParticipant(challengeId: string, userId: string) {
    check(await this.db.rpc('remove_participant', { challenge: challengeId, member: userId }));
  }

  async rematch(challengeId: string) {
    const { challenge } = await this.getChallenge(challengeId);
    const next = await this.createChallenge({ ...challenge, startMode: 'now', startsAt: undefined });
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
      startsAt: r.starts_at ?? undefined,
      endsAt: r.ends_at ?? undefined,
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
      this.db.from('comments').select('*, profiles(*)').eq('run_id', id).order('created_at').then(check),
    ]);
    const commenters = new Map<string, User>();
    for (const c of comments as Row[]) if (c.profiles) commenters.set(c.user_id, toUser(c.profiles));
    return {
      run: toRun(run),
      user: toUser((run as Row).profiles),
      reactions: (reactions as Row[]).map(toReaction),
      comments: (comments as Row[]).map(toComment),
      commenters: [...commenters.values()],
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

  // RLS on challenge_messages limits reading and posting to the challenge's members.
  async listMessages(challengeId: string) {
    const rows = check(
      await this.db
        .from('challenge_messages')
        .select('*, message_likes(user_id)')
        .eq('challenge_id', challengeId)
        .order('created_at', { ascending: true })
        .limit(500),
    ) as Row[];
    return rows.map(toMessage);
  }

  async sendMessage(challengeId: string, body: string) {
    const me = await this.myId();
    const text = body.trim();
    if (!text) throw new Error('Write a message first.');
    const row = check(
      await this.db
        .from('challenge_messages')
        .insert({ challenge_id: challengeId, user_id: me, body: text.slice(0, 1000) })
        .select('*')
        .single(),
    );
    return toMessage(row);
  }

  subscribeToMessages(challengeId: string, onMessage: (message: ChatMessage) => void) {
    // Supabase Realtime checks RLS before delivering each row, so only members get messages.
    const channel = this.db
      .channel(`challenge-chat:${challengeId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'challenge_messages', filter: `challenge_id=eq.${challengeId}` },
        (payload) => onMessage(toMessage(payload.new as Row)),
      )
      .subscribe();
    return () => {
      this.db.removeChannel(channel);
    };
  }

  // ---------------------------------------------------------------------------
  // Friends
  // ---------------------------------------------------------------------------

  async getMyFriendCode() {
    return check(await this.db.rpc('my_friend_code')) as string;
  }

  async newFriendCode() {
    return check(await this.db.rpc('new_friend_code')) as string;
  }

  async sendFriendRequestByCode(code: string) {
    return check(await this.db.rpc('send_friend_request', { friend_code: code.trim() })) as 'sent' | 'accepted';
  }

  async sendFriendRequestTo(userId: string) {
    return check(await this.db.rpc('send_friend_request_to', { target: userId })) as 'sent' | 'accepted';
  }

  async respondToFriendRequest(userId: string, accept: boolean) {
    check(await this.db.rpc('respond_to_friend_request', { requester: userId, accept }));
  }

  async cancelFriendRequest(userId: string) {
    const me = await this.myId();
    check(
      await this.db.from('friendships').delete().match({ requester_id: me, addressee_id: userId, status: 'pending' }),
    );
  }

  async removeFriend(userId: string) {
    const me = await this.myId();
    check(
      await this.db
        .from('friendships')
        .delete()
        .or(
          `and(requester_id.eq.${me},addressee_id.eq.${userId}),and(requester_id.eq.${userId},addressee_id.eq.${me})`,
        ),
    );
  }

  async toggleMessageLike(kind: 'direct' | 'challenge', messageId: string) {
    const me = await this.myId();
    const column = kind === 'direct' ? 'direct_message_id' : 'challenge_message_id';
    const existing = check(
      await this.db.from('message_likes').select('id').eq(column, messageId).eq('user_id', me).maybeSingle(),
    ) as Row | null;
    if (existing) check(await this.db.from('message_likes').delete().eq('id', existing.id));
    else check(await this.db.from('message_likes').insert({ user_id: me, [column]: messageId }));
  }

  subscribeToLikes(onChange: () => void) {
    // Any like or unlike (Realtime only sends likes you can see) reloads the open chat's hearts.
    const channel = this.db
      .channel(`likes:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_likes' }, () => onChange())
      .subscribe();
    return () => {
      this.db.removeChannel(channel);
    };
  }

  /** Your friendship rows, with the other person's id. */
  private async friendships(me: string) {
    const rows = check(
      await this.db.from('friendships').select('*').or(`requester_id.eq.${me},addressee_id.eq.${me}`),
    ) as Row[];
    return rows.map((r) => ({
      otherId: r.requester_id === me ? (r.addressee_id as string) : (r.requester_id as string),
      sentByMe: r.requester_id === me,
      status: r.status as string,
      createdAt: r.created_at as string,
    }));
  }

  private async profiles(ids: string[]): Promise<Map<string, User>> {
    if (!ids.length) return new Map();
    const rows = check(await this.db.from('profiles').select('*').in('id', ids)) as Row[];
    return new Map(rows.map((r) => [r.id as string, toUser(r)]));
  }

  async listFriendRequests() {
    const me = await this.myId();
    const pending = (await this.friendships(me)).filter((f) => f.status === 'pending');
    // A pending request doesn't make a profile visible, so names come from a function.
    const names = pending.length ? ((check(await this.db.rpc('friend_request_profiles')) as Row[] | null) ?? []) : [];
    const byId = new Map(names.map((r) => [r.user_id as string, r]));
    const toPerson = (id: string): User => {
      const r = byId.get(id);
      return {
        id,
        displayName: r?.display_name ?? 'Runner',
        avatarUrl: r?.avatar_url ?? undefined,
        units: 'km',
        timeZone: 'UTC',
        createdAt: r?.created_at ?? '',
      };
    };
    return {
      incoming: pending.filter((f) => !f.sentByMe).map((f) => toPerson(f.otherId)),
      outgoing: pending.filter((f) => f.sentByMe).map((f) => toPerson(f.otherId)),
    };
  }

  async getPerson(userId: string) {
    const me = await this.myId();
    const [row, friendships, duels] = await Promise.all([
      this.db.from('profiles').select('*').eq('id', userId).maybeSingle().then(check),
      this.friendships(me),
      userId === me ? Promise.resolve([]) : this.listDuelsWith(userId),
    ]);
    if (!row) throw new Error("This person isn't available.");
    const f = friendships.find((x) => x.otherId === userId);
    const relation: Relation =
      userId === me
        ? 'self'
        : f?.status === 'accepted'
          ? 'friend'
          : f?.status === 'pending'
            ? f.sentByMe
              ? 'request_sent'
              : 'request_received'
            : 'none';
    return { user: toUser(row), relation, duels };
  }

  async block(userId: string) {
    check(await this.db.rpc('block_user', { target: userId }));
  }

  async unblock(userId: string) {
    const me = await this.myId();
    check(await this.db.from('blocks').delete().match({ blocker_id: me, blocked_id: userId }));
  }

  async listBlocked() {
    const rows = (check(await this.db.rpc('list_blocked')) as Row[] | null) ?? [];
    return rows.map((r) => ({ userId: r.user_id, displayName: r.display_name, blockedAt: r.blocked_at }));
  }

  async report(userId: string, reason: ReportReason, details?: string) {
    const me = await this.myId();
    check(
      await this.db
        .from('reports')
        .insert({ reporter_id: me, reported_id: userId, reason, details: details?.trim() || null }),
    );
  }

  // ---------------------------------------------------------------------------
  // Messages tab
  // ---------------------------------------------------------------------------

  async listConversations() {
    const me = await this.myId();
    const [friendships, dmRows, memberships] = await Promise.all([
      this.friendships(me),
      this.db
        .from('direct_messages')
        .select('*')
        .or(`sender_id.eq.${me},recipient_id.eq.${me}`)
        .order('created_at', { ascending: false })
        .limit(500)
        .then(check) as Promise<Row[]>,
      this.listMyChallenges(),
    ]);

    // Newest message per person.
    const lastDm = new Map<string, DirectMessage>();
    for (const r of dmRows) {
      const m = toDirectMessage(r);
      const other = m.senderId === me ? m.recipientId : m.senderId;
      if (!lastDm.has(other)) lastDm.set(other, m);
    }
    const friends = friendships.filter((f) => f.status === 'accepted');
    const friendIds = new Set(friends.map((f) => f.otherId));
    const people = await this.profiles([...new Set([...friendIds, ...lastDm.keys()])]);

    const out: Conversation[] = [];
    for (const [id, user] of people) {
      const last = lastDm.get(id);
      const since = friends.find((f) => f.otherId === id)?.createdAt ?? user.createdAt;
      out.push({ kind: 'direct', id, user, isFriend: friendIds.has(id), last, lastAt: last?.createdAt ?? since });
    }

    // Group chats; a 1v1's chat is the one-to-one chat above.
    const groups = memberships.filter((c) => c.kind !== 'duel');
    if (groups.length) {
      const msgRows = check(
        await this.db
          .from('challenge_messages')
          .select('*, profiles(display_name)')
          .in(
            'challenge_id',
            groups.map((c) => c.id),
          )
          .order('created_at', { ascending: false })
          .limit(500),
      ) as Row[];
      for (const c of groups) {
        const r = msgRows.find((m) => m.challenge_id === c.id);
        out.push({
          kind: 'challenge',
          id: c.id,
          challenge: c,
          last: r ? toMessage(r) : undefined,
          lastSenderName: r ? (r.user_id === me ? 'You' : (r.profiles?.display_name ?? undefined)) : undefined,
          lastAt: r?.created_at ?? c.createdAt,
        });
      }
    }
    return out.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  }

  async listDirectMessages(userId: string) {
    const me = await this.myId();
    const rows = check(
      await this.db
        .from('direct_messages')
        .select('*, message_likes(user_id)')
        .or(`and(sender_id.eq.${me},recipient_id.eq.${userId}),and(sender_id.eq.${userId},recipient_id.eq.${me})`)
        .order('created_at', { ascending: true })
        .limit(500),
    ) as Row[];
    return rows.map(toDirectMessage);
  }

  async sendDirectMessage(userId: string, body: string) {
    const me = await this.myId();
    const text = body.trim();
    if (!text) throw new Error('Write a message first.');
    const { data, error } = await this.db
      .from('direct_messages')
      .insert({ sender_id: me, recipient_id: userId, body: text.slice(0, 1000) })
      .select('*')
      .single();
    if (error) {
      throw new Error(error.message.includes('row-level security') ? 'You can only message friends.' : error.message);
    }
    return toDirectMessage(data);
  }

  subscribeToDirectMessages(userId: string, onMessage: (message: DirectMessage) => void) {
    // Realtime filters on one column, so listen for everything sent to me and keep this person's.
    // My own messages are added by the screen when they're sent.
    let channel: ReturnType<SupabaseClient['channel']> | null = null;
    let closed = false;
    this.myId().then((me) => {
      if (closed) return;
      channel = this.db
        .channel(`dm:${me}:${userId}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'direct_messages', filter: `recipient_id=eq.${me}` },
          (payload) => {
            const m = toDirectMessage(payload.new as Row);
            if (m.senderId === userId) onMessage(m);
          },
        )
        .subscribe();
    });
    return () => {
      closed = true;
      if (channel) this.db.removeChannel(channel);
    };
  }

  // ---------------------------------------------------------------------------
  // 1v1 challenges
  // ---------------------------------------------------------------------------

  async createDuel(opponentId: string, input: NewChallengeInput) {
    const window = initialWindow(input.startMode, input.duration, new Date(), input.startsAt);
    const id = check(
      await this.db.rpc('create_duel', {
        p_opponent: opponentId,
        p_title: input.title,
        p_description: input.description ?? null,
        p_format: input.format,
        p_rules: input.rules,
        p_duration: input.duration,
        p_start_mode: input.startMode,
        p_starts_at: window.startsAt ?? null,
        p_ends_at: window.endsAt ?? null,
        p_grace_ends_at: window.graceEndsAt ?? null,
        p_time_zone: input.timeZone,
      }),
    ) as string;
    const row = check(await this.db.from('challenges').select('*').eq('id', id).single());
    return toChallenge(row);
  }

  async respondToDuel(challengeId: string, accept: boolean) {
    check(await this.db.rpc('respond_to_duel', { challenge: challengeId, accept }));
  }

  async cancelDuel(challengeId: string) {
    check(await this.db.rpc('cancel_duel', { challenge: challengeId }));
  }

  async listDuelsWith(userId: string) {
    const me = await this.myId();
    const rows = check(
      await this.db
        .from('challenges')
        .select('id')
        .eq('kind', 'duel')
        .or(`and(creator_id.eq.${me},opponent_id.eq.${userId}),and(creator_id.eq.${userId},opponent_id.eq.${me})`)
        .order('created_at', { ascending: false })
        .limit(50),
    ) as Row[];
    return Promise.all(rows.map((r) => this.getChallenge(r.id)));
  }
}

const toMessage = (r: Row): ChatMessage => ({
  id: r.id,
  challengeId: r.challenge_id,
  userId: r.user_id,
  body: r.body,
  createdAt: r.created_at,
  likedBy: ((r.message_likes as Row[] | undefined) ?? []).map((l) => l.user_id as string),
});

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

const toDirectMessage = (r: Row): DirectMessage => ({
  id: r.id,
  senderId: r.sender_id,
  recipientId: r.recipient_id,
  kind: r.kind,
  body: r.body,
  challengeId: r.challenge_id ?? undefined,
  createdAt: r.created_at,
  likedBy: ((r.message_likes as Row[] | undefined) ?? []).map((l) => l.user_id as string),
});
