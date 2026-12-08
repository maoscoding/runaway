import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  KeyboardAvoidingView,
  Platform,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { PressableScale } from './pressable-scale';
import { ThemedText } from './themed-text';

export function Screen({
  children,
  scroll = true,
  refresh,
}: {
  children: ReactNode;
  scroll?: boolean;
  /** Pass usePullToRefresh()'s result to let people drag down from the top to reload. */
  refresh?: { refreshing: boolean; onRefresh: () => void };
}) {
  const theme = useTheme();
  const body = <View style={styles.screenInner}>{children}</View>;
  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: theme.background }}>
      {/*
        Keep focused text boxes above the keyboard on every screen.
        iOS: the ScrollView adds a bottom inset the size of the keyboard and scrolls
        the focused input into view. Android: KeyboardAvoidingView shrinks the screen
        so the ScrollView can scroll the input up. Both are built into React Native,
        so this works in Expo Go.
      */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'android' ? 'padding' : undefined}
        enabled={Platform.OS === 'android'}>
        {scroll ? (
          <ScrollView
            // iOS 26 lays screens out under the translucent header. "automatic" makes the
            // scroll view inset its content below the header (and status bar) so the top
            // of the form is never hidden; it adds nothing when there's no overlap.
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            automaticallyAdjustKeyboardInsets
            refreshControl={
              refresh ? (
                <RefreshControl
                  refreshing={refresh.refreshing}
                  onRefresh={refresh.onRefresh}
                  tintColor={theme.tint}
                  colors={[theme.tint]}
                />
              ) : undefined
            }>
            {body}
          </ScrollView>
        ) : (
          body
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  return <View style={[styles.card, { backgroundColor: theme.backgroundElement }, style]}>{children}</View>;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <ThemedText type="smallBold" themeColor="textSecondary" style={styles.sectionTitle}>
      {children}
    </ThemedText>
  );
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
  loading,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'success';
  disabled?: boolean;
  loading?: boolean;
}) {
  const theme = useTheme();
  const bg =
    variant === 'primary'
      ? theme.tint
      : variant === 'danger'
        ? theme.danger
        : variant === 'success'
          ? SUCCESS_FILL
          : theme.backgroundSelected;
  const fg = variant === 'secondary' ? theme.text : theme.onTint;
  return (
    <PressableScale
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={onPress}
      style={[styles.button, { backgroundColor: bg, opacity: disabled ? 0.5 : 1 }]}>
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <ThemedText type="smallBold" style={{ color: fg, fontSize: 16 }}>
          {title}
        </ThemedText>
      )}
    </PressableScale>
  );
}

/** Green that keeps white text readable in light and dark mode (e.g. Accept). */
const SUCCESS_FILL = '#1E8E3E';

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <TextInput
        placeholderTextColor={theme.textSecondary}
        {...props}
        style={[
          styles.input,
          { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
          props.multiline && { minHeight: 80, textAlignVertical: 'top' },
          props.style,
        ]}
      />
      {hint ? (
        <ThemedText type="small" themeColor="textSecondary">
          {hint}
        </ThemedText>
      ) : null}
    </View>
  );
}

export function Chips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string }[];
  value: T | T[];
  onChange: (value: T) => void;
}) {
  const theme = useTheme();
  const selected = Array.isArray(value) ? value : [value];
  return (
    <View style={styles.chips}>
      {options.map((o) => {
        const on = selected.includes(o.value);
        return (
          <PressableScale
            key={o.value}
            pressedScale={0.9}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={[styles.chip, { backgroundColor: on ? theme.tint : theme.backgroundSelected }]}>
            <ThemedText type="small" style={{ color: on ? theme.onTint : theme.text }}>
              {o.label}
            </ThemedText>
          </PressableScale>
        );
      })}
    </View>
  );
}

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const theme = useTheme();
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.tint }]}>
      <ThemedText type="smallBold" style={{ color: theme.onTint, fontSize: size * 0.4 }}>
        {name.slice(0, 1).toUpperCase()}
      </ThemedText>
    </View>
  );
}

export function ProgressBar({ fraction }: { fraction: number }) {
  const theme = useTheme();
  return (
    <View style={[styles.progressTrack, { backgroundColor: theme.backgroundSelected }]}>
      <View
        style={[
          styles.progressFill,
          { backgroundColor: theme.tint, width: `${Math.min(100, Math.max(0, fraction * 100))}%` },
        ]}
      />
    </View>
  );
}

export function Loading() {
  return (
    <View style={styles.center}>
      <ActivityIndicator />
    </View>
  );
}

export function ErrorText({ error }: { error: Error | string | null | undefined }) {
  if (!error) return null;
  return (
    <ThemedText type="small" themeColor="danger">
      {typeof error === 'string' ? error : error.message}
    </ThemedText>
  );
}

export function Empty({ title, body }: { title: string; body?: string }) {
  return (
    <Card style={{ alignItems: 'center', gap: Spacing.one }}>
      <ThemedText type="smallBold">{title}</ThemedText>
      {body ? (
        <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
          {body}
        </ThemedText>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1 },
  screenInner: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: Spacing.three,
    gap: Spacing.three,
  },
  card: { borderRadius: Spacing.three, padding: Spacing.three, gap: Spacing.two },
  sectionTitle: { textTransform: 'uppercase', letterSpacing: 0.5, marginTop: Spacing.two },
  button: {
    minHeight: 48,
    borderRadius: Spacing.three,
    paddingHorizontal: Spacing.four,
    alignItems: 'center',
    justifyContent: 'center',
  },
  field: { gap: Spacing.one },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    fontSize: 16,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { paddingVertical: Spacing.one + 2, paddingHorizontal: Spacing.three, borderRadius: 999 },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  progressTrack: { height: 6, borderRadius: 3, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.five },
});
