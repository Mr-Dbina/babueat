import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { Button } from '@/components/button';
import { Chips } from '@/components/chips';
import { Field } from '@/components/field';
import { Press } from '@/components/press';
import { Sheet } from '@/components/sheet';
import { Skeleton, SkeletonGroup } from '@/components/skeleton';
import { Txt } from '@/components/txt';
import type { Household } from '@/hooks/use-account';
import { useLoad } from '@/hooks/use-load';
import { colors } from '@/theme';
import { loadDishes, type GymMeal } from '@/utils/dishes';
import { equipmentLines } from '@/utils/eaten';
import type { Food } from '@/utils/ingredients';
import { addMacros, fiberLine, macroLine } from '@/utils/macros';
import { formatQty } from '@/utils/plan-draft';
import { dishMeal, dishProblems, missingEquipment } from '../../supabase/functions/_shared/dish.ts';

const CATEGORIES = [
  { value: 'breakfast', label: 'Breakfast', icon: 'egg-outline' }, { value: 'chicken', label: 'Chicken', icon: 'food-drumstick-outline' },
  { value: 'beef-pork', label: 'Beef and pork', icon: 'food-steak' }, { value: 'fish-seafood', label: 'Fish and seafood', icon: 'fish' },
  { value: 'plant-based', label: 'Plant-based', icon: 'leaf' }, { value: 'shake-night', label: 'Shake and night', icon: 'cup-outline' },
] as const;

type Props = {
  /** For the weight, the allergies, the dislikes and the equipment. */
  household: Household;
  foods: Food[];
  visible: boolean;
  onClose: () => void;
  onPick: (dish: GymMeal, is_cut: boolean) => void;
};

/** The fixed gym meals, to put one in the place of a meal (US-12). */
export function GymMeals({ visible, onClose, ...props }: Props) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Pick a gym meal">
      <Meals {...props} />
    </Sheet>
  );
}

/** Mounted each time the sheet opens, so it always starts at the full list. */
function Meals({ household, foods, onPick }: Omit<Props, 'visible' | 'onClose'>) {
  const { data, problem, retry } = useLoad(loadDishes);
  const [query, setQuery] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [chosen, setChosen] = useState<GymMeal | null>(null);
  const amounts = (dish: GymMeal, cut: boolean) => dishMeal(dish, cut, household.body_kg);
  const macros = (dish: GymMeal, cut: boolean) => addMacros([{ ingredients: amounts(dish, cut), servings: 1 }], foods);
  /** Why the server would refuse this meal, one line each. */
  const blocked = (dish: GymMeal, cut: boolean) => {
    const food = dishProblems(dish, cut, foods, household);
    return [...(food.length ? [`Not for you: ${food.join(', ')}`] : []), ...equipmentLines(missingEquipment(dish, household.appliances))];
  };

  if (problem) {
    return (
      <>
        <Txt weight="bold" color={colors.danger} accessibilityLiveRegion="polite">{problem}</Txt>
        <Button label="Try again" onPress={retry} />
      </>
    );
  }
  if (!data) {
    return (
      <SkeletonGroup label="Loading gym meals" style={styles.loading}>
        <Skeleton height={54} />
        <Skeleton height={54} />
        <Skeleton height={54} />
      </SkeletonGroup>
    );
  }

  if (chosen) {
    const versions = [false, ...(chosen.cut_note ? [true] : [])];
    return (
      <>
        <ScrollView style={styles.list} contentContainerStyle={styles.details}>
          <Txt weight="black" size={20} accessibilityRole="header">{chosen.name}</Txt>
          {versions.map((cut) => {
            const why = blocked(chosen, cut);
            return (
              <View key={String(cut)} style={styles.version}>
                {versions.length > 1 && <Txt weight="black">{cut ? 'Cut version' : 'Regular version'}</Txt>}
                {cut && <Txt>{chosen.cut_note}</Txt>}
                <Txt weight="bold" color={colors.deep}>{macroLine(macros(chosen, cut))}</Txt>
                <Txt size={14} color={colors.mute}>{fiberLine(macros(chosen, cut))}</Txt>
                <Txt size={14} color={colors.mute}>
                  {amounts(chosen, cut).map(({ ingredient_id, qty }) => {
                    const food = foods.find((f) => f.id === ingredient_id);
                    return food ? `${food.name} ${formatQty(qty, food.unit)}` : ingredient_id;
                  }).join(' · ')}
                </Txt>
                {why.length > 0
                  ? why.map((line) => <Txt key={line} weight="bold" color={colors.danger}>{line}</Txt>)
                  : <Button label={cut ? 'Use the cut version' : 'Use this meal'} onPress={() => onPick(chosen, cut)} />}
              </View>
            );
          })}
          <Txt size={14} color={colors.mute}>
            {household.body_kg ? 'The main protein fits your body weight. ' : 'The amounts are for 80 kg. Add your body weight in your setup to change them. '}
            Amounts are uncooked, without bone, shell or peel.
          </Txt>
        </ScrollView>
        <Button variant="link" label="Back to all gym meals" onPress={() => setChosen(null)} />
      </>
    );
  }

  const found = data
    .filter((d) => d.name.toLowerCase().includes(query.trim().toLowerCase()) && (!categories.length || categories.includes(d.category)))
    .map((dish) => ({ dish, why: blocked(dish, false) }))
    .sort((a, b) => Number(a.why.length > 0) - Number(b.why.length > 0));
  return (
    <>
      <Field label="Search gym meals" value={query} onChangeText={setQuery} />
      <FlatList
        data={found}
        keyExtractor={({ dish }) => dish.id}
        keyboardShouldPersistTaps="handled"
        style={styles.list}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={<View style={styles.filter}><Chips label="Show only" options={CATEGORIES} value={categories} onChange={setCategories} /></View>}
        ListEmptyComponent={<Txt color={colors.mute} style={styles.empty}>No gym meal matches. Clear the search or the filters.</Txt>}
        ItemSeparatorComponent={Divider}
        renderItem={({ item: { dish, why } }) => {
          const t = macros(dish, false);
          const line = `${macroLine(t)}${dish.minutes ? ` · ${dish.minutes} min` : ''}`;
          return <GymMealRow name={dish.name} line={line} hasCut={!!dish.cut_note} why={why} onPress={() => setChosen(dish)} />;
        }}
      />
    </>
  );
}

