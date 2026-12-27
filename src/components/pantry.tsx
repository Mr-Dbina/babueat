import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AddFood, NOT_LISTED } from '@/components/add-food';
import { Button } from '@/components/button';
import { Field } from '@/components/field';
import { Press } from '@/components/press';
import { Select } from '@/components/select';
import { Sheet } from '@/components/sheet';
import { useToast } from '@/components/toast';
import { Txt } from '@/components/txt';
import { useSubmit } from '@/hooks/use-submit';
import { colors, radius } from '@/theme';
import type { Food } from '@/utils/ingredients';
import { problemText } from '@/utils/messages';
import { formatQty, parseQty } from '@/utils/plan-draft';
import { supabase } from '@/utils/supabase';

export type PantryItem = { ingredient_id: string; qty: number };
const UNIT = { g: 'grams', ml: 'millilitres', pc: 'pieces' };

/** Food at home (COST-4). Each change is saved at once, so two phones never overwrite each other's whole list. */
export function Pantry({ householdId, foods: listed, initial }: { householdId: string; foods: Food[]; initial: PantryItem[] }) {
  const toast = useToast();
  const { busy, error, submit } = useSubmit();
  const [items, setItems] = useState(initial);
  // Foods added here since the screen opened.
  const [added, setAdded] = useState<Food[]>([]);
  const [adding, setAdding] = useState(false);
  const foods = [...listed, ...added];
  // The food stays set while the sheet slides away, so its title does not vanish first.
  const [food, setFood] = useState<Food | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [tried, setTried] = useState(false);
  const qty = parseQty(text);
  const rows = foods.flatMap((f) => {
    const item = items.find((i) => i.ingredient_id === f.id);
    return item ? [{ food: f, qty: item.qty }] : [];
  });
  const known = rows.some((r) => r.food.id === food?.id);

  function edit(next: Food, current?: number) {
    setFood(next);
    setText(current ? String(current) : '');
    setTried(false);
    setOpen(true);
  }

  function save() {
    setTried(true);
    if (!food || !qty) return;
    submit('save', async () => {
      const item = { ingredient_id: food.id, qty };
      const { error } = await supabase.from('pantry_items').upsert({ household_id: householdId, ...item });
      if (error) throw new Error(problemText(error));
      setItems((now) => [...now.filter((i) => i.ingredient_id !== food.id), item]);
      setOpen(false);
      toast(`${food.name} saved.`);
    });
  }

  function remove() {
    setTried(true);
    if (!food) return;
    submit('remove', async () => {
      const { error } = await supabase.from('pantry_items').delete().eq('household_id', householdId).eq('ingredient_id', food.id);
      if (error) throw new Error(problemText(error));
      setItems((now) => now.filter((i) => i.ingredient_id !== food.id));
      setOpen(false);
      toast(`${food.name} removed.`);
    });
  }

  return (
    <View style={styles.card}>
      <Select
        label="Food at home (optional)"
        placeholder="Add a food"
        options={[...foods.filter((f) => !items.some((i) => i.ingredient_id === f.id)).map((f) => ({ value: f.id, label: f.name })), NOT_LISTED]}
        value={null}
        onChange={(id) => {
          if (id === NOT_LISTED.value) return setAdding(true);
          const chosen = foods.find((f) => f.id === id);
          if (chosen) edit(chosen);
        }}
      />
      <Txt size={14} color={colors.mute}>Food you already have costs nothing.</Txt>
      {rows.length > 0 && (
        <View>
          {rows.map((row) => (
            <Press
              key={row.food.id}
              onPress={() => edit(row.food, row.qty)}
              accessibilityLabel={`${row.food.name}, ${formatQty(row.qty, row.food.unit)}`}
              accessibilityHint="Opens the amount to change or remove it"
              style={styles.row}
            >
              <Txt weight="bold" style={styles.name}>{row.food.name}</Txt>
              <Txt>{formatQty(row.qty, row.food.unit)}</Txt>
              <MaterialCommunityIcons name="pencil" size={20} color={colors.mute} />
            </Press>
          ))}
        </View>
      )}
      <AddFood
        householdId={householdId}
        foods={foods}
        visible={adding}
        onClose={() => setAdding(false)}
        onAdded={(next) => {
          setAdded((now) => [...now, next]);
          setAdding(false);
        }}
      />
      <Sheet visible={open} onClose={() => !busy && setOpen(false)} title={food?.name ?? 'Food at home'}>
        {food && (
          <View style={styles.sheet}>
            <Field
              label={`Amount in ${UNIT[food.unit]}`}
              value={text}
              onChangeText={setText}
              keyboardType="number-pad"
              editable={!busy}
              error={tried ? (error ?? (qty ? null : 'Type a whole number from 1 to 999,999.')) : null}
            />
            <View style={styles.actions}>
              {known && (
                <View style={styles.action}>
                  <Button
                    variant="light"
                    label="Remove"
                    icon={<MaterialCommunityIcons name="trash-can-outline" size={20} color={colors.danger} />}
                    busyLabel="Removing…"
                    busy={busy === 'remove'}
                    disabled={!!busy}
                    onPress={remove}
                  />
                </View>
              )}
              <View style={styles.action}>
                <Button label="Save amount" busyLabel="Saving…" busy={busy === 'save'} disabled={!!busy} onPress={save} />
              </View>
            </View>
          </View>
        )}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 16, padding: 16, borderRadius: radius.card, backgroundColor: colors.paper },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8, borderTopWidth: 1, borderColor: colors.line },
  name: { flex: 1 },
  sheet: { gap: 16, paddingTop: 4 },
  // A large font puts the buttons under each other, before a word has to break.
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  action: { flexGrow: 1 },
});
