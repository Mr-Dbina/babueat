import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import { Txt } from '@/components/txt';
import { colors, radius } from '@/theme';
import { targetLine, type Targets } from '@/utils/macros';
import { MEALS } from '@/utils/plan-draft';
import { dayShare, MEAL_SHARES, shareOf } from '../../supabase/functions/_shared/match.ts';

/** The daily targets, and the part of them that the chosen meals aim at. */
export function TargetShare({ targets, meals }: { targets: Targets; meals: string[] }) {
  const daily = targetLine(targets);
  if (!daily) return null;
  const share = dayShare(meals);
  return (
    <View accessible style={styles.card}>
      <Txt weight="black">Your targets for one day</Txt>
      <Txt weight="bold" color={colors.deep}>{daily}</Txt>
      {share > 0 && share < 100 && <Txt weight="bold">These meals aim at {share}% of the day: {targetLine(shareOf(targets, share))}</Txt>}
      <Txt size={14} color={colors.mute}>
        {MEALS.map((m) => `${m.label} ${MEAL_SHARES[m.value]}%`).join(' · ')}. Calories come first, then protein, within your budget.
      </Txt>
    </View>
  );
}

/** By how much a day misses its targets, and why. */
export function ShortfallNote({ title, reasons }: { title: string; reasons: string[] }) {
  return (
    <View accessible style={styles.note}>
      <MaterialCommunityIcons name="alert-circle-outline" size={24} color={colors.danger} />
      <View style={styles.grow}>
        <Txt weight="black" color={colors.danger}>{title}</Txt>
        {reasons.map((reason) => <Txt key={reason} size={14}>{reason}</Txt>)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 4, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: 14, borderWidth: 2, borderColor: colors.danger, backgroundColor: colors.white },
  grow: { flex: 1, gap: 4 },
});
