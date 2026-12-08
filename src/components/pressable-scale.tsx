import * as Haptics from 'expo-haptics';
import { Pressable, type GestureResponderEvent, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Quick squash on press-in, springy overshoot on release. */
const PRESS_IN = { damping: 20, stiffness: 600, mass: 0.6 } as const;
const RELEASE = { damping: 9, stiffness: 320, mass: 0.6 } as const;

export type PressFeedback = {
  /** How far the element shrinks while held. 0.96 suits big buttons and cards; small chips can go lower. */
  pressedScale?: number;
  /** Light haptic tick on press-in (iOS and Android only). */
  haptics?: boolean;
};

export type PressableScaleProps = Omit<PressableProps, 'style'> &
  PressFeedback & {
    style?: StyleProp<ViewStyle>;
  };

/**
 * The one pressable to use for anything tappable in Runaway. It gives every tap the same
 * light-hearted bounce and haptic tick. Works in Expo Go (Reanimated and expo-haptics are bundled),
 * and Reanimated skips the animation when the phone's Reduce Motion setting is on.
 *
 * Forwards every Pressable prop, so it can be the child of `<Link asChild>`.
 */
export function PressableScale({
  pressedScale = 0.96,
  haptics = true,
  disabled,
  onPressIn,
  onPressOut,
  style,
  ...rest
}: PressableScaleProps) {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  const handlePressIn = (e: GestureResponderEvent) => {
    scale.set(withSpring(pressedScale, PRESS_IN));
    if (haptics && process.env.EXPO_OS !== 'web') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    onPressIn?.(e);
  };

  const handlePressOut = (e: GestureResponderEvent) => {
    scale.set(withSpring(1, RELEASE));
    onPressOut?.(e);
  };

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[style, animatedStyle]}
    />
  );
}
