-- Phase 7: only the server writes plans (SEC-5), at most 10 requests per household per day and one at a time (SEC-4, FAIL-6).

-- Members read plans and tick groceries. Everything else goes through save_plan below.
drop policy "Members only" on public.plans;
drop policy "Members only" on public.plan_meals;
drop policy "Members only" on public.grocery_items;
revoke insert, update, delete on public.plans, public.plan_meals, public.grocery_items from authenticated;
grant update (ticked) on public.grocery_items to authenticated;

create policy "Members read" on public.plans for select to authenticated
  using (household_id in (select private.my_household_ids()));
create policy "Members read" on public.plan_meals for select to authenticated
  using (household_id in (select private.my_household_ids()));
create policy "Members read" on public.grocery_items for select to authenticated
  using (household_id in (select private.my_household_ids()));
create policy "Members tick" on public.grocery_items for update to authenticated
  using (household_id in (select private.my_household_ids()))
  with check (household_id in (select private.my_household_ids()));

create unique index one_current_plan on public.plans (household_id) where status = 'current';

-- One row for each new plan or swap, also when it fails. The app cannot see this table.
create table public.plan_requests (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  manila_day date not null default (now() at time zone 'Asia/Manila')::date,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index on public.plan_requests (household_id, manila_day);
alter table public.plan_requests enable row level security;
revoke all on public.plan_requests from public, anon, authenticated;
grant select, insert, update, delete on public.plan_requests to service_role;

-- The errors raised below are the codes of PlanError in supabase/functions/_shared/plan.ts.

-- Takes one of today's requests and returns its ID. A request that never finished stops blocking after a minute.
create function public.start_plan_request(for_household uuid) returns uuid
language plpgsql volatile set search_path = ''
as $$
declare
  new_id uuid;
begin
  -- Two taps at the same moment wait for each other here.
  perform 1 from public.households where id = for_household for update;
  if exists (
    select 1 from public.plan_requests
    where household_id = for_household and finished_at is null and started_at > now() - interval '1 minute'
  ) then
    raise exception 'already_running';
  end if;
  if (
    select count(*) from public.plan_requests
    where household_id = for_household and manila_day = (now() at time zone 'Asia/Manila')::date
  ) >= 10 then
    raise exception 'daily_limit';
  end if;
  insert into public.plan_requests (household_id) values (for_household) returning id into new_id;
  return new_id;
end;
$$;

-- Saves a new plan, or one swapped meal when `swap_meal` is given, together with the whole grocery list.
-- An error anywhere saves nothing. `new_plan` holds budget_centavos, days, total_centavos, meals and groceries.
create function public.save_plan(request uuid, new_plan jsonb, swap_meal uuid default null) returns uuid
language plpgsql volatile set search_path = ''
as $$
declare
  home uuid;
  saved uuid;
begin
  update public.plan_requests set finished_at = now()
  where id = request and finished_at is null and started_at > now() - interval '1 minute'
  returning household_id into home;
  if home is null then
    raise exception 'server_error';
  end if;

  if swap_meal is null then
    update public.plans set status = 'replaced' where household_id = home and status = 'current';
    insert into public.plans (household_id, budget_centavos, days, total_centavos)
    values (home, (new_plan ->> 'budget_centavos')::integer, (new_plan ->> 'days')::integer, (new_plan ->> 'total_centavos')::integer)
    returning id into saved;
    insert into public.plan_meals (plan_id, household_id, day, meal, dish, ingredients)
    select saved, home, m.day, m.meal, m.dish, m.ingredients
    from jsonb_to_recordset(new_plan -> 'meals') as m (day integer, meal text, dish text, ingredients jsonb);
  else
    -- The old recipe steps belong to the old dish.
    update public.plan_meals as old
    set dish = new_plan #>> '{meals,0,dish}', ingredients = new_plan #> '{meals,0,ingredients}', steps = null
    from public.plans as p
    where old.id = swap_meal and old.household_id = home and p.id = old.plan_id and p.status = 'current'
    returning old.plan_id into saved;
    if saved is null then
      raise exception 'not_found';
    end if;
    update public.plans set total_centavos = (new_plan ->> 'total_centavos')::integer where id = saved;
    delete from public.grocery_items
    where plan_id = saved
      and ingredient_id not in (select g ->> 'ingredient_id' from jsonb_array_elements(new_plan -> 'groceries') as g);
  end if;

  -- A tick stays only while the amount to buy is the same.
  insert into public.grocery_items as old (plan_id, household_id, ingredient_id, buy_qty, cost_centavos, price_label, price_date)
  select saved, home, g.ingredient_id, g.buy_qty, g.cost_centavos, g.price_label, g.price_date
  from jsonb_to_recordset(new_plan -> 'groceries')
    as g (ingredient_id text, buy_qty integer, cost_centavos integer, price_label text, price_date date)
  on conflict (plan_id, ingredient_id) do update
  set buy_qty = excluded.buy_qty, cost_centavos = excluded.cost_centavos,
    price_label = excluded.price_label, price_date = excluded.price_date,
    ticked = old.ticked and old.buy_qty = excluded.buy_qty;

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

revoke all on function public.start_plan_request(uuid) from public, anon, authenticated;
revoke all on function public.save_plan(uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.start_plan_request(uuid) to service_role;
grant execute on function public.save_plan(uuid, jsonb, uuid) to service_role;
