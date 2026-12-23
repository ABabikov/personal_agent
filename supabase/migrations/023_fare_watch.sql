-- Слежение за ценами направления на ближайшие полгода.
-- Снимки пишет сервер и GitHub Actions. Экран читает готовый ряд.
-- Dev-RLS как у остальных таблиц: перед публичным деплоем сузить до auth.uid().

create table public.fare_watches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  origin_label text not null,
  destination_label text not null,
  origin_iata text not null,
  destination_iata text not null,
  one_way boolean not null default true,
  horizon_months integer not null default 6 check (horizon_months between 1 and 12),
  price_cap_rub integer check (price_cap_rub is null or price_cap_rub > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index fare_watches_active_route_idx
  on public.fare_watches (user_id, origin_iata, destination_iata, one_way)
  where active;

create index fare_watches_user_idx on public.fare_watches (user_id, active, created_at desc);

create table public.fare_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  watch_id uuid not null references public.fare_watches(id) on delete cascade,
  observed_on date not null,
  depart_date date not null,
  price_rub integer not null check (price_rub > 0),
  transfers integer,
  is_direct boolean not null default false,
  airline text,
  found_at timestamptz,
  url text,
  created_at timestamptz not null default now(),
  unique (watch_id, observed_on, depart_date, is_direct)
);

create index fare_snapshots_watch_observed_idx
  on public.fare_snapshots (watch_id, observed_on desc, depart_date);

create index fare_snapshots_user_idx
  on public.fare_snapshots (user_id, observed_on desc);

alter table public.fare_watches enable row level security;
alter table public.fare_snapshots enable row level security;

create policy "fare_watches_dev_anon_all" on public.fare_watches
  for all using (true) with check (true);
create policy "fare_snapshots_dev_anon_all" on public.fare_snapshots
  for all using (true) with check (true);
