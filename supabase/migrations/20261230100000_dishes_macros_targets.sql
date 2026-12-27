-- Phase 11: gym meals from the shared list, macros with a source, and daily targets (US-12).

-- Where a macro comes from. kcal, protein_g, carbs_g and fat_g exist since phase 10, for 100 g, 100 ml or 1 piece. Null means unknown.
alter table public.ingredients
  add column fiber_g numeric(5, 1) check (fiber_g >= 0),
  add column macro_source text check (macro_source in ('usda', 'label')),
  -- The FoodData Central ID, or the product and the date its label was read.
  add column macro_ref text check (char_length(macro_ref) between 1 and 200),
  -- True when the numbers are of a similar food, such as another cut of pork.
  add column macro_estimated boolean not null default false,
  -- How much of the bought weight can be eaten, without bone, shell or peel. Null means unknown.
  add column edible_pct smallint check (edible_pct between 1 and 100),
  -- Someone's own food needs no source.
  add constraint shared_macros_have_source check (
    household_id is not null
    or num_nonnulls(kcal, protein_g, carbs_g, fat_g, fiber_g) = 0
    or (macro_source is not null and macro_ref is not null)
  );

-- Dishes: loaded by supabase/seed.sql, read only in the app.

create table public.dishes (
  id text primary key check (id ~ '^[a-z0-9-]{1,60}$'),
  name text not null check (char_length(name) between 1 and 200),
  category text not null check (category in ('breakfast', 'chicken', 'beef-pork', 'fish-seafood', 'plant-based', 'shake-night')),
  minutes integer check (minutes > 0),
  steps text[] not null check (cardinality(steps) > 0),
  -- What the cut version changes, in words. Null when the dish has no cut version.
  cut_note text check (char_length(cut_note) between 1 and 300),
  source text not null check (char_length(source) between 1 and 300)
);

-- For one serving, in the ingredient's own unit: raw and without bone, shell or peel. Rice is uncooked.
create table public.dish_ingredients (
  dish_id text not null references public.dishes (id) on delete cascade,
  ingredient_id text not null references public.ingredients (id),
  -- Zero when only the cut version uses it.
  qty integer not null check (qty >= 0),
  -- Null when the cut version uses the same amount, zero when it leaves this out.
  cut_qty integer check (cut_qty >= 0),
  -- The main protein only: the amounts for a body weight of 60, 70, 80, 90 and 100 kg. Null when the amount never changes.
  scaled_qty integer[] check (cardinality(scaled_qty) = 5),
  primary key (dish_id, ingredient_id),
  constraint used_in_a_version check (qty > 0 or coalesce(cut_qty, 0) > 0)
);

revoke all on public.dishes, public.dish_ingredients from public, anon, authenticated;
grant select on public.dishes, public.dish_ingredients to authenticated;
grant select, insert, update, delete on public.dishes, public.dish_ingredients to service_role;

alter table public.dishes enable row level security;
alter table public.dish_ingredients enable row level security;
create policy "Signed-in users read" on public.dishes for select to authenticated using (true);
create policy "Signed-in users read" on public.dish_ingredients for select to authenticated using (true);

-- Daily targets. Null means not set. Only the account itself reads them, through the policies of phase 4.
alter table public.households
  add column goal text check (goal in ('maintain', 'cut', 'build')),
  add column body_kg numeric(4, 1) check (body_kg between 30 and 300),
  add column target_kcal integer check (target_kcal between 800 and 10000),
  add column target_protein_g integer check (target_protein_g between 0 and 1000),
  add column target_carbs_g integer check (target_carbs_g between 0 and 2000),
  add column target_fat_g integer check (target_fat_g between 0 and 1000);
grant update (goal, body_kg, target_kcal, target_protein_g, target_carbs_g, target_fat_g) on public.households to authenticated;

-- Null when Groq chose the meal. A dish that a plan uses cannot be deleted.
alter table public.plan_meals
  add column dish_id text references public.dishes (id),
  add column is_cut boolean not null default false,
  add constraint cut_needs_a_dish check (dish_id is not null or not is_cut);

-- Picking a gym meal does not use Groq, so it has its own kind. It waits for a plan or a price like the others, and has no daily limit.
alter table public.plan_requests
  drop constraint plan_requests_kind_check,
  add constraint plan_requests_kind_check check (kind in ('plan', 'price', 'recipe', 'dish'));

-- As in phase 9, and it also saves `dish_id` and `is_cut`. A meal without them gets null and false, also when it replaces a dish.
-- `create or replace` keeps the grants: only service_role may call this.
create or replace function public.save_plan(request uuid, new_plan jsonb, swap_meal uuid default null) returns uuid
language plpgsql volatile set search_path = ''
as $$
declare
  home uuid;
  saved uuid;
  eaters integer;
begin
  update public.plan_requests set finished_at = now()
  where id = request and kind in ('plan', 'dish') and finished_at is null and started_at > now() - interval '1 minute'
  returning household_id into home;
  if home is null then
    raise exception 'server_error';
  end if;
  select coalesce((new_plan ->> 'servings')::integer, people) into eaters from public.households where id = home;

  if swap_meal is null then
    update public.plans set status = 'replaced' where household_id = home and status = 'current';
    insert into public.plans (household_id, budget_centavos, days, total_centavos)
    values (home, (new_plan ->> 'budget_centavos')::integer, (new_plan ->> 'days')::integer, (new_plan ->> 'total_centavos')::integer)
    returning id into saved;
    insert into public.plan_meals (plan_id, household_id, day, meal, dish, ingredients, servings, dish_id, is_cut)
    select saved, home, m.day, m.meal, m.dish, m.ingredients, eaters, m.dish_id, coalesce(m.is_cut, false)
    from jsonb_to_recordset(new_plan -> 'meals')
      as m (day integer, meal text, dish text, ingredients jsonb, dish_id text, is_cut boolean);
  else
    -- The old recipe steps belong to the old dish.
    update public.plan_meals as old
    set dish = new_plan #>> '{meals,0,dish}', ingredients = new_plan #> '{meals,0,ingredients}', servings = eaters, steps = null,
      dish_id = new_plan #>> '{meals,0,dish_id}', is_cut = coalesce((new_plan #>> '{meals,0,is_cut}')::boolean, false)
    from public.plans as p
    where old.id = swap_meal and old.household_id = home and p.id = old.plan_id and p.status = 'current'
    returning old.plan_id into saved;
    if saved is null then
      raise exception 'not_found';
    end if;
    update public.plans set total_centavos = (new_plan ->> 'total_centavos')::integer where id = saved;
  end if;

  perform private.save_groceries(saved, home, new_plan -> 'groceries');

  -- An allergy that the server did not check for this plan. It also covers typed allergies, which no ingredient is tagged with.
  if exists (
    select 1 from public.households
    where id = home and not allergies <@ array(select jsonb_array_elements_text(coalesce(new_plan -> 'allergies', '[]')))
  ) then
    raise exception 'setup_changed';
  end if;

  -- The last check for NFR-4. It reads the allergies again, because someone may have added one while Groq was choosing.
  if exists (
    select 1
    from public.plan_meals as m
    join public.households as h on h.id = m.household_id
    cross join jsonb_array_elements(m.ingredients) as part
    left join public.ingredients as i on i.id = part ->> 'ingredient_id'
    where m.plan_id = saved and (i.id is null or i.allergens && h.allergies)
  ) then
    raise exception 'setup_changed';
  end if;
  return saved;
end;
$$;
