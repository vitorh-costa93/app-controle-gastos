import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { z } from "zod";

// Exercise the server actions without touching financial data.
const id = "00000000-0000-4000-8000-000000000001";
let transaction = null;
const client = {
  from(table) {
    let match = table === "recurrence_rules" ? { id: "rule" } : transaction;
    let patch;
    return {
      select(columns) {
        if (columns !== "id" || !patch) return this;
        if (match) Object.assign(match, patch);
        return { data: match ? [match] : [] };
      },
      in(key, ids) { if (!ids.includes(match?.[key])) match = null; return this; },
      eq(key, value) { if (match?.[key] !== value) match = null; return this; },
      is(key, value) { return this.eq(key, value); },
      insert(values) {
        transaction = match = { id, deleted_at: null, ...values };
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

for (const direction of ["expense", "income"]) for (const bank of ["nubank", "picpay", null]) {
  transaction = null;
  const input = { bank, referenceMonth: "2090-02", fixedVariable: "fixed", direction, amountCents: 1234 };
  const save = () => actions.updateProjectedRecurrenceWithScope("rule", input.referenceMonth, input, "month");
  assert.equal((await save()).ok, true);
  assert.equal(transaction.validated, bank === null);
  assert.equal((await actions.setTransactionsValidated([id], true)).length, 1);
  assert.equal((await save()).data.validated, true);
  assert.equal((await actions.setTransactionsValidated([id], false)).length, 1);
  assert.equal(transaction.validated, false);
  transaction.deleted_at = "2090-02-02";
  assert.equal((await actions.setTransactionsValidated([id], true)).length, 0);
  assert.equal(transaction.validated, false);
}
console.log("Conferência de cartão: criação, edição, marcação, desmarcação e exclusão verificadas.");

// Retém respostas do servidor para reproduzir cliques durante a gravação.
const slots = [];
const writes = [];
let cursor = 0;
const react = {
  createContext: () => ({ Provider: "provider" }),
  useEffect() {},
  useRef: (current) => slots[cursor++] ??= { current },
  useState(initial) {
    const index = cursor++;
    slots[index] ??= initial;
    return [slots[index], (next) => { slots[index] = typeof next === "function" ? next(slots[index]) : next; }];
  },
};
const checklist = {};
const component = ts.transpileModule(readFileSync("src/components/analise/Checklist.tsx", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
});
const mocks = {
  react,
  "react/jsx-runtime": { jsx: (_, props) => props, jsxs: (_, props) => props },
  "@/lib/data/transactions": { setTransactionsValidated: (ids, value) =>
    new Promise((resolve, reject) => writes.push({ ids, value, resolve, reject })) },
};
runInNewContext(component.outputText, { exports: checklist, require: (name) => mocks[name] });
const confirmed = {};
function render() {
  cursor = 0;
  return checklist.Checklist({ onSaved(ids, value) { ids.forEach((key) => { confirmed[key] = value; }); } }).value;
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
const { toggle } = render();
toggle("a", true);
toggle("b", true);
toggle("c", true);
toggle("a", false);
assert.deepEqual({ ...render().overrides }, { a: false, b: true, c: true });
assert.equal(writes.length, 1);
writes[0].resolve(["a"]);
await tick();
assert.equal(render().overrides.a, false);
assert.deepEqual([...writes[1].ids], ["b", "c"]);
writes[1].resolve(["b"]);
await tick();
assert.equal(render().failed, true);
assert.equal(render().overrides.c, undefined);
assert.equal(writes[2].value, false);
writes[2].resolve(["a"]);
await tick();
assert.deepEqual(confirmed, { a: false, b: true });
assert.equal(render().saving, false);
toggle("b", false);
writes[3].reject(new Error("offline"));
await tick();
assert.equal(render().failed, true);
assert.equal(render().saving, false);
assert.equal(confirmed.b, true);
console.log("Checklist: cliques imediatos, lote, reversão, resposta parcial e falha de rede verificados.");
