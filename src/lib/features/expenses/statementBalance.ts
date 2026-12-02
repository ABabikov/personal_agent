import type { SberStatementMeta } from "@/lib/features/expenses/sberXlsxImport";

export const STATEMENT_BALANCE_KIND = "statement_balance";

/**
 * Последний известный остаток счёта. Пишется при импорте выписки.
 * Кредитка: balance — доступный лимит, долг = creditLimit − balance.
 */
export type StatementBalance = {
  accountId: string | null;
  name: string;
  asOf: string | null;
  balance: number;
  currency: string;
  creditLimit: number | null;
  /** Этот рублёвый остаток — якорь кривой «на жизнь». */
  inCashflow: boolean;
  /** Рублей за 1 единицу валюты, если currency не RUB. */
  fxRub: number | null;
};

type NotesRow = { notes: string | null; created_at?: string };

export function encodeStatementNotes(row: StatementBalance): string {
  return JSON.stringify({ kind: STATEMENT_BALANCE_KIND, ...row });
}

export function parseStatementNotes(notes: string | null): StatementBalance | null {
  if (!notes || !notes.includes(STATEMENT_BALANCE_KIND)) return null;
  try {
    const raw = JSON.parse(notes) as Partial<StatementBalance> & { kind?: string };
    if (raw.kind !== STATEMENT_BALANCE_KIND) return null;
    if (typeof raw.balance !== "number" || !Number.isFinite(raw.balance)) return null;
    if (typeof raw.name !== "string" || !raw.name.trim()) return null;
    return {
      accountId: typeof raw.accountId === "string" ? raw.accountId : null,
      name: raw.name,
      asOf: typeof raw.asOf === "string" ? raw.asOf : null,
      balance: raw.balance,
      currency: typeof raw.currency === "string" && raw.currency ? raw.currency : "RUB",
      creditLimit:
        typeof raw.creditLimit === "number" && Number.isFinite(raw.creditLimit)
          ? raw.creditLimit
          : null,
      inCashflow: raw.inCashflow === true,
      fxRub: typeof raw.fxRub === "number" && Number.isFinite(raw.fxRub) ? raw.fxRub : null,
    };
  } catch {
    return null;
  }
}

function balanceKey(row: StatementBalance): string {
  return row.accountId ?? `name:${row.name}`;
}

/** Из журнала импортов (новые сверху) — по одной актуальной записи на счёт. */
export function latestStatementBalances(rows: NotesRow[]): StatementBalance[] {
  const seen = new Set<string>();
  const out: StatementBalance[] = [];
  for (const row of rows) {
    const parsed = parseStatementNotes(row.notes);
    if (!parsed) continue;
    const key = balanceKey(parsed);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(parsed);
  }
  return out;
}

function isCreditType(accountType: string | null): boolean {
  return (accountType ?? "").toLowerCase().includes("кредит");
}

function isOperatingType(accountType: string | null): boolean {
  const t = (accountType ?? "").toLowerCase();
  return t.includes("минимальный остаток") || t.includes("альфа");
}

/**
 * Новая запись остатка. Лимит карты и курс из выписки не приходят —
 * их забираем из предыдущей записи того же счёта.
 */
export function mergeStatementBalance(params: {
  previous: StatementBalance | null;
  accountId: string;
  accountName: string;
  meta: SberStatementMeta;
}): StatementBalance | null {
  const { previous, accountId, accountName, meta } = params;
  if (meta.balance == null) return previous;
  const credit = isCreditType(meta.accountType);
  return {
    accountId,
    name: accountName,
    asOf: meta.asOf ?? previous?.asOf ?? null,
    balance: meta.balance,
    currency: "RUB",
    creditLimit: credit ? (previous?.creditLimit ?? null) : null,
    inCashflow: credit ? false : isOperatingType(meta.accountType) || previous?.inCashflow === true,
    fxRub: null,
  };
}

/** Сумма рублёвых счетов, которые входят в кривую «на жизнь». */
export function operatingCashRub(rows: StatementBalance[]): number {
  return rows.reduce((sum, row) => {
    if (!row.inCashflow || row.creditLimit != null) return sum;
    if (row.currency.toUpperCase() !== "RUB") return sum;
    return sum + row.balance;
  }, 0);
}
