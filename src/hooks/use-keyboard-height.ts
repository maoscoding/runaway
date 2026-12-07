import { useEffect } from 'react';
import { Keyboard, Platform } from 'react-native';
import { useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

/**
 * The on-screen keyboard's height as a Reanimated value, animated in step with the keyboard.
 * Used by screens pinned to the bottom (like chat) where a scroll view can't move the input.
 * Uses React Native's own Keyboard events, so it works in Expo Go.
 */
export function useKeyboardHeight(): SharedValue<number> {
  const height = useSharedValue(0);

  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      height.set(withTiming(e.endCoordinates.height, { duration: ios ? e.duration || 250 : 120 }));
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => {
      height.set(withTiming(0, { duration: ios ? e.duration || 250 : 120 }));
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [height]);

  return height;
}
