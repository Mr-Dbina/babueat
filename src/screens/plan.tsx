import { useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Awning } from '@/components/awning';
import { Button } from '@/components/button';
import { EatenProgress, EatenToggle } from '@/components/eaten';
import { GymMeals } from '@/components/gym-meals';
import { Sheet } from '@/components/sheet';
import { ShortfallNote } from '@/components/target-notes';
import { useToast } from '@/components/toast';
import { Txt } from '@/components/txt';
import type { Household } from '@/hooks/use-account';
import { useEaten } from '@/hooks/use-eaten';
import { useLoad } from '@/hooks/use-load';
import { useRefresh } from '@/hooks/use-refresh';
import { useSubmit } from '@/hooks/use-submit';
import { LoadingScreen, NotUpdated, ProblemScreen } from '@/screens/status';
import { colors, radius } from '@/theme';
import { eatenPart, eatenSummary, reasonLines, shortLine, withEaten } from '@/utils/eaten';
import { loadFoods, loadOfficialPrices, type Food } from '@/utils/ingredients';
import { addMacros, dayLines, macroLine } from '@/utils/macros';
import { problemText } from '@/utils/messages';
import { formatPeso } from '@/utils/money';
import { budgetLine, mealLabel, mealsByDay, requestPlan } from '@/utils/plan';
import { formatQty } from '@/utils/plan-draft';
import { supabase } from '@/utils/supabase';
import { choosePrice, type Amount, type HouseholdPrice, type OfficialPrice } from '../../supabase/functions/_shared/budget.ts';
import { dayMatch, hasTargets, type DayMatch } from '../../supabase/functions/_shared/match.ts';

async function loadPlan(householdId: string) {
  const plan = await supabase.from('plans').select('id, budget_centavos, days, total_centavos')
    .eq('household_id', householdId).eq('status', 'current').maybeSingle();
  if (plan.error) throw new Error(problemText(plan.error));
  if (!plan.data) return null;
  const meals = await supabase.from('plan_meals').select('id, day, meal, dish, ingredients, servings, dish_id, is_cut, eaten_at').eq('plan_id', plan.data.id);
  if (meals.error) throw new Error(problemText(meals.error));
  return { ...plan.data, meals: meals.data };
}
type Plan = NonNullable<Awaited<ReturnType<typeof loadPlan>>>;

type Prices = { official: OfficialPrice[]; own: HouseholdPrice[]; pantry: Amount[] };
/** Only for the reason of a shortfall: whether more food would pass the budget. */
async function loadPrices(householdId: string): Promise<Prices> {
  const [official, own, pantry] = await Promise.all([
    loadOfficialPrices(),
    supabase.from('household_prices').select('ingredient_id, region, price_centavos, price_qty, paid_on').eq('household_id', householdId),
    supabase.from('pantry_items').select('ingredient_id, qty').eq('household_id', householdId),
  ]);
  if (own.error) throw new Error(problemText(own.error));
  if (pantry.error) throw new Error(problemText(pantry.error));
  return { official, own: own.data, pantry: pantry.data };
}

/** SCR-5: the current plan against its budget (US-4, US-5), with a swap for each meal (US-6), the targets and what is eaten (US-13). */
export function PlanScreen({ household }: { household: Household }) {
  const householdId = household.id;
  const matching = hasTargets(household);
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  const load = useCallback(async () => {
    const [foods, plan, prices] = await Promise.all([loadFoods(), loadPlan(householdId), matching ? loadPrices(householdId) : null]);
    return { foods, plan, prices };
  }, [householdId, matching]);
  const { data, problem, stale, retry, reload, setData } = useLoad(load);
  // A price saved on the grocery screen changes the total here.
  useRefresh(reload);
  const back = <Button variant="link" label="Back" onPress={() => router.dismissTo('/')} />;

  if (problem) return <ProblemScreen problem={problem} retry={retry}>{back}</ProblemScreen>;
  if (!data) return <LoadingScreen />;
  return (
    <View style={styles.page}>
      <Awning />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <Txt weight="black" size={28} accessibilityRole="header">Your plan</Txt>
        {stale && <NotUpdated />}
        {data.plan ? (
          <Result
            household={household}
            foods={data.foods}
            plan={data.plan}
            prices={data.prices}
            onPlan={(change) => setData((now) => ({ ...now, plan: now.plan && change(now.plan) }))}
            reload={reload}
          />
        ) : (
          <View style={styles.card}>
            <Txt color={colors.mute}>You have no plan yet.</Txt>
            <Button label="New plan" onPress={() => router.replace('/new-plan')} />
          </View>
        )}
        {back}
      </ScrollView>
    </View>
  );
}

