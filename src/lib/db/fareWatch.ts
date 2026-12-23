import type { FareCombo, FareDayPrice, FareStaySeries, FareWatchCard } from "@/lib/features/travel/fareWatch";

export type { FareCombo, FareDayPrice, FareStaySeries, FareWatchCard };

async function readJson(res: Response): Promise<{ error?: string; cards?: FareWatchCard[] }> {
  return (await res.json()) as { error?: string; cards?: FareWatchCard[] };
}

export async function listFareWatches(userId: string) {
  const res = await fetch(`/api/travel/fare-watch?userId=${encodeURIComponent(userId)}`, {
    cache: "no-store",
  });
  const json = await readJson(res);
  if (!res.ok) return { error: json.error ?? "Не удалось прочитать слежение." };
  return { cards: json.cards ?? [] };
}

export async function addFareWatch(
  userId: string,
  input: { origin: string; destination: string; priceCapRub?: number | null }
) {
  const res = await fetch("/api/travel/fare-watch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      userId,
      action: "save",
      origin: input.origin,
      destination: input.destination,
      priceCapRub: input.priceCapRub ?? null,
    }),
  });
  const json = await readJson(res);
  if (!res.ok) return { error: json.error ?? "Не удалось сохранить направление." };
  return { cards: json.cards ?? [] };
}

export async function removeFareWatch(userId: string, watchId: string) {
  const res = await fetch("/api/travel/fare-watch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, action: "remove", watchId }),
  });
  const json = await readJson(res);
  if (!res.ok) return { error: json.error ?? "Не удалось снять слежение." };
  return { cards: json.cards ?? [] };
}

export async function refreshFareWatches(userId: string, watchId?: string | null) {
  const res = await fetch("/api/travel/fare-watch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, watchId: watchId ?? null, action: "snapshot" }),
  });
  const json = await readJson(res);
  if (!res.ok) return { error: json.error ?? "Не удалось обновить цены." };
  return { cards: json.cards ?? [] };
}
