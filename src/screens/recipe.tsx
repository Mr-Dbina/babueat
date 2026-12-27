import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Awning } from '@/components/awning';
import { Button } from '@/components/button';
import { EatenToggle } from '@/components/eaten';
import { Press } from '@/components/press';
import { Skeleton, SkeletonGroup } from '@/components/skeleton';
import { useToast } from '@/components/toast';
import { Txt } from '@/components/txt';
import { useAccount } from '@/hooks/use-account';
import { useEaten } from '@/hooks/use-eaten';
import { useLoad } from '@/hooks/use-load';
import { useSubmit } from '@/hooks/use-submit';
import { LoadingScreen, NotUpdated, ProblemScreen } from '@/screens/status';
import { colors, radius } from '@/theme';
import { equipmentLines, withEaten } from '@/utils/eaten';
import { loadFoods } from '@/utils/ingredients';
import { addMacros, fiberLine, macroLine } from '@/utils/macros';
import { problemText } from '@/utils/messages';
import { mealLabel, requestPlan, requestRecipe } from '@/utils/plan';
import { formatQty } from '@/utils/plan-draft';
import { supabase } from '@/utils/supabase';
import { missingEquipment } from '../../supabase/functions/_shared/dish.ts';

async function loadMeal(mealId: string) {
  const [foods, meal] = await Promise.all([
    loadFoods(),
    supabase.from('plan_meals').select('id, day, meal, dish, ingredients, servings, dish_id, is_cut, eaten_at').eq('id', mealId).maybeSingle(),
  ]);
  if (meal.error) throw new Error(problemText(meal.error));
  if (!meal.data) throw new Error(problemText({ code: 'not_found' }));
  const { dish_id } = meal.data;
  if (!dish_id) return { foods, meal: meal.data, gym: null };
  const gym = await supabase.from('dishes').select('id, cut_note, equipment').eq('id', dish_id).single();
  if (gym.error) throw new Error(problemText(gym.error));
  return { foods, meal: meal.data, gym: gym.data };
}

