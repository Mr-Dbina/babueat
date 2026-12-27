import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button } from '@/components/button';
import { Chips } from '@/components/chips';
import { Field } from '@/components/field';
import { Select } from '@/components/select';
import { Sheet } from '@/components/sheet';
import { useToast } from '@/components/toast';
import { Txt } from '@/components/txt';
import { useSubmit } from '@/hooks/use-submit';
import { colors } from '@/theme';
import { FOOD_COLUMNS, type Food } from '@/utils/ingredients';
import { problemText } from '@/utils/messages';
import { EMPTY_FOOD, NO_ALLERGENS, readOwnFood, SOLD, type OwnFoodForm } from '@/utils/own-food';
import { requestPrice } from '@/utils/plan';
import { ALLERGIES, allergyLabel, NO_ALLERGIES, OTHER, pickAllergies } from '@/utils/setup';
import { supabase } from '@/utils/supabase';

/** The option that opens this sheet, for the end of a list of foods. */
export const NOT_LISTED = { value: 'not-listed', label: 'Food not listed', action: true };

// NO_ALLERGENS and NO_ALLERGIES are the same word, so `pickAllergies` works here too.
const CONTAINS = ALLERGIES.filter((a) => a.value !== OTHER).map(({ value }) => ({
  value, label: value === NO_ALLERGIES ? 'None of these' : allergyLabel(value), icon: value === NO_ALLERGENS ? 'check' as const : 'alert-circle-outline' as const,
}));
const UNIT = { g: 'grams', ml: 'ml', pc: 'pieces' };

type Props = { householdId: string; foods: Food[]; visible: boolean; onClose: () => void; onAdded: (food: Food) => void };

/** Adds a food that only this account sees. */
export function AddFood({ householdId, foods, visible, onClose, onAdded }: Props) {
  const { busy, error, submit } = useSubmit();
  return (
    <Sheet visible={visible} onClose={() => !busy && onClose()} title="Food not listed">
      <Form householdId={householdId} foods={foods} busy={!!busy} error={error} submit={submit} onAdded={onAdded} />
    </Sheet>
  );
}

type FormProps = Pick<Props, 'householdId' | 'foods' | 'onAdded'> & { busy: boolean; error: string | null; submit: ReturnType<typeof useSubmit>['submit'] };

/** Mounted each time the sheet opens, so it always starts empty. */
function Form({ householdId, foods, busy, error, submit, onAdded }: FormProps) {
  const toast = useToast();
  const [form, setForm] = useState(EMPTY_FOOD);
  const [tried, setTried] = useState(false);
  const change = (part: Partial<OwnFoodForm>) => setForm((now) => ({ ...now, ...part }));
  const sold = SOLD.find((s) => s.value === form.sold);
  const names = foods.map((f) => f.name);
  const found = readOwnFood(form, names, 'x').problems;
  const problems = tried ? found : {};

  function save() {
    setTried(true);
    const { row, price } = readOwnFood(form, names, randomUUID().slice(0, 8));
    if (!row) return;
    submit('save', async () => {
      const { data, error } = await supabase.from('ingredients').insert({ ...row, household_id: householdId }).select(FOOD_COLUMNS).single();
      if (error) throw new Error(problemText(error));
      // The food is saved from here on, so a price that fails must not make the user add it twice.
      const priced = !price || await requestPrice(supabase.functions, { household_id: householdId, ingredient_id: row.id, ...price }).then(() => true, () => false);
      onAdded(data);
      toast(priced ? `${row.name} added.` : `${row.name} added, but its price was not saved. Add the price in your grocery list.`);
    });
  }

  return (
    <>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Field label="Name of the food" value={form.name} onChangeText={(name) => change({ name })} error={problems.name} editable={!busy} />
        <Select
          label="How is it sold?"
          options={SOLD}
          value={form.sold}
          onChange={(value) => change({ sold: value, amount: String(SOLD.find((s) => s.value === value)?.price_qty ?? '') })}
          error={problems.sold}
        />
        <Chips
          label="Does it contain any of these?"
          options={CONTAINS}
          value={form.allergens}
          onChange={(allergens) => change({ allergens: pickAllergies(form.allergens, allergens) })}
          error={problems.allergens}
        />
        <Txt weight="bold">Price paid (optional)</Txt>
        <Txt size={14} color={colors.mute}>Plans use this food only after it has a price.</Txt>
        <View style={styles.row}>
          <View style={styles.box}>
            <Field label="Pesos" accessibilityLabel="Price paid in pesos, optional" value={form.paid} onChangeText={(paid) => change({ paid })} keyboardType="decimal-pad" editable={!busy} />
          </View>
          <View style={styles.box}>
            <Field
              label={sold ? `For ${UNIT[sold.unit]}` : 'Amount'}
              accessibilityLabel={`Amount bought${sold ? ` in ${UNIT[sold.unit]}` : ''}`}
              value={form.amount}
              onChangeText={(amount) => change({ amount })}
              keyboardType="number-pad"
              editable={!busy}
            />
          </View>
        </View>
        {!!problems.price && <Txt size={14} weight="bold" color={colors.danger} accessibilityLiveRegion="polite">{problems.price}</Txt>}
        <Txt weight="bold">Nutrition for {sold?.unit === 'pc' ? '1 piece' : sold?.unit === 'ml' ? '100 ml' : '100 g'} (optional)</Txt>
        <View style={styles.row}>
          <View style={styles.box}><Field label="Calories" value={form.kcal} onChangeText={(kcal) => change({ kcal })} keyboardType="decimal-pad" editable={!busy} /></View>
          <View style={styles.box}><Field label="Protein (g)" value={form.protein} onChangeText={(protein) => change({ protein })} keyboardType="decimal-pad" editable={!busy} /></View>
        </View>
        <View style={styles.row}>
          <View style={styles.box}><Field label="Carbs (g)" value={form.carbs} onChangeText={(carbs) => change({ carbs })} keyboardType="decimal-pad" editable={!busy} /></View>
          <View style={styles.box}><Field label="Fat (g)" value={form.fat} onChangeText={(fat) => change({ fat })} keyboardType="decimal-pad" editable={!busy} /></View>
        </View>
        {!!problems.macros && <Txt size={14} weight="bold" color={colors.danger} accessibilityLiveRegion="polite">{problems.macros}</Txt>}
      </ScrollView>
      {tried && (Object.keys(found).length > 0 || !!error) && (
        <Txt size={14} weight="bold" color={colors.danger} accessibilityLiveRegion="polite">
          {Object.keys(found).length ? 'Check the red notes above.' : error}
        </Txt>
      )}
      <Button label="Add food" busyLabel="Adding…" busy={busy} onPress={save} />
    </>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: 12, paddingBottom: 8 },
  row: { flexDirection: 'row', gap: 12 },
  box: { flex: 1 },
});
