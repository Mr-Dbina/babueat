// The goal, body weight and daily targets of the setup (US-12). Imports only types, so Node can test it.
import type { Targets } from './macros.ts';

export const NO_GOAL = 'none';
export const GOALS = [
  { value: 'maintain', label: 'Maintain my weight' },
  { value: 'cut', label: 'Cut (lose fat)' },
  { value: 'build', label: 'Build muscle' },
  { value: NO_GOAL, label: 'No goal' },
];

export type TargetRow = Targets & { goal: 'maintain' | 'cut' | 'build' | null; body_kg: number | null };
/** Every number as typed. */
export type TargetForm = { goal: string; body_kg: string; kcal: string; protein: string; carbs: string; fat: string };

const show = (n: number | null) => (n === null ? '' : String(n));
export const targetForm = (row: TargetRow): TargetForm => ({
  goal: row.goal ?? NO_GOAL, body_kg: show(row.body_kg), kcal: show(row.target_kcal), protein: show(row.target_protein_g),
  carbs: show(row.target_carbs_g), fat: show(row.target_fat_g),
});

const digits = (text: string) => text.trim().replace(/,/g, '');
/** Undefined when it is not a number in the range of the database. */
function read(text: string, min: number, max: number, pattern = /^\d+$/): number | null | undefined {
  const typed = digits(text);
  if (!typed) return null;
  return pattern.test(typed) && Number(typed) >= min && Number(typed) <= max ? Number(typed) : undefined;
}
export const readWeight = (text: string) => read(text, 30, 300, /^\d+(\.\d)?$/);
/** For the target and for the calories that keep the weight the same. */
export const readKcal = (text: string) => read(text, 800, 10_000);

export type TargetProblems = Partial<Record<Exclude<keyof TargetForm, 'goal'>, string>>;

export function readTargets(form: TargetForm): { row: TargetRow; problems: TargetProblems } {
  const problems: TargetProblems = {};
  const check = (key: keyof TargetProblems, value: number | null | undefined, problem: string) => {
    if (value === undefined) problems[key] = problem;
    return value ?? null;
  };
  const row: TargetRow = {
    goal: form.goal === NO_GOAL ? null : (form.goal as TargetRow['goal']),
    body_kg: check('body_kg', readWeight(form.body_kg), 'Type 30 to 300 kg, such as 72.5.'),
    target_kcal: check('kcal', readKcal(form.kcal), 'Type 800 to 10,000.'),
    target_protein_g: check('protein', read(form.protein, 0, 1000), 'Type 0 to 1,000.'),
    target_carbs_g: check('carbs', read(form.carbs, 0, 2000), 'Type 0 to 2,000.'),
    target_fat_g: check('fat', read(form.fat, 0, 1000), 'Type 0 to 1,000.'),
  };
  return { row, problems };
}

/** The ranges for building muscle in the meal guide, for this body weight. */
export function buildRanges(body_kg: number, maintenance: number | null) {
  const range = (low: number, high: number, of = body_kg) => [Math.round(low * of), Math.round(high * of)] as const;
  return {
    protein: range(1.6, 2.2), carbs: range(3, 5), fat: range(0.5, 1.5),
    kcal: maintenance === null ? null : range(1.1, 1.2, maintenance),
  };
}

/** One number from the middle of each range. With calories, the carbs fill what protein and fat leave. */
export function buildSuggestion(body_kg: number, maintenance: number | null): Partial<TargetForm> {
  const protein = Math.round(1.9 * body_kg);
  const fat = Math.round(body_kg);
  if (maintenance === null) return { protein: String(protein), carbs: String(Math.round(4 * body_kg)), fat: String(fat) };
  const kcal = Math.min(10_000, Math.round((1.15 * maintenance) / 10) * 10);
  // The database accepts at most 2,000 g.
  const carbs = Math.min(2000, Math.max(Math.round(3 * body_kg), Math.round((kcal - 4 * protein - 9 * fat) / 4)));
  return { kcal: String(kcal), protein: String(protein), carbs: String(carbs), fat: String(fat) };
}
