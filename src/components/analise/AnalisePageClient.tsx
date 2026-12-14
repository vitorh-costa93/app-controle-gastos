"use client";

import { useEffect, useRef, useState } from "react";
import { fetchAnalysisProfiles } from "@/lib/data/analysis";
import { syncedAnalysis } from "@/lib/data/synced-analysis";
import { RefreshCw } from "lucide-react";
import dynamic from "next/dynamic";
import { MonthSelector } from "./MonthSelector";
import { PersonFilter } from "./PersonFilter";
const PivotTable = dynamic(() => import("./PivotTable").then((m) => m.PivotTable), { loading: () => <p role="status">Abrindo tabela…</p> });
import { monthCache } from "./month-cache";
import { ModernOverview } from "./ModernOverview";
import { addMonths } from "@/lib/utils/format";
import { ConferencePanel } from "./ConferencePanel";
import { ConferenceFilters } from "./conference-scope";
import { getPlanning } from "@/lib/data/planning";
import type { PlanningData } from "@/lib/planning";
import { PlanningEditor } from "./PlanningEditor";
import { Checklist } from "./Checklist";
import { InspectionDrawer } from "./InspectionDrawer";
import "./modern-analysis.css";

type AnalysisTab = "overview" | "conference" | "pivot";
const TABS: { key: AnalysisTab; label: string }[] = [
  { key: "overview", label: "Visão geral" },
  { key: "conference", label: "Conferência" },
  { key: "pivot", label: "Tabela dinâmica" },
];

