import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { SafeAreaProvider, useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { Press } from '@/components/press';
import { Txt } from '@/components/txt';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { colors, radius } from '@/theme';

type Props = { visible: boolean; onClose: () => void; title: string; children: ReactNode };

/** Bottom sheet used by every dropdown and decision. The Android back button, the dimmed area and the header all close it. */
export function Sheet({ visible, onClose, title, children }: Props) {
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

  return (
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      {/* A Modal is its own Android window. Its own provider measures the 3-button bar there, not in the app window. */}
      <SafeAreaProvider>
        <View style={styles.fill}>
          <Animated.View style={[StyleSheet.absoluteFill, styles.dim, backdrop]}>
            <Pressable style={styles.fill} onPress={onClose} accessibilityRole="button" accessibilityLabel={`Close ${title}`} />
          </Animated.View>
          <Panel open={open} app={insets} onClose={onClose} title={title}>{children}</Panel>
        </View>
      </SafeAreaProvider>
    </Modal>
  );
}

type PanelProps = Omit<Props, 'visible'> & { open: SharedValue<number>; app: EdgeInsets };

function Panel({ open, app, onClose, title, children }: PanelProps) {
  const { height } = useWindowDimensions();
  const own = useSafeAreaInsets();
  const keyboard = useReanimatedKeyboardAnimation();
  const bar = Math.max(own.bottom, app.bottom);
  const safe = Math.max(bar, 16);
  // The panel reaches the screen bottom, behind the keyboard. KeyboardAvoidingView is wrong here: it measures the
  // app window, which Android already shrinks behind a Modal, so it takes the keyboard height off twice.
  const moving = useAnimatedStyle(() => ({
    paddingBottom: Math.max(-keyboard.height.get(), safe) + 16,
    transform: [{ translateY: (1 - open.get()) * height }],
  }));

  return (
    <Animated.View style={[styles.panel, { marginTop: Math.max(own.top, app.top) + 48 }, moving]}>
      {/* Not a second stop for TalkBack: the dimmed area is already its Close button, and the title stays a header. */}
      <Press accessible={false} onPress={onClose} style={styles.header}>
        <View style={styles.handle} />
        <View style={styles.titleRow}>
          <Txt weight="black" size={20} accessibilityRole="header" style={styles.title}>{title}</Txt>
          <MaterialCommunityIcons name="chevron-down" size={24} color={colors.ink} />
        </View>
      </Press>
      {children}
      {/* Android draws white navigation icons over a sheet, so they need a dark surface. */}
      <View pointerEvents="none" style={[styles.bar, { height: bar }]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'flex-end' },
  dim: { backgroundColor: colors.ink },
  panel: {
    flexShrink: 1, backgroundColor: colors.paper, paddingHorizontal: 16, gap: 12,
    borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card,
  },
  header: { marginHorizontal: -16, paddingTop: 10, paddingHorizontal: 20, gap: 12 },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.outline },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: colors.deep },
});
