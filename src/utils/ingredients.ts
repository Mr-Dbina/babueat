import type { Database } from '@/types/database';
import { problemText } from '@/utils/messages';
import { supabase } from '@/utils/supabase';

export type Food = Omit<Database['public']['Tables']['ingredients']['Row'], 'food_group'>;
export const FOOD_COLUMNS =
  'id, name, unit, market, price_qty, buy_step, allergens, household_id, kcal, protein_g, carbs_g, fat_g, fiber_g, macro_source, macro_ref, macro_estimated, edible_pct';

/** The shared list and the user's own foods. */
export async function loadFoods(): Promise<Food[]> {
  const { data, error } = await supabase.from('ingredients').select(FOOD_COLUMNS).order('name');
  if (error) throw new Error(problemText(error));
  return data;
}

/** Every official price with the report it came from (US-9). */
export async function loadOfficialPrices() {
  const [prices, sources] = await Promise.all([
    supabase.from('official_prices').select('ingredient_id, price_source_id, price_centavos'),
    supabase.from('price_sources').select('id, name, area, report_date, url'),
  ]);
  if (prices.error) throw new Error(problemText(prices.error));
  if (sources.error) throw new Error(problemText(sources.error));
  return prices.data.flatMap(({ ingredient_id, price_source_id, price_centavos }) => {
    const source = sources.data.find((s) => s.id === price_source_id);
    return source ? [{ ingredient_id, price_centavos, ...source }] : [];
  });
}
