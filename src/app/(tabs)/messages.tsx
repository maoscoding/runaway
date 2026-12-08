import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, Empty, ErrorText, Loading, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import type { Conversation } from '@/data/repository';
import { useAppData, usePullToRefresh, useQuery } from '@/data';
import { useTheme } from '@/hooks/use-theme';

const UPDATE_TEXT: Record<string, string> = {
  accepted: 'accepted the challenge',
  declined: 'declined the challenge',
  cancelled: 'cancelled the challenge',
};

/** Messages: one-to-one chats and challenge group chats together, newest first. */
export default function Messages() {
  const { data, error, loading } = useQuery((r) => r.listConversations());
  const requests = useQuery((r) => r.listFriendRequests());
  const refresh = usePullToRefresh(loading);
  if (loading && !data) return <Loading />;

  const waiting = requests.data?.incoming.length ?? 0;

  return (
    <Screen refresh={refresh}>
      {waiting ? (
        <Button
          title={`${waiting} friend ${waiting === 1 ? 'request' : 'requests'}`}
          variant="secondary"
          onPress={() => router.push('/friends')}
        />
      ) : null}
      <ErrorText error={error} />
      {data?.length === 0 ? (
        <Empty
          title="No chats yet"
          body="Tap the add-friend button at the top right to share your friend code or enter a friend's."
        />
      ) : null}
      <View>
        {(data ?? []).map((c, i) => (
          <Animated.View
            key={`${c.kind}:${c.id}`}
            entering={FadeInDown.delay(Math.min(i, 10) * 40)
              .springify()
              .damping(18)}>
            <ConversationRow conversation={c} />
          </Animated.View>
        ))}
      </View>
    </Screen>
  );
}

function ConversationRow({ conversation: c }: { conversation: Conversation }) {
  const { me } = useAppData();
  const theme = useTheme();
  const title = c.kind === 'direct' ? c.user.displayName : c.challenge.title;

  let preview: string;
  if (c.kind === 'direct') {
    const m = c.last;
    const who = m?.senderId === me?.id ? 'You' : c.user.displayName;
    preview = !m
      ? 'Say hi'
      : m.kind === 'duel_invite'
        ? `${who} sent a 1v1 challenge`
        : m.kind === 'duel_update'
          ? `${who} ${UPDATE_TEXT[m.body] ?? m.body}`
          : `${m.senderId === me?.id ? 'You: ' : ''}${m.body}`;
  } else {
    preview = c.last ? `${c.lastSenderName ?? 'Someone'}: ${c.last.body}` : 'Group chat';
  }

  const open = () =>
    c.kind === 'direct'
      ? router.push({ pathname: '/chat/[id]', params: { id: c.id } })
      : router.push({ pathname: '/challenge/chat/[id]', params: { id: c.id } });

  return (
    <PressableScale onPress={open} accessibilityRole="button" style={[styles.row, { borderBottomColor: theme.border }]}>
      {c.kind === 'direct' ? (
        <Avatar name={title} size={48} />
      ) : (
        <View style={[styles.groupIcon, { backgroundColor: theme.backgroundSelected }]}>
          <ThemedText style={{ fontSize: 22 }}>🏆</ThemedText>
        </View>
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <View style={styles.titleRow}>
          <ThemedText type="smallBold" style={{ flex: 1, fontSize: 16 }} numberOfLines={1}>
            {title}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {c.last ? when(c.last.createdAt) : ''}
          </ThemedText>
        </View>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {preview}
        </ThemedText>
      </View>
    </PressableScale>
  );
}

/** "14:05" today, "Mon" this week, otherwise "3 Dec". */
function when(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  if (now.getTime() - d.getTime() < 6 * 24 * 3600 * 1000) return d.toLocaleDateString(undefined, { weekday: 'short' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  groupIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
