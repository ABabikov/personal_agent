import { buildJobResumeFile } from "@/lib/features/job-hunter/resume";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  let body: { userId?: string; applicationId?: string; rebuild?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Некорректный JSON." }, { status: 400 });
  }
  const userId = body.userId?.trim() ?? "";
  const applicationId = body.applicationId?.trim() ?? "";
  if (!userId || !applicationId) return NextResponse.json({ error: "Нужны userId и applicationId." }, { status: 400 });
  const file = await buildJobResumeFile(userId, applicationId, body.rebuild === true);
  if ("error" in file) return NextResponse.json({ error: file.error }, { status: 400 });
  return new NextResponse(Buffer.from(file.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${file.filename}"`,
    },
  });
}
