"use server";

import { syncSalaryIncomeTransactions } from "./salary";
import { fetchAnalysisProfiles } from "./analysis";

export async function syncedAnalysis(month: string) {
  const result = await syncSalaryIncomeTransactions();
  const snapshot = await fetchAnalysisProfiles(month);
  return { snapshot, checkedAt: result.ok ? result.checkedAt ?? null : null };
}
