import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { openBrowserAsync } from 'expo-web-browser';
import { useState } from 'react';
import { View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { RunCard, relativeTime } from '@/components/run-card';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, ErrorText, Field, Loading, Screen, SectionTitle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { INELIGIBLE_LABELS, eligibility } from '@/domain/challenge';
import { LINK_LABELS, classifyLink } from '@/domain/links';
import { TRUST_LABELS } from '@/domain/trust';
import { useAppData, useQuery } from '@/data';

/** Run detail: stats, photos, links, reactions and comments. */
export default function RunScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me, repo, invalidate } = useAppData();
  const { data, error, loading } = useQuery((r) => r.getRun(id), [id]);
  const [comment, setComment] = useState('');
  // Only for your own runs: which of your challenges this run counts in, and why not where it doesn't.
  const isMine = Boolean(data && me && data.run.userId === me.id);
  const { data: memberships } = useQuery(
    (r) => (isMine ? r.listMyMemberships() : Promise.resolve([])),
    [isMine ? 'mine' : 'other'],
  );

  if (loading && !data) return <Loading />;
  if (!data)
    return (
      <Screen>
        <ErrorText error={error ?? 'Run not found'} />
      </Screen>
    );

  const { run, user, reactions, comments } = data;
  const photos = run.attachments.filter((a) => a.kind === 'photo');
  const links = run.attachments.filter((a) => a.kind === 'link');

  return (
    <Screen>
      <RunCard
        run={run}
        user={user}
        units={me?.units ?? 'km'}
        reactions={reactions}
        commentCount={comments.length}
        meId={me?.id}
        onReact={async (emoji) => {
          await repo.react(run.id, emoji);
          invalidate();
        }}
      />
      <ThemedText type="small" themeColor="textSecondary">
        {TRUST_LABELS[run.trustLevel].badge} {TRUST_LABELS[run.trustLevel].label}
        {run.source === 'manual' ? ' · logged by hand' : ''}
      </ThemedText>

      {photos.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
          {photos.map((p) => (
            <Image key={p.id} source={{ uri: p.url }} style={{ width: 160, height: 160, borderRadius: 12 }} />
          ))}
        </View>
      ) : null}

      {isMine && memberships?.length ? (
        <>
          <SectionTitle>Challenges</SectionTitle>
          <Card>
            {memberships.map(({ challenge, participant }) => {
              const result = eligibility(run, challenge, participant);
              return (
                <PressableScale
                  key={challenge.id}
                  onPress={() => router.push({ pathname: '/challenge/[id]', params: { id: challenge.id } })}>
                  <ThemedText type="smallBold">
                    {result.counts ? '✅' : '➖'} {challenge.title}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {result.counts ? 'Counts' : INELIGIBLE_LABELS[result.reason]}
                  </ThemedText>
                </PressableScale>
              );
            })}
          </Card>
        </>
      ) : null}

      {links.map((l) => (
        <PressableScale key={l.id} onPress={() => openBrowserAsync(l.url)}>
          <Card>
            <ThemedText type="smallBold">{l.previewTitle ?? LINK_LABELS[classifyLink(l.url)]}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {l.url}
            </ThemedText>
          </Card>
        </PressableScale>
      ))}

      <SectionTitle>Comments</SectionTitle>
      {comments.map((c) => (
        <Card key={c.id}>
          <ThemedText type="small" themeColor="textSecondary">
            {c.userId === me?.id ? 'You' : 'Friend'} · {relativeTime(c.createdAt)}
          </ThemedText>
          <ThemedText>{c.body}</ThemedText>
        </Card>
      ))}
      <Field label="Add a comment" value={comment} onChangeText={setComment} placeholder="Nice one!" maxLength={1000} />
      <Button
        title="Post comment"
        variant="secondary"
        disabled={!comment.trim()}
        onPress={async () => {
          await repo.comment(run.id, comment.trim());
          setComment('');
          invalidate();
        }}
      />
    </Screen>
  );
}
