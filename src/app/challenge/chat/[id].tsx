import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';

import { ChatView } from '@/components/chat-view';
import { ErrorText, Loading, Screen } from '@/components/ui';
import { useMessageLikes } from '@/hooks/use-message-likes';
import type { ChatMessage } from '@/domain/types';
import { useAppData, useQuery } from '@/data';

/** Group chat inside a challenge. Only the challenge's members can read or post. */
export default function ChallengeChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me, repo } = useAppData();

  const detail = useQuery((r) => r.getChallenge(id), [id]);
  const history = useQuery((r) => r.listMessages(id), [id]);
  const [live, setLive] = useState<ChatMessage[]>([]);

  // New messages from anyone (including this phone) arrive here.
  useEffect(() => repo.subscribeToMessages(id, (m) => setLive((list) => [...list, m])), [repo, id]);

  // Oldest first. Merge by id so nothing shows twice; reloaded copies (with fresh likes) win.
  const merged = useMemo(() => {
    const byId = new Map<string, ChatMessage>();
    for (const m of [...live, ...(history.data ?? [])]) byId.set(m.id, m);
    return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [history.data, live]);
  const { messages, toggle } = useMessageLikes('challenge', merged, history);

  const names = useMemo(
    () => new Map((detail.data?.users ?? []).map((u) => [u.id, u.id === me?.id ? 'You' : u.displayName])),
    [detail.data, me?.id],
  );

  if ((history.loading && !history.data) || (detail.loading && !detail.data)) return <Loading />;
  if (history.error && !history.data) {
    return (
      <Screen>
        <ErrorText error={history.error} />
      </Screen>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: detail.data ? `${detail.data.challenge.title} chat` : 'Chat' }} />
      <ChatView
        items={messages}
        meId={me?.id}
        nameOf={(uid) => names.get(uid) ?? 'Runner'}
        showNames
        onToggleLike={(item) => toggle(item.id)}
        onPressUser={(uid) => names.has(uid) && router.push({ pathname: '/user/[id]', params: { id: uid } })}
        onSend={async (body) => {
          const sent = await repo.sendMessage(id, body);
          setLive((list) => [...list, sent]);
        }}
        emptyTitle="No messages yet"
        emptyBody="Start the trash talk. Only people in this challenge can see it."
      />
    </>
  );
}
