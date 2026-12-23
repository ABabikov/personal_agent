"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LineChart } from "@/components/charts/line-chart";
import {
  addFareWatch,
  listFareWatches,
  refreshFareWatches,
  removeFareWatch,
  type FareCombo,
  type FareDayPrice,
  type FareStaySeries,
  type FareWatchCard,
} from "@/lib/db/fareWatch";

type WatchTab = "out" | "back" | "round";

const fieldClass =
  "h-8 w-full rounded-lg border border-glow-primary/30 bg-card/30 px-2.5 text-sm outline-none focus-visible:border-glow-primary/60";

function rub(n: number | null): string {
  if (n == null) return "нет цены";
  return `${n.toLocaleString("ru-RU")} ₽`;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseIso(iso: string): Date {
  const [y, m, day] = iso.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, day ?? 1);
}

function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

function monthCells(anchor: Date): { iso: string; day: number; inMonth: boolean }[] {
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const prevDays = new Date(year, month, 0).getDate();
  const total = Math.ceil((firstWeekday + days) / 7) * 7;
  const cells = [];
  for (let i = 0; i < total; i++) {
    const offset = i - firstWeekday;
    const date =
      offset < 0
        ? new Date(year, month - 1, prevDays + offset + 1)
        : offset >= days
          ? new Date(year, month + 1, offset - days + 1)
          : new Date(year, month, offset + 1);
    cells.push({ iso: isoOf(date), day: date.getDate(), inMonth: offset >= 0 && offset < days });
  }
  return cells;
}

function heat(price: number, min: number, max: number): string {
  if (max <= min) return "bg-emerald-500/30";
  const t = (price - min) / (max - min);
  if (t < 0.33) return "bg-emerald-500/35";
  if (t < 0.66) return "bg-amber-500/30";
  return "bg-rose-500/30";
}

function stayDays(depart: string, ret: string): number {
  return Math.round((Date.parse(`${ret}T00:00:00Z`) - Date.parse(`${depart}T00:00:00Z`)) / 86400000);
}

