"use client";

import { useMemo, useState } from "react";
import { Check, Scale, TriangleAlert } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { MonthSummary, PersonMonthSummary, Simulation } from "@/types/domain";
import { Card } from "@/components/ui/Card";
import {
  CashVsInstallmentInput,
  CashVsInstallmentResult,
  PortfolioScenario,
  compareCashVsInstallments,
} from "@/lib/domain/cash-vs-installments";
import { YieldParams, buildCashVsInstallmentInput } from "@/lib/domain/cash-vs-installments-input";
import { addMonths, formatCurrencyBRL, formatMonthLabel, formatMonthShortWithYear } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

export type { YieldParams } from "@/lib/domain/cash-vs-installments-input";

export interface BaseBudget {
  summaries: MonthSummary[];
  accumulated: { referenceMonth: string; accumulatedCents: number }[];
}

export interface MonthlyLeftoverComparisonPoint {
  referenceMonth: string;
  leftoverWithoutCents: number;
  leftoverWithCents: number;
}

const pct = (value: number, digits = 2) => `${(value * 100).toFixed(digits).replace(".", ",")}%`;
const axisTick = { fontSize: 11, fill: "var(--color-text-tertiary)" };
const COLORS = { none: "var(--chart-3)", cash: "var(--chart-1)", installment: "var(--chart-2)" };
const SCENARIO_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "var(--chart-7)",
  "var(--chart-8)",
];
const money = (cents: number) => formatCurrencyBRL(cents);

export interface CashVsInstallmentAnalysis {
  input: CashVsInstallmentInput;
  result: CashVsInstallmentResult;
}

/** Entrada + resultado do comparativo, ou null quando não há preço à vista para comparar. */
export function analyzeSimulation(sim: Simulation | Simulation[], params: YieldParams, base: BaseBudget): CashVsInstallmentAnalysis | null {
  const input = buildCashVsInstallmentInput(sim, params, base.summaries, base.accumulated);
  return input ? { input, result: compareCashVsInstallments(input) } : null;
}

export function CashVsInstallmentSection({
  simulations,
  params,
  base,
}: {
  simulations: Simulation[];
  params: YieldParams;
  base: BaseBudget;
  monthlyComparison?: MonthlyLeftoverComparisonPoint[];
}) {
  const analysis = useMemo(() => analyzeSimulation(simulations, params, base), [simulations, params, base]);

  if (simulations.length === 0) return null;

  if (!analysis) {
    return (
      <Card className="flex gap-3 p-5">
        <Scale size={18} className="mt-0.5 shrink-0 text-(--color-text-tertiary)" />
        <p className="text-sm text-(--color-text-secondary)">
          Informe o <b>preço à vista</b> {simulations.length > 1 ? "das simulações" : "desta simulação"} (botão Editar cenário) para ver o impacto no seu dinheiro guardado e
          se compensa pagar à vista ou parcelar.
        </p>
      </Card>
    );
  }

  const { input, result } = analysis;
  const startMonth = simulations.map((s) => s.startDate.slice(0, 7)).sort()[0];
  const combined: Simulation = {
    ...simulations[0],
    id: simulations.map((s) => s.id).join("+"),
    description: simulations.map((s) => s.description).join(" + "),
    startDate: `${startMonth}-01`,
    installments: input.installments,
    totalAmountCents: input.installmentTotalCents,
    installmentAmountCents: Math.round(input.installmentTotalCents / Math.max(1, input.installments)),
    cashPriceCents: input.cashPriceCents,
  };

  return (
    <>
      <HeadlineCard simulation={combined} count={simulations.length} input={input} result={result} startMonth={startMonth} />
      <ImpactCard
        simulation={combined}
        simulations={simulations}
        input={input}
        result={result}
        startMonth={startMonth}
        baseSummaries={base.summaries}
      />
    </>
  );
}

function SectionHeader({ title, subtitle, badge }: { title: string; subtitle: string; badge?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-[calc(var(--radius-lg)-1px)] border-b border-(--color-border) px-5 py-4">
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold text-balance">{title}</h3>
        <p className="mt-0.5 text-xs text-(--color-text-secondary) text-pretty">{subtitle}</p>
      </div>
      {badge && (
        <span className="shrink-0 rounded-full bg-(--color-primary-soft) px-2.5 py-1 text-xs font-semibold text-(--color-primary)">
          {badge}
        </span>
      )}
    </div>
  );
}

