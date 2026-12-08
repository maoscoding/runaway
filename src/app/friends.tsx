import * as Clipboard from 'expo-clipboard';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, Card, ErrorText, Screen, SectionTitle } from '@/components/ui';
import { Fonts, Spacing } from '@/constants/theme';
import type { User } from '@/domain/types';
import { useAppData, usePullToRefresh, useQuery } from '@/data';
import { useTheme } from '@/hooks/use-theme';

/** Add friends: your code to copy, a box for a friend's code, and requests to answer. */
export default function Friends() {
  const { repo, invalidate } = useAppData();
  const theme = useTheme();
  const code = useQuery((r) => r.getMyFriendCode());
  const requests = useQuery((r) => r.listFriendRequests());
  const blocked = useQuery((r) => r.listBlocked());
  const refresh = usePullToRefresh(requests.loading);

  const [copied, setCopied] = useState(false);
  const [entered, setEntered] = useState('');
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const copy = async () => {
    if (!code.data) return;
    await Clipboard.setStringAsync(code.data);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const replaceCode = () =>
    Alert.alert('Get a new code?', "Your current code will stop working. Anyone who has it won't be able to add you.", [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'New code',
        style: 'destructive',
        onPress: async () => {
          await repo.newFriendCode();
          code.reload();
        },
      },
    ]);

  const send = async () => {
    const value = entered.trim();
    if (!value) return;
    setSending(true);
    setSendResult(null);
    try {
      const result = await repo.sendFriendRequestByCode(value);
      setSendResult({
        ok: true,
        text: result === 'accepted' ? "They'd already asked you, so you're now friends." : 'Friend request sent.',
      });
      setEntered('');
      invalidate();
    } catch (e) {
      setSendResult({ ok: false, text: (e as Error).message });
    } finally {
      setSending(false);
    }
  };

  const answer = async (user: User, accept: boolean) => {
    setRowError(null);
    try {
      await repo.respondToFriendRequest(user.id, accept);
      invalidate();
    } catch (e) {
      setRowError((e as Error).message);
    }
  };

  const unblock = (userId: string, name: string) =>
    Alert.alert(
      `Unblock ${name}?`,
      "You'll be able to see each other again. You won't be friends until one of you adds the other.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unblock',
          onPress: async () => {
            await repo.unblock(userId);
            invalidate();
          },
        },
      ],
    );

  const incoming = requests.data?.incoming ?? [];
  const outgoing = requests.data?.outgoing ?? [];

  return (
    <Screen refresh={refresh}>
      <SectionTitle>Your code</SectionTitle>
      <Card>
        <View style={[styles.codeRow, { backgroundColor: theme.background, borderColor: theme.border }]}>
          <ThemedText selectable style={[styles.code, { fontFamily: Fonts?.mono }]}>
            {code.data ?? '········'}
          </ThemedText>
          <PressableScale
            onPress={copy}
            pressedScale={0.85}
            accessibilityRole="button"
            accessibilityLabel="Copy your friend code"
            style={styles.iconButton}>
            <SymbolView
              name={
                copied
                  ? { ios: 'checkmark', android: 'check', web: 'check' }
                  : { ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' }
              }
              size={20}
              tintColor={theme.tint}
            />
          </PressableScale>
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          {copied ? 'Copied.' : 'Send this to a friend so they can add you. Capital letters matter.'}
        </ThemedText>
        <ErrorText error={code.error} />
        <Pressable onPress={replaceCode} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'flex-start' }}>
          <ThemedText type="small" style={{ color: theme.tint }}>
            Get a new code
          </ThemedText>
        </Pressable>
      </Card>

      <SectionTitle>Enter a friend&apos;s code</SectionTitle>
      <Card>
        <View style={styles.enterRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <TextInput
              value={entered}
              onChangeText={setEntered}
              placeholder="Paste or type their code"
              placeholderTextColor={theme.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              returnKeyType="send"
              onSubmitEditing={send}
              style={[
                styles.input,
                { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
              ]}
            />
          </View>
          <View style={{ flexShrink: 0 }}>
            <Button title="Enter" onPress={send} loading={sending} disabled={!entered.trim()} />
          </View>
        </View>
        {sendResult ? (
          <ThemedText type="small" themeColor={sendResult.ok ? 'success' : 'danger'}>
            {sendResult.text}
          </ThemedText>
        ) : null}
      </Card>

      <SectionTitle>Friend requests</SectionTitle>
      <Card style={{ gap: Spacing.three }}>
        {incoming.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            No requests right now.
          </ThemedText>
        ) : null}
        {incoming.map((u) => (
          <View key={u.id} style={styles.personRow}>
            <Avatar name={u.displayName} size={36} />
            <ThemedText style={{ flex: 1 }} numberOfLines={1}>
              {u.displayName}
            </ThemedText>
            <RoundButton label={`Accept ${u.displayName}`} kind="accept" onPress={() => answer(u, true)} />
            <RoundButton label={`Decline ${u.displayName}`} kind="decline" onPress={() => answer(u, false)} />
          </View>
        ))}
        <ErrorText error={rowError} />
      </Card>

      {outgoing.length ? (
        <>
          <SectionTitle>Sent</SectionTitle>
          <Card style={{ gap: Spacing.three }}>
            {outgoing.map((u) => (
              <View key={u.id} style={styles.personRow}>
                <Avatar name={u.displayName} size={36} />
                <ThemedText style={{ flex: 1 }} numberOfLines={1}>
                  {u.displayName}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  Waiting
                </ThemedText>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {blocked.data?.length ? (
        <>
          <SectionTitle>Blocked</SectionTitle>
          <Card style={{ gap: Spacing.three }}>
            {blocked.data.map((b) => (
              <View key={b.userId} style={styles.personRow}>
                <ThemedText style={{ flex: 1 }} numberOfLines={1}>
                  {b.displayName}
                </ThemedText>
                <Pressable onPress={() => unblock(b.userId, b.displayName)} hitSlop={8} accessibilityRole="button">
                  <ThemedText type="small" style={{ color: theme.tint }}>
                    Unblock
                  </ThemedText>
                </Pressable>
              </View>
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

function RoundButton({ kind, label, onPress }: { kind: 'accept' | 'decline'; label: string; onPress: () => void }) {
  const theme = useTheme();
  const color = kind === 'accept' ? theme.success : theme.danger;
  return (
    <PressableScale
      onPress={onPress}
      pressedScale={0.85}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.round, { borderColor: color }]}>
      <SymbolView
        name={
          kind === 'accept'
            ? { ios: 'checkmark', android: 'check', web: 'check' }
            : { ios: 'xmark', android: 'close', web: 'close' }
        }
        size={18}
        tintColor={color}
      />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Spacing.two,
    paddingLeft: Spacing.three,
  },
  code: { flex: 1, fontSize: 22, lineHeight: 28, letterSpacing: 2, paddingVertical: Spacing.two },
  iconButton: { padding: Spacing.three },
  enterRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  input: {
    width: '100%',
    minHeight: 48,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    fontSize: 16,
  },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  round: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