type ResultProps = {
  household: Household; foods: Food[]; plan: Plan; /** Null without targets. */ prices: Prices | null;
  onPlan: (change: (now: Plan) => Plan) => void; reload: () => void;
};

function Result({ household, foods, plan, prices, onPlan, reload }: ResultProps) {
  const router = useRouter();
  const toast = useToast();
  const { busy, error, submit } = useSubmit();
  const [chosen, setChosen] = useState<Plan['meals'][number] | null>(null);
  const [asking, setAsking] = useState(false);
  const [picking, setPicking] = useState(false);
  const { short, text } = budgetLine(plan.total_centavos, plan.budget_centavos);
  const byId = new Map(foods.map((f) => [f.id, f]));
  const { pending, mark } = useEaten(
    (id, eaten_at) => onPlan((now) => ({ ...now, meals: now.meals.map((m) => (m.id === id ? { ...m, eaten_at } : m)) })), reload,
  );
  const matches = useMemo(() => {
    if (!prices) return null;
    const priced = foods.map((f) => ({ ...f, price: choosePrice(f, household.region, prices.official, prices.own) }));
    const context = { foods: priced, pantry: prices.pantry, budget_centavos: plan.budget_centavos, targets: household, people: plan.meals[0]?.servings ?? 1 };
    return new Map([...new Set(plan.meals.map((m) => m.day))].map((day) => [day, dayMatch(day, plan.meals, context)]));
  }, [foods, household, plan, prices]);

  function swap(id: string, gym?: { dish_id: string; is_cut: boolean }) {
    setAsking(false);
    setPicking(false);
    submit(id, async () => {
      await requestPlan(supabase.functions, { swap_meal_id: id, ...gym });
      const next = await loadPlan(household.id).catch(() => null);
      if (!next) throw new Error('The meal was swapped, but this screen could not update. Go back and open the plan again.');
      onPlan(() => next);
      toast('Meal swapped.');
    });
  }

  return (
    <>
      <View style={styles.card}>
        <Txt weight="black" size={36} maxFontSizeMultiplier={1.4}>{formatPeso(plan.total_centavos)}</Txt>
        <Txt color={colors.mute}>
          to buy everything, from a budget of {formatPeso(plan.budget_centavos)} for {plan.days} {plan.days === 1 ? 'day' : 'days'}
        </Txt>
        <Txt weight="black" size={20} color={short ? colors.danger : colors.deep} accessibilityLiveRegion="polite">{text}</Txt>
        {short && <Txt color={colors.mute}>This is the closest safe plan we found. Add to the budget, or swap a meal for a cheaper one.</Txt>}
        <Button label="Grocery list" disabled={!!busy} onPress={() => router.navigate('/groceries')} />
      </View>
      {mealsByDay(withEaten(plan.meals, pending)).map(({ day, meals }) => (
        <View key={day} style={styles.card}>
          <Txt weight="black" size={20} accessibilityRole="header">Day {day}</Txt>
          <DayMacros meals={meals} foods={foods} household={household} match={matches?.get(day) ?? null} plan={plan} />
          {meals.map((meal, i) => (
            <View key={meal.id} style={[styles.meal, i > 0 && styles.line]}>
              <Txt size={14} weight="bold" color={colors.mute}>{mealLabel(meal.meal)}</Txt>
              <Txt weight="bold" size={18}>{meal.dish}</Txt>
              {!!meal.dish_id && <Txt size={14} weight="bold" color={colors.deep}>{meal.is_cut ? 'Gym meal, cut version' : 'Gym meal'}</Txt>}
              <Txt size={14} weight="bold" color={colors.mute}>{macroLine(addMacros([meal], foods))}</Txt>
              <Txt size={14} color={colors.mute}>
                {meal.ingredients.map(({ ingredient_id, qty }) => {
                  const food = byId.get(ingredient_id);
                  return food ? `${food.name} ${formatQty(qty, food.unit)}` : ingredient_id;
                }).join(' · ')}
              </Txt>
              <EatenToggle dish={meal.dish} eaten={meal.eaten} disabled={!!busy} onChange={(eaten) => mark(meal, eaten)} />
              {!!error && chosen?.id === meal.id && (
                <Txt weight="bold" color={colors.danger} accessibilityLiveRegion="polite">{error}</Txt>
              )}
              <View style={styles.actions}>
                <View style={styles.action}>
                  <Button
                    variant="light"
                    label="View recipe"
                    disabled={!!busy}
                    onPress={() => router.navigate({ pathname: '/recipe', params: { meal: meal.id } })}
                  />
                </View>
                <View style={styles.action}>
                  <Button
                    variant="light"
                    label="Swap meal"
                    busyLabel="Swapping…"
                    busy={busy === meal.id}
                    disabled={!!busy}
                    onPress={() => {
                      setChosen(meal);
                      setAsking(true);
                    }}
                  />
                </View>
              </View>
            </View>
          ))}
        </View>
      ))}
      <Txt size={14} color={colors.mute}>Read the label on packaged food if anyone has an allergy. Makers change their ingredients.</Txt>
      <Sheet visible={asking} onClose={() => setAsking(false)} title="Swap this meal?">
        <Txt color={colors.mute} style={styles.note}>
          {chosen?.dish ?? 'This meal'} will be replaced. A new meal from AI uses one of today’s 10 requests. A gym meal does not.
        </Txt>
        <Button label="Get a new meal from AI" disabled={!asking} onPress={() => chosen && swap(chosen.id)} />
        <Button
          variant="light"
          label="Pick a gym meal"
          disabled={!asking}
          onPress={() => {
            setAsking(false);
            setPicking(true);
          }}
        />
        <Button variant="link" label="Keep it" onPress={() => setAsking(false)} />
      </Sheet>
      <GymMeals
        household={household}
        foods={foods}
        visible={picking}
        onClose={() => setPicking(false)}
        onPick={(dish, is_cut) => chosen && swap(chosen.id, { dish_id: dish.id, is_cut })}
      />
    </>
  );
}

