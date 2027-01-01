import { scanJobMarket } from "@/lib/features/job-hunter/scan";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(request: Request) {
  let body: { userId?: string };
  try {
    body = (await request.json()) as { userId?: string };
  } catch {
    return NextResponse.json({ error: "Некорректный JSON." }, { status: 400 });
  }
  const userId = body.userId?.trim() ?? "";
  if (!userId) return NextResponse.json({ error: "Нет userId." }, { status: 400 });
  const scanned = await scanJobMarket(userId);
  if ("error" in scanned) return NextResponse.json({ error: scanned.error }, { status: 400 });
  return NextResponse.json(scanned.result);
}
