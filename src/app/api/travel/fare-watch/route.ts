import { NextResponse } from "next/server";
import {
  createFareWatchClient,
  deactivateFareWatch,
  listFareWatchCards,
  saveFareWatch,
  snapshotUserFareWatches,
} from "@/lib/features/travel/fareWatch";

export const runtime = "nodejs";

function userIdOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function GET(req: Request) {
  const userId = userIdOf(new URL(req.url).searchParams.get("userId"));
  if (!userId) return NextResponse.json({ error: "Нужен userId." }, { status: 400 });
  try {
    const listed = await listFareWatchCards(createFareWatchClient(), userId);
    if ("error" in listed) return NextResponse.json({ error: listed.error }, { status: 500 });
    return NextResponse.json(listed);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Не удалось прочитать слежение." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  let body: {
    userId?: string;
    action?: string;
    origin?: string;
    destination?: string;
    priceCapRub?: number | null;
    watchId?: string | null;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Нужен JSON." }, { status: 400 });
  }

  const userId = userIdOf(body.userId);
  if (!userId) return NextResponse.json({ error: "Нужен userId." }, { status: 400 });

  try {
    const db = createFareWatchClient();
    if (body.action === "save") {
      const saved = await saveFareWatch(db, userId, {
        origin: body.origin ?? "",
        destination: body.destination ?? "",
        priceCapRub: body.priceCapRub ?? null,
      });
      if ("error" in saved) return NextResponse.json({ error: saved.error }, { status: 400 });
      const snapped = await snapshotUserFareWatches(db, userId, saved.watch.id);
      if ("error" in snapped) {
        const listed = await listFareWatchCards(db, userId);
        if ("error" in listed) return NextResponse.json({ error: listed.error }, { status: 500 });
        return NextResponse.json({ ...listed, warning: snapped.error });
      }
      return NextResponse.json(snapped);
    }
    if (body.action === "remove") {
      const watchId = userIdOf(body.watchId);
      if (!watchId) return NextResponse.json({ error: "Нужен watchId." }, { status: 400 });
      const removed = await deactivateFareWatch(db, userId, watchId);
      if ("error" in removed) return NextResponse.json({ error: removed.error }, { status: 400 });
      const listed = await listFareWatchCards(db, userId);
      if ("error" in listed) return NextResponse.json({ error: listed.error }, { status: 500 });
      return NextResponse.json(listed);
    }
    if (body.action === "snapshot") {
      const snapped = await snapshotUserFareWatches(db, userId, body.watchId ?? null);
      if ("error" in snapped) return NextResponse.json({ error: snapped.error }, { status: 502 });
      return NextResponse.json(snapped);
    }
    return NextResponse.json({ error: "action: save, remove или snapshot." }, { status: 400 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Слежение не удалось." },
      { status: 500 }
    );
  }
}
