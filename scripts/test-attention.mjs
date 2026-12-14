import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import ts from "typescript";

function load(path, fakeRequire) {
  const code = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} };
  runInNewContext(code, { require: fakeRequire, module: mod, exports: mod.exports, console, Date });
  return mod.exports;
}
const recurrence = load("src/lib/domain/recurrence.ts", () => ({}));
const { buildAttention } = load("src/lib/domain/attention.ts", () => recurrence);
const rule = {
  id: "r", active: true, direction: "expense", personId: "p", startDate: "2090-01-01",
  amountCents: 2300, amountHistory: [{ effectiveFrom: "2090-01", amountCents: 1800 }, { effectiveFrom: "2090-03", amountCents: 2300 }],
  skippedMonths: ["2090-02"],
};
const row = {
  referenceMonth: "2090-01", personId: "p", considered: true, direction: "expense",
  recurrenceRuleId: "r", categoryId: null, amountCents: 2200,
};
const other = { ...row, personId: "j", recurrenceRuleId: null };
const rows = [row, other, { ...other, personId: "p", considered: false }, { ...other, personId: "p", direction: "income" },
  { ...row, referenceMonth: "2090-02" }, { ...row, referenceMonth: "2090-03", amountCents: 2300 }];
const pairs = [{ original: row, suspect: other }, { original: row, suspect: row }];
const scoped = buildAttention(rows, pairs, [rule], "2090-01", "p");
assert.equal(scoped.missing.length, 1);
assert.equal(scoped.missing[0][1], 1);
assert.equal(scoped.pairs.length, 1);
assert.equal(scoped.differences.length, 1);
assert.equal(scoped.differences[0].expectedCents, 1800);
const all = buildAttention(rows, pairs, [rule]);
assert.equal(all.pairs.length, 2);
assert.equal(all.missing.length, 3);
assert.equal(all.differences.length, 1);
assert.equal(buildAttention([...rows, row], pairs, [rule]).differences.length, 0);
assert.equal(buildAttention(rows, pairs, [rule], "2090-02").pairs.length, 0);
console.log("✓ Pendências por pessoa e mês, histórico, mês pulado e vínculo ambíguo");
