-- Phase 8: shared grocery ticks (US-7), recipes (API-2, US-8) and the household's own prices (API-3, US-9).

-- The grocery screen listens to both. A swap or a new price also changes the plan's total.
alter publication supabase_realtime add table public.grocery_items, public.plans;

-- How many people the amounts of a meal are for. Older meals get the size their household has now.
alter table public.plan_meals add column servings integer not null default 1 check (servings between 1 and 12);
update public.plan_meals as m set servings = h.people from public.households as h where h.id = m.household_id;

-- Prices are saved by save_price, together with the new costs.
drop policy "Members only" on public.household_prices;
revoke insert, update, delete on public.household_prices from authenticated;
create policy "Members read" on public.household_prices for select to authenticated
  using (household_id in (select private.my_household_ids()));

alter table public.plan_requests add column kind text not null default 'plan' check (kind in ('plan', 'price', 'recipe'));

-- The errors raised below are the codes of PlanError in supabase/functions/_shared/plan.ts.

-- A plan, a swap and a price wait for each other, because each one saves the whole grocery list. A recipe does not.
-- Limits for one Manila day: 10 plans and swaps, and 30 new recipes. A price has none.
drop function public.start_plan_request(uuid);
create function public.start_plan_request(for_household uuid, request_kind text default 'plan') returns uuid
language plpgsql volatile set search_path = ''
as $$
declare
  new_id uuid;
  used integer;
begin
  -- Two taps at the same moment wait for each other here.
  perform 1 from public.households where id = for_household for update;
  if request_kind <> 'recipe' and exists (
    select 1 from public.plan_requests
    where household_id = for_household and kind <> 'recipe'
      and finished_at is null and started_at > now() - interval '1 minute'
  ) then
    raise exception 'already_running';
  end if;
  select count(*) into used from public.plan_requests
  where household_id = for_household and kind = request_kind and manila_day = (now() at time zone 'Asia/Manila')::date;
  if request_kind = 'plan' and used >= 10 then
    raise exception 'daily_limit';
  end if;
  if request_kind = 'recipe' and used >= 30 then
    raise exception 'recipe_limit';
  end if;
  insert into public.plan_requests (household_id, kind) values (for_household, request_kind) returning id into new_id;
  return new_id;
end;
$$;

-- Replaces a plan's grocery list. A tick stays while the amount to buy is the same, and always on the food in `keep_tick`.
create function private.save_groceries(for_plan uuid, home uuid, groceries jsonb, keep_tick text default null) returns void
language sql volatile set search_path = ''
as $$
  delete from public.grocery_items
  where plan_id = for_plan and ingredient_id not in (select g ->> 'ingredient_id' from jsonb_array_elements(groceries) as g);

  insert into public.grocery_items as old (plan_id, household_id, ingredient_id, buy_qty, cost_centavos, price_label, price_date)
  select for_plan, home, g.ingredient_id, g.buy_qty, g.cost_centavos, g.price_label, g.price_date
  from jsonb_to_recordset(groceries)
    as g (ingredient_id text, buy_qty integer, cost_centavos integer, price_label text, price_date date)
  on conflict (plan_id, ingredient_id) do update
  set buy_qty = excluded.buy_qty, cost_centavos = excluded.cost_centavos,
    price_label = excluded.price_label, price_date = excluded.price_date,
    ticked = old.ticked and (old.buy_qty = excluded.buy_qty or old.ingredient_id is not distinct from keep_tick);
$$;

-- As in phase 7, and it also saves `servings`.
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

-- Saves a price the household paid, and the current plan's new costs when there is a plan. An error saves nothing.
-- `new_price` holds ingredient_id, region, price_centavos, price_qty and paid_on. `new_costs` holds total_centavos and groceries.
create function public.save_price(request uuid, new_price jsonb, new_costs jsonb default null) returns void
language plpgsql volatile set search_path = ''
as $$
declare
  home uuid;
  saved uuid;
begin
  update public.plan_requests set finished_at = now()
  where id = request and kind = 'price' and finished_at is null and started_at > now() - interval '1 minute'
  returning household_id into home;
  if home is null then
    raise exception 'server_error';
  end if;

  insert into public.household_prices (household_id, ingredient_id, region, price_centavos, price_qty, paid_on)
  select home, p.ingredient_id, p.region, p.price_centavos, p.price_qty, p.paid_on
  from jsonb_to_record(new_price) as p (ingredient_id text, region text, price_centavos integer, price_qty integer, paid_on date)
  on conflict (household_id, ingredient_id, region, paid_on) do update
  set price_centavos = excluded.price_centavos, price_qty = excluded.price_qty;

  if new_costs is null then
    return;
  end if;
  update public.plans set total_centavos = (new_costs ->> 'total_centavos')::integer
  where household_id = home and status = 'current'
  returning id into saved;
  if saved is null then
    raise exception 'not_found';
  end if;
  perform private.save_groceries(saved, home, new_costs -> 'groceries', new_price ->> 'ingredient_id');
end;
$$;

grant usage on schema private to service_role;
revoke all on function private.save_groceries(uuid, uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.start_plan_request(uuid, text) from public, anon, authenticated;
revoke all on function public.save_price(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function private.save_groceries(uuid, uuid, jsonb, text) to service_role;
grant execute on function public.start_plan_request(uuid, text) to service_role;
grant execute on function public.save_price(uuid, jsonb, jsonb) to service_role;