type DayProps = { meals: ReturnType<typeof withEaten<Plan['meals'][number]>>; foods: Food[]; household: Household; match: DayMatch | null; plan: Plan };

/** What one person eats that day against the share of the targets for these meals, why it misses them, and what is eaten. */
function DayMacros({ meals, foods, household, match, plan }: DayProps) {
  const total = addMacros(meals, foods);
  const targets = match?.targets ?? household;
  return (
    <>
      <View accessible style={styles.macros}>
        {match && match.share < 100 && (
          <Txt size={14} color={colors.mute} style={styles.full}>Targets for these meals: {match.share}% of your day.</Txt>
        )}
        {dayLines(total, targets).map(({ label, text }) => (
          <View key={label} style={styles.macro}>
            <Txt size={14} color={colors.mute}>{label}</Txt>
            <Txt weight="bold">{text}</Txt>
          </View>
        ))}
        {total.atLeast && !match?.short?.reasons.includes('unknown') && (
          <Txt size={14} color={colors.mute}>Some food has no nutrition numbers yet, so the real totals are higher.</Txt>
        )}
      </View>
      {match?.short && <ShortfallNote title={shortLine(match.short)} reasons={reasonLines(match.short.reasons, plan.total_centavos, plan.budget_centavos)} />}
      <EatenProgress text={eatenSummary(meals, foods, targets)} part={eatenPart(meals, foods, targets)} />
    </>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 24 },
  card: { gap: 12, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
  meal: { gap: 6 },
  // A large font puts the buttons under each other, before a word has to break.
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingTop: 6 },
  action: { flexGrow: 1 },
  note: { paddingHorizontal: 4 },
  // Two in a row, and one in a row with a large font.
  macros: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, padding: 12, borderRadius: 14, backgroundColor: colors.white },
  macro: { flexGrow: 1, flexBasis: 130 },
  full: { width: '100%' },
  line: { paddingTop: 16, borderTopWidth: 1, borderColor: colors.line },
});
