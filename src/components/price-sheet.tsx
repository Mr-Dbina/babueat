import { useState } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { Button } from '@/components/button';
import { Field } from '@/components/field';
import { Sheet } from '@/components/sheet';
import { Txt } from '@/components/txt';
import { useSubmit } from '@/hooks/use-submit';
import { colors } from '@/theme';
import { formatDate, priceLine } from '@/utils/groceries';
import type { Food } from '@/utils/ingredients';
import { foodMacros } from '@/utils/macros';
import { problemText } from '@/utils/messages';
import { parsePeso } from '@/utils/money';
import { requestPrice } from '@/utils/plan';
import { parseQty } from '@/utils/plan-draft';
import { supabase } from '@/utils/supabase';
import type { ChosenPrice } from '../../supabase/functions/_shared/budget.ts';

export type PriceDetails = {
  food: Food;
  /** Null for a food without any price yet. */
  price: ChosenPrice | null;
  /** The official report behind `price`. A price the user paid has none. */
  source: { name: string; url: string } | null;
};
type Props = {
  householdId: string;
  /** Stays set while the sheet slides away, so its text does not vanish first. */
  details: PriceDetails | null;
  visible: boolean;
  onClose: () => void;
  onSaved: (food: Food) => void;
  onDeleted: (food: Food) => void;
};

const UNIT = { g: 'grams', ml: 'ml', pc: 'pieces' };

/** Where a price came from, and a place to type the price paid (US-9). */
export function PriceSheet({ householdId, details, visible, onClose, onSaved, onDeleted }: Props) {
  const { busy, error, submit } = useSubmit();
  return (
    <Sheet visible={visible} onClose={() => !busy && onClose()} title={details?.food.name ?? 'Price'}>
      {details && (
        <Form
          {...details}
          busy={!!busy}
          error={error}
          onSave={(price_centavos, price_qty) => submit('save', async () => {
            await requestPrice(supabase.functions, { household_id: householdId, ingredient_id: details.food.id, price_centavos, price_qty });
            onSaved(details.food);
          })}
          onDelete={() => submit('delete', async () => {
            const { data, error } = await supabase.from('ingredients').delete().eq('id', details.food.id).select('id');
            if (error) throw new Error(problemText(error));
            // The database keeps a food that is in a plan.
            if (!data.length) throw new Error('A plan uses this food, so it cannot be deleted. Add it to Food you dislike in your setup instead.');
            onDeleted(details.food);
          })}
        />
      )}
    </Sheet>
  );
}

type FormProps = PriceDetails & { busy: boolean; error: string | null; onSave: (price_centavos: number, price_qty: number) => void; onDelete: () => void };

/** Mounted each time the sheet opens, so it always starts empty. */
function Form({ food, price, source, busy, error, onSave, onDelete }: FormProps) {
  const [paid, setPaid] = useState('');
  const [amount, setAmount] = useState(String(price?.price_qty ?? food.price_qty ?? ''));
  const [tried, setTried] = useState(false);
  /** The first tap on Delete only asks. */
  const [sure, setSure] = useState(false);
  const [linkFailed, setLinkFailed] = useState(false);
  const price_centavos = parsePeso(paid);
  const price_qty = parseQty(amount);
  const problem = !price_centavos ? 'Type the price you paid, such as 52.50.' : !price_qty ? 'Type the amount as a whole number.' : error;

  function save() {
    setSure(false);
    setTried(true);
    if (price_centavos && price_qty) onSave(price_centavos, price_qty);
  }

  return (
    <>
      {/* Only this part scrolls, so the boxes and the button stay above the keyboard. */}
      <ScrollView style={styles.info} contentContainerStyle={styles.infoContent} keyboardShouldPersistTaps="handled">
        {price ? (
          <>
            <Txt weight="black" size={20}>{priceLine(price, food.unit)}</Txt>
            <Txt color={colors.mute}>{price.label}, {formatDate(price.date)}{source ? `. From ${source.name}.` : ''}</Txt>
          </>
        ) : <Txt color={colors.mute}>There is no official price for this food. Add the price you paid, and new plans can use it.</Txt>}
        {source && (
          <Button variant="link" label="Open the price report" onPress={() => Linking.openURL(source.url).catch(() => setLinkFailed(true))} />
        )}
        <Txt weight="bold" style={styles.macros}>{foodMacros(food)}</Txt>
        {food.kcal !== null && food.macro_ref !== null && (
          <Txt size={14} color={colors.mute}>
            {food.macro_estimated ? 'Estimate from a similar food. ' : ''}{food.macro_source === 'label' ? 'Product label' : 'US Department of Agriculture'}: {food.macro_ref}
          </Txt>
        )}
        {linkFailed && <Txt size={14} weight="bold" color={colors.danger} accessibilityLiveRegion="polite">The report did not open.</Txt>}
      </ScrollView>
      <View style={styles.row}>
        <View style={styles.box}>
          <Txt size={14} weight="bold">Price paid (₱)</Txt>
          <Field label="Pesos" accessibilityLabel="Price paid in pesos" value={paid} onChangeText={setPaid} keyboardType="decimal-pad" editable={!busy} />
        </View>
        <View style={styles.box}>
          <Txt size={14} weight="bold">Amount bought ({UNIT[food.unit]})</Txt>
          <Field label="Amount" accessibilityLabel={`Amount bought in ${UNIT[food.unit]}`} value={amount} onChangeText={setAmount} keyboardType="number-pad" selectTextOnFocus editable={!busy} />
        </View>
      </View>
      {(tried ? !!problem : !!error) && !busy && <Txt size={14} weight="bold" color={colors.danger} accessibilityLiveRegion="polite">{tried ? problem : error}</Txt>}
      <Button label="Save my price" busyLabel="Saving…" busy={busy} onPress={save} />
      {food.household_id !== null && (
        <Button
          variant="link"
          label={sure ? 'Tap again to delete this food and its price' : 'Delete this food'}
          disabled={busy}
          onPress={() => {
            setTried(false);
            if (sure) onDelete();
            setSure(!sure);
          }}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  info: { flexGrow: 0, flexShrink: 1 },
  infoContent: { gap: 4, paddingHorizontal: 4 },
  macros: { paddingTop: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  box: { flex: 1, gap: 6 },
});
