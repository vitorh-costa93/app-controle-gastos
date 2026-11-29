"use client";

import { useCallback, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { Person } from "@/types/db";
import { Sparkles } from "lucide-react";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { Simulation, MonthSummary } from "@/types/domain";
import { buildScenarioComparison, calcSimulationInstallments } from "@/lib/domain/simulation";
import { accumulateBalance } from "@/lib/domain/finance";
import { StartingBalance } from "@/lib/data/settings";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { NewSimulationForm } from "./NewSimulationForm";
import { SimulationAssistantDrawer } from "./SimulationAssistantDrawer";
import type { AssistantFinancialContext, AssistantScenarioSuggestion } from "@/lib/data/simulation-chat";
import { emptySimulationForm, type SimulationFormValue } from "./SimulationFormFields";
import { ScenarioList } from "./ScenarioList";
import { BaseCaixinhaYield } from "./BaseCaixinhaYield";
import { BaseBudget, CashVsInstallmentSection, YieldParams, analyzeSimulation } from "./CashVsInstallmentSection";
import type { CdiRate } from "@/lib/data/cdi";
import { deleteSimulation, restoreSimulation } from "@/lib/data/simulations";
import { SimulationEditModal } from "./SimulationEditModal";
import { formatCurrencyBRL, formatMonthLabel } from "@/lib/utils/format";
import { computePurchaseFeasibility } from "@/lib/utils/best-purchase-date";
import { useInterface } from "@/components/layout/InterfaceProvider";
import "./modern-simulation.css";

export function SimulacaoPageClient({
  initialSimulations,
  initialArchived,
  baseSummaries,
  horizon,
  startingBalance,
  cdi,
  people,
  personId,
}: {
  initialSimulations: Simulation[];
  initialArchived: Simulation[];
  baseSummaries: MonthSummary[];
  horizon: { from: string; to: string };
  startingBalance: StartingBalance | null;
  cdi: CdiRate;
  people: Person[];
  personId: string;
}) {
  const { isModern } = useInterface();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [individualBalances, setIndividualBalances] = useState<Record<string, number>>({});
  const effectiveStartingBalance = personId ? { month: undefined, amountCents: individualBalances[personId] ?? 0 } : startingBalance;
  const [newSimulation, setNewSimulation] = useState<SimulationFormValue | null>(null);
  const [showAssistant, setShowAssistant] = useState(false);
  const closeAssistant = useCallback(() => setShowAssistant(false), []);
  const [simulations, setSimulations] = useState(initialSimulations);
  const [archived, setArchived] = useState(initialArchived);
  const [editing, setEditing] = useState<Simulation | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    initialSimulations[0]?.id ? [initialSimulations[0].id] : []
  );
  const [percentOfCdi, setPercentOfCdi] = useState(100);
  const [cdiAnnualPercent, setCdiAnnualPercent] = useState(cdi.annualPercent);

  const baseMap = useMemo(() => new Map(baseSummaries.map((s) => [s.referenceMonth, s])), [baseSummaries]);
  const baseAccumulated = useMemo(
    () => accumulateBalance(baseSummaries, effectiveStartingBalance?.amountCents ?? 0, effectiveStartingBalance?.month),
    [baseSummaries, effectiveStartingBalance?.amountCents, effectiveStartingBalance?.month]
  );
  const selectedSimulations = useMemo(
    () => simulations.filter((s) => selectedIds.includes(s.id)),
    [simulations, selectedIds]
  );

  const hasSelected = selectedSimulations.length > 0;

  const comparison = useMemo(() => {
    if (!hasSelected) return [];
    return buildScenarioComparison(
      baseMap,
      selectedSimulations,
      horizon,
      effectiveStartingBalance?.amountCents ?? 0,
      effectiveStartingBalance?.month
    );
  }, [baseMap, hasSelected, selectedSimulations, horizon, effectiveStartingBalance?.amountCents, effectiveStartingBalance?.month]);

  // Recorta o gráfico exatamente para o período de início e fim do pagamento das compras selecionadas
  const paymentPeriod = useMemo(() => {
    if (!hasSelected) return horizon;
    const months = selectedSimulations.flatMap((sim) => {
      const startM = sim.startDate.slice(0, 7);
      const instMonths = calcSimulationInstallments(sim).map((i) => i.referenceMonth);
      return [startM, ...instMonths];
    });
    if (months.length === 0) return horizon;
    months.sort();
    return { from: months[0], to: months[months.length - 1] };
  }, [hasSelected, selectedSimulations, horizon]);

  const paymentComparison = useMemo(
    () => comparison.filter((m) => m.referenceMonth >= paymentPeriod.from && m.referenceMonth <= paymentPeriod.to),
    [comparison, paymentPeriod]
  );

  const yieldParams = useMemo<YieldParams>(
    () => ({ cdiAnnualPercent, percentOfCdi }),
    [cdiAnnualPercent, percentOfCdi]
  );

  const base = useMemo<BaseBudget>(
    () => ({ summaries: baseSummaries, accumulated: baseAccumulated }),
    [baseSummaries, baseAccumulated]
  );

  function verdictFor(sim: Simulation): { label: string; tone: "cash" | "installment" | "neutral" } | null {
    if (sim.cashPriceCents == null) return null;
    if (sim.installments <= 1) return { label: "Só à vista", tone: "neutral" };
    const r = analyzeSimulation(sim, yieldParams, base)?.result.installment;
    if (!r) return null;
    if (r.winner === "tie") return { label: "Tanto faz", tone: "neutral" };
    return r.winner === "cash"
      ? { label: `Parcelar custa +${formatCurrencyBRL(r.advantageCashCents)}`, tone: "cash" }
      : { label: `Parcelar ganha ${formatCurrencyBRL(-r.advantageCashCents)}`, tone: "installment" };
  }

  const feasibilityFor = useCallback(
    (sim: Simulation) => computePurchaseFeasibility(sim, baseAccumulated),
    [baseAccumulated]
  );

  function toggleSimulation(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleDelete(sim: Simulation) {
    const result = await deleteSimulation(sim.id);
    if (!result.ok) {
      window.alert(result.error);
      return;
    }
    setSimulations((prev) => prev.filter((s) => s.id !== sim.id));
    setSelectedIds((prev) => prev.filter((id) => id !== sim.id));
    setArchived((prev) => [{ ...sim, active: false }, ...prev]);
  }

  async function handleRestore(sim: Simulation) {
    const result = await restoreSimulation(sim.id);
    if (!result.ok) {
      window.alert(result.error);
      return;
    }
    setArchived((prev) => prev.filter((s) => s.id !== sim.id));
    setSimulations((prev) => [{ ...sim, active: true }, ...prev]);
    setSelectedIds((prev) => (prev.includes(sim.id) ? prev : [...prev, sim.id]));
  }

  const assistantContext = useMemo<AssistantFinancialContext>(() => {
    const personObj = people.find((p) => p.id === personId);
    const avgLeftover =
      baseSummaries.length > 0
        ? Math.round(baseSummaries.reduce((acc, s) => acc + s.leftoverCents, 0) / baseSummaries.length)
        : 0;
    return {
      personLabel: personObj ? personObj.name : "Casal",
      currentReserveCents: effectiveStartingBalance?.amountCents ?? baseAccumulated[0]?.accumulatedCents ?? 0,
      averageMonthlyLeftoverCents: avgLeftover,
      horizonLabel: `${formatMonthLabel(horizon.from)} → ${formatMonthLabel(horizon.to)}`,
      cdiAnnualPercent,
      existingSimulations: simulations.map((s) => ({
        description: s.description,
        category: s.category,
        cashPriceCents: s.cashPriceCents,
        totalAmountCents: s.totalAmountCents,
        installments: s.installments,
      })),
    };
  }, [people, personId, baseSummaries, effectiveStartingBalance?.amountCents, baseAccumulated, horizon.from, horizon.to, cdiAnnualPercent, simulations]);

  function reviewSuggestion(suggestion: AssistantScenarioSuggestion) {
    setShowAssistant(false);
    setNewSimulation({
      ...emptySimulationForm(),
      description: suggestion.title,
      category: suggestion.category,
      cashPriceCents: suggestion.estimatedCashCents,
      useInstallments: suggestion.installments > 1 && suggestion.estimatedInstallmentTotalCents > 0,
      installmentTotalCents: suggestion.estimatedInstallmentTotalCents,
      installments: Math.max(2, suggestion.installments),
    });
  }

  return (
    <div className={isModern ? "modern-simulation" : undefined}>
      <PageHeader
        title="Simulação"
        subtitle="Planeje suas próximas compras e viagens e veja o impacto no seu orçamento."
      />

      {(isModern || personId) && (
        <div className="modern-simulation-person">
          <label>
            Pessoa
            <select
              value={personId}
              onChange={(event) => {
                const params = new URLSearchParams(searchParams.toString());
                if (event.target.value) params.set("personId", event.target.value);
                else params.delete("personId");
                router.push(`${pathname}${params.size ? `?${params}` : ""}`);
              }}
            >
              <option value="">Casal</option>
              {people
                .filter((person) => person.name.trim().toLocaleLowerCase("pt-BR") !== "casal")
                .map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
            </select>
          </label>
          {personId && (
            <div>
              <p>
                {individualBalances[personId]
                  ? "Saldo inicial individual usado apenas nesta simulação."
                  : "Saldo inicial individual não informado; projeção parte de zero."}
              </p>
              <label htmlFor="individual-balance">Saldo inicial individual</label>
              <CurrencyInput
                id="individual-balance"
                valueCents={individualBalances[personId] ?? 0}
                onChange={(amount) => setIndividualBalances((previous) => ({ ...previous, [personId]: amount }))}
              />
            </div>
          )}
          <label className="inline-flex items-center gap-1.5 text-xs text-(--color-text-secondary)">
            <span>Caixinha</span>
            <select
              value={percentOfCdi}
              onChange={(e) => setPercentOfCdi(Number(e.target.value))}
              aria-label="Rendimento da Caixinha"
            >
              <option value={100}>100% CDI ({cdiAnnualPercent.toFixed(2).replace(".", ",")}%)</option>
              <option value={115}>115% CDI (Turbo)</option>
              <option value={120}>120% CDI (Ultravioleta)</option>
            </select>
          </label>
          <Button type="button" size="sm" onClick={() => setShowAssistant(true)} className="ml-auto h-9 gap-1.5 px-3 text-xs">
            <Sparkles size={14} /> Assistente IA
          </Button>
        </div>
      )}
      <div className="mb-5">
        <ScenarioList
          simulations={simulations}
          archived={archived}
          onAddNew={() => setNewSimulation(emptySimulationForm())}
          onEdit={setEditing}
          onDelete={handleDelete}
          onRestore={handleRestore}
          verdictFor={verdictFor}
          feasibilityFor={feasibilityFor}
          selectedIds={selectedIds}
          onToggle={toggleSimulation}
        />
      </div>

      <div className="modern-simulation-layout">
        <section className="modern-simulation-main" aria-label="Resultados da simulação">
          {hasSelected ? (
            <CashVsInstallmentSection
              simulations={selectedSimulations}
              params={yieldParams}
              base={base}
              monthlyComparison={paymentComparison}
            />
          ) : (
            <Card className="p-5">
              <h2 className="modern-simulation-title">Saldo acumulado projetado</h2>
              <p className="modern-simulation-subtitle">Sem compras marcadas acima. Horizonte: {formatMonthLabel(horizon.from)} → {formatMonthLabel(horizon.to)}.</p>
              <BaseCaixinhaYield summaries={baseSummaries} accumulated={baseAccumulated} cdiAnnualPercent={cdiAnnualPercent} onCdiAnnualPercent={setCdiAnnualPercent} percentOfCdi={percentOfCdi} onPercentOfCdi={setPercentOfCdi} horizon={horizon} />
            </Card>
          )}
        </section>
      </div>

      {newSimulation && (
        <Modal open onClose={() => setNewSimulation(null)} title="Nova simulação">
          <NewSimulationForm
            embedded
            initialValues={newSimulation}
            cdiAnnualPercent={cdiAnnualPercent}
            percentOfCdi={percentOfCdi}
            onCreated={(sim) => {
              setSimulations((prev) => [sim, ...prev]);
              setSelectedIds((prev) => (prev.includes(sim.id) ? prev : [...prev, sim.id]));
              setNewSimulation(null);
            }}
          />
        </Modal>
      )}

      {editing && (
        <SimulationEditModal
          simulation={editing}
          cdiAnnualPercent={cdiAnnualPercent}
          percentOfCdi={percentOfCdi}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setSimulations((prev) => prev.map((s) => (s.id === saved.id ? saved : s)));
            setEditing(null);
          }}
        />
      )}
      <SimulationAssistantDrawer
        open={showAssistant}
        onClose={closeAssistant}
        context={assistantContext}
        onReviewSuggestion={reviewSuggestion}
      />
    </div>
  );
}
