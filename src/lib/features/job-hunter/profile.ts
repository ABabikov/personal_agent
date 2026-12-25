import { supabase } from "@/lib/db/supabase";
import { DEFAULT_PROFILE_SUMMARY } from "@/lib/features/job-hunter/lanes";
import { clip } from "@/lib/features/job-hunter/text";

const CONTACT_HINT =
  /phone|tel|email|e-mail|telegram|whatsapp|паспорт|адрес|телефон|почта|contact|linkedin\.com\/in\//i;

export type ProfessionalProfile = {
  summary: string;
  facts: { key: string; value: string }[];
  contacts: { key: string; value: string }[];
  text: string;
};

export async function loadProfessionalProfile(
  userId: string,
  profileSummary: string | null
): Promise<ProfessionalProfile> {
  const summary = clip(profileSummary?.trim() || DEFAULT_PROFILE_SUMMARY, 1200);
  const { data } = await supabase
    .from("user_context")
    .select("key, value")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(80);

  const facts: { key: string; value: string }[] = [];
  const contacts: { key: string; value: string }[] = [];
  for (const row of data ?? []) {
    const item = { key: row.key, value: clip(row.value, 400) };
    if (isContactFact(row.key, row.value)) contacts.push(item);
    else facts.push(item);
  }
  const text = [summary, ...facts.map((fact) => `${fact.key}: ${fact.value}`)].join("\n");
  return { summary, facts, contacts, text };
}

export function isContactFact(key: string, value: string): boolean {
  return CONTACT_HINT.test(key) || CONTACT_HINT.test(value);
}

export function professionalFactsForPrompt(profile: ProfessionalProfile): string {
  return [
    `Profile: ${profile.summary}`,
    ...profile.facts.slice(0, 24).map((fact) => `- ${fact.key}: ${fact.value}`),
  ].join("\n");
}
