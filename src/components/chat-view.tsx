import { useRef, useState, type ReactNode } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Avatar, ErrorText } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useKeyboardHeight } from '@/hooks/use-keyboard-height';
import { useTheme } from '@/hooks/use-theme';

/** One row in a chat. "card" and "note" rows are drawn by the screen (e.g. a 1v1 invite). */
export interface ChatItem {
  id: string;
  userId: string;
  body: string;
  createdAt: string;
  kind?: 'text' | 'card' | 'note';
}

/**
 * The message list and input bar shared by group chats and one-to-one chats.
 * Oldest first, scrolled to the newest. (Not an inverted list: iOS 26 applies its header blur
 * to the flipped list, which smudged the messages.)
 */
export function ChatView({
  items,
  meId,
  nameOf,
  showNames,
  onPressUser,
  renderSpecial,
  onSend,
  disabledReason,
  emptyTitle,
  emptyBody,
}: {
  items: ChatItem[];
  meId?: string;
  nameOf: (userId: string) => string;
  /** Group chats show each sender's name and picture; one-to-one chats don't need them. */
  showNames: boolean;
  onPressUser?: (userId: string) => void;
  renderSpecial?: (item: ChatItem) => ReactNode;
  onSend: (body: string) => Promise<void>;
  /** Shown instead of the input bar when you can't send (e.g. you're no longer friends). */
  disabledReason?: string;
  emptyTitle: string;
  emptyBody: string;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Keep the newest message in view: on open, on new messages, and when the keyboard opens.
  const listRef = useRef<FlatList<ChatItem>>(null);
  const scrolledOnce = useRef(false);
  const scrollToNewest = () => {
    listRef.current?.scrollToEnd({ animated: scrolledOnce.current });
    scrolledOnce.current = true;
  };

  // Lift the input bar above the keyboard; when the keyboard is down, clear the home indicator.
  const bottomStyle = useAnimatedStyle(() => ({ paddingBottom: Math.max(keyboard.get(), insets.bottom) }));

  const send = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setSendError(null);
    try {
      await onSend(body);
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
      <FlatList
        ref={listRef}
        data={items}
        onContentSizeChange={scrollToNewest}
        onLayout={scrollToNewest}
        keyExtractor={(m) => m.id}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        renderItem={({ item, index }) => {
          if (item.kind === 'card' || item.kind === 'note') {
            return <View style={{ marginTop: Spacing.two }}>{renderSpecial?.(item)}</View>;
          }
          const prev = items[index - 1];
          const sameAuthorAsPrev = prev?.userId === item.userId && (prev.kind ?? 'text') === 'text';
          return (
            <Bubble
              item={item}
              mine={item.userId === meId}
              name={nameOf(item.userId)}
              showName={showNames && !sameAuthorAsPrev}
              showAvatar={showNames}
              onPressUser={onPressUser}
              tight={sameAuthorAsPrev}
            />
          );
        }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <ThemedText type="smallBold">{emptyTitle}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
              {emptyBody}
            </ThemedText>
          </View>
        }
      />
      <ErrorText error={sendError} />
      {disabledReason ? (
        <View style={[styles.inputBar, { borderTopColor: theme.border, justifyContent: 'center' }]}>
          <ThemedText type="small" themeColor="textSecondary" style={{ paddingVertical: Spacing.two }}>
            {disabledReason}
          </ThemedText>
        </View>
      ) : (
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
      )}
    </Animated.View>
  );
}

export function messageTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function Bubble({
  item,
  mine,
  name,
  showName,
  showAvatar,
  onPressUser,
  tight,
}: {
  item: ChatItem;
  mine: boolean;
  name: string;
  showName: boolean;
  showAvatar: boolean;
  onPressUser?: (userId: string) => void;
  tight: boolean;
}) {
  const theme = useTheme();
  const openProfile = onPressUser && !mine ? () => onPressUser(item.userId) : undefined;
  return (
    <View
      style={[styles.row, { justifyContent: mine ? 'flex-end' : 'flex-start', marginTop: tight ? 2 : Spacing.two }]}>
      {!mine && showAvatar ? (
        <Pressable
          style={{ width: 28 }}
          onPress={openProfile}
          disabled={!openProfile || !showName}
          accessibilityRole="button"
          accessibilityLabel={`${name}'s profile`}>
          {showName ? <Avatar name={name} size={28} /> : null}
        </Pressable>
      ) : null}
      <View style={{ maxWidth: '78%', gap: 2, alignItems: mine ? 'flex-end' : 'flex-start' }}>
        {showName && !mine ? (
          <Pressable onPress={openProfile} disabled={!openProfile}>
            <ThemedText type="small" themeColor="textSecondary">
              {name}
            </ThemedText>
          </Pressable>
        ) : null}
        <View style={[styles.bubble, { backgroundColor: mine ? theme.tint : theme.backgroundElement }]}>
          <ThemedText style={{ color: mine ? theme.onTint : theme.text }}>{item.body}</ThemedText>
          <ThemedText
            type="small"
            style={{ color: mine ? theme.onTint : theme.textSecondary, opacity: 0.8, fontSize: 11 }}>
            {messageTime(item.createdAt)}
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
  send: {
    height: 40,
    borderRadius: 20,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
