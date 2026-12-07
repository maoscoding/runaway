import { RunCard } from '@/components/run-card';
import { ThemedText } from '@/components/themed-text';
import { Card, Empty, ErrorText, Loading, Screen } from '@/components/ui';
import { useAppData, usePullToRefresh, useQuery } from '@/data';

/** Home: the feed of runs across all your challenges. */
export default function Feed() {
  const { me, repo, invalidate } = useAppData();
  const { data, error, loading } = useQuery((r) => r.listFeed());
  const refresh = usePullToRefresh(loading);

  if (loading && !data) return <Loading />;

  return (
    <Screen refresh={refresh}>
      {repo.kind === 'demo' ? (
        <Card>
          <ThemedText type="small" themeColor="textSecondary">
            Demo mode: sample friends, nothing is saved. Add the Supabase key to app.json to use real accounts.
          </ThemedText>
        </Card>
      ) : null}
      <ErrorText error={error} />
      {data?.length === 0 ? (
        <Empty title="No runs yet" body="Join or create a challenge, then log a run to get things moving." />
      ) : null}
      {data?.map((item) => (
        <RunCard
          key={item.run.id}
          {...item}
          units={me?.units ?? 'km'}
          meId={me?.id}
          onReact={async (emoji) => {
            await repo.react(item.run.id, emoji);
            invalidate();
          }}
        />
      ))}
    </Screen>
  );
}
