import type { ReactNode } from 'react';
import { View, type DimensionValue, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { colors } from '@/theme';

/** UI-6: one placeholder shape. Arrange several in the layout of the content that is coming. */
export function Skeleton({ width = '100%', height = 16, borderRadius = 8 }: { width?: DimensionValue; height?: number; borderRadius?: number }) {
  const reduced = useReducedMotion();
  return (
    <Animated.View
      style={[
        { width, height, borderRadius, backgroundColor: colors.line },
        !reduced && {
          animationName: { from: { opacity: 1 }, to: { opacity: 0.45 } },
          animationDuration: 800,
          animationDirection: 'alternate',
          animationIterationCount: 'infinite',
        },
      ]}
    />
  );
}

/** Wraps the shapes so a screen reader hears one "Loading" and not each block. */
export function SkeletonGroup({ label, style, children }: { label: string; style?: ViewStyle; children: ReactNode }) {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={style}>
      {children}
    </View>
  );
}
