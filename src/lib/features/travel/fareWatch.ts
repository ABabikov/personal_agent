/**
 * Слежение за ценами направления.
 * Календарь на год берём из кэша Aviasales, ряд по дням наблюдения храним сами.
 * Модель в съёме не участвует.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../../types/database";
import { flightSearchUrl, toIata } from "./search";
import { notifyFareWatchAlerts } from "./fareAlerts";

export const FARE_HORIZON_MONTHS = 12;
const RETURN_SLACK_DAYS = 45;
const MIN_STAY_DAYS = 10;
const MAX_STAY_DAYS = 45;
const WHOLE_TICKET_MAX_STAY_DAYS = 30;
const COMBO_LIMIT = 20;
const WATCH_TZ = "Asia/Novosibirsk";
const PAGE_SIZE = 1000;

export type FareLeg = "out" | "back" | "round";

export type FareWatch = {
  id: string;
  originLabel: string;
  destinationLabel: string;
  originIata: string;
  destinationIata: string;
  oneWay: boolean;
  horizonMonths: number;
  priceCapRub: number | null;
  lastAlertOutRub: number | null;
  lastAlertBackRub: number | null;
  lastAlertRoundRub: number | null;
  lastAlertCapKey: string | null;
  active: boolean;
};

export type FareDayPrice = {
  departDate: string;
  returnDate: string | null;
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

export type FareStaySeries = {
  leg: "out" | "back";
  label: string;
  minRub: number | null;
  maxRub: number | null;
  cheapestDepartDate: string | null;
  minDirectRub: number | null;
  newLow: boolean;
  calendar: FareDayPrice[];
  directCalendar: FareDayPrice[];
  history: FareHistoryPoint[];
};

export type FareCombo = {
  departDate: string;
  returnDate: string;
  outRub: number;
  backRub: number;
  sumRub: number;
  wholeRub: number | null;
  url: string | null;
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
  series: FareStaySeries[];
  combinations: FareCombo[];
  comboMinRub: number | null;
  comboNewLow: boolean;
  comboHistory: FareHistoryPoint[];
};

type WatchRow = Database["public"]["Tables"]["fare_watches"]["Row"];
type SnapshotRow = Database["public"]["Tables"]["fare_snapshots"]["Row"];
type SnapshotInsert = Database["public"]["Tables"]["fare_snapshots"]["Insert"];

type MonthMatrixRow = {
  depart_date?: string;
  return_date?: string;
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
    horizonMonths: Math.max(row.horizon_months, FARE_HORIZON_MONTHS),
    priceCapRub: row.price_cap_rub,
    lastAlertOutRub: row.last_alert_out_rub ?? null,
    lastAlertBackRub: row.last_alert_back_rub ?? null,
    lastAlertRoundRub: row.last_alert_round_rub ?? null,
    lastAlertCapKey: row.last_alert_cap_key ?? null,
    active: row.active,
  };
}

function dbError(message: string): string {
  if (/last_alert_/i.test(message)) {
    return "Для алертов слежения примени в Supabase миграцию supabase/migrations/026_fare_watch_alerts.sql.";
  }
  if (/leg|pair_key|out_price_rub|back_price_rub|whole_price_rub|fare_snapshots_watch_pair|on conflict|unique or exclusion/i.test(message)) {
    return "Для обратного направления и склейки примени в Supabase миграцию supabase/migrations/025_fare_watch_open_return.sql.";
  }
  if (/stay_weeks|return_date|fare_snapshots_watch_day_shape/i.test(message)) {
    return "Для рядов туда-обратно примени в Supabase миграцию supabase/migrations/024_fare_watch_roundtrip.sql.";
  }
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

function addDays(iso: string, days: number): string {
  const date = parseIso(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return isoOfUtc(date);
}

function inHorizon(departDate: string, today: string, months: number, slackDays = 0): boolean {
  const { from, to } = horizonBounds(today, months);
  return departDate >= from && departDate <= addDays(to, slackDays);
}

function legOf(row: SnapshotRow): FareLeg {
  if (row.leg === "back" || row.leg === "round") return row.leg;
  return "out";
}

function monthKey(iso: string): string {
  return iso.slice(0, 7);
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
      returnDate: row.return_date ?? null,
      priceRub: row.price_rub,
      transfers: row.transfers,
      isDirect: row.is_direct,
      url: row.url,
    }));
}

function historyOf(
  rows: SnapshotRow[],
  today: string,
  months: number,
  leg: "out" | "back"
): FareHistoryPoint[] {
  const slack = leg === "back" ? RETURN_SLACK_DAYS : 0;
  const byDay = new Map<string, { any: number[]; direct: number[] }>();
  for (const row of rows) {
    if (legOf(row) !== leg) continue;
    if (row.depart_date < today) continue;
    if (!inHorizon(row.depart_date, today, months, slack) && row.depart_date >= today) continue;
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

function buildLegSeries(
  snapshots: SnapshotRow[],
  latest: string | null,
  today: string,
  months: number,
  leg: "out" | "back"
): FareStaySeries {
  const slack = leg === "back" ? RETURN_SLACK_DAYS : 0;
  const latestRows = latest
    ? snapshots.filter(
        (row) =>
          row.observed_on === latest &&
          legOf(row) === leg &&
          inHorizon(row.depart_date, today, months, slack)
      )
    : [];
  const calendar = cheapestByDate(latestRows, false);
  const directCalendar = cheapestByDate(latestRows, true);
  const prices = calendar.map((d) => d.priceRub);
  const minRub = prices.length ? Math.min(...prices) : null;
  const maxRub = prices.length ? Math.max(...prices) : null;
  const cheapest = calendar.find((d) => d.priceRub === minRub) ?? null;
  const history = historyOf(snapshots, today, months, leg);
  const previousMins = history.filter((p) => p.observedOn !== latest).map((p) => p.minAnyRub);
  return {
    leg,
    label: leg === "out" ? "Туда" : "Обратно",
    minRub,
    maxRub,
    cheapestDepartDate: cheapest?.departDate ?? null,
    minDirectRub: directCalendar.length ? Math.min(...directCalendar.map((d) => d.priceRub)) : null,
    newLow: minRub != null && previousMins.length > 0 && minRub < Math.min(...previousMins),
    calendar,
    directCalendar,
    history,
  };
}

function comboPrice(row: SnapshotRow): number {
  return row.whole_price_rub ?? row.price_rub;
}

function comboStayOk(depart: string, ret: string | null): boolean {
  if (!ret) return false;
  const stay = stayDaysBetween(depart, ret);
  return stay >= MIN_STAY_DAYS && stay <= MAX_STAY_DAYS;
}

function comboHistoryOf(snapshots: SnapshotRow[]): FareHistoryPoint[] {
  const byDay = new Map<string, number[]>();
  for (const row of snapshots) {
    if (legOf(row) !== "round" || row.is_direct || !comboStayOk(row.depart_date, row.return_date)) continue;
    const bucket = byDay.get(row.observed_on) ?? [];
    bucket.push(comboPrice(row));
    byDay.set(row.observed_on, bucket);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([observedOn, prices]) => ({
      observedOn,
      minAnyRub: Math.min(...prices),
      minDirectRub: null,
    }));
}

function combinationsOf(snapshots: SnapshotRow[], latest: string | null): FareCombo[] {
  if (!latest) return [];
  return snapshots
    .filter(
      (row) =>
        row.observed_on === latest &&
        legOf(row) === "round" &&
        !row.is_direct &&
        comboStayOk(row.depart_date, row.return_date)
    )
    .sort((a, b) => {
      const aWhole = a.whole_price_rub ?? Number.POSITIVE_INFINITY;
      const bWhole = b.whole_price_rub ?? Number.POSITIVE_INFINITY;
      if (aWhole !== bWhole) return aWhole - bWhole;
      return a.price_rub - b.price_rub;
    })
    .map((row) => ({
      departDate: row.depart_date,
      returnDate: row.return_date as string,
      outRub: row.out_price_rub ?? 0,
      backRub: row.back_price_rub ?? 0,
      sumRub: (row.out_price_rub ?? 0) + (row.back_price_rub ?? 0) || row.price_rub,
      wholeRub: row.whole_price_rub,
      url: row.url,
    }));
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
  const series = (["out", "back"] as const).map((leg) =>
    buildLegSeries(snapshots, latest, today, watch.horizonMonths, leg)
  );
  const oneWay = series[0];
  const combinations = combinationsOf(snapshots, latest);
  const comboHistory = comboHistoryOf(snapshots);
  const comboPrices = combinations.map((item) => item.wholeRub ?? item.sumRub);
  const comboMinRub = comboPrices.length ? Math.min(...comboPrices) : null;
  const previousComboMins = comboHistory.filter((point) => point.observedOn !== latest).map((point) => point.minAnyRub);
  const comboNewLow =
    comboMinRub != null && previousComboMins.length > 0 && comboMinRub < Math.min(...previousComboMins);
  const seriesMins = [
    ...series.map((item) => item.minRub),
    ...comboPrices,
  ].filter((n): n is number => n != null);
  const belowCap =
    watch.priceCapRub != null && seriesMins.some((price) => price <= (watch.priceCapRub as number));

  let note = "Цены из кэша Aviasales. Перед покупкой открой поиск.";
  if (!configured) {
    note = "Ключа Aviasales нет — живых цен нет, ряд не строится.";
  } else if (!latest) {
    note = "Снимка ещё нет. Нажми «Обновить цены» или дождись суточного съёма.";
  } else if (series.every((item) => item.calendar.length === 0)) {
    note = "Aviasales не вернул цены на ближайший год по этому направлению.";
  }

  return {
    ...watch,
    configured,
    note,
    observedOn: latest,
    minAnyRub: oneWay.minRub,
    maxAnyRub: oneWay.maxRub,
    cheapestDepartDate: oneWay.cheapestDepartDate,
    minDirectRub: oneWay.minDirectRub,
    belowCap,
    newLow: oneWay.newLow,
    calendar: oneWay.calendar,
    directCalendar: oneWay.directCalendar,
    history: oneWay.history,
    series,
    combinations,
    comboMinRub,
    comboNewLow,
    comboHistory,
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchAviasales(url: string): Promise<Response> {
  let lastError = "Aviasales не ответил.";
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
      const body = (await res.text()).slice(0, 180);
      lastError =
        res.status === 429
          ? "Aviasales ответил 429: слишком много запросов, повтори позже."
          : `Aviasales ответил HTTP ${res.status}${body ? `: ${body}` : "."}`;
      if (res.status !== 429 && res.status < 500) {
        throw new Error(lastError);
      }
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      if (attempt === 3 || /HTTP 400/.test(lastError)) {
        throw e instanceof Error ? e : new Error(lastError);
      }
    }
    await sleep(700 * (attempt + 1));
  }
  throw new Error(lastError);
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
  const res = await fetchAviasales(`https://api.travelpayouts.com/v2/prices/month-matrix?${params}`);
  const json = (await res.json()) as { data?: MonthMatrixRow[]; success?: boolean };
  return Array.isArray(json.data) ? json.data : [];
}

function pickDayOffers(
  rows: MonthMatrixRow[],
  origin: string,
  destination: string,
  today: string,
  months: number,
  leg: "out" | "back"
): SnapshotInsert[] {
  const anyBest = new Map<string, MonthMatrixRow>();
  const directBest = new Map<string, MonthMatrixRow>();
  for (const row of rows) {
    const depart = typeof row.depart_date === "string" ? row.depart_date.slice(0, 10) : "";
    const price = typeof row.value === "number" ? Math.round(row.value) : NaN;
    if (!depart || !Number.isFinite(price) || price <= 0) continue;
    if (row.actual === false) continue;
    if (!inHorizon(depart, today, months, leg === "back" ? RETURN_SLACK_DAYS : 0)) continue;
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
      return_date: null,
      stay_weeks: 0,
      leg,
      pair_key: depart,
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

function stayDaysBetween(depart: string, ret: string): number {
  const ms = Date.parse(`${ret}T00:00:00Z`) - Date.parse(`${depart}T00:00:00Z`);
  return Math.round(ms / 86400000);
}

function monthsThrough(today: string, lastDate: string): string[] {
  const start = parseIso(today);
  const end = parseIso(lastDate);
  const out: string[] = [];
  const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
  while (cursor <= last) {
    out.push(isoOfUtc(cursor));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return out;
}

async function fetchMonthRows(
  origin: string,
  destination: string,
  months: string[],
  token: string
): Promise<MonthMatrixRow[]> {
  const raw: MonthMatrixRow[] = [];
  for (const month of months) {
    const chunk = await fetchMonthMatrix(origin, destination, month, token);
    const prefix = monthKey(month);
    for (const row of chunk) {
      const depart = typeof row.depart_date === "string" ? row.depart_date.slice(0, 10) : "";
      if (depart.startsWith(prefix)) raw.push(row);
    }
    await sleep(120);
  }
  return raw;
}

type ComboCandidate = {
  departDate: string;
  returnDate: string;
  outRub: number;
  backRub: number;
  sumRub: number;
};

function cheapestAnyDays(rows: SnapshotInsert[], leg: "out" | "back"): FareDayPrice[] {
  const best = new Map<string, SnapshotInsert>();
  for (const row of rows) {
    if (row.leg !== leg || row.is_direct) continue;
    const prev = best.get(row.depart_date);
    if (!prev || row.price_rub < prev.price_rub) best.set(row.depart_date, row);
  }
  return [...best.values()]
    .sort((a, b) => a.depart_date.localeCompare(b.depart_date))
    .map((row) => ({
      departDate: row.depart_date,
      returnDate: row.return_date ?? null,
      priceRub: row.price_rub,
      transfers: row.transfers ?? null,
      isDirect: false,
      url: row.url ?? null,
    }));
}

function assembleCombos(outDays: FareDayPrice[], backDays: FareDayPrice[]): ComboCandidate[] {
  const pairs: ComboCandidate[] = [];
  for (const outbound of outDays) {
    for (const inbound of backDays) {
      const stay = stayDaysBetween(outbound.departDate, inbound.departDate);
      if (stay < MIN_STAY_DAYS || stay > MAX_STAY_DAYS) continue;
      pairs.push({
        departDate: outbound.departDate,
        returnDate: inbound.departDate,
        outRub: outbound.priceRub,
        backRub: inbound.priceRub,
        sumRub: outbound.priceRub + inbound.priceRub,
      });
    }
  }
  pairs.sort((a, b) => a.sumRub - b.sumRub || a.departDate.localeCompare(b.departDate));
  const picked: ComboCandidate[] = [];
  const seen = new Set<string>();
  const add = (pair: ComboCandidate) => {
    const key = `${pair.departDate}|${pair.returnDate}`;
    if (seen.has(key) || picked.length >= COMBO_LIMIT) return;
    seen.add(key);
    picked.push(pair);
  };
  const monthsSeen = new Set<string>();
  for (const pair of pairs) {
    const month = monthKey(pair.departDate);
    if (monthsSeen.has(month)) continue;
    monthsSeen.add(month);
    add(pair);
  }
  for (const pair of pairs) add(pair);
  return picked;
}

type DatePriceRow = {
  price?: number;
  departure_at?: string;
  return_at?: string;
  transfers?: number;
  link?: string;
};

function roundTicketUrl(
  origin: string,
  destination: string,
  depart: string,
  ret: string,
  link: string
): string {
  if (link.startsWith("http")) return link;
  if (link.startsWith("/")) return `https://www.aviasales.ru${link}`;
  return flightSearchUrl(origin, destination, depart, ret);
}

function pickExactRoundTicket(
  rows: DatePriceRow[],
  origin: string,
  destination: string,
  depart: string,
  ret: string
): { priceRub: number; transfers: number | null; url: string } | null {
  let best: { priceRub: number; transfers: number | null; url: string } | null = null;
  for (const row of rows) {
    const rowDepart = typeof row.departure_at === "string" ? row.departure_at.slice(0, 10) : "";
    const rowReturn = typeof row.return_at === "string" ? row.return_at.slice(0, 10) : "";
    const price = typeof row.price === "number" ? Math.round(row.price) : NaN;
    if (rowDepart !== depart || rowReturn !== ret || !Number.isFinite(price) || price <= 0) continue;
    if (!best || price < best.priceRub) {
      best = {
        priceRub: price,
        transfers: typeof row.transfers === "number" ? row.transfers : null,
        url: roundTicketUrl(origin, destination, depart, ret, typeof row.link === "string" ? row.link : ""),
      };
    }
  }
  return best;
}

function groupedPriceRows(data: unknown): DatePriceRow[] {
  if (Array.isArray(data)) return data as DatePriceRow[];
  if (!data || typeof data !== "object") return [];
  return Object.values(data as Record<string, DatePriceRow>);
}

async function fetchRoundTicket(
  origin: string,
  destination: string,
  depart: string,
  ret: string,
  token: string
): Promise<{ priceRub: number; transfers: number | null; url: string } | null> {
  const stay = stayDaysBetween(depart, ret);
  try {
    if (stay > WHOLE_TICKET_MAX_STAY_DAYS) {
      const params = new URLSearchParams({
        origin,
        destination,
        departure_at: depart,
        group_by: "departure_at",
        min_trip_duration: String(stay),
        max_trip_duration: String(stay),
        currency: "rub",
        market: "ru",
        token,
      });
      const res = await fetchAviasales(`https://api.travelpayouts.com/aviasales/v3/grouped_prices?${params}`);
      const json = (await res.json()) as { data?: unknown };
      return pickExactRoundTicket(groupedPriceRows(json.data), origin, destination, depart, ret);
    }
    const params = new URLSearchParams({
      origin,
      destination,
      departure_at: depart,
      return_at: ret,
      currency: "rub",
      market: "ru",
      one_way: "false",
      limit: "8",
      sorting: "price",
      unique: "true",
      token,
    });
    const res = await fetchAviasales(`https://api.travelpayouts.com/aviasales/v3/prices_for_dates?${params}`);
    const json = (await res.json()) as { data?: DatePriceRow[] };
    const rows = Array.isArray(json.data) ? json.data : [];
    return pickExactRoundTicket(rows, origin, destination, depart, ret);
  } catch {
    return null;
  }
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
  const horizonMonthsCount = FARE_HORIZON_MONTHS;
  try {
    const outMonths = horizonMonths(today, horizonMonthsCount);
    const returnUntil = addDays(horizonBounds(today, horizonMonthsCount).to, RETURN_SLACK_DAYS);
    const backMonths = monthsThrough(today, returnUntil);
    const outRaw = await fetchMonthRows(watch.originIata, watch.destinationIata, outMonths, token);
    const backRaw = await fetchMonthRows(watch.destinationIata, watch.originIata, backMonths, token);
    const picked = [
      ...pickDayOffers(outRaw, watch.originIata, watch.destinationIata, today, horizonMonthsCount, "out"),
      ...pickDayOffers(backRaw, watch.destinationIata, watch.originIata, today, horizonMonthsCount, "back"),
    ];
    const outDays = cheapestAnyDays(picked, "out");
    const backDays = cheapestAnyDays(picked, "back");
    for (const combo of assembleCombos(outDays, backDays)) {
      const whole = await fetchRoundTicket(
        watch.originIata,
        watch.destinationIata,
        combo.departDate,
        combo.returnDate,
        token
      );
      await sleep(120);
      picked.push({
        user_id: "",
        watch_id: "",
        observed_on: today,
        depart_date: combo.departDate,
        return_date: combo.returnDate,
        stay_weeks: 0,
        leg: "round",
        pair_key: `${combo.departDate}|${combo.returnDate}`,
        out_price_rub: combo.outRub,
        back_price_rub: combo.backRub,
        whole_price_rub: whole?.priceRub ?? null,
        price_rub: whole?.priceRub ?? combo.sumRub,
        transfers: whole?.transfers ?? null,
        is_direct: false,
        found_at: null,
        url: whole?.url ?? flightSearchUrl(watch.originIata, watch.destinationIata, combo.departDate, combo.returnDate),
      });
    }
    const rows = picked.map((row) => ({ ...row, user_id: userId, watch_id: watch.id }));
    if (rows.length === 0) {
      return { inserted: 0, note: "Aviasales не вернул цены на ближайший год по этому направлению." };
    }
    const { error } = await db.from("fare_snapshots").upsert(rows, {
      onConflict: "watch_id,observed_on,leg,pair_key,is_direct",
    });
    if (error) return { error: dbError(error.message) };
    const keepPairs = new Set(rows.filter((row) => row.leg === "round").map((row) => row.pair_key));
    const { data: existingRounds, error: roundError } = await db
      .from("fare_snapshots")
      .select("id,pair_key")
      .eq("watch_id", watch.id)
      .eq("observed_on", today)
      .eq("leg", "round");
    if (roundError) return { error: dbError(roundError.message) };
    const staleIds = (existingRounds ?? [])
      .filter((row) => !keepPairs.has(row.pair_key))
      .map((row) => row.id);
    if (staleIds.length > 0) {
      const { error: clearError } = await db.from("fare_snapshots").delete().in("id", staleIds);
      if (clearError) return { error: dbError(clearError.message) };
    }
    await db
      .from("fare_watches")
      .update({ horizon_months: horizonMonthsCount, updated_at: new Date().toISOString() })
      .eq("id", watch.id);
    return { inserted: rows.length, note: "Цены из кэша Aviasales. Перед покупкой открой поиск." };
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
    if ("error" in result) {
      notes.push(`${row.origin_iata}→${row.destination_iata}: ${result.error}`);
      continue;
    }
    notes.push(`${row.origin_iata}→${row.destination_iata}: ${result.inserted}`);
  }
  return listFareWatchCards(db, userId).then(async (listed) => {
    if ("error" in listed) return listed;
    const alertNotes = await notifyFareWatchAlerts(db, listed.cards);
    return { cards: listed.cards, notes: [...notes, ...alertNotes] };
  });
}

export function serverFareWatchUserId(): string | null {
  return process.env.WORKOUT_USER_ID?.trim() || process.env.NEXT_PUBLIC_WORKOUT_USER_ID?.trim() || null;
}
