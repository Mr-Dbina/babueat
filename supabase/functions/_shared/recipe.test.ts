import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PlanError } from './plan.ts';
import { getRecipe, type AskRecipe, type RecipeMeal, type RecipeStore } from './recipe.ts';

const MEAL_ID = '22222222-2222-4222-8222-222222222222';
const BODY = { meal_id: MEAL_ID };
const RICE: RecipeMeal = {
  household_id: 'home', dish: 'Sinangag', servings: 2, ingredients: [{ ingredient_id: 'rice', qty: 160 }], steps: null,
  foods: [{ id: 'rice', name: 'Rice', unit: 'g', allergens: [] }], appliances: ['stove'], allergies: [],
};
const EGG: RecipeMeal = {
  ...RICE, dish: 'Tortang talong', ingredients: [{ ingredient_id: 'egg', qty: 2 }], foods: [{ id: 'egg', name: 'Egg', unit: 'pc', allergens: ['egg'] }],
};
const STEPS = ['Wash the rice.', 'Boil it for 15 minutes.'];
const reply = (...steps: unknown[]) => JSON.stringify({ steps });
const code = (expected: string) => (e: unknown) => e instanceof PlanError && e.code === expected;

/** `during` changes the meal while Groq is writing. `limit` is how many new recipes are left today. */
function setUp(first: RecipeMeal, answers: string[], { during, limit = 30 }: { during?: (meal: RecipeMeal) => RecipeMeal | null; limit?: number } = {}) {
  let meal: RecipeMeal | null = first;
  const asked: string[] = [];
  let started = 0;
  let finished = 0;
  const store: RecipeStore = {
    load: async () => meal,
    isMember: async (_, user) => user === 'ana',
    start: async () => {
      if (started >= limit) throw new PlanError('recipe_limit');
      return `request-${++started}`;
    },
    save: async (_, expected, steps) => {
      if (!meal || meal.dish !== expected.dish) return false;
      meal = { ...meal, steps };
      return true;
    },
    finish: async () => { finished++; },
  };
  const ask: AskRecipe = async (request) => {
    asked.push(request.messages[0].content);
    if (during && meal) meal = during(meal);
    return answers[asked.length - 1] ?? '';
  };
  const run = (user = 'ana', body: unknown = BODY) => getRecipe(body, user, store, ask);
  return { run, asked, store, saved: () => meal?.steps ?? null, used: () => [started, finished] };
}

test('steps are written once, saved, and free the second time', async () => {
  const { run, asked, saved, used } = setUp(RICE, [reply(' Wash the rice. ', STEPS[1])]);
  const recipe = { dish: 'Sinangag', servings: 2, ingredients: RICE.ingredients, steps: STEPS };
  assert.deepEqual(await run(), recipe);
  assert.deepEqual(saved(), STEPS);
  assert.deepEqual(await run(), recipe);
  assert.equal(asked.length, 1);
  assert.deepEqual(used(), [1, 1]);
  assert.match(asked[0], /"Sinangag", for 2 people/);
  assert.match(asked[0], /Rice 160 g/);
});

test('an allergen in the steps is asked again, and never saved', async () => {
  const allergic = { ...RICE, allergies: ['egg'] };
  const second = setUp(allergic, [reply('Top with a fried egg.'), reply(...STEPS)]);
  assert.deepEqual((await second.run()).steps, STEPS);
  assert.match(second.asked[1], /it mentions egg/);
  const never = setUp(allergic, [reply('Top with itlog.'), reply('Add an egg.')]);
  await assert.rejects(never.run(), code('bad_reply'));
  assert.deepEqual([never.saved(), never.used()], [null, [1, 1]]);
});

