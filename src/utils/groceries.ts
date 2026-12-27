// The grocery list and prices as text and groups. Imports only files that Node can test.
import type { ChosenPrice } from '../../supabase/functions/_shared/budget.ts';
import { formatPeso } from './money.ts';
import { formatQty } from './plan-draft.ts';

const MARKETS = [{ market: 'palengke', label: 'Palengke' }, { market: 'supermarket', label: 'Supermarket' }] as const;
type Market = (typeof MARKETS)[number]['market'];

/** One group for each place to shop, sorted by name. A place with nothing to buy is left out. */
export function groupGroceries<I extends { ingredient_id: string }, F extends { id: string; name: string; market: Market }>(items: I[], foods: F[]) {
  const rows = items
    .flatMap((item) => {
      const food = foods.find((f) => f.id === item.ingredient_id);
      return food ? [{ item, food }] : [];
    })
    .sort((a, b) => a.food.name.localeCompare(b.food.name));
  return MARKETS.map((m) => ({ ...m, rows: rows.filter((r) => r.food.market === m.market) })).filter((m) => m.rows.length > 0);
}

/** The list with the taps that the server has not confirmed yet. Removing a tap from `pending` rolls it back. */
export const withPending = <I extends { ingredient_id: string; ticked: boolean }>(items: I[], pending: Record<string, boolean>): I[] =>
  items.map((item) => ({ ...item, ticked: pending[item.ingredient_id] ?? item.ticked }));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-24" becomes "24 Dec 2026". */
export function formatDate(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return `${date} ${MONTHS[month - 1]} ${year}`;
}

export const priceLine = ({ price_centavos, price_qty }: ChosenPrice, unit: 'g' | 'ml' | 'pc') =>
  `${formatPeso(price_centavos)} for ${formatQty(price_qty, unit)}`;
