import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AddFood, NOT_LISTED } from '@/components/add-food';
import { Awning } from '@/components/awning';
import { Button } from '@/components/button';
import { Press } from '@/components/press';
import { PriceSheet, type PriceDetails } from '@/components/price-sheet';
import { Select } from '@/components/select';
import { useToast } from '@/components/toast';
import { Txt } from '@/components/txt';
import { useLoad } from '@/hooks/use-load';
import { useRefresh } from '@/hooks/use-refresh';
import { LoadingScreen, NotUpdated, ProblemScreen } from '@/screens/status';
import { colors, radius } from '@/theme';
import type { Database } from '@/types/database';
import { formatDate, groupGroceries, priceLine, withPending } from '@/utils/groceries';
import { loadFoods, loadOfficialPrices, type Food } from '@/utils/ingredients';
import { problemText } from '@/utils/messages';
import { formatPeso } from '@/utils/money';
import { budgetLine } from '@/utils/plan';
import { formatQty } from '@/utils/plan-draft';
import { supabase } from '@/utils/supabase';
import { choosePrice, OWN_PRICE, planCost, type Region } from '../../supabase/functions/_shared/budget.ts';

const TICK_WAIT = 10_000;

const loadCatalog = async () => {
  const [foods, official] = await Promise.all([loadFoods(), loadOfficialPrices()]);
  return { foods, official };
};

type GroceryItem = Omit<Database['public']['Tables']['grocery_items']['Row'], 'plan_id' | 'household_id'>;

async function loadList(householdId: string) {
  const [plan, own] = await Promise.all([
    supabase.from('plans').select('id, budget_centavos, total_centavos').eq('household_id', householdId).eq('status', 'current').maybeSingle(),
    supabase.from('household_prices').select('ingredient_id, region, price_centavos, price_qty, paid_on').eq('household_id', householdId),
  ]);
  if (plan.error) throw new Error(problemText(plan.error));
  if (own.error) throw new Error(problemText(own.error));
  if (!plan.data) return { plan: null, items: [] as GroceryItem[], own: own.data, meals: [], pantry: [] };
  const [items, meals, pantry] = await Promise.all([
    supabase.from('grocery_items').select('ingredient_id, buy_qty, cost_centavos, price_label, price_date, ticked').eq('plan_id', plan.data.id),
    supabase.from('plan_meals').select('dish, ingredients').eq('plan_id', plan.data.id),
    supabase.from('pantry_items').select('ingredient_id, qty').eq('household_id', householdId),
  ]);
  if (items.error) throw new Error(problemText(items.error));
  if (meals.error) throw new Error(problemText(meals.error));
  if (pantry.error) throw new Error(problemText(pantry.error));
  return { plan: plan.data, items: items.data, own: own.data, meals: meals.data, pantry: pantry.data };
}

/** Throws the text to show when the tick was not saved. */
async function saveTick(plan_id: string, ingredient_id: string, ticked: boolean) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TICK_WAIT);
  const { data, error } = await supabase.from('grocery_items').update({ ticked }).eq('plan_id', plan_id).eq('ingredient_id', ingredient_id)
    .select('ingredient_id').abortSignal(stop.signal);
  clearTimeout(timer);
  if (error) throw new Error(problemText(stop.signal.aborted ? { name: 'AuthRetryableFetchError' } : error));
  if (!data.length) throw new Error('The grocery list changed. This is the new one.');
}