test('an allergy added after the recipe was saved is caught on reopening', async () => {
  // The meal itself is unsafe now: no steps, and Groq is not asked.
  const unsafe = setUp({ ...EGG, steps: STEPS, allergies: ['egg'] }, []);
  await assert.rejects(unsafe.run(), code('setup_changed'));
  assert.deepEqual([unsafe.asked.length, unsafe.used()], [0, [0, 0]]);
  // Only the old steps name it: they are written again.
  const old = setUp({ ...RICE, steps: ['Serve with egg.'], allergies: ['egg'] }, [reply(...STEPS)]);
  assert.deepEqual((await old.run()).steps, STEPS);
});
test('new presets and typed allergies are caught on reopening', async () => {
  const oil = { ...RICE, steps: STEPS, foods: [{ id: 'rice', name: 'Rice', unit: 'g', allergens: ['garlic'] }] };
  for (const allergy of ['garlic', 'other:rice']) await assert.rejects(setUp({ ...oil, dish: 'Lugaw', allergies: [allergy] }, []).run(), code('setup_changed'), allergy);
  for (const [allergy, step] of [['garlic', 'Fry the garlic.'], ['banana', 'Serve with saging.'], ['other:ginger', 'Add ginger.']]) {
    const old = setUp({ ...RICE, dish: 'Lugaw', steps: [step], allergies: [allergy] }, [reply(step), reply(...STEPS)]);
    assert.deepEqual((await old.run()).steps, STEPS, allergy);
    assert.match(old.asked[1], new RegExp(`it mentions ${allergy.replace('other:', '')}\\.`));
  }
});
test('an allergy added while Groq writes is caught before saving', async () => {
  const steps = setUp(RICE, [reply('Add egg.'), reply('Add egg.')], { during: (m) => ({ ...m, allergies: ['egg'] }) });
  await assert.rejects(steps.run(), code('bad_reply'));
  const meal = setUp(EGG, [reply(...STEPS)], { during: (m) => ({ ...m, allergies: ['egg'] }) });
  await assert.rejects(meal.run(), code('setup_changed'));
  assert.deepEqual([steps.saved(), meal.saved()], [null, null]);
});

test('a swap while Groq writes throws the old steps away', async () => {
  for (const during of [() => EGG, () => null, (m: RecipeMeal) => ({ ...m, ingredients: [{ ingredient_id: 'rice', qty: 999 }] })]) {
    const { run, saved, used } = setUp(RICE, [reply(...STEPS)], { during });
    await assert.rejects(run(), code('meal_changed'));
    assert.deepEqual([saved(), used()], [null, [1, 1]]);
  }
});
test('a swap between the last check and saving is refused by the database', async () => {
  const { run, store, used } = setUp(RICE, [reply(...STEPS)]);
  store.save = async () => false;
  await assert.rejects(run(), code('meal_changed'));
  assert.deepEqual(used(), [1, 1]);
});

test('bad answers from Groq are refused after two tries', async () => {
  const bad = ['', 'null', '[]', '{"steps":[', reply(), reply('  '), reply(5), reply('a'.repeat(501)), reply(...Array(13).fill('Stir.')), '{"steps":"Stir."}'];
  for (const text of bad) {
    const { run, asked, saved } = setUp(RICE, [text, text]);
    await assert.rejects(run(), code('bad_reply'), text);
    assert.deepEqual([asked.length, saved()], [2, null]);
  }
});
test('a busy Groq frees the request', async () => {
  const { store, used } = setUp(RICE, []);
  await assert.rejects(getRecipe(BODY, 'ana', store, async () => { throw new PlanError('groq_busy'); }), code('groq_busy'));
  assert.deepEqual(used(), [1, 1]);
});

test('bad input, another household and a replaced plan are refused before Groq', async () => {
  const { run, asked } = setUp({ ...RICE, steps: STEPS }, []);
  for (const body of [null, {}, { meal_id: 'x' }]) await assert.rejects(run('ana', body), code('invalid_input'));
  await assert.rejects(run('ben'), code('not_found'));
  const gone = setUp(RICE, []);
  gone.store.load = async () => null;
  await assert.rejects(gone.run(), code('not_found'));
  assert.equal(asked.length, 0);
});
test('the daily limit stops new recipes but not saved ones', async () => {
  await assert.rejects(setUp(RICE, [], { limit: 0 }).run(), code('recipe_limit'));
  assert.deepEqual((await setUp({ ...RICE, steps: STEPS }, [], { limit: 0 }).run()).steps, STEPS);
});

test('a gym meal shows its own steps, without Groq and without using a request', async () => {
  const { run, asked, used } = setUp({ ...RICE, dish_steps: STEPS }, []);
  assert.deepEqual((await run()).steps, STEPS);
  assert.deepEqual([asked.length, used()], [0, [0, 0]]);
});
test('a gym meal is refused when its steps name a new allergy, because they are not written again', async () => {
  const vinegar = { id: 'vinegar', name: 'Vinegar', unit: 'ml', allergens: ['yeast'] };
  const meal = { ...RICE, dish_steps: ['Serve with vinegar on the side.'], foods: [...RICE.foods, vinegar] };
  for (const allergy of ['yeast', 'other:vinegar']) {
    const { run, asked } = setUp({ ...meal, allergies: [allergy] }, []);
    await assert.rejects(run(), code('setup_changed'), allergy);
    assert.equal(asked.length, 0);
  }
});
