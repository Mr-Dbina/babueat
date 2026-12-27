import { Redirect } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Awning } from '@/components/awning';
import { BudgetInput } from '@/components/budget-input';
import { Button } from '@/components/button';
import { Chips } from '@/components/chips';
import { DayPills } from '@/components/day-pills';
import { DecisionSheet } from '@/components/decision-sheet';
import { EatenProgress, EatenToggle } from '@/components/eaten';
import { GymMealRow } from '@/components/gym-meals';
import { Select } from '@/components/select';
import { Skeleton, SkeletonGroup } from '@/components/skeleton';
import { Stepper } from '@/components/stepper';
import { ShortfallNote, TargetShare } from '@/components/target-notes';
import { useToast } from '@/components/toast';
import { Txt } from '@/components/txt';
import { colors, radius } from '@/theme';
import { equipmentLines, reasonLines, shortLine } from '@/utils/eaten';
import { MEALS } from '@/utils/plan-draft';

// Development only: shows every control once, with sample choices, so UI-1 to UI-7 can be checked on a phone.
const TARGETS = { target_kcal: 2500, target_protein_g: 156, target_carbs_g: 300, target_fat_g: 75 };
const REGIONS = [{ value: 'NCR', label: 'Metro Manila' }, { value: 'BICOL', label: 'Bicol' }];
const FOODS = ['Ampalaya', 'Bangus', 'Calamansi', 'Eggplant', 'Galunggong', 'Kangkong', 'Malunggay', 'Monggo', 'Okra', 'Pechay', 'Sayote', 'Tilapia']
  .map((label) => ({ value: label.toLowerCase(), label }));

export default function ControlsScreen() {
  const { bottom } = useSafeAreaInsets();
  const toast = useToast();
  const [region, setRegion] = useState<string | null>('BICOL');
  const [food, setFood] = useState<string | null>(null);
  const [appliances, setAppliances] = useState(['stove']);
  const [days, setDays] = useState(3);
  const [people, setPeople] = useState(2);
  const [budget, setBudget] = useState(123450);
  const [asking, setAsking] = useState(false);
  const [meals, setMeals] = useState(['breakfast', 'lunch', 'dinner']);
  const [eaten, setEaten] = useState(false);
  if (!__DEV__) return <Redirect href="/" />;

  return (
    <View style={styles.page}>
      <Awning />
      <KeyboardAwareScrollView bottomOffset={90} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: bottom + 90 }]}>
        <Txt weight="black" size={28} accessibilityRole="header">Controls</Txt>
        <BudgetInput label="Budget" value={budget} min={10000} max={500000} step={5000} onChange={setBudget} />
        <DayPills label="Days" value={days} onChange={setDays} />
        <Stepper label="People" value={people} min={1} max={12} onChange={setPeople} />
        <Select label="Region" options={REGIONS} value={region} onChange={setRegion} />
        <Select label="Food you dislike" options={FOODS} value={food} onChange={setFood} />
        <Chips
          label="Appliances"
          value={appliances}
          onChange={setAppliances}
          options={[
            { value: 'stove', label: 'Stove', icon: 'stove' },
            { value: 'rice-cooker', label: 'Rice cooker', icon: 'rice' },
            { value: 'induction-cooker', label: 'Induction cooker', icon: 'pot-steam-outline' },
            { value: 'baking-oven', label: 'Oven', icon: 'stove' },
            { value: 'oven', label: 'Oven toaster', icon: 'toaster-oven' },
          ]}
        />
        <Chips grid label="Meals each day" options={MEALS} value={meals} onChange={setMeals} />
        <TargetShare targets={TARGETS} meals={meals} />
        <View style={styles.card}>
          <ShortfallNote
            title={shortLine({ kcal: -310, protein_g: 15, reasons: [] })}
            reasons={reasonLines(['budget', 'unknown'], 39820, 40000)}
          />
          <EatenProgress
            text={`${eaten ? 1 : 0} of 3 meals eaten: ${eaten ? 620 : 0} of 2,250 kcal · ${eaten ? 40 : 0} of 140 g protein`}
            part={eaten ? 620 / 2250 : 0}
          />
          <EatenToggle dish="Chicken tinola" eaten={eaten} onChange={setEaten} />
        </View>
        <View style={styles.card}>
          <GymMealRow name="Chicken tinola" line="620 kcal · 45 g protein · 30 min" hasCut={false} why={[]} onPress={() => toast('Chicken tinola.')} />
          <GymMealRow
            name="Beef bistek"
            line="610 kcal · 42 g protein · 25 min"
            hasCut
            why={equipmentLines([['stove', 'induction-cooker', 'charcoal']])}
            onPress={() => {}}
          />
        </View>
        <Button label="Start a new plan" onPress={() => setAsking(true)} />
        <Button variant="light" label="Show a short message" onPress={() => toast('Plan saved.')} />
        <SkeletonGroup label="Loading meals" style={styles.card}>
          <Skeleton height={120} borderRadius={12} />
          <Skeleton width="70%" height={20} />
          <Skeleton width="40%" />
        </SkeletonGroup>
      </KeyboardAwareScrollView>
      <DecisionSheet
        visible={asking}
        title="Replace this plan?"
        message="Your current plan and grocery list will be replaced."
        confirmLabel="Replace plan"
        cancelLabel="Keep my plan"
        onConfirm={() => {
          setAsking(false);
          toast('Plan replaced.');
        }}
        onCancel={() => setAsking(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 24 },
  card: { gap: 12, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
});
