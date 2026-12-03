import { useState } from 'react';
import { View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Card, ErrorText, Field, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAppData } from '@/data';

/**
 * Email magic-link sign-in. Sign in with Apple and Google are in the MVP plan and
 * slot in here once the Supabase project has those providers switched on.
 */
export default function SignIn() {
  const { repo, refreshMe } = useAppData();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await repo.signInWithEmail(email.trim());
      if (repo.kind === 'demo') await refreshMe();
      else setSent(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <View style={{ marginTop: Spacing.six, gap: Spacing.two }}>
        <ThemedText type="title" themeColor="tint">
          Runaway
        </ThemedText>
        <ThemedText type="default" themeColor="textSecondary">
          Running challenges with your friends. Log your runs, climb the board, demand a rematch.
        </ThemedText>
      </View>
      <Card>
        {sent ? (
          <ThemedText>Check your email for a sign-in link.</ThemedText>
        ) : (
          <>
            <Field
              label="Email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              placeholder="you@example.com"
            />
            <ErrorText error={error} />
            <Button
              title={repo.kind === 'demo' ? 'Continue in demo mode' : 'Email me a sign-in link'}
              onPress={submit}
              loading={busy}
              disabled={repo.kind !== 'demo' && !email.includes('@')}
            />
          </>
        )}
      </Card>
    </Screen>
  );
}
