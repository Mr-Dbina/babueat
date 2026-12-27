import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Awning } from '@/components/awning';
import { BudgetInput } from '@/components/budget-input';
import { Button } from '@/components/button';
import { Chips } from '@/components/chips';
import { DayPills } from '@/components/day-pills';
import { Pantry, type PantryItem } from '@/components/pantry';
import { useToast } from '@/components/toast';
import { Txt } from '@/components/txt';
import { useLoad } from '@/hooks/use-load';
import { useSubmit } from '@/hooks/use-submit';
import { LoadingScreen, ProblemScreen } from '@/screens/status';
import { colors, radius } from '@/theme';
import { loadFoods, type Food } from '@/utils/ingredients';
import { problemText } from '@/utils/messages';
import { draftProblems, MEALS, readDraft, type PlanDraft } from '@/utils/plan-draft';
import { supabase } from '@/utils/supabase';

const savedKey = (householdId: string) => `babueat.plan.${householdId}`;

/** SCR-4: the answers for one plan (US-4). Food at home is shared; the rest stays on this phone until a plan exists. */
export function NewPlanScreen({ householdId }: { householdId: string }) {
  const router = useRouter();
  const load = useCallback(async () => {
    const [foods, { data, error }, saved] = await Promise.all([
      loadFoods(),
      supabase.from('pantry_items').select('ingredient_id, qty').eq('household_id', householdId),
      AsyncStorage.getItem(savedKey(householdId)).catch(() => null),
    ]);
    if (error) throw new Error(problemText(error));
    return { foods, pantry: data, saved: readDraft(saved) };
  }, [householdId]);
  const { data, problem, retry } = useLoad(load);

  if (problem) {
    return (
      <ProblemScreen problem={problem} retry={retry}>
        <Button variant="link" label="Back" onPress={() => router.dismissTo('/')} />
      </ProblemScreen>
    );
  }
  if (!data) return <LoadingScreen />;
  return <Form {...data} householdId={householdId} />;
}

function Form({ householdId, foods, pantry, saved }: { householdId: string; foods: Food[]; pantry: PantryItem[]; saved: PlanDraft }) {
  const { bottom } = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { busy, error, submit } = useSubmit();
  const [draft, setDraft] = useState(saved);
  const [tried, setTried] = useState(false);
  const change = (part: Partial<PlanDraft>) => setDraft((now) => ({ ...now, ...part }));
  const found = draftProblems(draft);
  const problems = tried ? found : {};
  const shown = problems.budget ?? problems.meals ?? error;

  function save() {
    setTried(true);
    if (Object.keys(found).length) return;
    submit('save', async () => {
      await AsyncStorage.setItem(savedKey(householdId), JSON.stringify(draft)).catch(() => {
        throw new Error('Your answers were not saved. Try again.');
      });
      toast('Answers saved.');
      router.dismissTo('/');
    });
  }

  return (
    <View style={styles.page}>
      <Awning />
      <KeyboardAwareScrollView bottomOffset={90} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <View style={styles.heading}>
          <Txt weight="black" size={28} accessibilityRole="header">New plan</Txt>
          <Txt color={colors.mute}>BabuEat cannot make meals yet. Your answers will be ready when it can.</Txt>
        </View>
        <BudgetInput
          label="Budget"
          value={draft.budget_centavos}
          min={10000}
          max={500000}
          step={5000}
          onChange={(budget_centavos) => change({ budget_centavos })}
        />
        <View style={styles.card}>
          <DayPills label="Days" value={draft.days} onChange={(days) => change({ days })} />
          <Chips grid label="Meals each day" options={MEALS} value={draft.meals} onChange={(meals) => change({ meals })} error={problems.meals} />
        </View>
        <Pantry householdId={householdId} foods={foods} initial={pantry} />
        <View style={styles.heading}>
          {!!shown && <Txt weight="bold" color={colors.danger} accessibilityLiveRegion="polite" style={styles.center}>{shown}</Txt>}
          <Button label="Save answers" busyLabel="Saving…" busy={busy === 'save'} disabled={!!busy} onPress={save} />
          <Txt size={14} color={colors.mute} style={styles.center}>Budget, days and meals are saved on this phone.</Txt>
        </View>
        <Button variant="link" label="Back" disabled={!!busy} onPress={() => router.dismissTo('/')} />
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 24 },
  heading: { gap: 8 },
  card: { gap: 16, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
  center: { textAlign: 'center' },
});
