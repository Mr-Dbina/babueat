import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import { Press } from '@/components/press';
import { Txt } from '@/components/txt';
import { colors, radius } from '@/theme';

type ToggleProps = { dish: string; eaten: boolean; disabled?: boolean; onChange: (eaten: boolean) => void };

/** Marks one meal as eaten. The icon and the words change too, so the state never depends on colour alone. */
export function EatenToggle({ dish, eaten, disabled = false, onChange }: ToggleProps) {
  const color = eaten ? colors.white : colors.ink;
  return (
    <Press
      disabled={disabled}
      onPress={() => onChange(!eaten)}
      accessibilityRole="checkbox"
      accessibilityLabel={`Eaten: ${dish}`}
      accessibilityState={{ checked: eaten, disabled }}
      style={[styles.toggle, eaten && styles.on]}
    >
      <MaterialCommunityIcons name={eaten ? 'check-circle' : 'circle-outline'} size={22} color={color} />
      <Txt weight="bold" color={color} style={styles.text}>{eaten ? 'Eaten' : 'Mark as eaten'}</Txt>
    </Press>
  );
}

/** What is eaten of a day. `part` is from 0 to 1, or null without a calorie target. */
export function EatenProgress({ text, part }: { text: string; part: number | null }) {
  return (
    <View accessible accessibilityLabel={text} style={styles.progress}>
      <Txt weight="bold" color={colors.deep}>{text}</Txt>
      {part !== null && <View style={styles.track}><View style={[styles.fill, { width: `${Math.round(part * 100)}%` }]} /></View>}
    </View>
  );
}

const styles = StyleSheet.create({
  toggle: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, paddingVertical: 8, paddingHorizontal: 14,
    borderRadius: radius.pill, borderWidth: 2, borderColor: colors.outline, backgroundColor: colors.white,
  },
  on: { backgroundColor: colors.deep, borderColor: colors.deep },
  text: { flexShrink: 1 },
  progress: { gap: 8 },
  track: { height: 10, borderRadius: radius.pill, overflow: 'hidden', backgroundColor: colors.line },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.leaf },
});
