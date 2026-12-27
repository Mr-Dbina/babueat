// The gym meals: fixed recipes for one person, with a main protein that follows the body weight. Groq is not used.
// The app uses this file too, so a meal it blocks is the same one that the server refuses.
import { allergensInText, allergyName, hasAllergen, type Amount, type Ingredient } from './budget.ts';

export type DishIngredient = {
  ingredient_id: string;
  /** Without bone, shell and peel, for a body weight of 80 kg. */
  qty: number;
  /** In the cut version. Null is the same amount, and 0 leaves it out. */
  cut_qty?: number | null;
  /** The amounts for each weight in WEIGHTS. */
  scaled_qty?: number[] | null;
};
export type Dish = { id: string; name: string; steps: string[]; cut_note: string | null; equipment: string[][]; dish_ingredients: DishIngredient[] };
type Food = Pick<Ingredient, 'id' | 'name' | 'allergens'>;

const WEIGHTS = [60, 70, 80, 90, 100];

/** Between two weights the amount is in between. Below 60 kg and above 100 kg it stays at the end of the table. Pieces stay whole. */
export function scaleQty(scaled: number[], body_kg: number): number {
  const place = (Math.min(100, Math.max(60, body_kg)) - WEIGHTS[0]) / 10;
  const low = Math.min(Math.floor(place), WEIGHTS.length - 2);
  return Math.round(scaled[low] + (scaled[low + 1] - scaled[low]) * (place - low));
}

/** What goes in the pan. Without a body weight, the amounts are for 80 kg. */
export const dishMeal = ({ dish_ingredients }: Pick<Dish, 'dish_ingredients'>, cut: boolean, body_kg?: number | null, people = 1): Amount[] =>
  dish_ingredients.flatMap(({ ingredient_id, qty, cut_qty, scaled_qty }) => {
    const usual = scaled_qty && body_kg ? scaleQty(scaled_qty, body_kg) : qty;
    const amount = (cut ? cut_qty ?? usual : usual) * people;
    return amount > 0 ? [{ ingredient_id, qty: amount }] : [];
  });

/**
 * The groups of equipment that this kitchen has nothing from. The dish needs one of each group: a stove or an induction cooker, for example.
 * An ID that is not offered any more, such as a refrigerator, is in no group.
 */
export const missingEquipment = ({ equipment }: Pick<Dish, 'equipment'>, appliances: string[]) =>
  equipment.filter((group) => !group.some((id) => appliances.includes(id)));

const escape = (text: string) => text.replace(/[-\s]+/g, '[\\s-]+');
// Words in the steps that stand for a food on the list.
const OTHER_NAMES: Record<string, string> = { 'black-pepper': 'peppercorn|pepper' };

/** The foods that a recipe names, such as the vinegar on the side of a tapsilog. */
export function foodsInText(text: string, foods: Food[]): Food[] {
  let left = text.toLowerCase();
  // The longest name first, so "peanut butter" is not also butter.
  return foods.flatMap((food) => (OTHER_NAMES[food.id] ? `${food.id}|${OTHER_NAMES[food.id]}` : food.id).split('|').map((name) => ({ food, name })))
    .sort((a, b) => b.name.length - a.name.length)
    .flatMap(({ food, name }) => {
      const found = new RegExp(`(?<![a-z0-9])${escape(name)}(s|es)?(?![a-z0-9])`, 'g');
      const before = left;
      left = left.replace(found, '|');
      return left === before ? [] : [food];
    });
}

type Limits = { allergies: string[]; dislikes: string[] };

const foodProblems = (foods: Food[], { allergies, dislikes }: Limits) => [
  ...allergies.filter((a) => foods.some((f) => hasAllergen(f, [a]))).map(allergyName),
  ...foods.filter((f) => dislikes.includes(f.id)).map((f) => f.name),
];

/** Why these steps do not fit the setup. An empty list means that they do. */
export const textProblems = (steps: string[], foods: Food[], limits: Limits): string[] => {
  const text = steps.join('\n');
  return [...new Set([...allergensInText(text, limits.allergies).map(allergyName), ...foodProblems(foodsInText(text, foods), limits)])];
};

/** The allergies and dislikes that a gym meal goes against, read from the food tags now. A food that is not on the list blocks the meal. */
export function dishProblems(dish: Dish, cut: boolean, foods: Food[], limits: Limits): string[] {
  const used = dishMeal(dish, cut).map(({ ingredient_id }) => foods.find((f) => f.id === ingredient_id) ?? ingredient_id);
  const missing = used.filter((f) => typeof f === 'string');
  return [...new Set([
    ...missing,
    ...allergensInText(dish.name, limits.allergies).map(allergyName),
    ...foodProblems(used.filter((f) => typeof f !== 'string'), limits),
    ...textProblems(dish.steps, foods, limits),
  ])];
}
