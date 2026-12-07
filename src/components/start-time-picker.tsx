import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Platform, View } from 'react-native';

import { Spacing } from '@/constants/theme';

import { Button } from './ui';
import { ThemedText } from './themed-text';

/**
 * Pick a start date and time. Uses the phone's own picker (bundled in Expo Go):
 * a compact date-and-time picker on iOS, and the date then time dialogs on Android.
 */
export function StartTimePicker({
  value,
  onChange,
  minimumDate,
}: {
  value: Date;
  onChange: (date: Date) => void;
  minimumDate: Date;
}) {
  if (Platform.OS === 'ios') {
    return (
      <View style={{ alignItems: 'flex-start' }}>
        <DateTimePicker
          value={value}
          mode="datetime"
          display="compact"
          minimumDate={minimumDate}
          minuteInterval={5}
          onValueChange={(_e, date) => onChange(date)}
        />
      </View>
    );
  }

  if (Platform.OS === 'android') {
    const pick = (mode: 'date' | 'time') =>
      DateTimePickerAndroid.open({
        value,
        mode,
        minimumDate,
        is24Hour: true,
        onValueChange: (_e, date) => onChange(date),
      });
    return (
      <View style={{ gap: Spacing.two }}>
        <ThemedText type="smallBold">{formatLocal(value)}</ThemedText>
        <View style={{ flexDirection: 'row', gap: Spacing.two }}>
          <View style={{ flex: 1 }}>
            <Button title="Change date" variant="secondary" onPress={() => pick('date')} />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Change time" variant="secondary" onPress={() => pick('time')} />
          </View>
        </View>
      </View>
    );
  }

  return (
    <ThemedText type="small" themeColor="textSecondary">
      Starts {formatLocal(value)}. Pick a different time on your phone.
    </ThemedText>
  );
}

export function formatLocal(date: Date): string {
  return date.toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
