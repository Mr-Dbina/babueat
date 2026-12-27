import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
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
import { useAccount } from '@/hooks/use-account';
import { useLoad } from '@/hooks/use-load';
import { useSubmit } from '@/hooks/use-submit';
import { LoadingScreen, ProblemScreen } from '@/screens/status';
import { colors, radius } from '@/theme';
import { loadFoods, type Food } from '@/utils/ingredients';
import { targetLine } from '@/utils/macros';
import { problemText } from '@/utils/messages';
import { requestPlan } from '@/utils/plan';
import { draftProblems, MEALS, readDraft, type PlanDraft } from '@/utils/plan-draft';
import { supabase } from '@/utils/supabase';

const savedKey = (householdId: string) => `babueat.plan.${householdId}`;

/** SCR-4: the answers for one plan (US-4). Food at home is saved in the account; the rest is remembered on this phone. */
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
  const navigation = useNavigation();
  const toast = useToast();
  const { active, locate } = useAccount();
  const targets = active && targetLine(active);
  const { busy, error, submit } = useSubmit();
  const [draft, setDraft] = useState(saved);
  const [tried, setTried] = useState(false);
  // The button works again while this screen slides away, and a late tap must not make a second plan (FAIL-6).
  const made = useRef(false);
  const change = (part: Partial<PlanDraft>) => setDraft((now) => ({ ...now, ...part }));
  const found = draftProblems(draft);
  const problems = tried ? found : {};
  const shown = problems.budget ?? problems.meals ?? error;

  function make() {
    setTried(true);
    if (Object.keys(found).length || made.current) return;
    submit('make', async () => {
      // Losing this only means typing the answers again next time.
      await AsyncStorage.setItem(savedKey(householdId), JSON.stringify(draft)).catch(() => {});
      // Only when the user allowed it before. Without a location, the last region stays.
      await locate(false, 4000).catch(() => {});
      await requestPlan(supabase.functions, { household_id: householdId, ...draft });
      made.current = true;
      // The user may have left with Android Back while waiting.
      if (navigation.isFocused()) router.replace('/plan');
      else toast('Your plan is ready.');
    });
  }

  return (
    <View style={styles.page}>
      <Awning />
      <KeyboardAwareScrollView bottomOffset={90} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <View style={styles.heading}>
          <Txt weight="black" size={28} accessibilityRole="header">New plan</Txt>
          <Txt color={colors.mute}>We choose meals that fit your budget. This replaces your current plan.</Txt>
        </View>
        {!!targets && (
          <View accessible style={styles.targets}>
            <Txt weight="black">Your targets for one day</Txt>
            <Txt weight="bold" color={colors.deep}>{targets}</Txt>
            <Txt size={14} color={colors.mute}>A new plan is chosen for its price, not for these. Your plan shows how close each day is, and you can swap in gym meals.</Txt>
          </View>
        )}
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
          <Button label="Make plan" busyLabel="Making your plan…" busy={busy === 'make'} disabled={!!busy} onPress={make} />
          <Txt size={14} color={colors.mute} style={styles.center}>This can take up to 30 seconds.</Txt>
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
  targets: { gap: 4, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
  center: { textAlign: 'center' },
});
