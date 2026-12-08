import { Stack, router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActionSheetIOS, Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, Card, ErrorText, Loading, Screen, SectionTitle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { FORMAT_INFO, formatChallengeTime } from '@/domain/challenge';
import { headToHead } from '@/domain/duel';
import type { Challenge } from '@/domain/types';
import { useAppData, usePullToRefresh, useQuery } from '@/data';
import { useTheme } from '@/hooks/use-theme';

const RESULT = {
  won: { label: 'Won', color: 'success' },
  lost: { label: 'Lost', color: 'danger' },
  draw: { label: 'Draw', color: 'textSecondary' },
} as const;

/** Someone's info page: name and picture, your 1v1 score, Challenge, recent results, and ⋯ for Report / Block. */
export default function Person() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me, repo, invalidate } = useAppData();
  const theme = useTheme();
  const { data, error, loading } = useQuery((r) => r.getPerson(id), [id]);
  const refresh = usePullToRefresh(loading);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (loading && !data) return <Loading />;
  if (!data) {
    return (
      <Screen>
        <ErrorText error={error ?? "This person isn't available."} />
      </Screen>
    );
  }

  const { user, relation } = data;
  const score = headToHead(data.duels, me?.id ?? '');
  const recent = expanded ? score.history : score.history.slice(0, 1);
  const played = score.history.length;
  const draws = score.history.filter((h) => h.state === 'draw').length;

  const block = () =>
    Alert.alert(
      `Block ${user.displayName}?`,
      "You'll stop being friends, won't see each other anywhere in Runaway, and can't message each other. You can unblock them from Add friends.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Block',
          style: 'destructive',
          onPress: async () => {
            try {
              await repo.block(user.id);
              invalidate();
              router.dismissTo('/messages');
            } catch (e) {
              setActionError((e as Error).message);
            }
          },
        },
      ],
    );
  const removeFriend = () =>
    Alert.alert(
      `Remove ${user.displayName} as a friend?`,
      "You won't be able to message or challenge each other until one of you adds the other again.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => run(() => repo.removeFriend(user.id)) },
      ],
    );
  const report = () => router.push({ pathname: '/user/report/[id]', params: { id: user.id } });
  const openMenu = () => {
    if (Platform.OS === 'ios') {
      const options = [
        ...(relation === 'friend' ? [{ label: 'Remove friend', run: removeFriend }] : []),
        { label: 'Report', run: report },
        { label: 'Block', run: block },
      ];
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: [...options.map((o) => o.label), 'Cancel'],
          destructiveButtonIndex: options.length - 1,
          cancelButtonIndex: options.length,
        },
        (i) => options[i]?.run(),
      );
    } else {
      Alert.alert(user.displayName, undefined, [
        ...(relation === 'friend' ? [{ text: 'Remove friend', onPress: removeFriend }] : []),
        { text: 'Report', onPress: report },
        { text: 'Block', style: 'destructive' as const, onPress: block },
        { text: 'Cancel', style: 'cancel' as const },
      ]);
    }
  };

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setActionError(null);
    try {
      await fn();
      invalidate();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const challenge = () =>
    score.open
      ? router.push({ pathname: '/challenge/[id]', params: { id: score.open.id } })
      : router.push({ pathname: '/challenge/new', params: { opponent: user.id } });

  return (
    <Screen refresh={refresh}>
      <Stack.Screen
        options={{
          title: '',
          headerRight:
            relation === 'self'
              ? undefined
              : () => (
                  <Pressable onPress={openMenu} hitSlop={10} accessibilityRole="button" accessibilityLabel="More">
                    <SymbolView
                      name={{ ios: 'ellipsis.circle', android: 'more_vert', web: 'more_vert' }}
                      size={24}
                      tintColor={theme.tint}
                    />
                  </Pressable>
                ),
        }}
      />

      <View style={styles.top}>
        <Avatar name={user.displayName} size={72} />
        <ThemedText type="smallBold" style={{ fontSize: 24, lineHeight: 30 }}>
          {user.displayName}
        </ThemedText>
      </View>

      {relation === 'friend' || score.history.length ? (
        <Card style={styles.scoreCard}>
          <ThemedText type="smallBold" themeColor="textSecondary" style={styles.scoreCaption}>
            Head to head
          </ThemedText>
          <View style={styles.scoreRow} accessibilityLabel={`You ${score.mine}, ${user.displayName} ${score.theirs}`}>
            <ScoreSide name="You" wins={score.mine} leading={score.mine > score.theirs} />
            <ThemedText style={[styles.scoreDash, { color: theme.textSecondary }]}>–</ThemedText>
            <ScoreSide name={user.displayName} wins={score.theirs} leading={score.theirs > score.mine} />
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            {played === 0
              ? 'No 1v1s finished yet'
              : `${played} ${played === 1 ? '1v1' : '1v1s'} finished${draws ? ` · ${draws} ${draws === 1 ? 'draw' : 'draws'}` : ''}`}
          </ThemedText>
        </Card>
      ) : null}

      {relation === 'friend' ? (
        <Button title={score.open ? 'Go to challenge' : 'Challenge'} onPress={challenge} />
      ) : null}
      {relation === 'none' ? (
        <Button title="Add friend" onPress={() => run(() => repo.sendFriendRequestTo(user.id))} loading={busy} />
      ) : null}
      {relation === 'request_sent' ? (
        <Button title="Friend request sent" variant="secondary" disabled onPress={() => {}} />
      ) : null}
      {relation === 'request_received' ? (
        <Button
          title="Accept friend request"
          variant="success"
          onPress={() => run(() => repo.respondToFriendRequest(user.id, true))}
          loading={busy}
        />
      ) : null}
      <ErrorText error={actionError} />

      {score.history.length ? (
        <>
          <SectionTitle>Recent</SectionTitle>
          {recent.map(({ challenge: c, state }) => (
            <ResultRow key={c.id} challenge={c} state={state} />
          ))}
          {score.history.length > 1 ? (
            <Pressable
              onPress={() => setExpanded((x) => !x)}
              hitSlop={8}
              accessibilityRole="button"
              style={styles.more}>
              <ThemedText type="smallBold" style={{ color: theme.tint }}>
                {expanded ? 'Show less' : 'Show more'}
              </ThemedText>
            </Pressable>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

function ScoreSide({ name, wins, leading }: { name: string; wins: number; leading: boolean }) {
  const theme = useTheme();
  return (
    <View style={styles.side}>
      <Avatar name={name} size={40} />
      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
        {name}
      </ThemedText>
      <ThemedText style={[styles.wins, leading ? { color: theme.tint } : null]}>{wins}</ThemedText>
    </View>
  );
}

function ResultRow({ challenge, state }: { challenge: Challenge; state: 'won' | 'lost' | 'draw' }) {
  const result = RESULT[state];
  const when = challenge.endsAt ?? challenge.startsAt ?? challenge.createdAt;
  return (
    <PressableScale onPress={() => router.push({ pathname: '/challenge/[id]', params: { id: challenge.id } })}>
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <View style={{ flex: 1, gap: 2 }}>
          <ThemedText type="smallBold">{challenge.title}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {FORMAT_INFO[challenge.format].name} · {formatChallengeTime(challenge, when)}
          </ThemedText>
        </View>
        <ThemedText type="smallBold" themeColor={result.color}>
          {result.label}
        </ThemedText>
      </Card>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: Spacing.two, marginTop: Spacing.two },
  scoreCard: { alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.four },
  scoreCaption: { textTransform: 'uppercase', letterSpacing: 0.5 },
  scoreRow: { flexDirection: 'row', alignItems: 'flex-end', alignSelf: 'stretch' },
  side: { flex: 1, alignItems: 'center', gap: Spacing.one, paddingHorizontal: Spacing.two },
  wins: { fontSize: 56, lineHeight: 64, fontWeight: '800', fontVariant: ['tabular-nums'], marginTop: Spacing.one },
  scoreDash: { fontSize: 40, lineHeight: 64, fontWeight: '300' },
  more: { alignSelf: 'flex-end', paddingHorizontal: Spacing.one },
});
