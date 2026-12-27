import { StyleSheet, View } from 'react-native';
import { Press } from '@/components/press';
import { Txt } from '@/components/txt';
import { colors } from '@/theme';

type Props = { label: string; value: number; onChange: (days: number) => void };

/** UI-3: one tap picks 1 to 7 days (CON-1). */
export function DayPills({ label, value, onChange }: Props) {
  return (
    <View style={styles.wrap}>
      <Txt weight="bold">{label}</Txt>
      <View style={styles.row} accessibilityRole="radiogroup">
        {[1, 2, 3, 4, 5, 6, 7].map((day) => (
          <Press
            key={day}
            // Covers the gap, so a narrow button is still easy to tap.
            hitSlop={{ left: 2, right: 2 }}
            onPress={() => onChange(day)}
            accessibilityRole="radio"
            accessibilityLabel={day === 1 ? '1 day' : `${day} days`}
            accessibilityState={{ checked: day === value }}
            style={[styles.pill, day === value && styles.on]}
          >
            <Txt weight="black" size={17} color={day === value ? colors.white : colors.ink}>{day}</Txt>
          </Press>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  // The margin gives each day 44 px, with its share of the gaps, inside a card on a 360 px screen.
  row: { flexDirection: 'row', gap: 4, marginHorizontal: -6 },
  pill: {
    // Seven 44 px minimums do not fit inside a card on a 360 to 393 px screen, and the last one wrapped.
    flex: 1, minWidth: 0, alignItems: 'center', minHeight: 48, borderRadius: 14,
    backgroundColor: colors.white, borderWidth: 2, borderColor: colors.outline,
  },
  on: { backgroundColor: colors.deep, borderColor: colors.deep },
});
