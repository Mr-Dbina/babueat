import { useState } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { cubicBezier } from 'react-native-reanimated';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { TOUCH } from '@/theme';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, 'style' | 'onPressIn' | 'onPressOut'> & { style?: StyleProp<ViewStyle> };

/** Base of every tappable control: at least 44 px, and shrinks slightly while pressed (UI-7). */
export function Press({ style, ...props }: Props) {
  const [pressed, setPressed] = useState(false);
  const reduced = useReducedMotion();
  return (
    <AnimatedPressable
      accessibilityRole="button"
      {...props}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[
        { minHeight: TOUCH, minWidth: TOUCH, justifyContent: 'center' },
        style,
        {
          transform: [{ scale: pressed && !reduced ? 0.97 : 1 }],
          transitionProperty: 'transform',
          transitionDuration: reduced ? 0 : 120,
          transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
        },
      ]}
    />
  );
}
