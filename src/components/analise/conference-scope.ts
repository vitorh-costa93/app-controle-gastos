import type { MonthlyOccurrence } from "@/types/domain";

export type ConferenceFilters = { bank: string; category: string; includeProjected: boolean };

export function conferenceAmount(item: MonthlyOccurrence) {
  return item.direction === "income" ? -item.amountCents : item.amountCents;
}

export function filterConferenceRows(
  rows: MonthlyOccurrence[], bank: string, query: string,
  status: "all" | "validated" | "unvalidated",
  overrides: Record<string, boolean> = {},
) {
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const search = normalize(query.trim());
  const isCard = bank === "nubank" || bank === "picpay";
  return rows.filter((row) => {
    if (search && !normalize(row.description ?? "").includes(search)) return false;
    if (!isCard || status === "all") return true;
    const checked = overrides[row.id] ?? Boolean(row.validated);
    return row.origin === "real" && checked === (status === "validated");
  });
}

/** O total do banco ignora apenas a categoria; o detalhamento usa a mesma base. */
export function conferenceScope(transactions: MonthlyOccurrence[], filters: ConferenceFilters, personId = "") {
  const isCard = filters.bank === "nubank" || filters.bank === "picpay";
  const bankRows = transactions.filter((item) => item.considered && (item.direction === "expense" || (isCard && item.direction === "income"))
    && (!personId || item.personId === personId)
    && (filters.includeProjected || item.origin === "real")
    && (filters.bank === "all" || (item.bank ?? "none") === filters.bank));
  const rows = bankRows.filter((item) => filters.category === "all" || (item.categoryId ?? "none") === filters.category);
  const categories = new Map<string, number>();
  for (const item of bankRows) {
    const key = item.categoryId ?? "none";
    categories.set(key, (categories.get(key) ?? 0) + conferenceAmount(item));
  }
  return { bankRows, rows, bankTotalCents: bankRows.reduce((sum, item) => sum + conferenceAmount(item), 0), totalCents: rows.reduce((sum, item) => sum + conferenceAmount(item), 0), categories: [...categories].map(([id, amountCents]) => ({ id, amountCents })).sort((a, b) => b.amountCents - a.amountCents) };
}
