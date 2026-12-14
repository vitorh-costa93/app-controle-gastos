import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { z } from "zod";

// Exercise the server actions without touching financial data.
let transaction = null;
const client = {
  from(table) {
    let match = table === "recurrence_rules" ? { id: "rule" } : transaction;
    let patch;
    return {
      select() { return this; },
      eq(key, value) { if (match?.[key] !== value) match = null; return this; },
      is(key, value) { return this.eq(key, value); },
      insert(values) {
        transaction = match = { id: "tx", deleted_at: null, ...values };
        return this;
      },
      update(values) { patch = values; return this; },
      maybeSingle() { return { data: match }; },
      single() {
        if (!match) return { error: new Error("No matching record") };
        if (patch) Object.assign(match, patch);
        return { data: match };
      },
    };
  },
};
const dependencies = {
  zod: { z },
  "next/cache": { unstable_cache: (fn) => fn, revalidateTag() {}, revalidatePath() {} },
  "@/lib/supabase/admin": { createAdminClient: () => client },
  "./mappers": { centsToReaisString: (n) => (n / 100).toFixed(2), mapTransactionRow: (row) => row },
};
const actions = {};
const source = readFileSync("src/lib/data/transactions.ts", "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
runInNewContext(code.outputText, { exports: actions, require: (name) => dependencies[name] ?? {}, console: { error() {} } });

for (const bank of ["nubank", "picpay", null]) {
  transaction = null;
  const input = { bank, referenceMonth: "2090-02", fixedVariable: "fixed", direction: "expense", amountCents: 1234 };
  const save = () => actions.updateProjectedRecurrenceWithScope("rule", input.referenceMonth, input, "month");
  assert.equal((await save()).ok, true);
  assert.equal(transaction.validated, bank === null);
  assert.equal((await actions.setTransactionValidated("tx", true)).ok, true);
  assert.equal((await save()).data.validated, true);
  assert.equal((await actions.setTransactionValidated("tx", false)).ok, true);
  assert.equal(transaction.validated, false);
  transaction.deleted_at = "2090-02-02";
  assert.equal((await actions.setTransactionValidated("tx", true)).ok, false);
  assert.equal(transaction.validated, false);
}
console.log("Conferência de cartão: criação, edição, marcação, desmarcação e exclusão verificadas.");
