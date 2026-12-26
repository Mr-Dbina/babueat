import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Txt } from '@/components/txt';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { colors, radius } from '@/theme';

const ToastContext = createContext<(message: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);

/** UI-5: a short message about a result. It never needs an answer. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ message: string } | null>(null);
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!toast) return;
    AccessibilityInfo.announceForAccessibility(toast.message);
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext.Provider value={(message) => setToast({ message })}>
      {children}
      {toast && (
        <Animated.View
          pointerEvents="none"
          entering={reduced ? undefined : FadeInDown.duration(200)}
          exiting={reduced ? undefined : FadeOut.duration(150)}
          style={[styles.toast, { bottom: insets.bottom + 20 }]}
        >
          <Txt weight="bold" color={colors.white} style={styles.text}>{toast.message}</Txt>
        </Animated.View>
      )}
    </ToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  toast: { position: 'absolute', left: 16, right: 16, padding: 16, borderRadius: radius.card, backgroundColor: colors.ink },
  text: { textAlign: 'center' },
});
