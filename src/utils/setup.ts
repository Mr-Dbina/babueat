// Setup answers that need no phone (US-3), so Node can test this file.
import { ALLERGEN_WORDS, CUSTOM, isKnownAllergy } from '../../supabase/functions/_shared/budget.ts';
import { readTargets, targetForm, type TargetForm, type TargetProblems, type TargetRow } from './targets.ts';

const MAX_DIET = 200;
/** A choice on the screen only. The database stores it as an empty list. */
export const NO_ALLERGIES = 'none';

export const APPLIANCES = [
  { value: 'stove', label: 'Stove' },
  { value: 'charcoal', label: 'Charcoal or wood' },
  { value: 'rice-cooker', label: 'Rice cooker' },
  { value: 'air-fryer', label: 'Air fryer' },
  { value: 'microwave', label: 'Microwave' },
  // Households saved 'oven' when it could only mean an oven toaster.
  { value: 'baking-oven', label: 'Oven' },
  { value: 'oven', label: 'Oven toaster' },
  { value: 'electric-grill', label: 'Electric grill' },
  { value: 'induction-cooker', label: 'Induction cooker' },
  { value: 'pressure-cooker', label: 'Pressure cooker' },
  { value: 'slow-cooker', label: 'Slow cooker' },
  { value: 'food-steamer', label: 'Food steamer' },
  { value: 'sandwich-maker', label: 'Sandwich maker' },
  { value: 'waffle-maker', label: 'Waffle maker' },
];
/** Not offered any more, but some households saved it. */
export const applianceLabel = (id: string) => (id === 'fridge' ? 'Refrigerator' : APPLIANCES.find((a) => a.value === id)?.label ?? id);

/** Opens the box for typing an allergy. It is never saved. */
export const OTHER = 'other';
const PRESETS = [
  ['peanut', 'Peanut'], ['milk', 'Milk'], ['egg', 'Egg'], ['fish', 'Fish'], ['shellfish', 'Shellfish'], ['soy', 'Soy'], ['wheat', 'Wheat'], ['sesame', 'Sesame'],
  ['tree-nuts', 'Tree nuts (almond, cashew, walnut, pistachio, hazelnut, pecan, macadamia, Brazil nut)'],
  ['mustard', 'Mustard'], ['celery', 'Celery'], ['lupin', 'Lupin'], ['mollusks', 'Mollusks (mussels, oysters, squid, clams, scallops)'],
  ['corn', 'Corn'], ['coconut', 'Coconut'], ['garlic', 'Garlic'], ['onion', 'Onion'], ['tomato', 'Tomato'], ['potato', 'Potato'],
  ['banana', 'Banana'], ['avocado', 'Avocado'], ['kiwi', 'Kiwi'], ['strawberry', 'Strawberry'], ['cocoa', 'Cocoa / Chocolate'], ['yeast', 'Yeast'],
];
export const ALLERGIES = [
  { value: NO_ALLERGIES, label: 'No allergies' },
  // The words that the server looks for, so "hipon" finds Shellfish.
  ...PRESETS.map(([value, label]) => ({ value, label, words: ALLERGEN_WORDS[value] })),
  { value: OTHER, label: 'Other (custom allergy)', action: true },
];
/** Short, for the list of chosen ones. */
export function allergyLabel(id: string) {
  const name = id.startsWith(CUSTOM) ? id.slice(CUSTOM.length) : ALLERGIES.find((a) => a.value === id)?.label.replace(/ \(.*/, '') ?? id;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

type SetupRow = { appliances: string[]; diet: string | null; allergies: string[]; dislikes: string[] } & TargetRow;
export type SetupForm = Omit<SetupRow, 'diet' | keyof TargetRow> & { diet: string; targets: TargetForm };

/** Every account starts without appliances, and the form does not save without one. */
export const setupDone = ({ appliances }: Pick<SetupRow, 'appliances'>) => appliances.length > 0;

export function setupForm(row: SetupRow): SetupForm {
  return {
    appliances: row.appliances,
    diet: row.diet ?? '',
    // Before the first save, an empty list means that nobody was asked yet.
    allergies: setupDone(row) && !row.allergies.length ? [NO_ALLERGIES] : row.allergies,
    dislikes: row.dislikes,
    targets: targetForm(row),
  };
}

export function setupProblems({ appliances, diet, allergies, targets }: SetupForm) {
  const problems: { appliances?: string; diet?: string; allergies?: string; targets?: TargetProblems } = {};
  if (!appliances.length) problems.appliances = 'Choose at least one.';
  if (diet.trim().length > MAX_DIET) problems.diet = `Use at most ${MAX_DIET} characters.`;
  if (!allergies.length) problems.allergies = 'Choose each allergy, or “No allergies”.';
  const wrong = readTargets(targets).problems;
  if (Object.keys(wrong).length) problems.targets = wrong;
  return problems;
}

export const setupRow = ({ targets, ...form }: SetupForm): SetupRow => ({
  ...form,
  ...readTargets(targets).row,
  diet: form.diet.trim() || null,
  allergies: form.allergies.filter((a) => a !== NO_ALLERGIES),
});

export const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

/** “No allergies” clears the others, and any allergy clears “No allergies”. */
export const pickAllergies = (before: string[], after: string[]) =>
  after.includes(NO_ALLERGIES) && !before.includes(NO_ALLERGIES) ? [NO_ALLERGIES] : after.filter((a) => a !== NO_ALLERGIES || after.length === 1);

// The limits of private.known_allergies in the database.
const MAX_ALLERGIES = 40;
const MAX_NAME = 40;

/** Turns typed text into an allergy to save, or says what is wrong with it. */
export function readCustomAllergy(text: string, chosen: string[]): { value: string; problem?: undefined } | { value?: undefined; problem: string } {
  const name = text.normalize('NFC').replace(/[‘’`]/g, "'").trim().replace(/\s+/g, ' ').toLowerCase();
  if (!name) return { problem: 'Type the name of the food.' };
  if (name.length < 2) return { problem: 'Use at least 2 letters.' };
  if (name.length > MAX_NAME) return { problem: `Use at most ${MAX_NAME} letters.` };
  const value = CUSTOM + name;
  if (!isKnownAllergy(value)) return { problem: 'Use only letters, numbers, spaces, hyphens and apostrophes. Start with a letter or number.' };
  if (chosen.includes(value)) return { problem: 'This is already on your list.' };
  if (chosen.length >= MAX_ALLERGIES) return { problem: `You can save at most ${MAX_ALLERGIES} allergies.` };
  return { value };
}