export function AnalisePageClient({
  initialPlanning,
  initialMonth,
  initialPersonId,
  initialSnapshot,
  initialCheckedAt,
}: {
  initialPlanning: PlanningData | null;
  initialMonth: string;
  initialPersonId: string;
  initialSnapshot: Awaited<ReturnType<typeof fetchAnalysisProfiles>>;
  initialCheckedAt: number | null;
}) {
  const [cache] = useState(() => monthCache(fetchAnalysisProfiles));
  const [tab, setTab] = useState<AnalysisTab>("overview");
  const [conferenceFilters, setConferenceFilters] = useState<ConferenceFilters>({ bank: "all", category: "all", includeProjected: false });
  const [detailScope, setDetailScope] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [planning, setPlanning] = useState<PlanningData | null>(initialPlanning);
  const [planningError, setPlanningError] = useState(false);
  const [planningRetry, setPlanningRetry] = useState(0);
  const [planningMode, setPlanningMode] = useState<"limits" | "reserve" | null>(null);
  const [planningReserveCents, setPlanningReserveCents] = useState<number | null>(null);
  const [inspection, setInspection] = useState<ConferenceFilters | null>(null);
  useEffect(() => {
    if (initialPlanning) return;
    let active = true;
    setPlanningError(false);
    getPlanning().then((result) => { if (active) setPlanning(result); }).catch(() => { if (active) setPlanningError(true); });
    return () => { active = false; };
  }, [initialPlanning, planningRetry]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const nextTab = params.get("view");
    if (TABS.some((item) => item.key === nextTab)) setTab(nextTab as AnalysisTab);
    const bank = params.get("bank") ?? "all";
    setConferenceFilters({ bank: ["all", "none", "nubank", "picpay"].includes(bank) ? bank : "all", category: params.get("category") ?? "all", includeProjected: params.get("projected") === "1" });
    setDetailScope(params.get("scope") === "conference");
  }, []);
  function changeView(nextTab: AnalysisTab, filters = conferenceFilters, scoped = false) {
    setTab(nextTab); setConferenceFilters(filters); setDetailScope(scoped);
    const params = new URLSearchParams(window.location.search);
    params.set("view", nextTab); params.set("bank", filters.bank); params.set("category", filters.category);
    if (filters.includeProjected) params.set("projected", "1"); else params.delete("projected");
    if (scoped) params.set("scope", "conference"); else params.delete("scope");
    window.history.replaceState(null, "", `/analise?${params.toString()}`);
  }
  const [month, setMonth] = useState(initialMonth);
  const [personId, setPersonId] = useState(initialPersonId);
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  function applyValidation(ids: string[], validated: boolean) {
    cache.clear();
    const saved = new Set(ids);
    setSnapshot((current) => ({
      profiles: Object.fromEntries(Object.entries(current.profiles).map(([key, profile]) => [key, {
        ...profile,
        transactions: profile.transactions.map((row) => saved.has(row.id) ? { ...row, validated } : row),
      }])),
    }));
  }
  const [checkedAt, setCheckedAt] = useState(initialCheckedAt);
  const [syncing, setSyncing] = useState(false);
  const { data, transactions: monthTransactions } = snapshot.profiles[personId] ?? snapshot.profiles[""];
  const [pivotRefreshKey, setPivotRefreshKey] = useState(0);
  const [isPending, setPending] = useState(false);
  const [stale, setStale] = useState(false);

  // Guarda contra corrida: se o usuário clicar em "próximo mês" várias vezes rápido,
  // só o resultado da navegação mais recente pode atualizar a tela.
  const requestIdRef = useRef(0);

  const loadedAt = useRef(Date.now());
  const activeMonth = useRef(month);
  useEffect(() => {
    cache.clear();
    cache.save(initialMonth, initialSnapshot);
    setCheckedAt(initialCheckedAt);
    if (initialMonth === activeMonth.current) {
      requestIdRef.current++;
      setSnapshot(initialSnapshot);
      setPending(false);
      setLoadError(null);
      setStale(false);
      loadedAt.current = Date.now();
    }
  }, [cache, initialMonth, initialSnapshot, initialCheckedAt]);

  async function synchronize() {
    if (syncing || isPending) return;
    setSyncing(true);
    const request = ++requestIdRef.current;
    try {
      const result = await syncedAnalysis(month);
      if (request !== requestIdRef.current) return;
      cache.clear();
      cache.save(month, result.snapshot);
      setSnapshot(result.snapshot);
      setCheckedAt(result.checkedAt);
      setPivotRefreshKey((key) => key + 1);
      setStale(false);
      setLoadError(null);
      loadedAt.current = Date.now();
    } catch {
      if (request === requestIdRef.current) setStale(true);
    } finally {
      setSyncing(false);
    }
  }

  function navigate(nextMonth: string, nextPersonId: string) {
    setInspection(null); setPlanningMode(null); setPlanningReserveCents(null);
    setPersonId(nextPersonId);
    if (nextMonth === month && !loadError && !isPending) {
      // Os três perfis usam a mesma leitura, inclusive durante a sincronização.
      if (Date.now() - loadedAt.current >= 60_000) void synchronize();
    } else {
      activeMonth.current = nextMonth;
      setMonth(nextMonth);
      setLoadError(null);
      setStale(false);
      const request = ++requestIdRef.current;
      const cached = cache.read(nextMonth);
      setPending(!cached);
      if (cached) setSnapshot(cached);
      cache.load(nextMonth).then((result) => {
        if (request !== requestIdRef.current) return;
        setSnapshot(result);
        loadedAt.current = Date.now();
        setPending(false);
      }).catch(() => {
        if (request !== requestIdRef.current) return;
        setPending(false);
        if (cached) setStale(true);
        else setLoadError("Não foi possível carregar este mês. Atualize para tentar novamente.");
      });
    }

    const params = new URLSearchParams(window.location.search);
    params.set("month", nextMonth);
    if (nextPersonId) params.set("personId", nextPersonId); else params.delete("personId");
    window.history.replaceState(null, "", `/analise?${params.toString()}`);
  }

  // Recarrega o mês atual (ex.: depois de marcar lançamentos como planejados em "Fora do planejado").
  async function refreshCurrent() {
    const requestId = ++requestIdRef.current;
    cache.clear();
    setStale(false);
    const next = await cache.load(month);
    if (requestIdRef.current !== requestId) return;
    setSnapshot(next);
    loadedAt.current = Date.now();
    setPivotRefreshKey((key) => key + 1);
  }

  useEffect(() => {
    if (isPending || loadError) return;
    const timer = setTimeout(() => {
      for (const offset of [-1, 1]) {
        const neighbor = addMonths(month, offset);
        if (!cache.read(neighbor)) cache.load(neighbor).catch(() => {});
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [cache, month, isPending, loadError, pivotRefreshKey]);

  const personName = data.people.find((person) => person.id === personId)?.name ?? "Casal";

  return (
    <Checklist onSaved={applyValidation} drawerOpen={Boolean(inspection)}>
    <div className="ma-page">
      <div className="ma-page-toolbar"><MonthSelector month={month} onChange={(m) => navigate(m, personId)} isPending={isPending} /><button type="button" className="ma-sync" disabled={syncing || isPending} onClick={() => void synchronize()} title="Conferir salário no dashboard-psi e atualizar a análise">
        <RefreshCw size={13} className={syncing ? "motion-safe:animate-spin" : ""} aria-hidden />
        <span role="status">{syncing ? "Conferindo salário…" : checkedAt ? <>Salário conferido · <time suppressHydrationWarning dateTime={new Date(checkedAt).toISOString()}>{new Date(checkedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</time></> : "Salário não confirmado · atualizar"}</span>
      </button></div>
      <div className="ma-navigation"><nav aria-label="Áreas da análise">{TABS.map((item) => <button key={item.key} type="button" aria-current={tab === item.key ? "page" : undefined} className={tab === item.key ? "is-active" : ""} onClick={() => changeView(item.key)}>{item.label}</button>)}</nav><PersonFilter people={data.people} personId={personId} onChange={(p) => navigate(month, p)} isPending={isPending} /></div>

      {stale && <div role="alert">Mostrando dados anteriores. <button className="ma-text-link" onClick={() => void synchronize()}>Tentar atualizar</button></div>}
      {loadError ? <div className="ma-panel" role="alert"><p>{loadError}</p><button type="button" className="ma-text-link" onClick={() => navigate(month, personId)}>Atualizar mês</button></div> : (isPending || data.month !== month) ? <div className="ma-panel ma-loading" role="status">Carregando dados de {personName}…</div> : (
        <div className={"flex min-w-0 flex-col gap-6 transition-opacity" + (isPending ? " opacity-60" : "")}>
          {tab === "overview" && (planningError ? <div className="ma-panel" role="alert">Não foi possível carregar os limites e a reserva. <button className="ma-text-link" type="button" onClick={() => setPlanningRetry((v) => v + 1)}>Tentar novamente</button></div> : planning ? <ModernOverview refreshKey={pivotRefreshKey} data={data} transactions={monthTransactions} month={month} personId={personId} planning={planning} onEditPlanning={(mode, reserveCents) => { setPlanningMode(mode); setPlanningReserveCents(reserveCents ?? null); }} onInspect={(bank, category, projected = false) => setInspection({ bank, category, includeProjected: projected })} onChanged={refreshCurrent} /> : <div className="ma-panel" role="status">Carregando visão do mês…</div>)}
          {planningMode && planning && <PlanningEditor key={`${planningMode}|${personId}|${month}`} mode={planningMode} data={planning} people={data.people} categories={data.categories} month={month} personId={personId} initialReserveCents={planningReserveCents} onSaved={setPlanning} onBalanceSaved={() => { void refreshCurrent(); }} onClose={() => { setPlanningMode(null); setPlanningReserveCents(null); }} />}
          {inspection && <InspectionDrawer key={`${month}|${personId}|${inspection.bank}|${inspection.category}`} data={data} transactions={monthTransactions} month={month} personId={personId} filters={inspection} onClose={() => setInspection(null)} onChanged={refreshCurrent} onOpenPivot={() => { changeView("pivot", inspection, true); setInspection(null); }} />}
          {tab === "conference" && <ConferencePanel data={data} transactions={monthTransactions} month={month} personId={personId} filters={conferenceFilters} onFiltersChange={(filters) => changeView("conference", filters)} onChanged={refreshCurrent} onOpenPivot={() => changeView("pivot", conferenceFilters, true)} />}
          {detailScope && tab === "pivot" && <div className="ma-scope-banner"><span>Escopo da conferência · {personName} · {conferenceFilters.bank === "all" ? "todos os bancos" : conferenceFilters.bank === "none" ? "sem banco" : conferenceFilters.bank === "nubank" ? "Nubank" : "PicPay"} · {conferenceFilters.category === "all" ? "todas as categorias" : data.categories.find((category) => category.id === conferenceFilters.category)?.name ?? "Sem categoria"} · lançamentos reais</span><button type="button" onClick={() => changeView(tab)}>Limpar escopo</button><button type="button" onClick={() => changeView("conference")}>Voltar à conferência</button></div>}
          {tab === "pivot" && <PivotTable key={String(detailScope)} refreshKey={pivotRefreshKey} pageMonth={month} personId={personId} initialExpanded scopedBank={detailScope ? conferenceFilters.bank : undefined} scopedCategory={detailScope ? conferenceFilters.category : undefined} scopeMonth={detailScope} people={data.people} categories={data.categories} types={data.types} />}
        </div>
      )}
    </div>
    </Checklist>
  );
}
