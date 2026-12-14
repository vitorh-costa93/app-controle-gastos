// Teste isolado da confirmação apresentada no painel. Nenhum acesso externo.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(name, imports, context = {}) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(`src/lib/data/${name}.ts`, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  vm.runInNewContext(outputText, { exports, require: (key) => imports[key], ...context });
  return exports;
}

const env = {};
let offline = false;
const psi = load("psi-revenue", { react: { cache: (fn) => fn } }, {
  process: { env },
  fetch: async (url) => ({
    ok: !offline,
    json: async () => url.includes("/sessoes?") ? [{ data_sessao: "2026-12-01", valor_final: "123.45" }] : [],
  }),
});

let rows = [];
let error = null;
let writes = 0;
const client = {
  from(table) {
    return {
      select() { return this; }, ilike() { return this; }, eq() { return this; },
      is() { this.data = rows; return this; },
      maybeSingle: () => ({ data: table === "transactions" ? rows[0] : { id: table } }),
      update() { writes++; return this; }, single: () => ({ error }),
      insert(row) {
        writes++;
        assert.equal(row.reference_month, "2027-01");
        assert.equal(row.amount, "123.45");
        return { error };
      },
    };
  },
};
const { syncSalaryIncomeTransactions: sync } = load("salary", {
  "./psi-revenue": psi,
  "./reference": { listPeople: async () => [{ id: "p" }] },
  "@/lib/domain/salary": { findVariableSalaryPerson: ([p]) => p },
  "@/lib/utils/format": { addMonths: () => "2027-01" },
  "@/lib/supabase/admin": { createAdminClient: () => client },
  "./mappers": { reaisStringToCents: (s) => Math.round(Number(s) * 100), centsToReaisString: (v) => (v / 100).toFixed(2) },
});

assert.equal((await sync()).checkedAt, undefined);
Object.assign(env, { PSI_SUPABASE_URL: "https://example.invalid", PSI_SUPABASE_SERVICE_KEY: "fake" });
offline = true;
assert.equal((await sync()).ok, false);
assert.equal(Object.keys(await psi.getPsiMonthlyRevenueCents()).length, 0);
assert.equal(writes, 0);
offline = false;
error = { code: "failure" };
assert.equal((await sync()).ok, false);
error = null;
const result = await sync();
assert.equal(result.created, 1);
assert.ok(result.checkedAt > 0);
rows = [{ id: "a", reference_month: "2027-01", amount: "100.00" }];
error = { code: "failure" };
assert.equal((await sync()).ok, false);
error = null;
assert.equal((await sync()).updated, 1);
rows.push({ ...rows[0], id: "b" });
const before = writes;
assert.equal((await sync()).ok, false);
assert.equal(writes, before);
console.log("Salário confirmado apenas com fonte disponível e conciliação sem erros ou ambiguidades.");