/** SCR-6: what to buy and where, with ticks (US-7) and the source of every price (US-9). */
export function GroceriesScreen({ householdId, region }: { householdId: string; region: Region }) {
  const router = useRouter();
  const toast = useToast();
  const { bottom } = useSafeAreaInsets();
  const catalog = useLoad(loadCatalog);
  const list = useLoad(useCallback(() => loadList(householdId), [householdId]));
  const { reload, setData } = list;
  useRefresh(reload);
  // Taps on their way to the server. They show at once, and disappear from here when saved or refused.
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [details, setDetails] = useState<PriceDetails | null>(null);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);

  const back = <Button variant="link" label="Back to plan" onPress={() => router.dismissTo('/plan')} />;
  const problem = catalog.problem ?? list.problem;
  if (problem) {
    return (
      <ProblemScreen
        problem={problem}
        retry={() => {
          if (catalog.problem) catalog.retry();
          if (list.problem) list.retry();
        }}
      >
        {back}
      </ProblemScreen>
    );
  }
  if (!catalog.data || !list.data) return <LoadingScreen />;

  const { foods, official } = catalog.data;
  const { plan, own } = list.data;
  const items = withPending(list.data.items, pending);
  const groups = groupGroceries(items, foods);
  const priceOf = (food: Food) => choosePrice(food, region, official, own);
  // A gym meal may use food without a price. It is not in the saved list, so it is worked out here.
  const withPrices = foods.map((f) => ({ ...f, price: priceOf(f) }));
  const known = list.data.meals.map((m) => ({ ...m, ingredients: m.ingredients.filter((i) => foods.some((f) => f.id === i.ingredient_id)) }));
  const noPrice = planCost(known, withPrices, list.data.pantry, 0).unpriced
    .flatMap(({ ingredient_id, qty }) => foods.filter((f) => f.id === ingredient_id).map((food) => ({ food, qty })));
  // Own foods and foods that no report covers. Those with a price are shown, and the rest are in the search.
  const unofficial = foods.filter((f) => !official.some((o) => o.ingredient_id === f.id));
  const listed = unofficial.filter((f) => (f.household_id !== null || priceOf(f)) &&
    !items.some((i) => i.ingredient_id === f.id) && !noPrice.some((n) => n.food.id === f.id));
  const unpriced = unofficial.filter((f) => !priceOf(f));

  async function tick(planId: string, id: string, ticked: boolean) {
    if (id in pending) return;
    setPending((now) => ({ ...now, [id]: ticked }));
    try {
      await saveTick(planId, id, ticked);
      setData((now) => ({ ...now, items: now.items.map((i) => (i.ingredient_id === id ? { ...i, ticked } : i)) }));
    } catch (e) {
      toast(e instanceof Error ? e.message : problemText(e));
    }
    setPending(({ [id]: _, ...rest }) => rest);
    // It also replaces a reload that started before this tick was saved.
    reload();
  }

  function showPrice(food: Food) {
    const price = priceOf(food);
    const source = official.find((o) => o.ingredient_id === food.id && !price?.label.startsWith(OWN_PRICE) &&
      o.price_centavos === price?.price_centavos && o.report_date === price?.date);
    setDetails({ food, price, source: source ?? null });
    setOpen(true);
  }

  return (
    <View style={styles.page}>
      <Awning />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <Txt weight="black" size={28} accessibilityRole="header">Grocery list</Txt>
        {list.stale && <NotUpdated />}
        {plan ? (
          <View style={styles.card}>
            <Txt weight="black" size={36} maxFontSizeMultiplier={1.4} accessibilityLiveRegion="polite">{formatPeso(plan.total_centavos)}</Txt>
            <Txt color={colors.mute}>
              {budgetLine(plan.total_centavos, plan.budget_centavos).text} from a budget of {formatPeso(plan.budget_centavos)}
            </Txt>
            {noPrice.length > 0 && <Txt weight="bold" color={colors.danger}>Not in this total: {noPrice.length} {noPrice.length === 1 ? 'food' : 'foods'} without a price.</Txt>}
            <Txt weight="bold" color={colors.deep}>
              {items.length || noPrice.length ? `${items.filter((i) => i.ticked).length} of ${items.length} bought` : 'Nothing to buy. You have everything at home.'}
            </Txt>
          </View>
        ) : (
          <View style={styles.card}>
            <Txt color={colors.mute}>You have no plan yet, so there is nothing to buy.</Txt>
            <Button label="New plan" onPress={() => router.replace('/new-plan')} />
          </View>
        )}
        {plan && groups.map(({ market, label, rows }) => (
          <View key={market} style={styles.card}>
            <Txt weight="black" size={20} accessibilityRole="header">{label}</Txt>
            <View>
              {rows.map(({ item, food }) => {
                const amount = formatQty(item.buy_qty, food.unit);
                return (
                  <View key={food.id} style={styles.row}>
                    <Press
                      onPress={() => tick(plan.id, food.id, !item.ticked)}
                      accessibilityRole="checkbox"
                      accessibilityLabel={`${food.name}, ${amount}`}
                      accessibilityState={{ checked: item.ticked, busy: food.id in pending }}
                      style={styles.tick}
                    >
                      <MaterialCommunityIcons
                        name={item.ticked ? 'check-circle' : 'checkbox-blank-circle-outline'}
                        size={28}
                        color={item.ticked ? colors.leaf : colors.outline}
                      />
                      <View style={styles.grow}>
                        <Txt weight="bold" style={item.ticked && styles.bought}>{food.name}</Txt>
                        <Txt size={14} color={colors.mute}>{amount}</Txt>
                      </View>
                    </Press>
                    <Press
                      onPress={() => showPrice(food)}
                      accessibilityLabel={`Price of ${food.name}: ${formatPeso(item.cost_centavos)}, ${item.price_label}, ${formatDate(item.price_date)}`}
                      accessibilityHint="Shows where the price came from, and lets you enter yours"
                      style={styles.price}
                    >
                      <Txt weight="bold" style={styles.right}>{formatPeso(item.cost_centavos)}</Txt>
                      <Txt size={12} color={colors.mute} style={[styles.right, styles.link]}>{item.price_label}</Txt>
                      <Txt size={12} color={colors.mute} style={styles.right}>{formatDate(item.price_date)}</Txt>
                    </Press>
                  </View>
                );
              })}
            </View>
          </View>
        ))}
        {plan && noPrice.length > 0 && (
          <View style={styles.card}>
            <Txt weight="black" size={20} accessibilityRole="header">Also buy, price not known</Txt>
            <Txt color={colors.mute}>A gym meal uses these. Add the price you paid to count them in the total.</Txt>
            <View>
              {noPrice.map(({ food, qty }) => (
                <Press
                  key={food.id}
                  onPress={() => showPrice(food)}
                  accessibilityLabel={`${food.name}, ${formatQty(qty, food.unit)}: add a price`}
                  style={[styles.row, styles.unpriced]}
                >
                  <View style={styles.grow}>
                    <Txt weight="bold">{food.name}</Txt>
                    <Txt size={14} color={colors.mute}>{formatQty(qty, food.unit)}</Txt>
                  </View>
                  <Txt size={14} color={colors.deep} weight="bold" style={styles.link}>Add a price</Txt>
                </Press>
              ))}
            </View>
          </View>
        )}
        <View style={styles.card}>
          <Txt weight="black" size={20} accessibilityRole="header">Foods without an official price</Txt>
          <Txt color={colors.mute}>New plans use these only after you add the price you paid.</Txt>
          <Select
            label="Add a price"
            placeholder="Choose a food"
            options={[...unpriced.map((f) => ({ value: f.id, label: f.name })), NOT_LISTED]}
            value={null}
            onChange={(id) => {
              if (id === NOT_LISTED.value) return setAdding(true);
              const chosen = foods.find((f) => f.id === id);
              if (chosen) showPrice(chosen);
            }}
          />
          <View>
            {listed.map((food) => {
              const price = priceOf(food);
              return (
                <Press
                  key={food.id}
                  onPress={() => showPrice(food)}
                  accessibilityLabel={`${food.name}: ${price ? `your price, ${priceLine(price, food.unit)}` : 'add a price'}`}
                  style={[styles.row, styles.unpriced]}
                >
                  <Txt weight="bold" style={styles.grow}>{food.name}</Txt>
                  <Txt size={14} color={colors.deep} weight="bold" style={styles.link}>{price ? priceLine(price, food.unit) : 'Add a price'}</Txt>
                </Press>
              );
            })}
          </View>
        </View>
        <Txt size={14} color={colors.mute}>Official prices are averages or suggestions. Your store may charge more or less.</Txt>
        {back}
      </ScrollView>
      <PriceSheet
        householdId={householdId}
        details={details}
        visible={open}
        onClose={() => setOpen(false)}
        onSaved={(food) => {
          setOpen(false);
          reload();
          toast(`Your price for ${food.name} is saved.`);
        }}
        onDeleted={(food) => {
          setOpen(false);
          catalog.reload();
          toast(`${food.name} deleted.`);
        }}
      />
      <AddFood
        householdId={householdId}
        foods={foods}
        visible={adding}
        onClose={() => setAdding(false)}
        onAdded={() => {
          setAdding(false);
          catalog.reload();
          reload();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 24 },
  card: { gap: 12, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, borderTopWidth: 1, borderColor: colors.line },
  tick: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 12, paddingVertical: 10 },
  grow: { flex: 1 },
  bought: { textDecorationLine: 'line-through' },
  price: { maxWidth: '45%', paddingVertical: 8 },
  right: { textAlign: 'right' },
  link: { textDecorationLine: 'underline' },
  unpriced: { paddingVertical: 8 },
});
