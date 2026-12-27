-- 17 more allergies, and typed ones saved as 'other:<name>'. The same words as ALLERGENS in supabase/functions/_shared/budget.ts.

-- An unknown allergy must still fail here, or it would be silently ignored.
create function private.known_allergies(list text[]) returns boolean
language sql immutable set search_path = ''
as $$
  select cardinality(list) <= 40 and coalesce(bool_and(coalesce(
    a = any (array[
      'peanut', 'milk', 'egg', 'fish', 'shellfish', 'soy', 'wheat', 'sesame',
      'tree-nuts', 'mustard', 'celery', 'lupin', 'mollusks', 'corn', 'coconut', 'garlic', 'onion', 'tomato', 'potato',
      'banana', 'avocado', 'kiwi', 'strawberry', 'cocoa', 'yeast'
    ])
    -- 2 to 40 letters, numbers, spaces, hyphens and apostrophes, in lower case and without a space at the end.
    or (a ~ '^other:[[:alnum:]][[:alnum:] ''-]{1,39}$' and a = lower(a) and a = rtrim(a)),
    false)), true)
  from unnest(list) as a;
$$;
-- A check runs as whoever writes the row.
revoke all on function private.known_allergies(text[]) from public;
grant execute on function private.known_allergies(text[]) to authenticated, service_role;

alter table public.households
  drop constraint households_allergies_check,
  add constraint households_allergies_check check (private.known_allergies(allergies));

-- Tags are never typed ones.
alter table public.ingredients
  drop constraint ingredients_allergens_check,
  add constraint ingredients_allergens_check check (allergens <@ array[
    'peanut', 'milk', 'egg', 'fish', 'shellfish', 'soy', 'wheat', 'sesame',
    'tree-nuts', 'mustard', 'celery', 'lupin', 'mollusks', 'corn', 'coconut', 'garlic', 'onion', 'tomato', 'potato',
    'banana', 'avocado', 'kiwi', 'strawberry', 'cocoa', 'yeast'
  ]);

-- As in phase 8, and it refuses a plan when an allergy was added after the server checked it.
create or replace function public.save_plan(request uuid, new_plan jsonb, swap_meal uuid default null) returns uuid
language plpgsql volatile set search_path = ''
as $$
declare
  home uuid;
  saved uuid;
  eaters integer;
begin
  update public.plan_requests set finished_at = now()
  where id = request and kind = 'plan' and finished_at is null and started_at > now() - interval '1 minute'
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
    insert into public.plan_meals (plan_id, household_id, day, meal, dish, ingredients, servings)
    select saved, home, m.day, m.meal, m.dish, m.ingredients, eaters
    from jsonb_to_recordset(new_plan -> 'meals') as m (day integer, meal text, dish text, ingredients jsonb);
  else
    -- The old recipe steps belong to the old dish.
    update public.plan_meals as old
    set dish = new_plan #>> '{meals,0,dish}', ingredients = new_plan #> '{meals,0,ingredients}', servings = eaters, steps = null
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