/** SCR-7: one meal, with its amounts and steps (US-8). Groq writes the steps the first time, so they come later than the rest. */
export function RecipeScreen({ mealId }: { mealId: string }) {
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  const toast = useToast();
  const { busy, error, submit } = useSubmit();
  const { active } = useAccount();
  const { data, problem, stale, retry, reload, setData } = useLoad(useCallback(() => loadMeal(mealId), [mealId]));
  const { pending, mark } = useEaten((_, eaten_at) => setData((now) => ({ ...now, meal: { ...now.meal, eaten_at } })), reload);
  const recipe = useLoad(useCallback(() => requestRecipe(supabase.functions, mealId), [mealId]));
  const back = <Button variant="link" label="Back to plan" onPress={() => router.dismissTo('/plan')} />;

  if (problem) {
    return (
      <ProblemScreen
        problem={problem}
        retry={() => {
          retry();
          if (recipe.problem) recipe.retry();
        }}
      >
        {back}
      </ProblemScreen>
    );
  }
  if (!data) return <LoadingScreen />;
  // The steps belong to the dish that came with them, in case someone swapped the meal a moment ago.
  // Changing the version of a gym meal keeps its dish and steps, and changes the amounts.
  const { gym } = data;
  const { dish, servings, ingredients } = gym && (!recipe.data || recipe.data.dish === data.meal.dish) ? data.meal : recipe.data ?? data.meal;
  const [{ eaten }] = withEaten([data.meal], pending);
  const missing = gym && active ? equipmentLines(missingEquipment(gym, active.appliances)) : [];
  const total = addMacros([{ ingredients, servings }], data.foods);

  function change(dish_id: string, is_cut: boolean) {
    submit(is_cut ? 'cut' : 'regular', async () => {
      await requestPlan(supabase.functions, { swap_meal_id: mealId, dish_id, is_cut });
      reload();
      toast(is_cut ? 'Changed to the cut version.' : 'Changed to the regular version.');
    });
  }

  return (
    <View style={styles.page}>
      <Awning />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <View style={styles.heading}>
          <Txt weight="bold" color={colors.mute}>Day {data.meal.day}, {mealLabel(data.meal.meal).toLowerCase()}</Txt>
          <Txt weight="black" size={28} accessibilityRole="header">{dish}</Txt>
          {!!gym && <Txt weight="bold" color={colors.deep} style={styles.tag}>Gym meal</Txt>}
        </View>
        {stale && <NotUpdated />}
        <EatenToggle dish={data.meal.dish} eaten={eaten} disabled={!!busy} onChange={(next) => mark(data.meal, next)} />
        <View style={styles.card}>
          <Txt weight="black" size={20} accessibilityRole="header">Nutrition for one person</Txt>
          <Txt weight="bold" color={colors.deep}>{macroLine(total)}</Txt>
          <Txt color={colors.mute}>{fiberLine(total)}</Txt>
          {!!gym?.cut_note && (
            <>
              <View style={styles.versions} accessibilityRole="radiogroup" accessibilityLabel="Version">
                {[false, true].map((cut) => {
                  const on = data.meal.is_cut === cut;
                  return (
                    <Press
                      key={String(cut)}
                      disabled={!!busy}
                      onPress={() => !on && change(gym.id, cut)}
                      accessibilityRole="radio"
                      accessibilityLabel={cut ? `Cut version. ${gym.cut_note}` : 'Regular version'}
                      accessibilityState={{ checked: on, disabled: !!busy }}
                      style={[styles.version, on && styles.on]}
                    >
                      <Txt weight="bold" color={on ? colors.white : colors.ink} style={styles.center}>
                        {busy === (cut ? 'cut' : 'regular') ? 'Changing…' : cut ? 'Cut' : 'Regular'}
                      </Txt>
                    </Press>
                  );
                })}
              </View>
              <Txt size={14} color={colors.mute}>Cut version: {gym.cut_note} Changing it adds up your groceries again and clears Eaten.</Txt>
              {!!error && <Txt weight="bold" color={colors.danger} accessibilityLiveRegion="polite">{error}</Txt>}
            </>
          )}
        </View>
        <View style={styles.card}>
          <Txt weight="black" size={20} accessibilityRole="header">Ingredients</Txt>
          {servings > 1 && <Txt size={14} color={colors.mute}>This older plan is for {servings} people.</Txt>}
          <Txt size={14} color={colors.mute}>Amounts are uncooked, without bone, shell or peel.{gym ? ' 100 g of cooked rice is about 36 g uncooked.' : ''}</Txt>
          <View>
            {ingredients.map(({ ingredient_id, qty }, i) => {
              const food = data.foods.find((f) => f.id === ingredient_id);
              return (
                <View key={`${ingredient_id}-${i}`} accessible style={styles.row}>
                  <Txt style={styles.grow}>{food?.name ?? ingredient_id}</Txt>
                  <Txt weight="bold">{food && formatQty(qty, food.unit)}</Txt>
                </View>
              );
            })}
          </View>
        </View>
        <View style={styles.card}>
          <Txt weight="black" size={20} accessibilityRole="header">Steps</Txt>
          {!!gym && !missing.length && equipmentLines(gym.equipment).map((line) => <Txt key={line} size={14} color={colors.mute}>{line}</Txt>)}
          {missing.map((line) => <Txt key={line} weight="bold" color={colors.danger}>{line}. It is not in your setup.</Txt>)}
          {recipe.data ? recipe.data.steps.map((step, i) => (
            <View key={i} accessible style={styles.step}>
              <Txt weight="black" size={20} color={colors.deep} style={styles.number}>{i + 1}</Txt>
              <Txt style={styles.grow}>{step}</Txt>
            </View>
          )) : recipe.problem ? (
            <>
              <Txt weight="bold" color={colors.danger} accessibilityLiveRegion="polite">{recipe.problem}</Txt>
              <Button label="Try again" onPress={recipe.retry} />
            </>
          ) : (
            <>
              <Txt color={colors.mute}>Getting the steps.{gym ? '' : ' The first time can take up to 30 seconds.'}</Txt>
              <SkeletonGroup label="Loading the steps" style={styles.loading}>
                <Skeleton height={20} />
                <Skeleton height={20} />
                <Skeleton width="70%" height={20} />
              </SkeletonGroup>
            </>
          )}
        </View>
        <Txt size={14} color={colors.mute}>{gym ? 'The steps come from a gym meal guide.' : 'The steps are written by AI.'} Check that meat, fish and eggs are fully cooked, and read the label on packaged food if anyone has an allergy.</Txt>
        {back}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 24 },
  heading: { gap: 4 },
  card: { gap: 12, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, borderTopWidth: 1, borderColor: colors.line },
  grow: { flex: 1 },
  step: { flexDirection: 'row', gap: 12 },
  number: { minWidth: 24 },
  tag: { alignSelf: 'flex-start', paddingVertical: 4, paddingHorizontal: 12, borderRadius: radius.pill, overflow: 'hidden', backgroundColor: colors.paper },
  versions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  version: {
    flexGrow: 1, flexBasis: 120, alignItems: 'center', justifyContent: 'center', minHeight: 48, paddingVertical: 8, paddingHorizontal: 14,
    borderRadius: radius.pill, borderWidth: 2, borderColor: colors.outline, backgroundColor: colors.white,
  },
  on: { backgroundColor: colors.deep, borderColor: colors.deep },
  center: { textAlign: 'center' },
  loading: { gap: 12 },
});
