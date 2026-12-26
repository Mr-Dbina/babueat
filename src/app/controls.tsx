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
import { Select } from '@/components/select';
import { Skeleton, SkeletonGroup } from '@/components/skeleton';
import { Stepper } from '@/components/stepper';
import { useToast } from '@/components/toast';
import { Txt } from '@/components/txt';
import { colors, radius } from '@/theme';

// Development only: shows every control once, with sample choices, so UI-1 to UI-7 can be checked on a phone.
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
            { value: 'fridge', label: 'Refrigerator', icon: 'fridge-outline' },
            { value: 'oven', label: 'Oven toaster', icon: 'toaster-oven' },
          ]}
        />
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
