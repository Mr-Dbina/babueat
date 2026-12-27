-- The same list as REGION_NAMES in supabase/functions/_shared/budget.ts. 'PH' is a nationwide price or an unknown location.
create function private.known_region(region text) returns boolean
language sql immutable set search_path = ''
as $$
  select region in (
    'PH', 'NCR', 'CAR', 'ILOCOS', 'CAGAYAN_VALLEY', 'CENTRAL_LUZON', 'CALABARZON', 'MIMAROPA', 'BICOL', 'WESTERN_VISAYAS', 'NEGROS_ISLAND',
    'CENTRAL_VISAYAS', 'EASTERN_VISAYAS', 'ZAMBOANGA', 'NORTHERN_MINDANAO', 'DAVAO', 'SOCCSKSARGEN', 'CARAGA', 'BANGSAMORO'
  );
$$;
-- A check runs as whoever writes the row.
revoke all on function private.known_region(text) from public;
grant execute on function private.known_region(text) to authenticated, service_role;

alter table public.households
  drop constraint households_region_check,
  add constraint households_region_check check (private.known_region(region)),
  alter column region set default 'PH';
alter table public.household_prices
  drop constraint household_prices_region_check,
  add constraint household_prices_region_check check (private.known_region(region));
alter table public.price_sources
  drop constraint price_sources_area_check,
  add constraint price_sources_area_check check (private.known_region(area));

-- Returns the caller's record, and makes it the first time. The lock stops two calls at once from making two.
create function public.open_my_household() returns public.households
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  mine public.households;
begin
  if me is null then
    raise exception 'not_signed_in';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text, 0));
  select h.* into mine from public.households as h
  join public.household_members as m on m.household_id = h.id where m.user_id = me;
  if mine.id is null then
    insert into public.households default values returning * into mine;
    insert into public.household_members (household_id, user_id) values (mine.id, me);
  end if;
  return mine;
end;
$$;
revoke all on function public.open_my_household() from public, anon;
grant execute on function public.open_my_household() to authenticated;

-- A food without a household is on the shared list. The others belong to one account.
alter table public.ingredients
  add column household_id uuid references public.households (id) on delete cascade,
  -- For 100 g, 100 ml or 1 piece. Null when unknown.
  add column kcal numeric(6, 1) check (kcal >= 0),
  add column protein_g numeric(5, 1) check (protein_g >= 0),
  add column carbs_g numeric(5, 1) check (carbs_g >= 0),
  add column fat_g numeric(5, 1) check (fat_g >= 0),
  add constraint own_food_id check (case when household_id is null then id not like 'own-%' else id ~ '^own-[a-z0-9-]{1,60}$' end),
  add constraint own_food_name check (household_id is null or (char_length(name) between 2 and 60 and name = btrim(name))),
  add constraint macros_together check (num_nulls(kcal, protein_g, carbs_g, fat_g) in (0, 4));
create index on public.ingredients (household_id) where household_id is not null;

drop policy "Signed-in users read" on public.ingredients;
create policy "Shared foods and own foods" on public.ingredients for select to authenticated
  using (household_id is null or household_id in (select private.my_household_ids()));
create policy "Add own foods" on public.ingredients for insert to authenticated
  with check (household_id in (select private.my_household_ids()));
-- A food in a plan stays, or the plan could not show or check it.
create policy "Delete own unused foods" on public.ingredients for delete to authenticated
  using (household_id in (select private.my_household_ids()) and not exists (
    select 1 from public.plan_meals as m
    where m.household_id = ingredients.household_id
      and m.ingredients @> jsonb_build_array(jsonb_build_object('ingredient_id', ingredients.id))
  ));
grant insert, delete on public.ingredients to authenticated;

-- Deleting an own food also deletes its prices and what is at home.
alter table public.household_prices
  drop constraint household_prices_ingredient_id_fkey,
  add constraint household_prices_ingredient_id_fkey foreign key (ingredient_id) references public.ingredients (id) on delete cascade;
alter table public.pantry_items
  drop constraint pantry_items_ingredient_id_fkey,
  add constraint pantry_items_ingredient_id_fkey foreign key (ingredient_id) references public.ingredients (id) on delete cascade;

-- The food must be one that this account can see.
drop policy "Members only" on public.pantry_items;
create policy "Members only" on public.pantry_items for all to authenticated
  using (household_id in (select private.my_household_ids()))
  with check (
    household_id in (select private.my_household_ids())
    and exists (select 1 from public.ingredients as i where i.id = ingredient_id)
  );
