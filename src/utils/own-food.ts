// A food that the user adds because it is not listed. Imports only files that Node can test.
import { ALLERGENS, allergensInText } from '../../supabase/functions/_shared/budget.ts';
import { parsePeso } from './money.ts';
import { parseQty } from './plan-draft.ts';

/** How it is sold decides the unit, and how little of it can be bought. */
export const SOLD = [
  { value: 'loose', label: 'Loose, by weight', unit: 'g', market: 'palengke', price_qty: 1000, buy_step: 100 },
  { value: 'pack', label: 'In a pack, in grams', unit: 'g', market: 'supermarket', price_qty: null, buy_step: null },
  { value: 'bottle', label: 'In a bottle or carton, in ml', unit: 'ml', market: 'supermarket', price_qty: null, buy_step: null },
  { value: 'piece', label: 'By the piece', unit: 'pc', market: 'palengke', price_qty: 1, buy_step: 1 },
] as const;

export const NO_ALLERGENS = 'none';
export type OwnFoodForm = {
  name: string; sold: string | null; allergens: string[]; paid: string; amount: string;
  kcal: string; protein: string; carbs: string; fat: string;
};
export const EMPTY_FOOD: OwnFoodForm = { name: '', sold: null, allergens: [], paid: '', amount: '', kcal: '', protein: '', carbs: '', fat: '' };

/** Reads "12.5". Null unless it is a number from 0 to `max` with at most 1 decimal. */
function parseMacro(text: string, max: number): number | null {
  const clean = text.trim();
  return /^\d{1,4}(\.\d)?$/.test(clean) && Number(clean) <= max ? Number(clean) : null;
}

/** The row to save and the price paid, or what is wrong with the form. `random` makes the ID unique. */
export function readOwnFood(form: OwnFoodForm, taken: string[], random: string) {
  const problems: { name?: string; sold?: string; allergens?: string; price?: string; macros?: string } = {};
  const name = form.name.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 60) problems.name = 'Type a name of 2 to 60 letters.';
  else if (taken.some((t) => t.toLowerCase() === name.toLowerCase())) problems.name = 'This food is already on the list.';
  const sold = SOLD.find((s) => s.value === form.sold);
  if (!sold) problems.sold = 'Choose how it is sold.';
  if (!form.allergens.length) problems.allergens = 'Choose what it contains, or “None of these”.';

  const price_centavos = parsePeso(form.paid);
  const price_qty = parseQty(form.amount);
  const priced = !!form.paid.trim();
  if (priced && (!price_centavos || !price_qty)) problems.price = 'Type the price, such as 52.50, and the amount as a whole number.';

  const typed = [form.kcal, form.protein, form.carbs, form.fat];
  const limit = sold?.unit === 'pc' ? 999 : 100;
  const macros = [parseMacro(form.kcal, limit === 100 ? 900 : 9999), ...typed.slice(1).map((t) => parseMacro(t, limit))];
  const wanted = typed.some((t) => t.trim());
  if (wanted && macros.includes(null)) problems.macros = 'Fill in all four with numbers from the label, or leave all four empty.';

  if (Object.keys(problems).length || !sold) return { problems };
  const slug = name.normalize('NFD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  const [kcal, protein_g, carbs_g, fat_g] = wanted ? macros : [null, null, null, null];
  return {
    problems,
    row: {
      id: `own-${slug}-${random}`.replace(/-+/g, '-'),
      name, market: sold.market, food_group: 'own', unit: sold.unit, price_qty: sold.price_qty, buy_step: sold.buy_step,
      // The name counts too, so "Peanut bar" has peanut whatever was chosen.
      allergens: ALLERGENS.filter((a) => form.allergens.includes(a) || allergensInText(name, [a]).length > 0),
      kcal, protein_g, carbs_g, fat_g,
    },
    price: priced ? { price_centavos: price_centavos!, price_qty: price_qty! } : null,
  };
}
