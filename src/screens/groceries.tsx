import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Awning } from '@/components/awning';
import { Button } from '@/components/button';
import { Press } from '@/components/press';
import { PriceSheet, type PriceDetails } from '@/components/price-sheet';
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
import { choosePrice, type Region } from '../../supabase/functions/_shared/budget.ts';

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
  if (!plan.data) return { plan: null, items: [] as GroceryItem[], own: own.data };
  const items = await supabase.from('grocery_items').select('ingredient_id, buy_qty, cost_centavos, price_label, price_date, ticked').eq('plan_id', plan.data.id);
  if (items.error) throw new Error(problemText(items.error));
  return { plan: plan.data, items: items.data, own: own.data };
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

/** SCR-6: what to buy and where, shared by the household (US-7), with the source of every price (US-9). */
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

  useEffect(() => {
    // One swap changes many rows, so wait for the last one.
    let timer: ReturnType<typeof setTimeout>;
    const changed = () => {
      clearTimeout(timer);
      timer = setTimeout(reload, 300);
    };
    const filter = `household_id=eq.${householdId}`;
    // A new name each time: offline, the old channel can take 10 seconds to close, and its name cannot be used again until then.
    const channel = supabase.channel(`groceries:${householdId}:${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'grocery_items', filter }, changed)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'plans', filter }, changed)
      // Sent when listening starts, also after a lost connection: fetch what was missed.
      .on('system', {}, changed)
      .subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [householdId, reload]);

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
  const unpriced = foods.filter((f) => f.price_qty === null && !items.some((i) => i.ingredient_id === f.id));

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
    const source = official.find((o) => o.ingredient_id === food.id && price?.label !== 'Your price' &&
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
            <Txt weight="bold" color={colors.deep}>
              {items.length ? `${items.filter((i) => i.ticked).length} of ${items.length} bought` : 'Nothing to buy. You have everything at home.'}
            </Txt>
          </View>
        ) : (
          <View style={styles.card}>
            <Txt color={colors.mute}>Your household has no plan yet, so there is nothing to buy.</Txt>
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
        {unpriced.length > 0 && (
          <View style={styles.card}>
            <Txt weight="black" size={20} accessibilityRole="header">Foods without an official price</Txt>
            <Txt color={colors.mute}>New plans use these only after you add the price you paid.</Txt>
            <View>
              {unpriced.map((food) => {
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
        )}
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
