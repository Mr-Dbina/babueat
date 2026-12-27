-- One person per account. The table `households` stays as the account's private record.

-- One block, so it all happens or nothing does.
do $$
declare
  other record;
  copy_id uuid;
begin
  -- An account keeps a household where it is the oldest account. With several, it keeps the one with the newest plan.
  create temporary table kept as
  select distinct on (m.user_id) m.user_id, m.household_id
  from public.household_members as m
  where m.user_id = (
    select o.user_id from public.household_members as o join auth.users as u on u.id = o.user_id
    where o.household_id = m.household_id order by u.created_at, u.id limit 1
  )
  order by m.user_id, (select max(p.created_at) from public.plans as p where p.household_id = m.household_id) desc nulls last, m.household_id;

  -- Any other account gets its own copy of the setup, the prices and the food at home. No household is deleted.
  for other in
    select distinct on (m.user_id) m.user_id, m.household_id from public.household_members as m
    where m.user_id not in (select user_id from kept) order by m.user_id, m.household_id
  loop
    insert into public.households (name, region, appliances, diet, allergies, dislikes)
    select name, region, appliances, diet, allergies, dislikes from public.households where id = other.household_id
    returning id into copy_id;
    insert into public.household_prices (household_id, ingredient_id, region, price_centavos, price_qty, paid_on)
    select copy_id, ingredient_id, region, price_centavos, price_qty, paid_on from public.household_prices where household_id = other.household_id;
    insert into public.pantry_items (household_id, ingredient_id, qty)
    select copy_id, ingredient_id, qty from public.pantry_items where household_id = other.household_id;
    insert into kept values (other.user_id, copy_id);
  end loop;

  delete from public.household_members;
  insert into public.household_members (user_id, household_id) select user_id, household_id from kept;
  drop table kept;
end;
$$;

drop index public.household_members_user_id_idx;
alter table public.household_members
  add constraint one_household_per_account unique (user_id),
  add constraint one_account_per_household unique (household_id);

drop function public.create_household(text, text);
drop function public.join_household_by_invite_code(text);
alter table public.households drop column invite_code, alter column name set default 'BabuEat';

update public.households set people = 1;
alter table public.households drop constraint households_people_check, add constraint households_people_check check (people = 1);
revoke update (name, people) on public.households from authenticated;

-- Nobody else needs to hear about a tick any more.
alter publication supabase_realtime drop table public.grocery_items, public.plans;
