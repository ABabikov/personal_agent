/**
 * Слежение за ценами направления.
 * Календарь на полгода берём из кэша Aviasales, ряд по дням наблюдения храним сами.
 * Модель в съёме не участвует.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../../types/database";
import { flightSearchUrl, toIata } from "./search";

export const FARE_HORIZON_MONTHS = 6;
const WATCH_TZ = "Asia/Novosibirsk";
const PAGE_SIZE = 1000;

export type FareWatch = {
  id: string;
  originLabel: string;
  destinationLabel: string;
  originIata: string;
  destinationIata: string;
  oneWay: boolean;
  horizonMonths: number;
  priceCapRub: number | null;
  active: boolean;
};

export type FareDayPrice = {
  departDate: string;
  priceRub: number;
  transfers: number | null;
  isDirect: boolean;
  url: string | null;
};

export type FareHistoryPoint = {
  observedOn: string;
  minAnyRub: number;
  minDirectRub: number | null;
};

export type FareWatchCard = FareWatch & {
  configured: boolean;
  note: string;
  observedOn: string | null;
  minAnyRub: number | null;
  maxAnyRub: number | null;
  cheapestDepartDate: string | null;
  minDirectRub: number | null;
  belowCap: boolean;
  newLow: boolean;
  calendar: FareDayPrice[];
  directCalendar: FareDayPrice[];
  history: FareHistoryPoint[];
};

type WatchRow = Database["public"]["Tables"]["fare_watches"]["Row"];
type SnapshotRow = Database["public"]["Tables"]["fare_snapshots"]["Row"];
type SnapshotInsert = Database["public"]["Tables"]["fare_snapshots"]["Insert"];

type MonthMatrixRow = {
  depart_date?: string;
  value?: number;
  number_of_changes?: number;
  found_at?: string;
  actual?: boolean;
};

export function fareWatchToken(): string {
  return process.env.AVIASALES_API_KEY?.trim() || process.env.TRAVELPAYOUTS_TOKEN?.trim() || "";
}

export function fareWatchConfigured(): boolean {
  return fareWatchToken().length > 0;
}

export function observedOnToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: WATCH_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function parseIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
}

function isoOfUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function horizonBounds(today: string, months = FARE_HORIZON_MONTHS): { from: string; to: string } {
  const start = parseIso(today);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + months);
  return { from: today, to: isoOfUtc(end) };
}

export function horizonMonths(today: string, months = FARE_HORIZON_MONTHS): string[] {
  const { to } = horizonBounds(today, months);
  const start = parseIso(today);
  const end = parseIso(to);
  const out: string[] = [];
  const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
  while (cursor <= last) {
    out.push(isoOfUtc(cursor));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return out;
}

function toWatch(row: WatchRow): FareWatch {
  return {
    id: row.id,
    originLabel: row.origin_label,
    destinationLabel: row.destination_label,
    originIata: row.origin_iata,
    destinationIata: row.destination_iata,
    oneWay: row.one_way,
    horizonMonths: row.horizon_months,
    priceCapRub: row.price_cap_rub,
    active: row.active,
  };
}

function dbError(message: string): string {
  if (/fare_watches|fare_snapshots|schema cache|does not exist/i.test(message)) {
    return "Таблиц слежения ещё нет. Примени в Supabase миграцию supabase/migrations/023_fare_watch.sql.";
  }
  return message;
}

export function createFareWatchClient(): SupabaseClient<Database> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "";
  if (!url || !key) {
    throw new Error("Нужны NEXT_PUBLIC_SUPABASE_URL и ключ Supabase.");
  }
  return createClient<Database>(url, key);
}

async function fetchAllSnapshots(
  db: SupabaseClient<Database>,
  watchId: string
): Promise<SnapshotRow[]> {
  const rows: SnapshotRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await db
      .from("fare_snapshots")
      .select("*")
      .eq("watch_id", watchId)
      .order("observed_on", { ascending: true })
      .order("depart_date", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(dbError(error.message));
    const chunk = data ?? [];
    rows.push(...chunk);
    if (chunk.length < PAGE_SIZE) break;
  }
  return rows;
}

function inHorizon(departDate: string, today: string, months: number): boolean {
  const { from, to } = horizonBounds(today, months);
  return departDate >= from && departDate <= to;
}

function cheapestByDate(rows: SnapshotRow[], directOnly: boolean): FareDayPrice[] {
  const best = new Map<string, SnapshotRow>();
  for (const row of rows) {
    if (directOnly && !row.is_direct) continue;
    if (!directOnly && row.is_direct) continue;
    const prev = best.get(row.depart_date);
    if (!prev || row.price_rub < prev.price_rub) best.set(row.depart_date, row);
  }
  return [...best.values()]
    .sort((a, b) => a.depart_date.localeCompare(b.depart_date))
    .map((row) => ({
      departDate: row.depart_date,
      priceRub: row.price_rub,
      transfers: row.transfers,
      isDirect: row.is_direct,
      url: row.url,
    }));
}

function historyOf(rows: SnapshotRow[], today: string, months: number): FareHistoryPoint[] {
  const byDay = new Map<string, { any: number[]; direct: number[] }>();
  for (const row of rows) {
    if (!inHorizon(row.depart_date, today, months) && row.depart_date >= today) continue;
    if (row.depart_date < today) continue;
    const bucket = byDay.get(row.observed_on) ?? { any: [], direct: [] };
    if (row.is_direct) bucket.direct.push(row.price_rub);
    else bucket.any.push(row.price_rub);
    byDay.set(row.observed_on, bucket);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([observedOn, prices]) => ({
      observedOn,
      minAnyRub: prices.any.length ? Math.min(...prices.any) : Math.min(...prices.direct),
      minDirectRub: prices.direct.length ? Math.min(...prices.direct) : null,
    }))
    .filter((point) => Number.isFinite(point.minAnyRub));
}

export function buildWatchCard(
  watch: FareWatch,
  snapshots: SnapshotRow[],
  today = observedOnToday()
): FareWatchCard {
  const configured = fareWatchConfigured();
  const latest = snapshots.reduce<string | null>(
    (max, row) => (!max || row.observed_on > max ? row.observed_on : max),
    null
  );
  const latestRows = latest
    ? snapshots.filter((row) => row.observed_on === latest && inHorizon(row.depart_date, today, watch.horizonMonths))
    : [];
  const calendar = cheapestByDate(latestRows, false);
  const directCalendar = cheapestByDate(latestRows, true);
  const prices = calendar.map((d) => d.priceRub);
  const minAnyRub = prices.length ? Math.min(...prices) : null;
  const maxAnyRub = prices.length ? Math.max(...prices) : null;
  const cheapest = calendar.find((d) => d.priceRub === minAnyRub) ?? null;
  const history = historyOf(snapshots, today, watch.horizonMonths);
  const previousMins = history.filter((p) => p.observedOn !== latest).map((p) => p.minAnyRub);
  const newLow =
    minAnyRub != null && previousMins.length > 0 && minAnyRub < Math.min(...previousMins);
  const belowCap = watch.priceCapRub != null && minAnyRub != null && minAnyRub <= watch.priceCapRub;

  let note = "Цены из кэша Aviasales. Перед покупкой открой поиск.";
  if (!configured) {
    note = "Ключа Aviasales нет — живых цен нет, ряд не строится.";
  } else if (!latest) {
    note = "Снимка ещё нет. Нажми «Обновить цены» или дождись суточного съёма.";
  } else if (calendar.length === 0) {
    note = "Aviasales не вернул цены на ближайшие полгода по этому направлению.";
  }

  return {
    ...watch,
    configured,
    note,
    observedOn: latest,
    minAnyRub,
    maxAnyRub,
    cheapestDepartDate: cheapest?.departDate ?? null,
    minDirectRub: directCalendar.length ? Math.min(...directCalendar.map((d) => d.priceRub)) : null,
    belowCap,
    newLow,
    calendar,
    directCalendar,
    history,
  };
}

export async function listFareWatchCards(
  db: SupabaseClient<Database>,
  userId: string
): Promise<{ cards: FareWatchCard[] } | { error: string }> {
  const { data, error } = await db
    .from("fare_watches")
    .select("*")
    .eq("user_id", userId)
    .eq("active", true)
    .order("created_at", { ascending: false });
  if (error) return { error: dbError(error.message) };
  const today = observedOnToday();
  const cards: FareWatchCard[] = [];
  for (const row of data ?? []) {
    try {
      const snapshots = await fetchAllSnapshots(db, row.id);
      cards.push(buildWatchCard(toWatch(row), snapshots, today));
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }
  return { cards };
}

export async function saveFareWatch(
  db: SupabaseClient<Database>,
  userId: string,
  input: {
    origin: string;
    destination: string;
    priceCapRub?: number | null;
  }
): Promise<{ watch: FareWatch } | { error: string }> {
  const originLabel = input.origin.trim() || "Новосибирск";
  const destinationLabel = input.destination.trim();
  const originIata = toIata(originLabel);
  const destinationIata = toIata(destinationLabel);
  if (!destinationLabel) return { error: "Нужно направление." };
  if (!originIata || !destinationIata) {
    return { error: "Нужен город из списка или IATA-код из трёх букв. Например Новосибирск → OVB, Стамбул → IST." };
  }
  if (originIata === destinationIata) return { error: "Откуда и куда должны отличаться." };

  const existing = await db
    .from("fare_watches")
    .select("*")
    .eq("user_id", userId)
    .eq("origin_iata", originIata)
    .eq("destination_iata", destinationIata)
    .eq("one_way", true)
    .eq("active", true)
    .maybeSingle();
  if (existing.error) return { error: dbError(existing.error.message) };
  if (existing.data) return { watch: toWatch(existing.data) };

  const inactive = await db
    .from("fare_watches")
    .select("*")
    .eq("user_id", userId)
    .eq("origin_iata", originIata)
    .eq("destination_iata", destinationIata)
    .eq("one_way", true)
    .eq("active", false)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (inactive.error) return { error: dbError(inactive.error.message) };

  const cap =
    typeof input.priceCapRub === "number" && Number.isFinite(input.priceCapRub) && input.priceCapRub > 0
      ? Math.round(input.priceCapRub)
      : null;

  if (inactive.data) {
    const { data, error } = await db
      .from("fare_watches")
      .update({
        active: true,
        origin_label: originLabel,
        destination_label: destinationLabel,
        price_cap_rub: cap,
        horizon_months: FARE_HORIZON_MONTHS,
        updated_at: new Date().toISOString(),
      })
      .eq("id", inactive.data.id)
      .select("*")
      .maybeSingle();
    if (error) return { error: dbError(error.message) };
    if (!data) return { error: "Не удалось снова включить слежение." };
    return { watch: toWatch(data) };
  }

  const { data, error } = await db
    .from("fare_watches")
    .insert({
      user_id: userId,
      origin_label: originLabel,
      destination_label: destinationLabel,
      origin_iata: originIata,
      destination_iata: destinationIata,
      one_way: true,
      horizon_months: FARE_HORIZON_MONTHS,
      price_cap_rub: cap,
      active: true,
    })
    .select("*")
    .maybeSingle();
  if (error) return { error: dbError(error.message) };
  if (!data) return { error: "Не удалось сохранить направление." };
  return { watch: toWatch(data) };
}

export async function deactivateFareWatch(
  db: SupabaseClient<Database>,
  userId: string,
  watchId: string
): Promise<{ ok: true } | { error: string }> {
  const { data, error } = await db
    .from("fare_watches")
    .update({ active: false, updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("id", watchId)
    .select("id")
    .maybeSingle();
  if (error) return { error: dbError(error.message) };
  if (!data) return { error: "Направление не найдено." };
  return { ok: true };
}

async function fetchMonthMatrix(
  origin: string,
  destination: string,
  month: string,
  token: string
): Promise<MonthMatrixRow[]> {
  const params = new URLSearchParams({
    origin,
    destination,
    month,
    currency: "rub",
    market: "ru",
    one_way: "true",
    show_to_affiliates: "false",
    limit: "31",
    token,
  });
  const res = await fetch(`https://api.travelpayouts.com/v2/prices/month-matrix?${params}`);
  if (res.status === 429) {
    throw new Error("Aviasales ответил 429: слишком много запросов, повтори позже.");
  }
  if (!res.ok) {
    throw new Error(`Aviasales ответил HTTP ${res.status}.`);
  }
  const json = (await res.json()) as { data?: MonthMatrixRow[]; success?: boolean };
  return Array.isArray(json.data) ? json.data : [];
}

function pickDayOffers(
  rows: MonthMatrixRow[],
  origin: string,
  destination: string,
  today: string,
  months: number
): SnapshotInsert[] {
  const anyBest = new Map<string, MonthMatrixRow>();
  const directBest = new Map<string, MonthMatrixRow>();
  for (const row of rows) {
    const depart = typeof row.depart_date === "string" ? row.depart_date.slice(0, 10) : "";
    const price = typeof row.value === "number" ? Math.round(row.value) : NaN;
    if (!depart || !Number.isFinite(price) || price <= 0) continue;
    if (row.actual === false) continue;
    if (!inHorizon(depart, today, months)) continue;
    const prevAny = anyBest.get(depart);
    if (!prevAny || price < Math.round(prevAny.value ?? Infinity)) anyBest.set(depart, row);
    if ((row.number_of_changes ?? 99) === 0) {
      const prevDirect = directBest.get(depart);
      if (!prevDirect || price < Math.round(prevDirect.value ?? Infinity)) directBest.set(depart, row);
    }
  }

  const observed = today;
  const out: SnapshotInsert[] = [];
  const push = (row: MonthMatrixRow, isDirect: boolean) => {
    const depart = String(row.depart_date).slice(0, 10);
    out.push({
      user_id: "",
      watch_id: "",
      observed_on: observed,
      depart_date: depart,
      price_rub: Math.round(row.value ?? 0),
      transfers: typeof row.number_of_changes === "number" ? row.number_of_changes : isDirect ? 0 : null,
      is_direct: isDirect,
      found_at: typeof row.found_at === "string" ? row.found_at : null,
      url: flightSearchUrl(origin, destination, depart),
    });
  };
  for (const row of anyBest.values()) push(row, false);
  for (const row of directBest.values()) push(row, true);
  return out;
}

export async function snapshotFareWatch(
  db: SupabaseClient<Database>,
  watch: FareWatch,
  userId: string
): Promise<{ inserted: number; note: string } | { error: string }> {
  const token = fareWatchToken();
  if (!token) {
    return { error: "Ключа Aviasales нет — живых цен нет, ряд не строится." };
  }
  const today = observedOnToday();
  try {
    const months = horizonMonths(today, watch.horizonMonths);
    const raw: MonthMatrixRow[] = [];
    for (const month of months) {
      const chunk = await fetchMonthMatrix(watch.originIata, watch.destinationIata, month, token);
      raw.push(...chunk);
    }
    const picked = pickDayOffers(raw, watch.originIata, watch.destinationIata, today, watch.horizonMonths).map(
      (row) => ({ ...row, user_id: userId, watch_id: watch.id })
    );
    if (picked.length === 0) {
      return { inserted: 0, note: "Aviasales не вернул цены на ближайшие полгода по этому направлению." };
    }
    const { error } = await db.from("fare_snapshots").upsert(picked, {
      onConflict: "watch_id,observed_on,depart_date,is_direct",
    });
    if (error) return { error: dbError(error.message) };
    await db
      .from("fare_watches")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", watch.id);
    return { inserted: picked.length, note: "Цены из кэша Aviasales. Перед покупкой открой поиск." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function snapshotUserFareWatches(
  db: SupabaseClient<Database>,
  userId: string,
  watchId?: string | null
): Promise<{ cards: FareWatchCard[]; notes: string[] } | { error: string }> {
  let query = db.from("fare_watches").select("*").eq("user_id", userId).eq("active", true);
  if (watchId) query = query.eq("id", watchId);
  const { data, error } = await query;
  if (error) return { error: dbError(error.message) };
  const notes: string[] = [];
  for (const row of data ?? []) {
    const result = await snapshotFareWatch(db, toWatch(row), userId);
    if ("error" in result) return { error: result.error };
    notes.push(`${row.origin_iata}→${row.destination_iata}: ${result.inserted}`);
  }
  return listFareWatchCards(db, userId).then((listed) => {
    if ("error" in listed) return listed;
    return { cards: listed.cards, notes };
  });
}

export function serverFareWatchUserId(): string | null {
  return process.env.WORKOUT_USER_ID?.trim() || process.env.NEXT_PUBLIC_WORKOUT_USER_ID?.trim() || null;
}
