-- Phase 12: the user marks a meal as eaten, and each gym meal knows the equipment it needs (US-13).

-- Null means not eaten yet, also for every plan from before this phase.
alter table public.plan_meals add column eaten_at timestamptz;

-- This one column only. Every other column of a meal still changes only through save_plan.
grant update (eaten_at) on public.plan_meals to authenticated;
create policy "Members mark as eaten" on public.plan_meals for update to authenticated
  using (
    household_id in (select private.my_household_ids())
    and exists (select 1 from public.plans as p where p.id = plan_id and p.status = 'current')
  )
  with check (
    household_id in (select private.my_household_ids())
    and exists (select 1 from public.plans as p where p.id = plan_id and p.status = 'current')
  );

-- Groups of IDs from APPLIANCES in src/utils/setup.ts. The kitchen needs one from every group: [["stove", "charcoal"], ["rice-cooker"]].
-- An empty list needs no cooking equipment.
alter table public.dishes add column equipment jsonb not null default '[]' check (jsonb_typeof(equipment) = 'array');

-- As in phase 11, and a swap clears `eaten_at`, because the new meal has not been eaten.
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
      dish_id = new_plan #>> '{meals,0,dish_id}', is_cut = coalesce((new_plan #>> '{meals,0,is_cut}')::boolean, false),
      eaten_at = null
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
