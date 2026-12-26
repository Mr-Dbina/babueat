import { useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { Txt } from '@/components/txt';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { colors, radius } from '@/theme';

type Props = { visible: boolean; onClose: () => void; title: string; children: ReactNode };

/** Bottom sheet used by every dropdown and decision. The Android back button and the dimmed area both close it. */
export function Sheet({ visible, onClose, title, children }: Props) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const open = useSharedValue(0);
  // Stays mounted until the closing slide has finished.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    if (!mounted) return;
    const duration = reduced ? 0 : visible ? 260 : 180;
    const config = { duration, easing: Easing.bezier(0.23, 1, 0.32, 1), reduceMotion: ReduceMotion.Never };
    open.set(
      withTiming(visible ? 1 : 0, config, (finished) => {
        if (finished && !visible) scheduleOnRN(setMounted, false);
      }),
    );
  }, [visible, mounted, reduced, open]);

  const backdrop = useAnimatedStyle(() => ({ opacity: open.get() * 0.5 }));
  const panel = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - open.get()) * height }] }));

  return (
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.dim, backdrop]}>
          <Pressable style={styles.fill} onPress={onClose} accessibilityRole="button" accessibilityLabel={`Close ${title}`} />
        </Animated.View>
        <Animated.View style={[styles.panel, { paddingBottom: insets.bottom + 16, marginTop: insets.top + 24 }, panel]}>
          <View style={styles.handle} />
          <Txt weight="black" size={20} accessibilityRole="header" style={styles.title}>{title}</Txt>
          {children}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'flex-end' },
  dim: { backgroundColor: colors.ink },
  panel: {
    flexShrink: 1, backgroundColor: colors.paper, paddingTop: 10, paddingHorizontal: 16, gap: 12,
    borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.outline },
  title: { paddingHorizontal: 4 },
});
