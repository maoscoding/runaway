import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { countdownParts } from '@/domain/challenge';
import { useTheme } from '@/hooks/use-theme';

/** A big, ticking countdown to `at`. Calls onDone once when it reaches zero. */
export function Countdown({ label, at, onDone }: { label: string; at: string; onDone?: () => void }) {
  const theme = useTheme();
  const [now, setNow] = useState(() => Date.now());
  const done = useRef(false);

  useEffect(() => {
    done.current = false;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [at]);

  const ms = Date.parse(at) - now;
  useEffect(() => {
    if (ms <= 0 && !done.current) {
      done.current = true;
      onDone?.();
    }
  }, [ms, onDone]);

  const { days, hours, minutes, seconds } = countdownParts(ms);
  const units = [
    ...(days > 0 ? [{ value: days, label: days === 1 ? 'day' : 'days' }] : []),
    { value: hours, label: 'hrs' },
    { value: minutes, label: 'min' },
    { value: seconds, label: 'sec' },
  ];

  return (
    <View
      accessible
      accessibilityLabel={`${label} ${days} days ${hours} hours ${minutes} minutes`}
      style={{ alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.two }}>
      <ThemedText type="smallBold" themeColor="textSecondary" style={{ textTransform: 'uppercase', letterSpacing: 1 }}>
        {label}
      </ThemedText>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: Spacing.three }}>
        {units.map((u) => (
          <View key={u.label} style={{ alignItems: 'center', minWidth: 64 }}>
            <ThemedText
              style={{
                fontSize: 52,
                lineHeight: 60,
                fontWeight: '800',
                color: theme.tint,
                fontVariant: ['tabular-nums'],
              }}>
              {String(u.value).padStart(2, '0')}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {u.label}
            </ThemedText>
          </View>
        ))}
      </View>
    </View>
  );
}