/** Conclusão no topo: juros do parcelamento × rendimento da Caixinha, e o aviso de saldo apertado. */
function HeadlineCard({
  simulation,
  count = 1,
  input,
  result,
  startMonth,
}: {
  simulation: Simulation;
  count?: number;
  input: CashVsInstallmentInput;
  result: CashVsInstallmentResult;
  startMonth: string;
}) {
  const inst = result.installment;
  const alerts = balanceAlerts(input, result, startMonth);

  return (
    <Card className="p-0">
      <SectionHeader
        title={simulation.description}
        subtitle={
          count > 1
            ? `${count} compras combinadas · ${inst ? `à vista × parcelado em até ${simulation.installments}×` : "à vista"} · início em ${formatMonthLabel(startMonth)}`
            : inst
              ? `À vista × parcelado em ${simulation.installments}× · compra em ${formatMonthLabel(startMonth)}`
              : `À vista · compra em ${formatMonthLabel(startMonth)}`
        }
      />
      <div className="space-y-4 p-5">
        {inst ? (
          <div
            className={cn(
              "flex items-start gap-4 rounded-(--radius-md) p-4 sm:items-center",
              inst.winner === "tie"
                ? "bg-black/[0.04]"
                : inst.winner === "cash"
                  ? "bg-(--color-positive-soft)"
                  : "bg-(--color-primary-soft)"
            )}
          >
            <div
              className={cn(
                "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white",
                inst.winner === "tie" ? "bg-(--color-text-tertiary)" : inst.winner === "cash" ? "bg-(--color-positive)" : "bg-(--color-primary)"
              )}
            >
              <Check size={22} strokeWidth={2.5} />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-(--color-text-secondary)">
                {inst.winner === "tie" ? "Tanto faz" : inst.winner === "cash" ? "Compensa pagar à vista" : "Compensa parcelar"}
              </p>
              <p className="mt-0.5 text-xl font-bold tracking-tight tabular-nums">
                {inst.winner === "tie"
                  ? "Diferença menor que R$ 1"
                  : `${formatCurrencyBRL(Math.abs(inst.advantageCashCents))} a mais no seu saldo final ${inst.winner === "cash" ? "pagando à vista" : "parcelando"}`}
              </p>
              <p className="mt-0.5 text-sm text-(--color-text-secondary)">
                {inst.interestCents > 0 ? (
                  <>
                    Parcelar custa <b>{pct(inst.impliedMonthlyRate)} ao mês</b> ({pct(inst.impliedAnnualRate, 1)} ao ano); a
                    Caixinha rende <b>{pct(result.netMonthlyRate)} ao mês</b> líquido de IR. O desconto à vista é de{" "}
                    {pct(inst.cashDiscount)}.
                  </>
                ) : (
                  <>O parcelado não tem juros embutidos: seu dinheiro continua rendendo enquanto você paga.</>
                )}
              </p>
            </div>
          </div>
        ) : (
          <p className="text-sm text-(--color-text-secondary)">
            Pagar à vista tira <b>{formatCurrencyBRL(input.cashPriceCents)}</b> do saldo e reduz o rendimento em{" "}
            <b>{formatCurrencyBRL(result.cashYieldLostCents)}</b> até {formatMonthLabel(addMonths(startMonth, result.monthsHorizon))}.
          </p>
        )}

        {alerts.length > 0 && (
          <ul className="space-y-1.5 rounded-(--radius-md) bg-(--color-warning-soft) p-3">
            {alerts.map((a) => (
              <li key={a} className="flex items-start gap-2 text-xs text-(--color-text-secondary)">
                <TriangleAlert size={14} className="mt-0.5 shrink-0 text-(--color-warning)" />
                {a}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function balanceAlerts(input: CashVsInstallmentInput, result: CashVsInstallmentResult, startMonth: string): string[] {
  const out: string[] = [];
  const threshold = result.installment?.installmentCents ?? 0;
  const check = (name: string, s: PortfolioScenario) => {
    if (s.firstNegativeMonth !== null) {
      out.push(
        `${name}: o saldo acumulado fica negativo em ${formatMonthLabel(addMonths(startMonth, s.firstNegativeMonth))} (mínimo de ${formatCurrencyBRL(s.lowestBalanceCents)}).`
      );
    } else if (threshold > 0 && s.lowestBalanceCents < threshold) {
      out.push(
        `${name}: o saldo acumulado chega a ${formatCurrencyBRL(s.lowestBalanceCents)}, menos que uma parcela (${formatCurrencyBRL(threshold)}).`
      );
    }
  };
  check("À vista", result.cash);
  if (result.installment) check("Parcelado", result.installment.scenario);
  if (out.length > 0 && input.openingBalanceCents <= 0) out.push("O saldo acumulado inicial não é positivo, então nada rende no começo.");
  return out;
}

interface TimelineRow {
  label: string;
  referenceMonth: string;
  none: number;
  cash: number;
  installment?: number;
  monthlyNone: number;
  monthlyCash: number;
  monthlyInstallment?: number;
  byPerson: PersonMonthSummary[];
  baseLeftoverCents: number;
  cashOutflowCents: number;
  installmentOutflowCents: number;
  markers: string[];
}

function shortScenarioName(name: string): string {
  const trimmed = name.trim();
  return trimmed.length > 16 ? `${trimmed.slice(0, 15)}…` : trimmed;
}

function ScenarioTooltip({
  active,
  payload,
  mode,
  installments,
  hasInstallment,
}: {
  active?: boolean;
  payload?: readonly { payload?: TimelineRow }[];
  mode: "accumulated" | "monthly";
  installments: number;
  hasInstallment: boolean;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  const entries: {
    key: string;
    label: string;
    color: string;
    mainValueCents: number;
    outflowCents: number;
  }[] = [
    {
      key: "none",
      label: "Não comprar",
      color: COLORS.none,
      mainValueCents: mode === "accumulated" ? row.none : row.monthlyNone,
      outflowCents: 0,
    },
    {
      key: "cash",
      label: "À vista",
      color: COLORS.cash,
      mainValueCents: mode === "accumulated" ? row.cash : row.monthlyCash,
      outflowCents: row.cashOutflowCents,
    },
  ];

  if (hasInstallment && row.installment !== undefined && row.monthlyInstallment !== undefined) {
    entries.push({
      key: "installment",
      label: `Parcelado ${installments}×`,
      color: COLORS.installment,
      mainValueCents: mode === "accumulated" ? row.installment : row.monthlyInstallment,
      outflowCents: row.installmentOutflowCents,
    });
  }

  return (
    <div className="w-[min(88vw,340px)] rounded-xl border border-(--color-border) bg-(--color-surface) p-3 text-xs shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-(--color-border) pb-1.5">
        <span className="font-semibold text-(--color-text-primary)">{formatMonthLabel(row.referenceMonth)}</span>
        {row.markers.length > 0 && (
          <div className="flex flex-wrap justify-end gap-1">
            {row.markers.slice(0, 3).map((marker) => (
              <span
                key={marker}
                className="rounded-full bg-(--color-primary-soft) px-2 py-0.5 text-[10px] font-semibold text-(--color-primary)"
              >
                {marker}
              </span>
            ))}
            {row.markers.length > 3 && (
              <span className="rounded-full bg-black/5 px-1.5 py-0.5 text-[10px] font-semibold text-(--color-text-secondary)">
                +{row.markers.length - 3}
              </span>
            )}
          </div>
        )}
      </div>

      {row.byPerson.length > 0 ? (
        <div
          className={cn(
            "mt-2 grid gap-2.5 border-b border-(--color-border) pb-2",
            row.byPerson.length > 1 ? "grid-cols-2" : "grid-cols-1"
          )}
        >
          {row.byPerson.map((person) => (
            <div key={person.personId} className="min-w-0 text-[11px] leading-snug tabular-nums">
              <div className="truncate font-semibold text-(--color-text-primary)">{person.personName}:</div>
              <div className="text-(--color-text-secondary)">Entra: {money(person.incomeCents)}</div>
              <div className="text-(--color-text-secondary)">Sai: {money(person.expenseCents)}</div>
              <div className="text-(--color-text-secondary)">
                Sobra:{" "}
                <strong className={person.leftoverCents < 0 ? "text-(--color-negative)" : "text-(--color-text-primary)"}>
                  {money(person.leftoverCents)}
                </strong>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-2 border-b border-(--color-border) pb-2 text-[11px] text-(--color-text-secondary) tabular-nums">
          Sobra base (média): <strong className="text-(--color-text-primary)">{money(row.baseLeftoverCents)}</strong>
        </div>
      )}

      <div className="mt-2 space-y-1">
        {entries.map((entry) => (
          <div key={entry.key} className="flex items-center justify-between gap-3 text-[11px]">
            <span className="flex items-center gap-1.5 font-semibold text-(--color-text-primary)">
              <i className="inline-block h-2 w-2 rounded-full" style={{ background: entry.color }} />
              {entry.label}:
            </span>
            <span className="font-bold tabular-nums text-(--color-text-primary)">
              {money(entry.mainValueCents)}
              {entry.outflowCents > 0 && (
                <span className="ml-1 font-normal text-(--color-text-tertiary)">(-{money(entry.outflowCents)})</span>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Os cenários (não comprar, à vista, parcelado) e o gráfico com alternador Saldo acumulado × Dinheiro guardado por mês. */
function ImpactCard({
  simulation,
  simulations,
  input,
  result,
  startMonth,
  baseSummaries,
}: {
  simulation: Simulation;
  simulations: Simulation[];
  input: CashVsInstallmentInput;
  result: CashVsInstallmentResult;
  startMonth: string;
  baseSummaries: MonthSummary[];
}) {
  const [chartMode, setChartMode] = useState<"accumulated" | "monthly">("accumulated");
  const [hoveredScenarioId, setHoveredScenarioId] = useState<string | null>(null);
  const [pinnedScenarioId, setPinnedScenarioId] = useState<string | null>(null);
  const activeScenarioId = hoveredScenarioId ?? pinnedScenarioId;
  const inst = result.installment;
  const last = result.monthsHorizon;

  const { timelineRows, scenarioWindows, uniqueMarkerLabels } = useMemo(() => {
    const summaryByMonth = new Map(baseSummaries.map((s) => [s.referenceMonth, s]));
    const multi = simulations.length > 1;
    const totalMonths = result.none.balanceSeriesCents.length;

    const monthToIndex = new Map<string, number>();
    for (let i = 0; i < totalMonths; i++) {
      monthToIndex.set(addMonths(startMonth, i), i);
    }

    const windows = simulations.map((s, idx) => {
      const sStart = s.startDate.slice(0, 7);
      const sEnd = s.installments > 1 ? addMonths(sStart, s.installments) : sStart;
      const startIdx = monthToIndex.get(sStart) ?? 0;
      const endIdx = monthToIndex.get(sEnd) ?? startIdx;
      return {
        id: s.id,
        name: s.description,
        shortName: shortScenarioName(s.description),
        color: SCENARIO_COLORS[idx % SCENARIO_COLORS.length],
        startMonth: sStart,
        endMonth: sEnd,
        startLabel: formatMonthShortWithYear(sStart),
        endLabel: formatMonthShortWithYear(sEnd),
        startIdx,
        endIdx,
        isMultiMonth: sEnd > sStart,
      };
    });

    const markerMap = new Map<string, string[]>();
    const addMarker = (ym: string, text: string) => {
      const list = markerMap.get(ym) ?? [];
      if (!list.includes(text)) list.push(text);
      markerMap.set(ym, list);
    };

    for (const w of windows) {
      if (w.isMultiMonth) {
        addMarker(w.startMonth, multi ? `Início: ${w.shortName}` : "Início");
        addMarker(w.endMonth, multi ? `Fim: ${w.shortName}` : "Fim");
      } else {
        addMarker(w.startMonth, multi ? `Compra: ${w.shortName}` : "Compra");
      }
    }

    const rows: TimelineRow[] = result.none.balanceSeriesCents.map((_, i) => {
      const refMonth = addMonths(startMonth, i);
      const label = formatMonthShortWithYear(refMonth);
      const summary = summaryByMonth.get(refMonth);
      const baseLeftoverCents = result.leftoversCents[i] ?? 0;

      const cashOutflowCents = input.cashOutflowsCents
        ? Math.round(input.cashOutflowsCents[i] ?? 0)
        : i === 0
          ? input.cashPriceCents
          : 0;
      const installmentOutflowCents = inst
        ? input.installmentOutflowsCents
          ? Math.round(input.installmentOutflowsCents[i] ?? 0)
          : i >= 1 && i <= input.installments
            ? Math.round(input.installmentTotalCents / input.installments)
            : 0
        : 0;

      return {
        label,
        referenceMonth: refMonth,
        none: result.none.balanceSeriesCents[i],
        cash: result.cash.balanceSeriesCents[i],
        installment: inst?.scenario.balanceSeriesCents[i],
        monthlyNone: baseLeftoverCents,
        monthlyCash: baseLeftoverCents - cashOutflowCents,
        monthlyInstallment: inst ? baseLeftoverCents - installmentOutflowCents : undefined,
        byPerson: summary?.byPerson ?? [],
        baseLeftoverCents,
        cashOutflowCents,
        installmentOutflowCents,
        markers: markerMap.get(refMonth) ?? [],
      };
    });

    const markers = rows.filter((r) => r.markers.length > 0).map((r) => r.label);

    return { timelineRows: rows, scenarioWindows: windows, uniqueMarkerLabels: markers };
  }, [baseSummaries, simulations, result, startMonth, input, inst]);

  const focusedWindow = activeScenarioId
    ? scenarioWindows.find((w) => w.id === activeScenarioId) ?? null
    : scenarioWindows.length === 1
      ? scenarioWindows[0]
      : null;

  return (
    <Card className="p-0">
      <SectionHeader
        title="Impacto no seu dinheiro guardado"
        subtitle={`Saldo acumulado de ${formatCurrencyBRL(input.openingBalanceCents)} no fim de ${formatMonthLabel(addMonths(startMonth, -1))} (o da Análise) mais as sobras de cada mês, aplicado na Caixinha até ${formatMonthLabel(addMonths(startMonth, last))}`}
        badge={`${input.percentOfCdi}% do CDI · IR já descontado`}
      />
      <div className="space-y-4 p-5">
        {/* Faixa compacta de saldos finais líquidos (visão direta) */}
        <div className={cn("grid grid-cols-1 gap-2.5", inst ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
          <div className="rounded-(--radius-md) border border-(--color-border) px-3.5 py-2.5">
            <p className="flex items-center gap-1.5 text-xs text-(--color-text-secondary)">
              <i className="inline-block h-2 w-2 rounded-full" style={{ background: COLORS.none }} />
              Não comprar
            </p>
            <p className="mt-1 text-base font-bold tabular-nums">{money(result.none.finalNetCents)}</p>
          </div>
          <div
            className={cn(
              "rounded-(--radius-md) px-3.5 py-2.5",
              inst?.winner === "cash" ? "border-2 border-(--color-positive)" : "border border-(--color-border)"
            )}
          >
            <p className="flex items-center gap-1.5 text-xs text-(--color-text-secondary)">
              <i className="inline-block h-2 w-2 rounded-full" style={{ background: COLORS.cash }} />
              À vista
            </p>
            <p className="mt-1 text-base font-bold tabular-nums">{money(result.cash.finalNetCents)}</p>
          </div>
          {inst && (
            <div
              className={cn(
                "rounded-(--radius-md) px-3.5 py-2.5",
                inst.winner === "installment" ? "border-2 border-(--color-positive)" : "border border-(--color-border)"
              )}
            >
              <p className="flex items-center gap-1.5 text-xs text-(--color-text-secondary)">
                <i className="inline-block h-2 w-2 rounded-full" style={{ background: COLORS.installment }} />
                Parcelado {simulation.installments}×
              </p>
              <p className="mt-1 text-base font-bold tabular-nums">{money(inst.scenario.finalNetCents)}</p>
            </div>
          )}
        </div>

        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold">
                {chartMode === "accumulated" ? "Saldo acumulado mês a mês" : "Dinheiro guardado por mês"}
              </h4>
              <p className="text-[11px] text-(--color-text-tertiary)">
                {chartMode === "accumulated"
                  ? "Evolução do saldo acumulado entre Não comprar, À vista e Parcelado."
                  : "Sobra líquida mensal (quanto entra menos gastos e parcelas) Sem compra × Com compra."}
              </p>
            </div>
            <div className="flex items-center gap-0.5 rounded-(--radius-md) border border-(--color-border) bg-black/[0.025] p-0.5">
              <button
                type="button"
                onClick={() => setChartMode("accumulated")}
                className={cn(
                  "rounded-[calc(var(--radius-md)-2px)] px-2.5 py-1 text-[11px] font-semibold transition-colors",
                  chartMode === "accumulated"
                    ? "bg-(--color-surface) text-(--color-text-primary) shadow-xs"
                    : "text-(--color-text-tertiary) hover:text-(--color-text-primary)"
                )}
              >
                Saldo acumulado
              </button>
              <button
                type="button"
                onClick={() => setChartMode("monthly")}
                className={cn(
                  "rounded-[calc(var(--radius-md)-2px)] px-2.5 py-1 text-[11px] font-semibold transition-colors",
                  chartMode === "monthly"
                    ? "bg-(--color-surface) text-(--color-text-primary) shadow-xs"
                    : "text-(--color-text-tertiary) hover:text-(--color-text-primary)"
                )}
              >
                Dinheiro guardado por mês
              </button>
            </div>
          </div>

          <div
            className="h-72 min-w-0 w-full"
            role="img"
            aria-label={
              chartMode === "accumulated"
                ? "Saldo acumulado em cada cenário ao longo dos meses"
                : "Dinheiro guardado por mês entre Não comprar, À vista e Parcelado"
            }
          >
            <ResponsiveContainer width="100%" height="100%">
              {chartMode === "accumulated" ? (
                <LineChart data={timelineRows} margin={{ top: 12, right: 24, left: 4, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--color-border)" />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={axisTick}
                    interval="preserveStartEnd"
                    padding={{ left: 10, right: 14 }}
                  />
                  <YAxis axisLine={false} tickLine={false} tick={axisTick} width={74} tickFormatter={(v) => formatCurrencyBRL(Number(v)).replace(",00", "")} />
                  {focusedWindow?.isMultiMonth && (
                    <ReferenceArea
                      x1={focusedWindow.startLabel}
                      x2={focusedWindow.endLabel}
                      fill={focusedWindow.color}
                      fillOpacity={0.08}
                      ifOverflow="extendDomain"
                    />
                  )}
                  {uniqueMarkerLabels.map((label) => {
                    const isFocused = focusedWindow
                      ? label === focusedWindow.startLabel || label === focusedWindow.endLabel
                      : false;
                    return (
                      <ReferenceLine
                        key={`line-${label}`}
                        x={label}
                        stroke={isFocused && focusedWindow ? focusedWindow.color : "var(--color-text-tertiary)"}
                        strokeDasharray="4 3"
                        strokeOpacity={isFocused ? 0.9 : 0.28}
                        strokeWidth={isFocused ? 1.75 : 1}
                      />
                    );
                  })}
                  <Tooltip
                    allowEscapeViewBox={{ x: false, y: true }}
                    wrapperStyle={{ zIndex: 40, pointerEvents: "none" }}
                    content={
                      <ScenarioTooltip
                        mode="accumulated"
                        installments={simulation.installments}
                        hasInstallment={Boolean(inst)}
                      />
                    }
                  />
                  <Legend iconType="circle" iconSize={8} formatter={(v) => <span className="text-xs text-(--color-text-secondary)">{v}</span>} />
                  <Line type="monotone" dataKey="none" name="Não comprar" stroke={COLORS.none} strokeWidth={2} strokeDasharray="5 4" dot={false} />
                  <Line type="monotone" dataKey="cash" name="À vista" stroke={COLORS.cash} strokeWidth={2.5} dot={false} />
                  {inst && <Line type="monotone" dataKey="installment" name="Parcelado" stroke={COLORS.installment} strokeWidth={2.5} dot={false} />}
                </LineChart>
              ) : (
                <BarChart data={timelineRows} margin={{ top: 12, right: 24, left: 4, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--color-border)" />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={axisTick}
                    interval="preserveStartEnd"
                    padding={{ left: 10, right: 14 }}
                  />
                  <YAxis axisLine={false} tickLine={false} tick={axisTick} width={74} tickFormatter={(v) => formatCurrencyBRL(Number(v)).replace(",00", "")} />
                  <ReferenceLine y={0} stroke="var(--color-border)" />
                  {focusedWindow?.isMultiMonth && (
                    <ReferenceArea
                      x1={focusedWindow.startLabel}
                      x2={focusedWindow.endLabel}
                      fill={focusedWindow.color}
                      fillOpacity={0.08}
                      ifOverflow="extendDomain"
                    />
                  )}
                  {uniqueMarkerLabels.map((label) => {
                    const isFocused = focusedWindow
                      ? label === focusedWindow.startLabel || label === focusedWindow.endLabel
                      : false;
                    return (
                      <ReferenceLine
                        key={`line-m-${label}`}
                        x={label}
                        stroke={isFocused && focusedWindow ? focusedWindow.color : "var(--color-text-tertiary)"}
                        strokeDasharray="4 3"
                        strokeOpacity={isFocused ? 0.9 : 0.28}
                        strokeWidth={isFocused ? 1.75 : 1}
                      />
                    );
                  })}
                  <Tooltip
                    allowEscapeViewBox={{ x: false, y: true }}
                    wrapperStyle={{ zIndex: 40, pointerEvents: "none" }}
                    content={
                      <ScenarioTooltip
                        mode="monthly"
                        installments={simulation.installments}
                        hasInstallment={Boolean(inst)}
                      />
                    }
                  />
                  <Legend iconType="circle" iconSize={8} formatter={(v) => <span className="text-xs text-(--color-text-secondary)">{v}</span>} />
                  <Bar dataKey="monthlyNone" name="Não comprar" fill={COLORS.none} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="monthlyCash" name="À vista" fill={COLORS.cash} radius={[4, 4, 0, 0]} />
                  {inst && <Bar dataKey="monthlyInstallment" name="Parcelado" fill={COLORS.installment} radius={[4, 4, 0, 0]} />}
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>

          {scenarioWindows.length > 0 && timelineRows.length > 0 && (
            <div className="mt-3 rounded-(--radius-md) border border-(--color-border) bg-black/[0.015] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-(--color-text-secondary)">
                <span className="font-semibold text-(--color-text-primary)">
                  Linha do tempo dos cenários ({scenarioWindows.length})
                </span>
                <span>Passe o mouse ou clique para destacar no gráfico</span>
              </div>
              <div className="space-y-1.5">
                {scenarioWindows.map((w) => {
                  const isActive = activeScenarioId === w.id;
                  const isDimmed = Boolean(activeScenarioId && !isActive);
                  const spanCols = Math.max(1, w.endIdx - w.startIdx + 1);
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onMouseEnter={() => setHoveredScenarioId(w.id)}
                      onMouseLeave={() => setHoveredScenarioId(null)}
                      onClick={() => setPinnedScenarioId((prev) => (prev === w.id ? null : w.id))}
                      className={cn(
                        "t-press w-full rounded-(--radius-sm) px-2 py-1.5 text-left transition-opacity",
                        isActive ? "bg-(--color-surface) shadow-(--shadow-sm)" : "hover:bg-black/[0.03]",
                        isDimmed && "opacity-45"
                      )}
                    >
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="flex min-w-0 items-center gap-1.5 font-semibold text-(--color-text-primary)">
                          <i className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: w.color }} />
                          <span className="truncate">{w.name}</span>
                        </span>
                        <span className="shrink-0 tabular-nums text-(--color-text-secondary)">
                          {w.isMultiMonth ? `${w.startLabel} → ${w.endLabel}` : `Compra em ${w.startLabel}`}
                        </span>
                      </div>
                      <div className="sm:pl-[74px] sm:pr-[20px]">
                        <div
                          className="grid h-2.5 w-full items-center rounded-full bg-black/[0.04]"
                          style={{ gridTemplateColumns: `repeat(${timelineRows.length}, minmax(0, 1fr))` }}
                        >
                          <div
                            className="relative flex h-2 items-center justify-between rounded-full"
                            style={{
                              gridColumn: `${w.startIdx + 1} / span ${spanCols}`,
                              backgroundColor: w.color,
                              opacity: isActive ? 1 : 0.78,
                            }}
                          >
                            <span className="h-2.5 w-2.5 rounded-full border-2 border-white" style={{ backgroundColor: w.color }} />
                            {w.isMultiMonth && (
                              <span className="h-2.5 w-2.5 rounded-full border-2 border-white" style={{ backgroundColor: w.color }} />
                            )}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {chartMode === "accumulated" && (
            <p className="mt-1 text-xs text-(--color-text-tertiary)">
              Saldos brutos (antes do IR do resgate). O à vista cai de uma vez no mês da compra; o parcelado cai um pouco por mês e, por isso, rende mais no começo.
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}
