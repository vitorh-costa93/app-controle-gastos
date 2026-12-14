// Mesmo componente e mesma resposta para três filtros de pessoa.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const source = ts.transpileModule(fs.readFileSync("src/components/analise/PlannedCostsChart.tsx", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText;
const month = "2090-01";
const fixedItems = [{ personId: "a", amountCents: 1200 }, { personId: "b", amountCents: 300 }];
const variableItems = [{ personId: "a", amountCents: 100, installmentTotal: 1 }, { personId: "b", amountCents: 500, installmentTotal: 3 }];
const household = [{ referenceMonth: month, fixedCents: 1500, variableCents: 600, totalCents: 2100, installmentCents: 500, fixedItems, variableItems }];
let deps;
let requests = 0;
let item;
let state;
const renderChildren = ({ children }) => children;
const imports = {
  react: {
    ...React,
    useState: () => [[household, "ready", 0, month][state++], () => {}],
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useEffect: (fn, next) => {
      if (!deps || next.some((v, i) => deps[i] !== v)) fn();
      deps = next;
    },
  },
  recharts: { ResponsiveContainer: renderChildren, BarChart: () => null, Bar: () => null, CartesianGrid: () => null, Tooltip: () => null, XAxis: () => null, YAxis: () => null },
  "@/lib/data/simulation-analysis": { getPlannedCostsBreakdown: async (...args) => { requests++; assert.deepEqual(args, [month]); return household; } },
  "@/lib/utils/format": { formatCurrencyBRL: String, formatMonthLabel: String, addMonths: String },
  "./PlannedCostsDrawer": { PlannedCostsDrawer: (props) => { item = props.item; return null; } },
};
const exports = {};
vm.runInNewContext(source, { exports, require: (name) => imports[name] ?? require(name) });
function render(personId, refreshKey = 0) {
  state = 0;
  renderToStaticMarkup(React.createElement(exports.PlannedCostsChart, { month, personId, refreshKey }));
  return [item.fixedCents, item.variableCents, item.installmentCents, item.totalCents];
}
assert.deepEqual(render("a"), [1200, 100, 0, 1300]);
assert.deepEqual(render("b"), [300, 500, 500, 800]);
assert.deepEqual(render(""), [1500, 600, 500, 2100]);
assert.deepEqual(render("none"), [0, 0, 0, 0]);
assert.equal(requests, 1);
render("a", 1);
assert.equal(requests, 2);
console.log("Projeções filtradas sem nova consulta por perfil. Edição renova os dados.");
