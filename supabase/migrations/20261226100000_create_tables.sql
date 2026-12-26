-- The ten tables of docs/BLUEPRINT.md section 4, with row-level security (SEC-1) and invite codes (SEC-3).
-- Money is whole centavos (NFR-3). Amounts use the ingredient's own unit: g, ml or pc.

-- Prices and ingredients: loaded by supabase/seed.sql, read only in the app.

create table public.ingredients (
  id text primary key,
  name text not null,
  market text not null check (market in ('palengke', 'supermarket')),
  food_group text not null,
  unit text not null check (unit in ('g', 'ml', 'pc')),
  price_qty integer check (price_qty > 0),
  buy_step integer check (buy_step > 0),
  -- The same words as ALLERGENS in supabase/functions/_shared/budget.ts.
  allergens text[] not null default '{}'
    check (allergens <@ array['peanut', 'milk', 'egg', 'fish', 'shellfish', 'soy', 'wheat', 'sesame']),
  -- An ingredient without an official price has neither amount.
  check ((price_qty is null) = (buy_step is null))
);

create table public.price_sources (
  id text primary key,
  name text not null,
  area text not null check (area in ('NCR', 'BICOL', 'PH')),
  report_date date not null,
  price_kind text not null check (price_kind in ('prevailing', 'suggested')),
  url text not null
);

create table public.official_prices (
  ingredient_id text not null references public.ingredients (id),
  price_source_id text not null references public.price_sources (id),
  price_centavos integer not null constraint con_2_official_price check (price_centavos > 0),
  constraint con_3_one_price_per_source primary key (ingredient_id, price_source_id)
);

-- Household data: visible to members only.

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  -- 20 characters from a random UUID, about 76 random bits.
  invite_code text not null unique
    default upper(left(replace(gen_random_uuid()::text, '-', ''), 20)),
  region text not null check (region in ('NCR', 'BICOL')),
  people integer not null default 1 check (people between 1 and 12),
  appliances text[] not null default '{}',
  diet text check (char_length(diet) <= 200),
  -- An unknown allergy must fail here, or it would be silently ignored.
  allergies text[] not null default '{}'
    check (allergies <@ array['peanut', 'milk', 'egg', 'fish', 'shellfish', 'soy', 'wheat', 'sesame']),
  -- Ingredient IDs.
  dislikes text[] not null default '{}'
);

create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (household_id, user_id)
);
create index on public.household_members (user_id);

create table public.household_prices (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  ingredient_id text not null references public.ingredients (id),
  region text not null check (region in ('NCR', 'BICOL')),
  price_centavos integer not null constraint con_2_household_price check (price_centavos > 0),
  price_qty integer not null check (price_qty > 0),
  paid_on date not null default current_date,
  -- The newest price wins, so two prices on one day would be ambiguous.
  unique (household_id, ingredient_id, region, paid_on)
);

create table public.pantry_items (
  household_id uuid not null references public.households (id) on delete cascade,
  ingredient_id text not null references public.ingredients (id),
  qty integer not null check (qty > 0),
  primary key (household_id, ingredient_id)
);

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  budget_centavos integer not null constraint con_2_budget check (budget_centavos > 0),
  days integer not null constraint con_1_days check (days between 1 and 7),
  -- Zero is possible when everything is already at home.
  total_centavos integer not null check (total_centavos >= 0),
  status text not null default 'current' check (status in ('current', 'replaced')),
  created_at timestamptz not null default now(),
  unique (id, household_id)
);
create index on public.plans (household_id);

-- Meals and groceries repeat household_id so their policies need no join. The two-column
-- foreign key keeps it equal to the plan's, so a row cannot be attached to another household's plan.

create table public.plan_meals (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null,
  household_id uuid not null,
  day integer not null check (day between 1 and 7),
  meal text not null check (meal in ('breakfast', 'lunch', 'dinner', 'snack')),
  dish text not null check (char_length(dish) between 1 and 200),
  -- [{ "ingredient_id": "...", "qty": 100 }], the Amount type in budget.ts.
  ingredients jsonb not null check (jsonb_typeof(ingredients) = 'array'),
  -- Empty until the recipe is opened for the first time (API-2).
  steps text[],
  unique (plan_id, day, meal),
  foreign key (plan_id, household_id) references public.plans (id, household_id) on delete cascade
);
create index on public.plan_meals (household_id);

