// The tables in supabase/migrations/, as the app sees them. Change both together.
import type { Amount, Region } from '../../supabase/functions/_shared/budget.ts';
import type { DishIngredient } from '../../supabase/functions/_shared/dish.ts';
import type { TargetRow } from '../utils/targets.ts';

type Table<Row, Optional extends keyof Row = never> = {
  Row: Row;
  Insert: Omit<Row, Optional> & Partial<Pick<Row, Optional>>;
  Update: Partial<Row>;
  Relationships: [];
};

/** Written only by save_plan and save_price on the server. `Change` is what a member may still update. */
type ServerTable<Row, Change = never> = { Row: Row; Insert: never; Update: Change; Relationships: [] };

export type Database = {
  public: {
    Tables: {
      ingredients: Table<{
        id: string;
        name: string;
        market: 'palengke' | 'supermarket';
        food_group: string;
        unit: 'g' | 'ml' | 'pc';
        price_qty: number | null;
        buy_step: number | null;
        allergens: string[];
        /** Null for a food on the shared list. */
        household_id: string | null;
        /** For 100 g, 100 ml or 1 piece. */
        kcal: number | null;
        protein_g: number | null;
        carbs_g: number | null;
        fat_g: number | null;
        fiber_g: number | null;
        macro_source: 'usda' | 'label' | null;
        macro_ref: string | null;
        /** The numbers are of a similar food. */
        macro_estimated: boolean;
        /** How much of 100 g as bought is left without bone, shell or peel. */
        edible_pct: number | null;
      }, 'price_qty' | 'buy_step' | 'allergens' | 'household_id' | 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fiber_g' | 'macro_source' | 'macro_ref' |
        'macro_estimated' | 'edible_pct'>;
      dishes: ServerTable<{
        id: string;
        name: string;
        category: 'breakfast' | 'chicken' | 'beef-pork' | 'fish-seafood' | 'plant-based' | 'shake-night';
        minutes: number | null;
        steps: string[];
        cut_note: string | null;
        /** IDs of APPLIANCES in src/utils/setup.ts. The kitchen needs one from each group. */
        equipment: string[][];
        source: string;
      }>;
      dish_ingredients: ServerTable<Required<DishIngredient> & { dish_id: string }>;
      price_sources: Table<{
        id: string;
        name: string;
        area: Region;
        report_date: string;
        price_kind: 'prevailing' | 'suggested';
        url: string;
      }>;
      official_prices: Table<{
        ingredient_id: string;
        price_source_id: string;
        price_centavos: number;
      }>;
      households: Table<{
        id: string;
        region: Region;
        people: number;
        appliances: string[];
        diet: string | null;
        allergies: string[];
        dislikes: string[];
      } & TargetRow, 'id' | 'people' | 'appliances' | 'diet' | 'allergies' | 'dislikes' | keyof TargetRow>;
      household_members: Table<{
        household_id: string;
        user_id: string;
      }>;
      household_prices: ServerTable<{
        id: string;
        household_id: string;
        ingredient_id: string;
        region: Region;
        price_centavos: number;
        price_qty: number;
        paid_on: string;
      }>;
      pantry_items: Table<{
        household_id: string;
        ingredient_id: string;
        qty: number;
      }>;
      plans: ServerTable<{
        id: string;
        household_id: string;
        budget_centavos: number;
        days: number;
        total_centavos: number;
        status: 'current' | 'replaced';
        created_at: string;
      }>;
      plan_meals: ServerTable<{
        id: string;
        plan_id: string;
        household_id: string;
        day: number;
        meal: 'breakfast' | 'lunch' | 'dinner' | 'snack';
        dish: string;
        ingredients: Amount[];
        steps: string[] | null;
        /** How many people the amounts in `ingredients` are for. */
        servings: number;
        /** Null for a meal from Groq. */
        dish_id: string | null;
        is_cut: boolean;
        /** Null until the user marks it. A swap makes it null again. */
        eaten_at: string | null;
      }, { eaten_at: string | null }>;
      grocery_items: ServerTable<{
        plan_id: string;
        household_id: string;
        ingredient_id: string;
        buy_qty: number;
        cost_centavos: number;
        price_label: string;
        price_date: string;
        ticked: boolean;
      }, { ticked: boolean }>;
    };
    Views: Record<never, never>;
    Functions: {
      open_my_household: { Args: Record<never, never>; Returns: Database['public']['Tables']['households']['Row'] };
    };
  };
};
