// The tables in supabase/migrations/, as the app sees them. Change both together.
import type { Amount, Region } from '../../supabase/functions/_shared/budget.ts';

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
      }, 'price_qty' | 'buy_step' | 'allergens'>;
      price_sources: Table<{
        id: string;
        name: string;
        area: Region | 'PH';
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
        name: string;
        invite_code: string;
        region: Region;
        people: number;
        appliances: string[];
        diet: string | null;
        allergies: string[];
        dislikes: string[];
      }, 'id' | 'invite_code' | 'people' | 'appliances' | 'diet' | 'allergies' | 'dislikes'>;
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
      }>;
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
      create_household: { Args: { household_name: string; household_region: Region }; Returns: string };
      join_household_by_invite_code: { Args: { code: string }; Returns: string | null };
    };
  };
};
