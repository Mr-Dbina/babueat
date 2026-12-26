import type { ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import google from '@assets/google.png';
import { Awning } from '@/components/awning';
import { Button } from '@/components/button';
import { GroceryBag } from '@/components/grocery-bag';
import { Txt } from '@/components/txt';
import { colors, radius } from '@/theme';

type Props = { title: string; subtitle: string; tilt?: number; compact?: boolean; error?: string | null; children: ReactNode };

/** Shared layout of login, sign-up and password reset (SCR-1). */
export function AuthScreen({ title, subtitle, tilt, compact, error, children }: Props) {
  const { bottom } = useSafeAreaInsets();
  return (
    <View style={styles.page}>
      <Awning />
      <KeyboardAwareScrollView
        bottomOffset={90}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: bottom + 20 }]}
      >
        <GroceryBag tilt={tilt} compact={compact} />
        <View style={styles.form}>
          <View style={styles.heading}>
            <Txt weight="black" size={32} accessibilityRole="header" style={styles.center}>{title}</Txt>
            <Txt color={colors.mute} style={styles.center}>{subtitle}</Txt>
          </View>
          {!!error && (
            <View style={styles.error} accessibilityLiveRegion="assertive">
              <Txt weight="bold" color={colors.danger} style={styles.center}>{error}</Txt>
            </View>
          )}
          {children}
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

export function GoogleButton({ busy, disabled, onPress }: { busy: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Button
      variant="light"
      label="Continue with Google"
      busyLabel="Signing in…"
      busy={busy}
      disabled={disabled}
      onPress={onPress}
      icon={<Image source={google} style={styles.google} fadeDuration={0} />}
    />
  );
}

/** "New here? Create an account" and its opposite. */
export function AuthFooter({ question, label, disabled, onPress }: { question: string; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <View style={styles.footer}>
      <Txt color={colors.mute}>{question}</Txt>
      <Button variant="link" label={label} disabled={disabled} onPress={onPress} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingHorizontal: 16, paddingTop: 8 },
  form: { width: '100%', maxWidth: 400, gap: 12 },
  heading: { gap: 6 },
  center: { textAlign: 'center' },
  error: { padding: 14, borderRadius: radius.card, borderWidth: 2, borderColor: colors.danger, backgroundColor: colors.paper },
  google: { width: 22, height: 22 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: 4 },
});