create table public.grocery_items (
  plan_id uuid not null,
  household_id uuid not null,
  ingredient_id text not null references public.ingredients (id),
  buy_qty integer not null check (buy_qty > 0),
  cost_centavos integer not null constraint con_2_grocery_cost check (cost_centavos > 0),
  -- Where the price came from and its date, as shown when the plan was made.
  price_label text not null,
  price_date date not null,
  ticked boolean not null default false,
  primary key (plan_id, ingredient_id),
  foreign key (plan_id, household_id) references public.plans (id, household_id) on delete cascade
);
create index on public.grocery_items (household_id);

-- Who can reach what. Start from nothing, because hosted projects differ in what they grant by default.

revoke all on
  public.ingredients, public.price_sources, public.official_prices, public.households, public.household_members,
  public.household_prices, public.pantry_items, public.plans, public.plan_meals, public.grocery_items
from public, anon, authenticated;

grant select on
  public.ingredients, public.price_sources, public.official_prices, public.households, public.household_members
to authenticated;
-- Not id or invite_code: a member could otherwise set a code that is easy to guess.
grant update (name, region, people, appliances, diet, allergies, dislikes) on public.households to authenticated;
grant select, insert, update, delete on
  public.household_prices, public.pantry_items, public.plans, public.plan_meals, public.grocery_items
to authenticated;
grant select, insert, update, delete on
  public.ingredients, public.price_sources, public.official_prices, public.households, public.household_members,
  public.household_prices, public.pantry_items, public.plans, public.plan_meals, public.grocery_items
to service_role;

-- Outside `public`, so the API does not expose it. It reads household_members as its owner,
-- which stops that table's own policy from calling itself.
create schema private;
grant usage on schema private to authenticated;

create function private.my_household_ids() returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select household_id from public.household_members where user_id = (select auth.uid());
$$;
revoke all on function private.my_household_ids() from public;
grant execute on function private.my_household_ids() to authenticated;

alter table public.ingredients enable row level security;
alter table public.price_sources enable row level security;
alter table public.official_prices enable row level security;
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_prices enable row level security;
alter table public.pantry_items enable row level security;
alter table public.plans enable row level security;
alter table public.plan_meals enable row level security;
alter table public.grocery_items enable row level security;

create policy "Signed-in users read" on public.ingredients for select to authenticated using (true);
create policy "Signed-in users read" on public.price_sources for select to authenticated using (true);
create policy "Signed-in users read" on public.official_prices for select to authenticated using (true);

-- Households and memberships are created only by the two functions below.
create policy "Members read" on public.households for select to authenticated
  using (id in (select private.my_household_ids()));
create policy "Members edit the setup" on public.households for update to authenticated
  using (id in (select private.my_household_ids()))
  with check (id in (select private.my_household_ids()));
create policy "Members see each other" on public.household_members for select to authenticated
  using (household_id in (select private.my_household_ids()));

create policy "Members only" on public.household_prices for all to authenticated
  using (household_id in (select private.my_household_ids()))
  with check (household_id in (select private.my_household_ids()));
create policy "Members only" on public.pantry_items for all to authenticated
  using (household_id in (select private.my_household_ids()))
  with check (household_id in (select private.my_household_ids()));
create policy "Members only" on public.plans for all to authenticated
  using (household_id in (select private.my_household_ids()))
  with check (household_id in (select private.my_household_ids()));
create policy "Members only" on public.plan_meals for all to authenticated
  using (household_id in (select private.my_household_ids()))
  with check (household_id in (select private.my_household_ids()));
create policy "Members only" on public.grocery_items for all to authenticated
  using (household_id in (select private.my_household_ids()))
  with check (household_id in (select private.my_household_ids()));

-- Creates a household with the caller as its first member and returns its ID.
create function public.create_household(household_name text, household_region text) returns uuid
language sql volatile security definer set search_path = ''
as $$
  with created as (
    insert into public.households (name, region) values (household_name, household_region) returning id
  )
  insert into public.household_members (household_id, user_id)
  select id, (select auth.uid()) from created
  returning household_id;
$$;

-- Adds the caller to the household with this code and returns its ID, or null when no household has it.
-- Spaces, dashes and lower case are accepted.
create function public.join_household_by_invite_code(code text) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  found_id uuid;
begin
  select id into found_id from public.households
  where invite_code = upper(regexp_replace(code, '[^0-9A-Za-z]', '', 'g'));
  if found_id is not null then
    insert into public.household_members (household_id, user_id)
    values (found_id, (select auth.uid()))
    on conflict do nothing;
  end if;
  return found_id;
end;
$$;

-- Hosted projects may grant new functions to anon directly, so name it as well as public.
revoke all on function public.create_household(text, text) from public, anon;
revoke all on function public.join_household_by_invite_code(text) from public, anon;
grant execute on function public.create_household(text, text) to authenticated;
grant execute on function public.join_household_by_invite_code(text) to authenticated;
