/**
 * Факты, которых нет в шапке выписки Сбера: лимит кредитки и резерв USD.
 * Страница их из этого файла не читает. Скрипт дописывает запись в журнал,
 * только если поля ещё пустые. Баланс карты копируется из последней выписки.
 *
 *   npx tsx scripts/seed-position-facts.ts
 */
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../src/types/database";
import {
  encodeStatementNotes,
  latestStatementBalances,
  type StatementBalance,
} from "../src/lib/features/expenses/statementBalance";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Лимит кредитки, которого нет в xlsx. Сказал пользователь 01.11.2026. */
const CARD_CREDIT_LIMIT = 1_150_000;
/** Резерв не приходит выпиской Сбера. */
const USD_RESERVE = 4_000;
const USD_FX = 95;

function loadEnv() {
  const p = join(root, ".env");
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 0) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    if (process.env[k] === undefined) process.env[k] = v;
  }
}

async function main() {
  loadEnv();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const userId = (
    process.env.EXPENSES_IMPORT_USER_ID ||
    process.env.WORKOUT_IMPORT_USER_ID ||
    process.env.NEXT_PUBLIC_WORKOUT_USER_ID ||
    ""
  ).trim();
  if (!url || !key || !userId) {
    console.error("Нужны SUPABASE URL/KEY и WORKOUT_USER_ID");
    process.exit(1);
  }
  const sb = createClient<Database>(url, key);
  const { data, error } = await sb
    .from("expense_imports")
    .select("notes, created_at")
    .eq("user_id", userId)
    .like("notes", '%"kind":"statement_balance"%')
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  const latest = latestStatementBalances(data ?? []);

  const card = latest.find((row) => row.name === "Карта");
  if (!card) {
    console.log("Карта: нет остатка выписки, лимит не пишу");
  } else if (card.creditLimit != null) {
    console.log(`Карта: лимит уже ${card.creditLimit}`);
  } else {
    const next: StatementBalance = { ...card, creditLimit: CARD_CREDIT_LIMIT };
    const { error: insErr } = await sb.from("expense_imports").insert({
      user_id: userId,
      source: "bank_sber",
      file_name: "credit-limit",
      period_from: card.asOf,
      period_to: card.asOf,
      rows_total: 0,
      rows_inserted: 0,
      rows_skipped: 0,
      notes: encodeStatementNotes(next),
    });
    if (insErr) throw new Error(insErr.message);
    console.log(`Карта: лимит ${CARD_CREDIT_LIMIT}, доступно ${card.balance}`);
  }

  if (latest.some((row) => row.currency.toUpperCase() === "USD")) {
    console.log("USD: уже есть");
  } else {
    const usd: StatementBalance = {
      accountId: null,
      name: "Резерв USD",
      asOf: null,
      balance: USD_RESERVE,
      currency: "USD",
      creditLimit: null,
      inCashflow: false,
      fxRub: USD_FX,
    };
    const { error: insErr } = await sb.from("expense_imports").insert({
      user_id: userId,
      source: "manual",
      file_name: "usd-reserve",
      period_from: null,
      period_to: null,
      rows_total: 0,
      rows_inserted: 0,
      rows_skipped: 0,
      notes: encodeStatementNotes(usd),
    });
    if (insErr) throw new Error(insErr.message);
    console.log(`USD: ${USD_RESERVE} × ${USD_FX}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
