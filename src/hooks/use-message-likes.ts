import { useEffect, useState } from 'react';

import { useAppData } from '@/data';

/**
 * Double-tap likes for an open chat. Shows your like at once, saves it, then reloads the messages.
 * Likes from other people arrive live and reload the messages too.
 */
export function useMessageLikes<T extends { id: string; likedBy: string[] }>(
  kind: 'direct' | 'challenge',
  messages: T[],
  /** The loaded messages (a new value after each reload) and a way to reload them. */
  history: { data?: unknown; reload: () => void },
) {
  const { me, repo } = useAppData();
  const [pending, setPending] = useState<{ base: unknown; likes: Record<string, string[]> }>({
    base: history.data,
    likes: {},
  });
  // Fresh messages from the server replace the guesses.
  if (pending.base !== history.data) setPending({ base: history.data, likes: {} });

  const { reload } = history;
  useEffect(() => repo.subscribeToLikes(reload), [repo, reload]);

  const withLikes = messages.map((m) => (pending.likes[m.id] ? { ...m, likedBy: pending.likes[m.id] } : m));

  const toggle = async (id: string) => {
    if (!me) return;
    const current = withLikes.find((m) => m.id === id)?.likedBy ?? [];
    const next = current.includes(me.id) ? current.filter((u) => u !== me.id) : [...current, me.id];
    setPending((p) => ({ ...p, likes: { ...p.likes, [id]: next } }));
    try {
      await repo.toggleMessageLike(kind, id);
    } finally {
      reload();
    }
  };

  return { messages: withLikes, toggle };
}
