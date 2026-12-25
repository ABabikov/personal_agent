import { JOB_STATUSES, setJobHidden } from "@/lib/db/jobHunter";
import { updateApplicationStatus } from "@/lib/features/job-hunter/status";
import type { JobApplicationStatus } from "@/types/database";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: { userId?: string; applicationId?: string; status?: string; notes?: string; hidden?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Некорректный JSON." }, { status: 400 });
  }
  const userId = body.userId?.trim() ?? "";
  const applicationId = body.applicationId?.trim() ?? "";
  if (!userId || !applicationId) return NextResponse.json({ error: "Нужны userId и applicationId." }, { status: 400 });
  if (typeof body.hidden === "boolean") {
    const hidden = await setJobHidden(userId, applicationId, body.hidden);
    if ("error" in hidden) return NextResponse.json({ error: hidden.error }, { status: 400 });
    return NextResponse.json(hidden.job);
  }
  const status = body.status ?? "";
  if (!JOB_STATUSES.includes(status as JobApplicationStatus)) {
    return NextResponse.json({ error: "Неизвестный статус." }, { status: 400 });
  }
  const saved = await updateApplicationStatus(userId, applicationId, status as JobApplicationStatus, body.notes);
  if ("error" in saved) return NextResponse.json({ error: saved.error }, { status: 400 });
  return NextResponse.json(saved.job);
}
