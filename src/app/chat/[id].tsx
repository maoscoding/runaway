import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { ChatView, type ChatItem } from '@/components/chat-view';
import { DuelCard } from '@/components/duel-card';
import { ThemedText } from '@/components/themed-text';
import { Avatar, ErrorText, Loading, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useMessageLikes } from '@/hooks/use-message-likes';
import type { DirectMessage } from '@/domain/types';
import { useAppData, useQuery } from '@/data';

const UPDATE_TEXT: Record<string, string> = {
  accepted: 'accepted the challenge',
  declined: 'declined the challenge',
  cancelled: 'cancelled the challenge',
};

/** One-to-one chat with a friend. Tap their name at the top for their info page. 1v1 invites show as cards. */
export default function DirectChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me, repo, invalidate } = useAppData();

  const person = useQuery((r) => r.getPerson(id), [id]);
  const history = useQuery((r) => r.listDirectMessages(id), [id]);
  const [live, setLive] = useState<DirectMessage[]>([]);

  // Their new messages arrive here. An answer to an invite also reloads the cards.
  useEffect(
    () =>
      repo.subscribeToDirectMessages(id, (m) => {
        setLive((list) => [...list, m]);
        if (m.kind !== 'text') invalidate();
      }),
    [repo, id, invalidate],
  );

  // Oldest first. Merge by id so nothing shows twice; reloaded copies (with fresh likes) win.
  const merged = useMemo(() => {
    const byId = new Map<string, DirectMessage>();
    for (const m of [...live, ...(history.data ?? [])]) byId.set(m.id, m);
    return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [history.data, live]);
  const { messages, toggle } = useMessageLikes('direct', merged, history);

  const duels = useMemo(() => new Map((person.data?.duels ?? []).map((d) => [d.challenge.id, d])), [person.data]);

  if ((history.loading && !history.data) || (person.loading && !person.data)) return <Loading />;
  const error = person.error ?? history.error;
  if (error && (!person.data || !history.data)) {
    return (
      <Screen>
        <ErrorText error={error} />
      </Screen>
    );
  }

  const user = person.data!.user;
  const isFriend = person.data!.relation === 'friend';
  const openInfo = () => router.push({ pathname: '/user/[id]', params: { id } });

  const items: ChatItem[] = messages.map((m) => ({
    id: m.id,
    userId: m.senderId,
    body: m.body,
    createdAt: m.createdAt,
    kind: m.kind === 'text' ? 'text' : m.kind === 'duel_invite' ? 'card' : 'note',
    likedBy: m.likedBy,
  }));
  const byId = new Map(messages.map((m) => [m.id, m]));

  return (
    <>
      <Stack.Screen
        options={{
          headerTitle: () => (
            <Pressable
              onPress={openInfo}
              accessibilityRole="button"
              accessibilityLabel={`${user.displayName}'s info`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
              <Avatar name={user.displayName} size={30} />
              <ThemedText type="smallBold" style={{ fontSize: 17 }} numberOfLines={1}>
                {user.displayName}
              </ThemedText>
            </Pressable>
          ),
        }}
      />
      <ChatView
        items={items}
        meId={me?.id}
        nameOf={(uid) => (uid === me?.id ? 'You' : user.displayName)}
        showNames={false}
        onToggleLike={(item) => toggle(item.id)}
        renderSpecial={(item) => {
          const m = byId.get(item.id)!;
          if (m.kind === 'duel_invite') {
            return (
              <DuelCard duel={m.challengeId ? duels.get(m.challengeId) : undefined} otherName={user.displayName} />
            );
          }
          const who = m.senderId === me?.id ? 'You' : user.displayName;
          return (
            <View style={{ alignItems: 'center' }}>
              <ThemedText type="small" themeColor="textSecondary">
                {who} {UPDATE_TEXT[m.body] ?? m.body}
              </ThemedText>
            </View>
          );
        }}
        onSend={async (body) => {
          const sent = await repo.sendDirectMessage(id, body);
          setLive((list) => [...list, sent]);
        }}
        disabledReason={isFriend ? undefined : `You and ${user.displayName} aren't friends, so you can't message.`}
        emptyTitle={`Say hi to ${user.displayName}`}
        emptyBody="Only the two of you can see this chat. Tap their name at the top to challenge them."
      />
    </>
  );
}
