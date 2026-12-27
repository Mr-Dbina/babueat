import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/button';
import { Field } from '@/components/field';
import { Select } from '@/components/select';
import { Txt } from '@/components/txt';
import { colors, radius } from '@/theme';
import { buildRanges, buildSuggestion, GOALS, NO_GOAL, readKcal, readWeight, type TargetForm, type TargetProblems } from '@/utils/targets';

type Props = { value: TargetForm; problems?: TargetProblems; editable: boolean; onChange: (part: Partial<TargetForm>) => void };

/** The optional goal, body weight and daily targets of the setup (US-12). */
export function TargetCard({ value, problems = {}, editable, onChange }: Props) {
  /** Only for the suggestion. It is never saved. */
  const [maintenance, setMaintenance] = useState('');
  const kg = readWeight(value.body_kg);
  const keeps = readKcal(maintenance);
  const ranges = value.goal === 'build' && kg ? buildRanges(kg, keeps ?? null) : null;
  const box = (key: 'kcal' | 'protein' | 'carbs' | 'fat', label: string, spoken: string) => (
    <View style={styles.box}>
      <Txt size={14} weight="bold">{label}</Txt>
      <Field
        label="Optional"
        accessibilityLabel={`${spoken} for a day, optional`}
        value={value[key]}
        onChangeText={(text) => onChange({ [key]: text })}
        keyboardType="number-pad"
        error={problems[key]}
        editable={editable}
      />
    </View>
  );

  return (
    <View style={styles.card}>
      <Txt weight="black" size={20} accessibilityRole="header">Goal and daily targets (optional)</Txt>
      <Select label="Your goal" options={GOALS} value={value.goal} onChange={(goal) => onChange({ goal })} />
      <View style={styles.wrap}>
        <Txt weight="bold">Body weight (kg)</Txt>
        <Field
          label="Such as: 72.5"
          accessibilityLabel="Body weight in kilograms, optional"
          value={value.body_kg}
          onChangeText={(body_kg) => onChange({ body_kg })}
          keyboardType="decimal-pad"
          error={problems.body_kg}
          editable={editable}
        />
        <Txt size={14} color={colors.mute}>Gym meals change the amount of their main protein to fit your weight, from 60 to 100 kg.</Txt>
      </View>
      {value.goal === 'build' && (
        <View style={styles.wrap}>
          <Txt weight="bold">Calories that keep your weight the same</Txt>
          <Field
            label="If you know them"
            accessibilityLabel="Calories a day that keep your weight the same, optional"
            value={maintenance}
            onChangeText={setMaintenance}
            keyboardType="number-pad"
            error={keeps === undefined ? 'Type 800 to 10,000.' : null}
            editable={editable}
          />
          {ranges ? (
            <>
              <Txt color={colors.mute}>
                {`To build muscle at ${value.body_kg.trim()} kg, the guide suggests ${ranges.protein.join('–')} g protein, at least ${ranges.carbs.join('–')} g carbs and ${ranges.fat.join('–')} g fat a day. `}
                {ranges.kcal ? `Calories: ${ranges.kcal.join('–')}, which is 10–20% more.` : 'Eat 10–20% more calories than what keeps your weight the same.'}
              </Txt>
              <Button variant="light" label="Use these suggestions" disabled={!editable} onPress={() => kg && onChange(buildSuggestion(kg, keeps ?? null))} />
            </>
          ) : <Txt color={colors.mute}>Type your body weight to see suggestions.</Txt>}
        </View>
      )}
      {(value.goal === 'cut' || value.goal === 'maintain') && (
        <Txt color={colors.mute}>Type your own calories. The app does not work out a number for this goal.</Txt>
      )}
      <Txt weight="bold">Targets for one day</Txt>
      <View style={styles.row}>
        {box('kcal', 'Calories (kcal)', 'Calories')}
        {box('protein', 'Protein (g)', 'Protein in grams')}
      </View>
      <View style={styles.row}>
        {box('carbs', 'Carbs (g)', 'Carbs in grams')}
        {box('fat', 'Fat (g)', 'Fat in grams')}
      </View>
      {(value.goal !== NO_GOAL || !!(value.kcal || value.protein || value.carbs || value.fat)) && (
        <View style={styles.warning}>
          <Txt weight="bold" color={colors.danger}>Before you start</Txt>
          <Txt>See a doctor before a high-protein diet if you have kidney disease, take regular medication or are under 18.</Txt>
          <Txt>Never cut water or electrolytes for a contest. It can be dangerous.</Txt>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 16, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
  wrap: { gap: 8 },
  // A large font puts the boxes under each other.
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  box: { flexGrow: 1, flexBasis: 130, gap: 6 },
  warning: { gap: 6, padding: 14, borderRadius: 14, borderWidth: 2, borderColor: colors.danger, backgroundColor: colors.white },
});
