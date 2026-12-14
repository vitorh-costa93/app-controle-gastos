// node scripts/test-analysis-profiles.mjs — sem rede, com cálculos reais do domínio.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const imports = {};
function load(file) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports, require: (name) => imports[name] });
  return exports;
}
for (const name of ["utils/format", "domain/recurrence", "domain/finance", "domain/insights"]) {
  imports[`@/lib/${name}`] = load(`src/lib/${name}.ts`);
}

const month = "2090-12";
const future = "2091-01";
const calls = {};
function track(name, read) {
  return async (...args) => {
    calls[name] = (calls[name] ?? 0) + 1;
    return read(...args);
  };
}
function item(id, personId, amountCents, extra = {}) {
  return {
    id, personId, amountCents, referenceMonth: month, registrationDate: `${month}-01`,
    considered: true, direction: "expense", categoryId: "food", description: id,
    fixedVariable: "variable", installmentCurrent: 1, installmentTotal: 1, ...extra,
  };
}
const rows = [item("1", "a", 100), item("2", "b", 200), item("3", "b", 500, { considered: false })];
imports["./transactions"] = {
  listConsideredTransactionsInRange: track("range", (from) => from > month
    ? [item("4", "b", 300, { referenceMonth: future })] : rows.filter((row) => row.considered)),
  listTransactionsForMonth: track("details", (_, id) => rows.filter((row) => !id || row.personId === id)),
};
imports["./reference"] = {
  listPeople: track("people", () => [{ id: "a" }, { id: "b" }]),
  listAllCategories: track("categories", () => [{ id: "food", active: true, name: "Mercado" }]),
  listTransactionTypes: track("types", () => []),
};
imports["./recurrence"] = { listActiveRecurrenceRules: track("rules", () => []) };
imports["./salary"] = {
  getSalaryProjectionOccurrences: track("salary", (months, people, types, transactions, id) => {
    assert.equal(months.length, 17);
    return id === "b" ? new Map() : new Map(months.map((m) => [
      m, [item("salary", "a", 900, { referenceMonth: m, direction: "income", origin: "projected" })],
    ]));
  }),
};
imports["./estimates"] = {
  getEstimatedExpenseOccurrences: track("estimates", (months) => new Map(months.map((m) => [
    m, [item("estimate", "b", 50, { referenceMonth: m, origin: "projected" })],
  ]))),
};

const { fetchAnalysisProfiles, fetchAnalysisPageData } = load("src/lib/data/analysis.ts");
const { profiles } = await fetchAnalysisProfiles(month);
assert.deepEqual(calls, { people: 1, categories: 1, types: 1, rules: 1, range: 2, details: 1, salary: 1, estimates: 1 });
assert.deepEqual(Object.keys(profiles), ["", "a", "b"]);
for (const [id, profile] of Object.entries(profiles)) {
  assert.deepEqual(profile, await fetchAnalysisPageData(month, id || undefined));
  assert.ok(profile.transactions.every((row) => !id || row.personId === id));
  assert.equal(profile.data.householdCategoryBreakdown[0].amountCents, 350);
  assert.equal(profile.data.commitments[1].incomeCents, id === "b" ? 0 : 900);
}
assert.equal(profiles.a.data.currentSummary.expenseCents, 100);
assert.equal(profiles.b.data.currentSummary.expenseCents, 250);
assert.equal(profiles.b.transactions.length, 3);
console.log("Perfis equivalentes às consultas individuais, com uma leitura por fonte e intervalo.");
