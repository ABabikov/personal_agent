-- Мониторинг рынка вакансий: оригинальные сайты, агрегаторы, рейтинг, резюме, статусы.
-- См. docs/features/job-hunter/

create table public.job_search_settings (
  user_id uuid primary key references public.users(id) on delete cascade,
  profile_summary text,
  days_back integer not null default 21 check (days_back between 3 and 60),
  remote_only boolean not null default false,
  employer_boards jsonb not null default '[]'::jsonb,
  last_digest text,
  last_notes text,
  collected_count integer not null default 0,
  ranked_count integer not null default 0,
  refreshed_at timestamptz,
  updated_at timestamptz not null default now()
);

create table public.job_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,

  source text not null check (source in (
    'employer', 'greenhouse', 'lever', 'workday',
    'rigzone', 'remotive', 'remoteok', 'web'
  )),
  external_key text not null,
  title text not null,
  company text not null,
  location text,
  url text not null,
  description_raw text,
  salary_text text,
  published_at timestamptz,
  lane text,
  aggregator_url text,

  match_score integer check (match_score is null or (match_score >= 0 and match_score <= 100)),
  match_why text,
  tailored_cv text,
  cover_letter text,
  tailored_cv_url text,

  status text not null default 'new'
    check (status in ('new', 'reviewed', 'applied', 'interview', 'offer', 'rejected')),
  notes text,
  hidden boolean not null default false,

  description_embedding vector(1536),

  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (user_id, external_key),
  unique (user_id, url)
);

create index job_applications_user_rank_idx
  on public.job_applications (user_id, match_score desc nulls last, last_seen_at desc)
  where hidden = false;

create index job_applications_user_status_idx
  on public.job_applications (user_id, status);

create index idx_job_applications_embedding
  on public.job_applications using hnsw (description_embedding vector_cosine_ops);

alter table public.job_search_settings enable row level security;
alter table public.job_applications enable row level security;

create policy "job_search_settings_dev_anon_all" on public.job_search_settings
  for all using (true) with check (true);
create policy "job_applications_dev_anon_all" on public.job_applications
  for all using (true) with check (true);
