import type { Database } from '@/types/database';
import { problemText } from '@/utils/messages';
import { supabase } from '@/utils/supabase';
import type { DishIngredient } from '../../supabase/functions/_shared/dish.ts';

export type GymMeal = Database['public']['Tables']['dishes']['Row'] & { dish_ingredients: DishIngredient[] };

/** The fixed gym meals, which every account can read. */
export async function loadDishes(): Promise<GymMeal[]> {
  const [dishes, rows] = await Promise.all([
    supabase.from('dishes').select('id, name, category, minutes, steps, cut_note, equipment, source').order('name'),
    supabase.from('dish_ingredients').select('dish_id, ingredient_id, qty, cut_qty, scaled_qty'),
  ]);
  if (dishes.error) throw new Error(problemText(dishes.error));
  if (rows.error) throw new Error(problemText(rows.error));
  return dishes.data.map((dish) => ({ ...dish, dish_ingredients: rows.data.filter((r) => r.dish_id === dish.id) }));
}
