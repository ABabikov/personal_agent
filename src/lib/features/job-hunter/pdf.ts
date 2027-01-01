import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

export async function buildResumePdf(input: {
  title: string;
  company: string;
  resumeMarkdown: string;
  coverLetter: string | null;
  contacts: { key: string; value: string }[];
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const fontBytes = readFileSync(join(process.cwd(), "src/lib/features/job-hunter/fonts/NotoSans-Regular.ttf"));
  const font = await pdf.embedFont(fontBytes, { subset: true });
  const pageSize: [number, number] = [595, 842];
  let page = pdf.addPage(pageSize);
  let y = 800;
  const write = (text: string, size = 11) => {
    const lines = wrap(text, size === 16 ? 52 : 88);
    for (const line of lines) {
      if (y < 48) {
        page = pdf.addPage(pageSize);
        y = 800;
      }
      page.drawText(line, { x: 42, y, size, font, color: rgb(0.1, 0.1, 0.12) });
      y -= size + 5;
    }
  };

  write(input.title, 16);
  write(input.company, 12);
  y -= 8;
  if (input.contacts.length > 0) {
    write(input.contacts.map((item) => `${item.key}: ${item.value}`).join(" · "), 10);
    y -= 8;
  }
  write(stripMd(input.resumeMarkdown), 11);
  if (input.coverLetter) {
    y -= 10;
    write("Cover letter", 13);
    write(input.coverLetter, 11);
  }
  return pdf.save();
}

function stripMd(value: string): string {
  return value.replace(/[#*_`]/g, "").replace(/\n{3,}/g, "\n\n");
}

function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const raw of text.split(/\n/)) {
    const words = raw.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const word of words) {
      const next = current ? `${current} ${word}` : word;
      if (next.length > width) {
        if (current) lines.push(current);
        current = word;
      } else current = next;
    }
    if (current) lines.push(current);
  }
  return lines;
}
