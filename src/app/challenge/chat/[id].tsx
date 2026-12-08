import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Avatar, ErrorText, Loading, Screen } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import type { ChatMessage } from '@/domain/types';
import { useAppData, useQuery } from '@/data';
import { useKeyboardHeight } from '@/hooks/use-keyboard-height';
import { useTheme } from '@/hooks/use-theme';

/** Group chat inside a challenge. Only the challenge's members can read or post. */
export default function ChallengeChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me, repo } = useAppData();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();

  const detail = useQuery((r) => r.getChallenge(id), [id]);
  const history = useQuery((r) => r.listMessages(id), [id]);
  const [live, setLive] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // New messages from anyone (including this phone) arrive here.
  useEffect(() => repo.subscribeToMessages(id, (m) => setLive((list) => [...list, m])), [repo, id]);

  // Oldest first. Merge by id so nothing shows twice.
  // (Not an inverted list: iOS 26 applies its header blur to the flipped list, which smudged the messages.)
  const messages = useMemo(() => {
    const byId = new Map<string, ChatMessage>();
    for (const m of [...(history.data ?? []), ...live]) byId.set(m.id, m);
    return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [history.data, live]);

  // Keep the newest message in view: on open, on new messages, and when the keyboard opens.
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const scrolledOnce = useRef(false);
  const scrollToNewest = () => {
    listRef.current?.scrollToEnd({ animated: scrolledOnce.current });
    scrolledOnce.current = true;
  };

  const names = useMemo(
    () => new Map((detail.data?.users ?? []).map((u) => [u.id, u.id === me?.id ? 'You' : u.displayName])),
    [detail.data, me?.id],
  );

  // Lift the input bar above the keyboard; when the keyboard is down, clear the home indicator.
  const bottomStyle = useAnimatedStyle(() => ({ paddingBottom: Math.max(keyboard.get(), insets.bottom) }));

  if ((history.loading && !history.data) || (detail.loading && !detail.data)) return <Loading />;
  if (history.error && !history.data) {
    return (
      <Screen>
        <ErrorText error={history.error} />
      </Screen>
    );
  }

  const send = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setSendError(null);
    try {
      const sent = await repo.sendMessage(id, body);
      setLive((list) => [...list, sent]);
      setDraft('');
    } catch (e) {
      setSendError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const canSend = draft.trim().length > 0 && !sending;

  return (
    <Animated.View style={[{ flex: 1, backgroundColor: theme.background }, bottomStyle]}>
      <Stack.Screen options={{ title: detail.data ? `${detail.data.challenge.title} chat` : 'Chat' }} />
      <FlatList
        ref={listRef}
        data={messages}
        onContentSizeChange={scrollToNewest}
        onLayout={scrollToNewest}
        keyExtractor={(m) => m.id}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        renderItem={({ item, index }) => {
          const prev = messages[index - 1];
          const sameAuthorAsPrev = prev?.userId === item.userId;
          return (
            <Bubble
              message={item}
              mine={item.userId === me?.id}
              name={names.get(item.userId) ?? 'Runner'}
              showName={!sameAuthorAsPrev}
            />
          );
        }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <ThemedText type="smallBold">No messages yet</ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
              Start the trash talk. Only people in this challenge can see it.
            </ThemedText>
          </View>
        }
      />
      <ErrorText error={sendError} />
      <View style={[styles.inputBar, { borderTopColor: theme.border }]}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Message"
          placeholderTextColor={theme.textSecondary}
          multiline
          maxLength={1000}
          style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement }]}
        />
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Send"
          disabled={!canSend}
          onPress={send}
          pressedScale={0.9}
          style={[styles.send, { backgroundColor: canSend ? theme.tint : theme.backgroundSelected }]}>
          <ThemedText type="smallBold" style={{ color: canSend ? theme.onTint : theme.textSecondary }}>
            Send
          </ThemedText>
        </PressableScale>
      </View>
    </Animated.View>
  );
}

function Bubble({
  message,
  mine,
  name,
  showName,
}: {
  message: ChatMessage;
  mine: boolean;
  name: string;
  showName: boolean;
}) {
  const theme = useTheme();
  const time = new Date(message.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return (
    <View style={[styles.row, { justifyContent: mine ? 'flex-end' : 'flex-start', marginTop: showName ? Spacing.two : 2 }]}>
      {!mine ? <View style={{ width: 28 }}>{showName ? <Avatar name={name} size={28} /> : null}</View> : null}
      <View style={{ maxWidth: '78%', gap: 2, alignItems: mine ? 'flex-end' : 'flex-start' }}>
        {showName && !mine ? (
          <ThemedText type="small" themeColor="textSecondary">
            {name}
          </ThemedText>
        ) : null}
        <View style={[styles.bubble, { backgroundColor: mine ? theme.tint : theme.backgroundElement }]}>
          <ThemedText style={{ color: mine ? theme.onTint : theme.text }}>{message.body}</ThemedText>
          <ThemedText type="small" style={{ color: mine ? theme.onTint : theme.textSecondary, opacity: 0.8, fontSize: 11 }}>
            {time}
          </ThemedText>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    flexGrow: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: Spacing.three,
  },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two },
  bubble: { borderRadius: 18, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, gap: 2 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.one, padding: Spacing.five },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    borderRadius: 20,
    paddingHorizontal: Spacing.three,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 16,
  },
  send: { height: 40, borderRadius: 20, paddingHorizontal: Spacing.three, alignItems: 'center', justifyContent: 'center' },
});
