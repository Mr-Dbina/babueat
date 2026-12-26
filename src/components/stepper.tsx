import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import { Press } from '@/components/press';
import { Txt } from '@/components/txt';
import { colors, radius } from '@/theme';

type Props = { label: string; value: number; min: number; max: number; onChange: (value: number) => void };

/** UI-3: minus and plus around the current number. */
export function Stepper({ label, value, min, max, onChange }: Props) {
  const side = (icon: 'minus' | 'plus', next: number) => {
    const off = next < min || next > max;
    return (
      <Press
        onPress={() => onChange(next)}
        disabled={off}
        accessibilityLabel={`${label}: ${icon === 'plus' ? 'add' : 'remove'} one`}
        accessibilityState={{ disabled: off }}
        style={[styles.button, off && styles.off]}
      >
        <MaterialCommunityIcons name={icon} size={24} color={colors.white} />
      </Press>
    );
  };
  return (
    <View style={styles.row}>
      <Txt weight="bold" style={styles.label}>{label}</Txt>
      {side('minus', value - 1)}
      <Txt weight="black" size={22} style={styles.value} accessibilityLiveRegion="polite" accessibilityLabel={`${label}: ${value}`}>
        {value}
      </Txt>
      {side('plus', value + 1)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { flex: 1 },
  button: { width: 48, height: 48, alignItems: 'center', borderRadius: radius.pill, backgroundColor: colors.deep },
  off: { opacity: 0.35 },
  value: { minWidth: 44, textAlign: 'center' },
});
