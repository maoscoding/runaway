import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { ACTIVITY_LABELS } from '@/domain/challenge';
import { classifyLink, LINK_LABELS } from '@/domain/links';
import { TRUST_LABELS } from '@/domain/trust';
import type { Reaction, ReactionEmoji, Run, Units, User } from '@/domain/types';
import { formatDistance, formatDuration, formatPace } from '@/domain/units';

import { PressableScale } from './pressable-scale';
import { ThemedText } from './themed-text';
import { Avatar, Card } from './ui';

export const REACTIONS: { emoji: ReactionEmoji; glyph: string }[] = [
  { emoji: 'fire', glyph: '🔥' },
  { emoji: 'clap', glyph: '👏' },
  { emoji: 'laugh', glyph: '😂' },
  { emoji: 'eyes', glyph: '👀' },
  { emoji: 'skull', glyph: '💀' },
  { emoji: 'respect', glyph: '🫡' },
];

const MOODS = { easy: 'Easy', steady: 'Steady', brutal: 'Brutal', pb: 'PB 🎉' } as const;

export function relativeTime(iso: string, now = Date.now()): string {
  const mins = Math.round((now - Date.parse(iso)) / 60000);
  if (mins < 60) return `${Math.max(1, mins)} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

export function RunCard({
  run,
  user,
  units,
  reactions,
  commentCount,
  meId,
  onReact,
}: {
  run: Run;
  user: User;
  units: Units;
  reactions: Reaction[];
  commentCount: number;
  meId?: string;
  onReact?: (emoji: ReactionEmoji) => void;
}) {
  const trust = TRUST_LABELS[run.trustLevel];
  const links = run.attachments.filter((a) => a.kind === 'link');
  return (
    <Card>
      <Link href={{ pathname: '/run/[id]', params: { id: run.id } }} asChild>
        <PressableScale pressedScale={0.98} style={{ gap: Spacing.two }}>
          <View style={styles.header}>
            <Avatar name={user.displayName} />
            <View style={{ flex: 1 }}>
              <ThemedText type="smallBold">{user.displayName}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {ACTIVITY_LABELS[run.activityType]} · {relativeTime(run.startTime)}
              </ThemedText>
            </View>
            <ThemedText type="small" accessibilityLabel={trust.label}>
              {trust.badge}
            </ThemedText>
          </View>
          <View style={styles.stats}>
            <Stat label="Distance" value={formatDistance(run.distanceM, units)} />
            <Stat label="Time" value={formatDuration(run.durationS)} />
            <Stat label="Pace" value={formatPace(run.distanceM, run.durationS, units)} />
          </View>
          {run.note || run.mood ? (
            <ThemedText>
              {run.mood ? MOODS[run.mood] : ''}
              {run.mood && run.note ? ' · ' : ''}
              {run.note}
            </ThemedText>
          ) : null}
          {links.map((l) => (
            <ThemedText key={l.id} type="small" themeColor="tint" numberOfLines={1}>
              🔗 {l.previewTitle ?? LINK_LABELS[classifyLink(l.url)]}
            </ThemedText>
          ))}
        </PressableScale>
      </Link>
      <View style={styles.reactions}>
        {REACTIONS.map(({ emoji, glyph }) => {
          const count = reactions.filter((r) => r.emoji === emoji).length;
          const mine = reactions.some((r) => r.emoji === emoji && r.userId === meId);
          if (!onReact && count === 0) return null;
          return (
            <PressableScale
              key={emoji}
              pressedScale={0.8}
              accessibilityLabel={`React ${emoji}`}
              onPress={() => onReact?.(emoji)}
              style={[styles.reaction, mine && styles.reactionMine]}>
              <ThemedText type="small">
                {glyph}
                {count ? ` ${count}` : ''}
              </ThemedText>
            </PressableScale>
          );
        })}
        {commentCount ? (
          <ThemedText type="small" themeColor="textSecondary" style={{ marginLeft: 'auto' }}>
            💬 {commentCount}
          </ThemedText>
        ) : null}
      </View>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1 }}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <ThemedText type="smallBold" style={{ fontSize: 17 }}>
        {value}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  stats: { flexDirection: 'row', gap: Spacing.two },
  reactions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.one },
  reaction: { paddingHorizontal: Spacing.two, paddingVertical: Spacing.half, borderRadius: 999 },
  reactionMine: { backgroundColor: 'rgba(255,90,31,0.18)' },
});
