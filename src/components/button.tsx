import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { Press } from '@/components/press';
import { Txt } from '@/components/txt';
import { colors, radius } from '@/theme';

type Props = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'light' | 'link';
  icon?: ReactNode;
  /** Shown instead of the label while this button's own request runs. */
  busyLabel?: string;
  busy?: boolean;
  disabled?: boolean;
};

export function Button({ label, onPress, variant = 'primary', icon, busyLabel, busy = false, disabled = false }: Props) {
  const text = busy && busyLabel ? busyLabel : label;
  const off = disabled || busy;
  return (
    <Press
      onPress={onPress}
      disabled={off}
      accessibilityLabel={text}
      accessibilityState={{ disabled: off, busy }}
      style={[styles.base, styles[variant], off && styles.off]}
    >
      {icon}
      <Txt weight="bold" color={variant === 'primary' ? colors.white : colors.ink} style={[styles.label, variant === 'link' && styles.underline]}>
        {text}
      </Txt>
    </Press>
  );
}

const styles = StyleSheet.create({
  base: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, borderRadius: radius.pill },
  primary: { minHeight: 54, paddingVertical: 12, paddingHorizontal: 22, backgroundColor: colors.deep, boxShadow: `0 5px 0 ${colors.edge}` },
  light: { minHeight: 54, paddingVertical: 12, paddingHorizontal: 22, backgroundColor: colors.white, boxShadow: `0 5px 0 ${colors.edge}` },
  link: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 6 },
  off: { opacity: 0.7 },
  label: { textAlign: 'center', flexShrink: 1 },
  underline: { textDecorationLine: 'underline' },
});
