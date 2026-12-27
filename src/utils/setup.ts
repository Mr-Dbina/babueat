// Setup answers that need no phone (US-3). Types are the only import, so Node can test this file.
import type { Region } from '../../supabase/functions/_shared/budget.ts';

const MAX_DIET = 200;
/** A choice on the screen only. The database stores it as an empty list. */
export const NO_ALLERGIES = 'none';
export const PEOPLE = { min: 1, max: 12 };

export const APPLIANCES = [
  { value: 'stove', label: 'Stove', icon: 'stove' },
  { value: 'charcoal', label: 'Charcoal or wood', icon: 'fire' },
  { value: 'rice-cooker', label: 'Rice cooker', icon: 'rice' },
  { value: 'oven', label: 'Oven toaster', icon: 'toaster-oven' },
  { value: 'microwave', label: 'Microwave', icon: 'microwave' },
  { value: 'fridge', label: 'Refrigerator', icon: 'fridge-outline' },
] as const;

export const ALLERGIES = [
  { value: NO_ALLERGIES, label: 'No allergies', icon: 'emoticon-happy-outline' },
  { value: 'peanut', label: 'Peanut', icon: 'peanut' },
  { value: 'milk', label: 'Milk', icon: 'cup' },
  { value: 'egg', label: 'Egg', icon: 'egg' },
  { value: 'fish', label: 'Fish', icon: 'fish' },
  { value: 'shellfish', label: 'Shellfish', icon: 'waves' },
  { value: 'soy', label: 'Soy', icon: 'soy-sauce' },
  { value: 'wheat', label: 'Wheat', icon: 'barley' },
  { value: 'sesame', label: 'Sesame', icon: 'seed' },
] as const;

type SetupRow = { region: Region; people: number; appliances: string[]; diet: string | null; allergies: string[]; dislikes: string[] };
export type SetupForm = Omit<SetupRow, 'diet'> & { diet: string };

/** Every household starts without appliances, and the form does not save without one. */
export const setupDone = ({ appliances }: Pick<SetupRow, 'appliances'>) => appliances.length > 0;

export function setupForm(row: SetupRow): SetupForm {
  return {
    region: row.region,
    people: row.people,
    appliances: row.appliances,
    diet: row.diet ?? '',
    // Before the first save, an empty list means that nobody was asked yet.
    allergies: setupDone(row) && !row.allergies.length ? [NO_ALLERGIES] : row.allergies,
    dislikes: row.dislikes,
  };
}

export function setupProblems({ appliances, diet, allergies }: SetupForm) {
  const problems: { appliances?: string; diet?: string; allergies?: string } = {};
  if (!appliances.length) problems.appliances = 'Choose at least one.';
  if (diet.trim().length > MAX_DIET) problems.diet = `Use at most ${MAX_DIET} characters.`;
  if (!allergies.length) problems.allergies = 'Choose each allergy, or “No allergies”.';
  return problems;
}

export const setupRow = (form: SetupForm): SetupRow => ({
  ...form,
  diet: form.diet.trim() || null,
  allergies: form.allergies.filter((a) => a !== NO_ALLERGIES),
});

/** “No allergies” clears the others, and any allergy clears “No allergies”. */
export const pickAllergies = (before: string[], after: string[]) =>
  after.includes(NO_ALLERGIES) && !before.includes(NO_ALLERGIES) ? [NO_ALLERGIES] : after.filter((a) => a !== NO_ALLERGIES || after.length === 1);
