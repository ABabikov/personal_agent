import { generateTailoredMaterials } from "@/lib/features/job-hunter/tailor";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  let body: { userId?: string; applicationId?: string };
  try {
    body = (await request.json()) as { userId?: string; applicationId?: string };
  } catch {
    return NextResponse.json({ error: "Некорректный JSON." }, { status: 400 });
  }
  const userId = body.userId?.trim() ?? "";
  const applicationId = body.applicationId?.trim() ?? "";
  if (!userId || !applicationId) return NextResponse.json({ error: "Нужны userId и applicationId." }, { status: 400 });
  const tailored = await generateTailoredMaterials(userId, applicationId);
  if ("error" in tailored) return NextResponse.json({ error: tailored.error }, { status: 400 });
  return NextResponse.json(tailored);
}
