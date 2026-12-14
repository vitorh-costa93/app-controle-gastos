import type { RecurrenceRule, Transaction } from "@/types/domain";
import type { DuplicatePair } from "./duplicates";
import { buildMonthOccurrences } from "./recurrence";

/** Mesma base da conferência. Compara apenas vínculos inequívocos, sem inferir por descrição. */
export function buildAttention(
  transactions: Transaction[], pairs: DuplicatePair[], rules: RecurrenceRule[],
  month?: string, personId?: string
) {
  const scopedPairs = pairs.filter(({ original, suspect }) =>
    (!personId || (original.personId === personId && suspect.personId === personId)) &&
    (!month || original.referenceMonth === month || suspect.referenceMonth === month)
  );
  const missing = new Map<string, number>();
  const linked = new Map<string, Transaction[]>();
  for (const row of transactions) {
    if (month && row.referenceMonth !== month) continue;
    if (row.recurrenceRuleId) {
      const key = row.referenceMonth + ":" + row.recurrenceRuleId;
      const rows = linked.get(key) ?? [];
      rows.push(row);
      linked.set(key, rows);
    }
    if (!row.considered || row.direction !== "expense" || (personId && row.personId !== personId)) continue;
    if (!row.categoryId) missing.set(row.referenceMonth, (missing.get(row.referenceMonth) ?? 0) + 1);
  }

  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  const differences = [];
  for (const rows of linked.values()) {
    const [row] = rows;
    if (rows.length !== 1 || !row.considered || row.direction !== "expense" || (personId && row.personId !== personId)) continue;
    const rule = byId.get(row.recurrenceRuleId!);
    if (!rule || !rule.active || rule.personId !== row.personId || rule.direction !== row.direction) continue;
    const [expected] = buildMonthOccurrences(row.referenceMonth, [], [rule]);
    if (expected && expected.amountCents !== row.amountCents) {
      differences.push({ row, expectedCents: expected.amountCents });
    }
  }
  return {
    pairs: scopedPairs,
    missing: Array.from(missing).sort(([a], [b]) => b.localeCompare(a)),
    differences: differences.sort((a, b) => b.row.referenceMonth.localeCompare(a.row.referenceMonth)),
  };
}
