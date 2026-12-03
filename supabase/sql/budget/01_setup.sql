-- Budget: the order of your budget items, so you can move them around.
-- Safe to run more than once. Applied automatically on merge (scripts/apply-database-setup.mjs).
--
-- budget_items.position: where an item sits within its section (lower comes first). Empty for items
-- never moved; those keep their place by when they were added. Adding a column with no default is
-- instant and doesn't lock the table for long. Row-level security on budget_items already covers it.

do $$
begin
  if to_regclass('public.budget_items') is not null then
    alter table public.budget_items add column if not exists position integer;
  end if;
end $$;

-- budget_items.retired_from: the month an item retires (always the 1st). From that month on it isn't
-- part of your budget: nothing can be planned for it, and it's left out of the Budget page, the
-- Dashboard and category lists. Earlier months, and past transactions in it, stay as they were.
-- Empty for items in use.
do $$
begin
  if to_regclass('public.budget_items') is not null then
    alter table public.budget_items add column if not exists retired_from date;
    if not exists (select 1 from pg_constraint where conname = 'budget_items_retired_from_first_of_month') then
      alter table public.budget_items add constraint budget_items_retired_from_first_of_month
        check (retired_from is null or extract(day from retired_from) = 1);
    end if;
  end if;
end $$;

-- Planned amounts for a retired month are skipped, however they're saved (one month, "fill right",
-- copying a year, the planning questions): a retired item can't quietly come back into a total.
create or replace function public.skip_retired_budget_months()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  retired date;
begin
  select i.retired_from into retired from public.budget_items i where i.id = new.budget_item_id;
  if retired is not null and make_date(new.year, new.month, 1) >= retired then
    return null;
  end if;
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.budget_amounts') is not null then
    drop trigger if exists skip_retired_budget_months on public.budget_amounts;
    create trigger skip_retired_budget_months
      before insert or update on public.budget_amounts
      for each row execute function public.skip_retired_budget_months();
  end if;
end $$;

-- Retiring an item clears what was planned for it from that month on (in every later year too), in
-- the same step, so a retired month never has an amount left over. Earlier months are kept.
create or replace function public.clear_retired_budget_months()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.budget_amounts a
   where a.budget_item_id = new.id
     and make_date(a.year, a.month, 1) >= new.retired_from;
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.budget_items') is not null then
    drop trigger if exists clear_retired_budget_months on public.budget_items;
    create trigger clear_retired_budget_months
      after update of retired_from on public.budget_items
      for each row when (new.retired_from is not null and new.retired_from is distinct from old.retired_from)
      execute function public.clear_retired_budget_months();
  end if;
end $$;
