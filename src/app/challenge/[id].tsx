import * as Linking from 'expo-linking';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Share, View } from 'react-native';

import { Countdown } from '@/components/countdown';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, Card, ErrorText, Loading, ProgressBar, Screen, SectionTitle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import {
  FORMAT_INFO,
  canStartNow,
  challengeStatus,
  countdownTarget,
  durationLabel,
  formatChallengeTime,
  formatEndsAt,
  timeLeftLabel,
} from '@/domain/challenge';
import { duelInviteState, duelOpponentOf } from '@/domain/duel';
import { buildLeaderboard } from '@/domain/scoring';
import type { Standing, Units } from '@/domain/types';
import { formatDistance } from '@/domain/units';
import { useAppData, useQuery } from '@/data';

const PODIUM = ['🥇', '🥈', '🥉'];

/** Challenge home: live leaderboard, then results and Rematch once it ends. */
export default function ChallengeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me, repo, invalidate } = useAppData();
  const { data, error, loading } = useQuery((r) => r.getChallenge(id), [id]);
  // A 1v1's opponent isn't a participant until they accept, so look their name up.
  const duelOther = data?.challenge.kind === 'duel' && me ? duelOpponentOf(data.challenge, me.id) : undefined;
  const other = useQuery((r) => (duelOther ? r.getPerson(duelOther) : Promise.resolve(null)), [duelOther]);
  const [starting, setStarting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (loading && !data) return <Loading />;
  if (!data)
    return (
      <Screen>
        <ErrorText error={error ?? 'Challenge not found'} />
      </Screen>
    );

  const { challenge, participants, users, runs, entries, inviteCode } = data;
  const units = me?.units ?? 'km';
  const status = challengeStatus(challenge);
  const board = buildLeaderboard(challenge, participants, runs, entries);
  const nameOf = (uid: string) => (uid === me?.id ? 'You' : (users.find((u) => u.id === uid)?.displayName ?? 'Runner'));
  // The opponent of a 1v1 isn't a participant until they accept, so their name may come from the invite.
  const nameOfAnyone = (uid: string) =>
    users.find((u) => u.id === uid)?.displayName ??
    (other.data?.user.id === uid ? other.data.user.displayName : 'your opponent');
  const finished = status === 'provisional' || status === 'final';
  const isCreator = challenge.creatorId === me?.id;
  const isMember = participants.some((p) => p.userId === me?.id && p.status === 'active');
  const endsLabel = formatEndsAt(challenge);
  const countdown = countdownTarget(challenge);
  const isDuel = challenge.kind === 'duel';
  const invite = isDuel ? duelInviteState(challenge) : 'accepted';
  const otherId = isDuel && me ? duelOpponentOf(challenge, me.id) : undefined;
  const otherName = otherId ? nameOfAnyone(otherId) : undefined;
  const canStart = isCreator && canStartNow(challenge) && invite === 'accepted';
  const openPerson = (uid: string) =>
    uid !== me?.id && users.some((u) => u.id === uid)
      ? () => router.push({ pathname: '/user/[id]', params: { id: uid } })
      : undefined;

  const start = async () => {
    setStarting(true);
    setActionError(null);
    try {
      await repo.startChallenge(challenge.id);
      invalidate();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const confirmRemove = (userId: string) => {
    const name = nameOf(userId);
    Alert.alert(`Remove ${name}?`, `${name} will leave the leaderboard and can't rejoin with the invite.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          setActionError(null);
          try {
            await repo.removeParticipant(challenge.id, userId);
            invalidate();
          } catch (e) {
            setActionError((e as Error).message);
          }
        },
      },
    ]);
  };

  const shareInvite = async () => {
    if (!inviteCode) return;
    const url = Linking.createURL(`/invite/${inviteCode}`);
    // The code is there too: links don't always open Expo Go, but "Join with a code" always works.
    await Share.share({
      message: `Join "${challenge.title}" on Runaway: ${url}\n\nOr open Runaway, go to Challenges, tap "Join with a code" and type ${inviteCode}`,
    });
  };

  const rematch = async () => {
    if (otherId) {
      // A 1v1 rematch is a new invite, with "Copy last settings" on.
      router.push({ pathname: '/challenge/new', params: { opponent: otherId } });
      return;
    }
    const next = await repo.rematch(challenge.id);
    invalidate();
    router.replace({ pathname: '/challenge/[id]', params: { id: next.id } });
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: challenge.title }} />
      <Card>
        <ThemedText type="smallBold" style={{ fontSize: 20, lineHeight: 26 }}>
          {challenge.title}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {FORMAT_INFO[challenge.format].name}
          {challenge.format === 'race_to' && challenge.rules.targetM
            ? ` · ${formatDistance(challenge.rules.targetM, units, 0)}`
            : ''}
          {' · '}
          {timeLeftLabel(challenge)}
        </ThemedText>
        {challenge.description ? <ThemedText type="small">{challenge.description}</ThemedText> : null}
        <ThemedText type="small" themeColor="textSecondary">
          {status === 'not_started'
            ? `${durationLabel(challenge.duration)} once it starts. ${
                isCreator
                  ? 'Press Start when everyone is in.'
                  : `Waiting for ${nameOf(challenge.creatorId)} to start it.`
              }`
            : status === 'scheduled'
              ? `Starts ${formatChallengeTime(challenge, challenge.startsAt!)}${endsLabel ? ` · ends ${endsLabel}` : ''}`
              : endsLabel
                ? `Ends ${endsLabel}`
                : 'No time limit: first to the distance wins.'}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Runs of {formatDistance(challenge.rules.minDistanceM, units, 1)} or more count
          {challenge.rules.requireStravaLink ? ', with a Strava activity link attached.' : '.'}
        </ThemedText>
        {status === 'provisional' ? (
          <ThemedText type="small" themeColor="textSecondary">
            Late runs can still sync for 24 hours, so this result is provisional.
          </ThemedText>
        ) : null}
      </Card>

      {isDuel && invite !== 'accepted' ? (
        <Card>
          <ThemedText type="smallBold">
            {invite === 'pending'
              ? isCreator
                ? `Waiting for ${otherName} to accept`
                : `${nameOfAnyone(challenge.creatorId)} challenged you. Answer in your chat.`
              : invite === 'expired'
                ? "Expired: it wasn't accepted before the start time."
                : invite === 'declined'
                  ? 'Declined'
                  : 'Cancelled'}
          </ThemedText>
        </Card>
      ) : null}

      {countdown && invite === 'accepted' ? (
        <Card>
          <Countdown label={countdown.label} at={countdown.at} onDone={invalidate} />
        </Card>
      ) : null}

      {canStart ? (
        <Button
          title={status === 'scheduled' ? 'Start now' : 'Start challenge'}
          onPress={status === 'scheduled' ? () => confirmStartEarly(start) : start}
          loading={starting}
        />
      ) : null}
      <ErrorText error={actionError} />

      <SectionTitle>{finished ? 'Results' : status === 'live' ? 'Leaderboard' : 'Who’s in'}</SectionTitle>
      <Card style={{ gap: Spacing.three }}>
        {board.map((s) => (
          <StandingRow
            key={s.userId}
            standing={s}
            name={nameOf(s.userId)}
            isCreator={s.userId === challenge.creatorId}
            onPress={openPerson(s.userId)}
            onRemove={
              isCreator && s.userId !== challenge.creatorId && !finished ? () => confirmRemove(s.userId) : undefined
            }
            units={units}
            format={challenge.format}
            targetM={challenge.rules.targetM}
            finished={finished}
            showRank={status !== 'not_started' && status !== 'scheduled'}
          />
        ))}
      </Card>

      {otherId ? (
        <Button
          title={`Chat with ${otherName}`}
          variant="secondary"
          onPress={() => router.dismissTo({ pathname: '/chat/[id]', params: { id: otherId } })}
        />
      ) : isMember || isCreator ? (
        <Button
          title="Group chat"
          variant="secondary"
          onPress={() => router.push({ pathname: '/challenge/chat/[id]', params: { id: challenge.id } })}
        />
      ) : null}
      {!finished && inviteCode && !isDuel ? (
        <Button title="Invite friends" variant="secondary" onPress={shareInvite} />
      ) : null}
      {finished && invite === 'accepted' ? <Button title="Rematch" onPress={rematch} /> : null}
      {!finished && invite === 'accepted' ? <Button title="Log a run" onPress={() => router.push('/log')} /> : null}
    </Screen>
  );
}

function confirmStartEarly(start: () => void) {
  Alert.alert('Start now?', 'The challenge starts right away instead of at the scheduled time.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Start now', onPress: start },
  ]);
}

function StandingRow({
  standing: s,
  name,
  isCreator,
  onPress,
  onRemove,
  units,
  format,
  targetM,
  finished,
  showRank,
}: {
  standing: Standing;
  name: string;
  /** Made the challenge: shows a crown by their name. */
  isCreator: boolean;
  /** Opens their info page (not set for you). */
  onPress?: () => void;
  /** Set for the challenge's creator looking at someone else's row. */
  onRemove?: () => void;
  units: Units;
  format: string;
  targetM?: number;
  finished: boolean;
  showRank: boolean;
}) {
  const score =
    format === 'most_activities' ? `${s.value} ${s.value === 1 ? 'run' : 'runs'}` : formatDistance(s.value, units, 1);
  const gap =
    s.gapToAbove && s.rank > 1
      ? format === 'most_activities'
        ? `${s.gapToAbove} behind`
        : `${formatDistance(s.gapToAbove, units, 1)} behind`
      : undefined;
  return (
    <View style={{ gap: Spacing.one }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <ThemedText type="smallBold" style={{ width: 28 }}>
          {!showRank ? '' : finished && s.rank <= 3 ? PODIUM[s.rank - 1] : `${s.rank}.`}
        </ThemedText>
        <Pressable
          onPress={onPress}
          disabled={!onPress}
          accessibilityRole={onPress ? 'button' : undefined}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
          <Avatar name={name} size={28} />
          <ThemedText style={{ flex: 1 }} numberOfLines={1}>
            {name}
            {isCreator ? <ThemedText accessibilityLabel="made this challenge"> 👑</ThemedText> : null}
          </ThemedText>
        </Pressable>
        <View style={{ alignItems: 'flex-end' }}>
          <ThemedText type="smallBold">{score}</ThemedText>
          {gap ? (
            <ThemedText type="small" themeColor="textSecondary">
              {gap}
            </ThemedText>
          ) : null}
          {s.finishedAt && format === 'race_to' ? (
            <ThemedText type="small" themeColor="success">
              Finished
            </ThemedText>
          ) : null}
        </View>
        {onRemove ? (
          <Pressable
            onPress={onRemove}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${name}`}
            style={{ paddingLeft: Spacing.one }}>
            <ThemedText type="small" themeColor="danger">
              Remove
            </ThemedText>
          </Pressable>
        ) : null}
      </View>
      {format === 'race_to' && targetM ? <ProgressBar fraction={s.totalDistanceM / targetM} /> : null}
    </View>
  );
}