type RowProps = { name: string; line: string; hasCut: boolean; /** Why it is blocked. Empty when it can be picked. */ why: string[]; onPress: () => void };

export function GymMealRow({ name, line, hasCut, why, onPress }: RowProps) {
  const off = why.length > 0;
  return (
    <Press
      disabled={off}
      onPress={onPress}
      accessibilityLabel={`${name}. ${line}.${hasCut ? ' Has a cut version.' : ''}${off ? ` Blocked. ${why.join('. ')}` : ''}`}
      accessibilityHint={off ? undefined : 'Shows the amounts before you pick it'}
      accessibilityState={{ disabled: off }}
      style={styles.row}
    >
      <View style={styles.grow}>
        <Txt weight="bold" size={17} color={off ? colors.mute : colors.ink}>{name}</Txt>
        <Txt size={14} color={colors.mute}>{line}</Txt>
        {hasCut && <Txt size={14} weight="bold" color={off ? colors.mute : colors.deep}>Cut version available</Txt>}
        {why.map((text) => <Txt key={text} size={14} weight="bold" color={colors.danger}>{text}</Txt>)}
      </View>
      <MaterialCommunityIcons name={off ? 'cancel' : 'chevron-right'} size={24} color={off ? colors.danger : colors.ink} />
    </Press>
  );
}

const Divider = () => <View style={styles.divider} />;

const styles = StyleSheet.create({
  loading: { gap: 12 },
  list: { flexGrow: 0, flexShrink: 1 },
  listContent: { paddingBottom: 8 },
  filter: { paddingBottom: 12 },
  details: { gap: 16, paddingHorizontal: 4, paddingBottom: 12 },
  version: { gap: 8, paddingTop: 12, borderTopWidth: 1, borderColor: colors.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10, paddingHorizontal: 8 },
  grow: { flex: 1, gap: 2 },
  divider: { height: 1, backgroundColor: colors.line },
  empty: { paddingVertical: 24, textAlign: 'center' },
});
