-- Чтобы суточный съём не слал один и тот же минимум повторно.

alter table public.fare_watches
  add column if not exists last_alert_out_rub integer,
  add column if not exists last_alert_back_rub integer,
  add column if not exists last_alert_round_rub integer,
  add column if not exists last_alert_cap_key text;
