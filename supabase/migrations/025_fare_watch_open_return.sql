-- Слежение без фиксированной недели: отдельно цена туда, цена обратно
-- и проверенный цельный билет на собранные даты.

alter table public.fare_watches
  alter column horizon_months set default 12;

update public.fare_watches
set horizon_months = 12
where horizon_months < 12;

alter table public.fare_snapshots
  add column if not exists leg text not null default 'out',
  add column if not exists pair_key text,
  add column if not exists out_price_rub integer,
  add column if not exists back_price_rub integer,
  add column if not exists whole_price_rub integer;

delete from public.fare_snapshots
where stay_weeks > 0;

update public.fare_snapshots
set pair_key = depart_date::text,
    leg = 'out'
where pair_key is null;

alter table public.fare_snapshots
  alter column pair_key set not null;

alter table public.fare_snapshots
  drop constraint if exists fare_snapshots_leg_check;

alter table public.fare_snapshots
  add constraint fare_snapshots_leg_check
  check (leg in ('out', 'back', 'round'));

alter table public.fare_snapshots
  drop constraint if exists fare_snapshots_watch_day_shape_key;

alter table public.fare_snapshots
  add constraint fare_snapshots_watch_pair_key
  unique (watch_id, observed_on, leg, pair_key, is_direct);