function monthRibbon(days: FareDayPrice[], horizonMonths: number): { key: string; label: string; minRub: number | null; days: number }[] {
  const start = new Date();
  const out = [];
  for (let i = 0; i <= horizonMonths; i++) {
    const date = new Date(start.getFullYear(), start.getMonth() + i, 1);
    const key = `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
    const prices = days.filter((day) => day.departDate.startsWith(key)).map((day) => day.priceRub);
    out.push({
      key,
      label: date.toLocaleDateString("ru", { month: "short" }),
      minRub: prices.length ? Math.min(...prices) : null,
      days: prices.length,
    });
  }
  return out;
}

function comboTone(combo: FareCombo): string {
  if (combo.wholeRub == null) return "border-border/70";
  if (combo.wholeRub < combo.sumRub) return "border-emerald-500/50";
  if (combo.wholeRub > combo.sumRub) return "border-amber-500/40";
  return "border-border/70";
}

function WatchCard({
  card,
  busy,
  onRefresh,
  onRemove,
}: {
  card: FareWatchCard;
  busy: boolean;
  onRefresh: () => void;
  onRemove: () => void;
}) {
  const series = card.series?.length
    ? card.series
    : [
        {
          leg: "out" as const,
          label: "Туда",
          minRub: card.minAnyRub,
          maxRub: card.maxAnyRub,
          cheapestDepartDate: card.cheapestDepartDate,
          minDirectRub: card.minDirectRub,
          newLow: card.newLow,
          calendar: card.calendar,
          directCalendar: card.directCalendar,
          history: card.history,
        } satisfies FareStaySeries,
      ];
  const [tab, setTab] = useState<WatchTab>("out");
  const active = series.find((item) => item.leg === tab) ?? series[0];
  const out = series.find((item) => item.leg === "out") ?? series[0];
  const back = series.find((item) => item.leg === "back");
  const combinations = card.combinations ?? [];
  const initial = active.cheapestDepartDate || active.calendar[0]?.departDate || isoOf(new Date());
  const [cursor, setCursor] = useState(() => parseIso(initial));
  const [directOnly, setDirectOnly] = useState(false);
  const days = directOnly ? active.directCalendar : active.calendar;
  const byDate = useMemo(() => new Map(days.map((d) => [d.departDate, d])), [days]);
  const monthPrices = days
    .filter((d) => d.departDate.startsWith(`${cursor.getFullYear()}-${pad(cursor.getMonth() + 1)}`))
    .map((d) => d.priceRub);
  const min = monthPrices.length ? Math.min(...monthPrices) : 0;
  const max = monthPrices.length ? Math.max(...monthPrices) : 0;
  const cells = monthCells(cursor);
  const selected = byDate.get(isoOf(cursor)) ?? days.find((d) => d.departDate.startsWith(`${cursor.getFullYear()}-${pad(cursor.getMonth() + 1)}`));
  const ribbon = monthRibbon(days, card.horizonMonths);
  const ribbonMins = ribbon.map((item) => item.minRub).filter((n): n is number => n != null);
  const ribbonMin = ribbonMins.length ? Math.min(...ribbonMins) : 0;
  const ribbonMax = ribbonMins.length ? Math.max(...ribbonMins) : 0;
  const bestCombo =
    combinations.find((item) => (item.wholeRub ?? item.sumRub) === card.comboMinRub) ?? combinations[0] ?? null;

  useEffect(() => {
    if (tab === "round") return;
    const next = active.cheapestDepartDate || active.calendar[0]?.departDate;
    if (next) setCursor(parseIso(next));
  }, [tab, card.id, active.cheapestDepartDate, active.calendar]);

  return (
    <div className="space-y-3 rounded-lg border border-border/70 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-medium">
            {card.originLabel} → {card.destinationLabel}
          </div>
          <div className="text-sm text-muted-foreground">
            {card.originIata}–{card.destinationIata} · год
            {card.observedOn ? ` · снимок ${card.observedOn}` : ""}
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" disabled={busy} onClick={onRefresh}>
            Обновить
          </Button>
          <Button variant="outline" disabled={busy} onClick={onRemove}>
            Снять
          </Button>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <button
          type="button"
          className="rounded-lg border border-border/70 bg-card/30 px-3 py-2 text-left"
          onClick={() => setTab("out")}
        >
          <div className="text-xs text-muted-foreground">Туда, минимум</div>
          <div className="text-lg font-medium tabular-nums">{rub(out.minRub)}</div>
          <div className="whitespace-nowrap text-xs text-muted-foreground">
            {out.cheapestDepartDate ?? "нет даты"} · {out.calendar.length} дн.
          </div>
        </button>
        <button
          type="button"
          className="rounded-lg border border-border/70 bg-card/30 px-3 py-2 text-left"
          onClick={() => setTab("back")}
        >
          <div className="text-xs text-muted-foreground">Обратно, минимум</div>
          <div className="text-lg font-medium tabular-nums">{rub(back?.minRub ?? null)}</div>
          <div className="whitespace-nowrap text-xs text-muted-foreground">
            {back?.cheapestDepartDate ?? "нет даты"} · {back?.calendar.length ?? 0} дн.
          </div>
        </button>
        <button
          type="button"
          className="rounded-lg border border-border/70 bg-card/30 px-3 py-2 text-left"
          onClick={() => setTab("round")}
        >
          <div className="text-xs text-muted-foreground">Склейка, лучшая</div>
          <div className="text-lg font-medium tabular-nums">{rub(card.comboMinRub)}</div>
          <div className="whitespace-nowrap text-xs text-muted-foreground">
            {bestCombo ? `${bestCombo.departDate} → ${bestCombo.returnDate}` : "пар пока нет"}
          </div>
        </button>
      </div>

      {(out.newLow || back?.newLow || card.comboNewLow) && (
        <p className="text-sm text-emerald-400">
          Новый минимум
          {out.newLow ? " туда" : ""}
          {back?.newLow ? " обратно" : ""}
          {card.comboNewLow ? " по склейке" : ""}.
        </p>
      )}
      {card.belowCap && <p className="text-sm text-emerald-400">Цена не выше потолка {rub(card.priceCapRub)}.</p>}
      <p className="text-sm text-muted-foreground">{card.note}</p>

      <LineChart
        height={180}
        unit="₽"
        emptyMessage="История появится после нескольких дней слежения."
        series={[
          {
            id: "out",
            label: "Минимум туда",
            color: "var(--glow-primary)",
            points: out.history.map((p) => ({ date: p.observedOn, value: p.minAnyRub })),
          },
          {
            id: "back",
            label: "Минимум обратно",
            color: "#38bdf8",
            points: (back?.history ?? []).map((p) => ({ date: p.observedOn, value: p.minAnyRub })),
          },
          {
            id: "round",
            label: "Минимум склейки",
            color: "#fbbf24",
            points: (card.comboHistory ?? []).map((p) => ({ date: p.observedOn, value: p.minAnyRub })),
          },
        ]}
      />

      <div className="flex flex-wrap gap-2">
        {series.map((item) => (
          <Button
            key={item.leg}
            variant={tab === item.leg ? "default" : "outline"}
            onClick={() => setTab(item.leg)}
          >
            {item.label}
          </Button>
        ))}
        <Button variant={tab === "round" ? "default" : "outline"} onClick={() => setTab("round")}>
          Склейка
        </Button>
      </div>

      {tab === "round" ? (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            Дешёвые пары на 10–45 дней. Цельный билет сверяется, если кэш его отдал. Зелёная рамка — он дешевле суммы сторон, жёлтая — дороже.
          </p>
          {combinations.length === 0 && (
            <p className="text-sm text-muted-foreground">Пар пока нет. Нажми «Обновить»: нужны цены туда и обратно.</p>
          )}
          {combinations.map((combo) => {
            const shown = combo.wholeRub ?? combo.sumRub;
            const delta =
              combo.wholeRub == null ? null : combo.wholeRub - combo.sumRub;
            const body = (
              <div className="space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="font-medium">
                    {combo.departDate} → {combo.returnDate}
                  </div>
                  <div className="tabular-nums">{rub(shown)}</div>
                </div>
                <div className="text-xs text-muted-foreground">
                  {stayDays(combo.departDate, combo.returnDate)} дн. · туда {rub(combo.outRub)} · обратно {rub(combo.backRub)} · сумма {rub(combo.sumRub)}
                  {combo.wholeRub != null ? ` · цельный ${rub(combo.wholeRub)}` : " · цельного билета в кэше нет"}
                  {delta != null && delta !== 0
                    ? delta < 0
                      ? ` · цельный дешевле на ${rub(-delta)}`
                      : ` · две стороны дешевле на ${rub(delta)}`
                    : ""}
                </div>
              </div>
            );
            const className = `block rounded-md border px-3 py-2 hover:bg-card/40 ${comboTone(combo)}`;
            if (combo.url) {
              return (
                <a key={`${combo.departDate}|${combo.returnDate}`} className={className} href={combo.url} target="_blank" rel="noreferrer">
                  {body}
                </a>
              );
            }
            return (
              <div key={`${combo.departDate}|${combo.returnDate}`} className={className}>
                {body}
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-1 sm:grid-cols-7">
            {ribbon.map((item) => {
              const selectedMonth = monthKey(isoOf(cursor)) === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setCursor(parseIso(`${item.key}-01`))}
                  className={`rounded-md px-1 py-1.5 text-center text-[11px] ${
                    item.minRub != null ? heat(item.minRub, ribbonMin, ribbonMax) : "bg-card/20 text-muted-foreground"
                  } ${selectedMonth ? "ring-1 ring-glow-primary" : ""}`}
                >
                  <div className="capitalize">{item.label}</div>
                  <div className="tabular-nums">{item.minRub != null ? `${Math.round(item.minRub / 1000)}к` : "—"}</div>
                </button>
              );
            })}
          </div>

          <div className="grid gap-2 text-sm sm:grid-cols-3">
            <div>Минимум: {rub(active.minRub)}</div>
            <div>Максимум: {rub(active.maxRub)}</div>
            <div>Прямой: {rub(active.minDirectRub)}</div>
          </div>
          {active.cheapestDepartDate && (
            <p className="text-sm text-muted-foreground">
              {tab === "back" ? "Самый дешёвый обратный рейс" : "Самый дешёвый вылет"}: {active.cheapestDepartDate}
            </p>
          )}

          <div className="flex items-center justify-between">
            <Button
              variant="outline"
              onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <div className="text-sm font-medium">
              {cursor.toLocaleDateString("ru", { month: "long", year: "numeric" })}
            </div>
            <Button
              variant="outline"
              onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>

          <div className="flex gap-2">
            <Button variant={directOnly ? "outline" : "default"} onClick={() => setDirectOnly(false)}>
              Любой рейс
            </Button>
            <Button variant={directOnly ? "default" : "outline"} onClick={() => setDirectOnly(true)}>
              Только прямой
            </Button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-muted-foreground">
            {["пн", "вт", "ср", "чт", "пт", "сб", "вс"].map((d) => (
              <div key={d}>{d}</div>
            ))}
            {cells.map((cell) => {
              const offer = cell.inMonth ? byDate.get(cell.iso) : undefined;
              const body = (
                <>
                  <div>{cell.day}</div>
                  {offer && <div className="truncate">{Math.round(offer.priceRub / 1000)}к</div>}
                </>
              );
              const className = `min-h-11 rounded-md px-0.5 py-1 ${
                cell.inMonth ? "text-foreground" : "text-muted-foreground/40"
              } ${offer ? heat(offer.priceRub, min, max) : "bg-card/20"}`;
              if (offer?.url) {
                return (
                  <a key={cell.iso} className={className} href={offer.url} target="_blank" rel="noreferrer">
                    {body}
                  </a>
                );
              }
              return (
                <div key={cell.iso} className={className}>
                  {body}
                </div>
              );
            })}
          </div>
          {selected && (
            <p className="text-sm text-muted-foreground">
              {tab === "back"
                ? `Обратно ${selected.departDate}: ${rub(selected.priceRub)}.`
                : `Вылет ${selected.departDate}: ${rub(selected.priceRub)}.`}{" "}
              Пустой день — в кэше Aviasales на эту дату не было свежего поиска.
            </p>
          )}
          {!selected && days.length === 0 && (
            <p className="text-sm text-muted-foreground">Для этого ряда в кэше Aviasales пока нет цен.</p>
          )}
        </>
      )}
    </div>
  );
}

export function FareWatchPanel({ userId }: { userId: string }) {
  const [cards, setCards] = useState<FareWatchCard[]>([]);
  const [origin, setOrigin] = useState("Новосибирск");
  const [destination, setDestination] = useState("");
  const [cap, setCap] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const res = await listFareWatches(userId);
    if ("error" in res) {
      setError(res.error ?? "Не удалось прочитать слежение.");
      return;
    }
    setCards(res.cards);
    setOpenId((current) => current ?? res.cards[0]?.id ?? null);
    setError(null);
  }, [userId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function add() {
    setBusy(true);
    const priceCapRub = cap.trim() ? Number(cap) : null;
    const res = await addFareWatch(userId, {
      origin,
      destination,
      priceCapRub: Number.isFinite(priceCapRub) ? priceCapRub : null,
    });
    setBusy(false);
    if ("error" in res) {
      setError(res.error ?? "Не удалось сохранить направление.");
      return;
    }
    setDestination("");
    setCap("");
    setCards(res.cards);
    setOpenId(res.cards[0]?.id ?? null);
    setError(null);
  }

  async function refresh(watchId?: string) {
    setBusy(true);
    const res = await refreshFareWatches(userId, watchId);
    setBusy(false);
    if ("error" in res) {
      setError(res.error ?? "Не удалось обновить цены.");
      return;
    }
    setCards(res.cards);
    setOpenId((current) => (res.cards.some((card) => card.id === current) ? current : res.cards[0]?.id ?? null));
    setError(null);
  }

  async function remove(watchId: string) {
    setBusy(true);
    const res = await removeFareWatch(userId, watchId);
    setBusy(false);
    if ("error" in res) {
      setError(res.error ?? "Не удалось снять слежение.");
      return;
    }
    setCards(res.cards);
    setOpenId((current) => (res.cards.some((card) => card.id === current) ? current : res.cards[0]?.id ?? null));
    setError(null);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Слежение за ценами</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <Input className={fieldClass} placeholder="Откуда" value={origin} onChange={(e) => setOrigin(e.target.value)} />
          <Input
            className={fieldClass}
            placeholder="Куда"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
          />
          <Input
            className={fieldClass}
            placeholder="Потолок цены, ₽ — необязательно"
            value={cap}
            onChange={(e) => setCap(e.target.value)}
          />
          <Button disabled={busy || !destination.trim()} onClick={() => void add()}>
            Следить год
          </Button>
        </div>
        {cards.length > 0 && (
          <Button variant="outline" disabled={busy} onClick={() => void refresh()}>
            Обновить все направления
          </Button>
        )}
        {error && <p className="text-sm text-red-400">{error}</p>}
        {cards.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Добавь направление без дат. Jarvis будет смотреть ближайший год.
          </p>
        )}
        {cards.length > 0 && (
          <div className="space-y-1">
            {cards.map((card) => {
              const open = card.id === openId;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setOpenId(open ? null : card.id)}
                  className={`flex w-full items-baseline justify-between gap-3 rounded-md border px-3 py-2 text-left text-sm ${
                    open ? "border-glow-primary/60 bg-card/40" : "border-border/70"
                  }`}
                >
                  <span>
                    {card.originLabel} → {card.destinationLabel}
                    <span className="text-muted-foreground"> · {card.destinationIata}</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {card.comboMinRub != null
                      ? `${card.comboMinRub.toLocaleString("ru-RU")} ₽`
                      : card.minAnyRub != null
                        ? `${card.minAnyRub.toLocaleString("ru-RU")} ₽`
                        : "нет цены"}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {cards
          .filter((card) => card.id === openId)
          .map((card) => (
            <WatchCard
              key={card.id}
              card={card}
              busy={busy}
              onRefresh={() => void refresh(card.id)}
              onRemove={() => void remove(card.id)}
            />
          ))}
      </CardContent>
    </Card>
  );
}
