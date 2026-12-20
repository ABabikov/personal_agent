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
  type FareWatchCard,
} from "@/lib/db/fareWatch";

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
  const initial = card.cheapestDepartDate || card.calendar[0]?.departDate || isoOf(new Date());
  const [cursor, setCursor] = useState(() => parseIso(initial));
  const [directOnly, setDirectOnly] = useState(false);
  const days = directOnly ? card.directCalendar : card.calendar;
  const byDate = useMemo(() => new Map(days.map((d) => [d.departDate, d])), [days]);
  const monthPrices = days
    .filter((d) => d.departDate.startsWith(`${cursor.getFullYear()}-${pad(cursor.getMonth() + 1)}`))
    .map((d) => d.priceRub);
  const min = monthPrices.length ? Math.min(...monthPrices) : 0;
  const max = monthPrices.length ? Math.max(...monthPrices) : 0;
  const cells = monthCells(cursor);
  const selected = byDate.get(isoOf(cursor)) ?? days.find((d) => d.departDate.startsWith(`${cursor.getFullYear()}-${pad(cursor.getMonth() + 1)}`));

  return (
    <div className="space-y-3 rounded-lg border border-border/70 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-medium">
            {card.originLabel} → {card.destinationLabel}
          </div>
          <div className="text-sm text-muted-foreground">
            {card.originIata}–{card.destinationIata} · полгода в одну сторону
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

      <div className="grid gap-2 text-sm sm:grid-cols-3">
        <div>Минимум: {rub(card.minAnyRub)}</div>
        <div>Максимум: {rub(card.maxAnyRub)}</div>
        <div>Прямой: {rub(card.minDirectRub)}</div>
      </div>
      {card.cheapestDepartDate && (
        <p className="text-sm text-muted-foreground">Самый дешёвый вылет: {card.cheapestDepartDate}</p>
      )}
      {card.newLow && <p className="text-sm text-emerald-400">Новый минимум за время слежения.</p>}
      {card.belowCap && <p className="text-sm text-emerald-400">Цена не выше потолка {rub(card.priceCapRub)}.</p>}
      <p className="text-sm text-muted-foreground">{card.note}</p>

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
          На календаре есть цены. Пустой день — в кэше Aviasales на эту дату не было свежего поиска.
        </p>
      )}

      <LineChart
        height={180}
        unit="₽"
        emptyMessage="История появится после нескольких дней слежения."
        series={[
          {
            id: "any",
            label: "Минимум направления",
            color: "var(--glow-primary)",
            points: card.history.map((p) => ({ date: p.observedOn, value: p.minAnyRub })),
          },
          {
            id: "direct",
            label: "Минимум прямого",
            color: "#34d399",
            points: card.history
              .filter((p) => p.minDirectRub != null)
              .map((p) => ({ date: p.observedOn, value: p.minDirectRub as number })),
          },
        ]}
      />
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

  const reload = useCallback(async () => {
    const res = await listFareWatches(userId);
    if ("error" in res) {
      setError(res.error ?? "Не удалось прочитать слежение.");
      return;
    }
    setCards(res.cards);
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
            Следить полгода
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
            Добавь направление без дат. Jarvis будет смотреть ближайшие полгода.
          </p>
        )}
        {cards.map((card) => (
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
