import { StyleSheet, View } from 'react-native';
import { Press } from '@/components/press';
import { Txt } from '@/components/txt';
import { colors, radius } from '@/theme';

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
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  pill: {
    flexGrow: 1, alignItems: 'center', minHeight: 48, borderRadius: radius.pill,
    backgroundColor: colors.white, borderWidth: 2, borderColor: colors.outline,
  },
  on: { backgroundColor: colors.deep, borderColor: colors.deep },
});
