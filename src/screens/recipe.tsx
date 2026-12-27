import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Awning } from '@/components/awning';
import { Button } from '@/components/button';
import { Skeleton, SkeletonGroup } from '@/components/skeleton';
import { Stepper } from '@/components/stepper';
import { Txt } from '@/components/txt';
import { useLoad } from '@/hooks/use-load';
import { LoadingScreen, ProblemScreen } from '@/screens/status';
import { colors, radius } from '@/theme';
import { loadFoods } from '@/utils/ingredients';
import { problemText } from '@/utils/messages';
import { mealLabel, requestRecipe, scaleQty } from '@/utils/plan';
import { formatQty } from '@/utils/plan-draft';
import { supabase } from '@/utils/supabase';

async function loadMeal(mealId: string) {
  const [foods, meal] = await Promise.all([
    loadFoods(),
    supabase.from('plan_meals').select('day, meal, dish, ingredients, servings').eq('id', mealId).maybeSingle(),
  ]);
  if (meal.error) throw new Error(problemText(meal.error));
  if (!meal.data) throw new Error(problemText({ code: 'not_found' }));
  return { foods, meal: meal.data };
}

/** SCR-7: one meal, scaled to the people who eat it (US-8). Groq writes the steps the first time, so they come later than the rest. */
export function RecipeScreen({ mealId }: { mealId: string }) {
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  const { data, problem, retry } = useLoad(useCallback(() => loadMeal(mealId), [mealId]));
  const recipe = useLoad(useCallback(() => requestRecipe(supabase.functions, mealId), [mealId]));
  // Null until the user changes it.
  const [chosen, setChosen] = useState<number | null>(null);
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
  const { dish, servings, ingredients } = recipe.data ?? data.meal;
  const people = chosen ?? servings;

  return (
    <View style={styles.page}>
      <Awning />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <View style={styles.heading}>
          <Txt weight="bold" color={colors.mute}>Day {data.meal.day}, {mealLabel(data.meal.meal).toLowerCase()}</Txt>
          <Txt weight="black" size={28} accessibilityRole="header">{dish}</Txt>
        </View>
        <View style={styles.card}>
          <Stepper label="Servings" value={people} min={1} max={12} onChange={setChosen} />
          <Txt size={14} color={colors.mute}>Changing this does not change your grocery list.</Txt>
          <Txt weight="black" size={20} accessibilityRole="header">Ingredients</Txt>
          <View>
            {ingredients.map(({ ingredient_id, qty }, i) => {
              const food = data.foods.find((f) => f.id === ingredient_id);
              return (
                <View key={`${ingredient_id}-${i}`} accessible style={styles.row}>
                  <Txt style={styles.grow}>{food?.name ?? ingredient_id}</Txt>
                  <Txt weight="bold">{food && formatQty(scaleQty(qty, servings, people, food.unit), food.unit)}</Txt>
                </View>
              );
            })}
          </View>
        </View>
        <View style={styles.card}>
          <Txt weight="black" size={20} accessibilityRole="header">Steps</Txt>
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
              <Txt color={colors.mute}>Getting the steps. The first time can take up to 30 seconds.</Txt>
              <SkeletonGroup label="Loading the steps" style={styles.loading}>
                <Skeleton height={20} />
                <Skeleton height={20} />
                <Skeleton width="70%" height={20} />
              </SkeletonGroup>
            </>
          )}
        </View>
        <Txt size={14} color={colors.mute}>The steps are written by AI. Check that meat, fish and eggs are fully cooked, and read the label on packaged food if anyone has an allergy.</Txt>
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
  loading: { gap: 12 },
});
