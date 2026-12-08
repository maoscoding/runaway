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
  const report = () => router.push({ pathname: '/user/report/[id]', params: { id: user.id } });
  const openMenu = () => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: ['Report', 'Block', 'Cancel'], destructiveButtonIndex: 1, cancelButtonIndex: 2 },
        (i) => (i === 0 ? report() : i === 1 ? block() : undefined),
      );
    } else {
      Alert.alert(user.displayName, undefined, [
        { text: 'Report', onPress: report },
        { text: 'Block', style: 'destructive', onPress: block },
        { text: 'Cancel', style: 'cancel' },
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
        <Card style={{ alignItems: 'center', gap: Spacing.one }}>
          <ThemedText
            style={styles.score}
            accessibilityLabel={`You ${score.mine}, ${user.displayName} ${score.theirs}`}>
            {score.mine}–{score.theirs}
          </ThemedText>
          <View style={styles.scoreLabels}>
            <ThemedText type="small" themeColor="textSecondary">
              You
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {user.displayName}
            </ThemedText>
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            1v1 wins
          </ThemedText>
        </Card>
      ) : null}

      {relation === 'friend' ? (
        <Button title={score.open ? 'Go to challenge' : 'Challenge'} onPress={challenge} />
      ) : null}
      {relation === 'friend' ? (
        <Button
          title="Message"
          variant="secondary"
          onPress={() => router.dismissTo({ pathname: '/chat/[id]', params: { id: user.id } })}
        />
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
  score: { fontSize: 64, lineHeight: 72, fontWeight: '800', fontVariant: ['tabular-nums'] },
  scoreLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
    paddingHorizontal: Spacing.five,
  },
  more: { alignSelf: 'flex-end', paddingHorizontal: Spacing.one },
});
