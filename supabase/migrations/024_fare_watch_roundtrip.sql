-- Отдельные ряды слежения: билет в одну сторону и туда-обратно
-- на 1, 2, 3 и 4 недели с допуском ±2 дня.

alter table public.fare_snapshots
  add column if not exists stay_weeks smallint not null default 0,
  add column if not exists return_date date;

alter table public.fare_snapshots
  drop constraint if exists fare_snapshots_stay_weeks_check;

alter table public.fare_snapshots
  add constraint fare_snapshots_stay_weeks_check
  check (stay_weeks between 0 and 4);

do $$
declare
  cname text;
begin
  for cname in
    select conname
    from pg_constraint
    where conrelid = 'public.fare_snapshots'::regclass
      and contype = 'u'
  loop
    execute format('alter table public.fare_snapshots drop constraint %I', cname);
  end loop;
end $$;

alter table public.fare_snapshots
  add constraint fare_snapshots_watch_day_shape_key
  unique (watch_id, observed_on, depart_date, is_direct, stay_weeks);
