/**
 * Снимок позиции из последних остатков выписок.
 * Суммы не зашиты: их пишет импорт, см. statementBalance.ts.
 */

import type { StatementBalance } from "@/lib/features/expenses/statementBalance";

export type PositionLine = {
  id: string;
  label: string;
  /** Сумма в ₽ для сравнения на графике */
  amountRub: number;
  /** Подпись вторичная, напр. «4 000 $» */
  detail?: string;
  side: "asset" | "liability";
};

export type PositionSnapshot = {
  assets: PositionLine[];
  liabilities: PositionLine[];
  assetsTotalRub: number;
  liabilitiesTotalRub: number;
  /** Активы − пассивы */
  netRub: number;
  /** Курс USD→RUB, которым считали резерв. 0, если резерва нет. */
  usdRate: number;
};

function shortDate(iso: string): string {
  const [, m, d] = iso.split("-");
  if (!m || !d) return iso;
  return `${d}.${m}`;
}

function rubAmount(row: StatementBalance): number | null {
  if (row.currency.toUpperCase() === "RUB") return row.balance;
  if (row.fxRub == null) return null;
  return row.balance * row.fxRub;
}

function assetRank(row: StatementBalance): number {
  if (row.inCashflow) return 0;
  if (row.currency.toUpperCase() === "RUB") return 1;
  return 2;
}

export function buildPositionSnapshot(rows: StatementBalance[]): PositionSnapshot {
  const assets: PositionLine[] = [];
  const liabilities: PositionLine[] = [];
  let usdRate = 0;

  const ordered = [...rows].sort((a, b) => assetRank(a) - assetRank(b));
  for (const row of ordered) {
    const id = row.accountId ?? row.name;
    const when = row.asOf ? shortDate(row.asOf) : null;

    if (row.creditLimit != null) {
      liabilities.push({
        id,
        label: /карт/i.test(row.name) ? "Долг кредитки" : row.name,
        amountRub: Math.max(0, row.creditLimit - row.balance),
        detail: when ? `ОД на ${when}` : "ОД",
        side: "liability",
      });
      continue;
    }

    const amount = rubAmount(row);
    if (amount == null) continue;
    const fx =
      row.currency.toUpperCase() !== "RUB" && row.fxRub != null
        ? `${row.balance.toLocaleString("ru")} ${row.currency} × ${row.fxRub}`
        : null;
    if (row.fxRub != null) usdRate = row.fxRub;
    assets.push({
      id,
      label: row.name,
      amountRub: amount,
      detail: fx ?? (when ? `на ${when}` : undefined),
      side: "asset",
    });
  }

  const assetsTotalRub = assets.reduce((s, a) => s + a.amountRub, 0);
  const liabilitiesTotalRub = liabilities.reduce((s, a) => s + a.amountRub, 0);

  return {
    assets,
    liabilities,
    assetsTotalRub,
    liabilitiesTotalRub,
    netRub: assetsTotalRub - liabilitiesTotalRub,
    usdRate,
  };
}
