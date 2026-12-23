/**
 * Алерты слежения: новый минимум туда, обратно или склейки, плюс пробитие потолка.
 * В детский бот не пишем: нужен отдельный TELEGRAM_FARE_BOT_TOKEN и чат или канал.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../../types/database";
import { fareTelegramConfigured, sendFareTelegram } from "../../telegram/fareBot";
import type { FareWatchCard } from "./fareWatch";

type WatchUpdate = Database["public"]["Tables"]["fare_watches"]["Update"];

function rub(n: number): string {
  return `${n.toLocaleString("ru-RU")} ₽`;
}

function travelUrl(): string {
  const site = process.env.NEXT_PUBLIC_SITE_URL?.trim() || "";
  if (!site) return "";
  return `${site.replace(/\/$/, "")}/travel`;
}

function cheaperThanAlert(current: number | null, lastAlert: number | null, newLow: boolean): boolean {
  if (current == null) return false;
  if (lastAlert != null) return current < lastAlert;
  return newLow;
}

export function fareAlertLines(card: FareWatchCard): string[] {
  const lines: string[] = [];
  const out = card.series.find((item) => item.leg === "out");
  const back = card.series.find((item) => item.leg === "back");
  if (out && cheaperThanAlert(out.minRub, card.lastAlertOutRub, out.newLow) && out.minRub != null) {
    lines.push(
      `Туда: ${rub(out.minRub)}${out.cheapestDepartDate ? `, вылет ${out.cheapestDepartDate}` : ""}${
        card.lastAlertOutRub != null ? `, раньше в алерте было ${rub(card.lastAlertOutRub)}` : ""
      }`
    );
  }
  if (back && cheaperThanAlert(back.minRub, card.lastAlertBackRub, back.newLow) && back.minRub != null) {
    lines.push(
      `Обратно: ${rub(back.minRub)}${back.cheapestDepartDate ? `, дата ${back.cheapestDepartDate}` : ""}${
        card.lastAlertBackRub != null ? `, раньше в алерте было ${rub(card.lastAlertBackRub)}` : ""
      }`
    );
  }
  if (cheaperThanAlert(card.comboMinRub, card.lastAlertRoundRub, card.comboNewLow) && card.comboMinRub != null) {
    const best = card.combinations.find((item) => (item.wholeRub ?? item.sumRub) === card.comboMinRub);
    const kind = best?.wholeRub != null ? "цельный билет" : "сумма двух сторон";
    lines.push(
      `Склейка: ${rub(card.comboMinRub)}, ${kind}${
        best ? `, ${best.departDate} → ${best.returnDate}` : ""
      }${card.lastAlertRoundRub != null ? `, раньше в алерте было ${rub(card.lastAlertRoundRub)}` : ""}`
    );
  }
  if (card.belowCap && card.priceCapRub != null) {
    const key = `${card.priceCapRub}:${card.minAnyRub ?? ""}:${card.comboMinRub ?? ""}`;
    if (card.lastAlertCapKey !== key) {
      lines.push(`Цена не выше потолка ${rub(card.priceCapRub)}.`);
    }
  }
  return lines;
}

export async function notifyFareWatchAlerts(
  db: SupabaseClient<Database>,
  cards: FareWatchCard[]
): Promise<string[]> {
  if (!fareTelegramConfigured()) return [];
  const notes: string[] = [];
  const link = travelUrl();
  for (const card of cards) {
    const lines = fareAlertLines(card);
    if (lines.length === 0) continue;
    const text = [
      `Новый минимум: ${card.originLabel} → ${card.destinationLabel}`,
      `${card.originIata}–${card.destinationIata}`,
      ...lines,
      link ? `Календарь: ${link}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await sendFareTelegram(text);
      const patch: WatchUpdate = {
        last_alert_out_rub: card.series.find((item) => item.leg === "out")?.minRub ?? card.lastAlertOutRub,
        last_alert_back_rub: card.series.find((item) => item.leg === "back")?.minRub ?? card.lastAlertBackRub,
        last_alert_round_rub: card.comboMinRub ?? card.lastAlertRoundRub,
        last_alert_cap_key:
          card.belowCap && card.priceCapRub != null
            ? `${card.priceCapRub}:${card.minAnyRub ?? ""}:${card.comboMinRub ?? ""}`
            : card.lastAlertCapKey,
        updated_at: new Date().toISOString(),
      };
      const { error } = await db.from("fare_watches").update(patch).eq("id", card.id);
      if (error) notes.push(`${card.originIata}→${card.destinationIata}: алерт ушёл, статус не записался`);
      else notes.push(`${card.originIata}→${card.destinationIata}: алерт отправлен`);
    } catch (e) {
      notes.push(
        `${card.originIata}→${card.destinationIata}: алерт не ушёл (${e instanceof Error ? e.message : String(e)})`
      );
    }
  }
  return notes;
}
