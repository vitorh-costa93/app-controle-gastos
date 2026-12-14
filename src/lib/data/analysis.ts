"use server";

import { getEstimatedExpenseOccurrences } from "./estimates";
import { listAllTransactions, listConsideredTransactionsInRange, listTransactionsForMonth } from "./transactions";
import { listActiveRecurrenceRules } from "./recurrence";
import { listPeople, listTransactionTypes, listAllCategories } from "./reference";
import { getSalaryProjectionOccurrences } from "./salary";
import { buildMonthOccurrences, monthRange } from "@/lib/domain/recurrence";
import { summarizeMonth, breakdownByCategory, breakdownByKey } from "@/lib/domain/finance";
import {
  computeCommitment,
  computeCategoryChanges,
  buildUnplannedExclusions,
  computeUnplanned,
  isUnplannedCandidate,
  isUnplannedExpense,
  MonthCommitment,
  MonthUnplanned,
  CategoryChange,
} from "@/lib/domain/insights";
import { addMonths } from "@/lib/utils/format";
import { isAiConfigured, generateMonthInsight } from "@/lib/ai/openai";
import { MonthSummary, MonthlyOccurrence, Transaction, RecurrenceRule } from "@/types/domain";
import { Person, Category, TransactionType } from "@/types/db";

export interface AnalysisData {
  month: string;
  summaries: MonthSummary[];
  currentSummary: MonthSummary;
  previousSummary: MonthSummary | null;
  categoryBreakdown: { categoryId: string | null; amountCents: number; percent: number }[];
  /** Despesas do casal para a cobertura da reserva, independente do filtro de pessoa. */
  householdCategoryBreakdown: { categoryId: string | null; amountCents: number; percent: number }[];
  typeBreakdown: { key: string | null; amountCents: number; percent: number }[];
  personBreakdown: { key: string | null; amountCents: number; percent: number }[];
  /** Renda × gastos fixos/parcelas/variáveis do mês selecionado e dos 5 seguintes (o primeiro item é o mês selecionado). */
  commitments: MonthCommitment[];
  /** Gasto fora do planejado (nem parcelado, nem fixo) nos últimos 12 meses; o último item é o mês selecionado. */
  unplanned: MonthUnplanned[];
  /** Categorias do gasto fora do planejado no mês selecionado, da maior para a menor. */
  unplannedByCategory: { categoryId: string | null; amountCents: number; percent: number }[];
  /**
   * Candidatos a "fora do planejado" no mês selecionado (incluindo os que o usuário marcou como planejados, com
   * `unplannedExcluded`): base da lista ao clicar numa categoria e do toggle de marcação.
   */
  unplannedOccurrences: MonthlyOccurrence[];
  /** Categorias que mais subiram/caíram contra a média dos 3 meses anteriores (vazio sem histórico). */
  categoryChanges: CategoryChange[];
  /** Entradas e saídas do mês por pessoa. */
  personSummaries: { personId: string; incomeCents: number; expenseCents: number }[];
  /** Ocorrências projetadas do mês (recorrências fixas + salário estimado) que ainda não viraram lançamento real. */
  projectedOccurrences: MonthlyOccurrence[];
  people: Person[];
  categories: Category[];
  /** Recorrências ativas: frequência e período mostrados no popup de cada lançamento. */
  recurrenceRules: RecurrenceRule[];
  types: TransactionType[];
  hasEnoughHistory: boolean;
}

/**
 * Sem cache de propósito: o salário variável vem do dashboard-psi (Supabase de outro projeto,
 * fora do nosso controle de invalidação) e uma atualização de lá precisa aparecer aqui na hora,
 * não só depois de até 5 minutos.
 */
export async function getAnalysisData(month: string, personId?: string): Promise<AnalysisData> {
  return computeAnalysisData(await loadAnalysisSources(month, personId), personId);
}

async function loadAnalysisSources(month: string, personId?: string) {
  const from12 = addMonths(month, -11);
  const months = monthRange(from12, month);
  const futureMonths = monthRange(addMonths(month, 1), addMonths(month, 5));
  const [allRules, people, allCategories, types, allTransactions, futureAll] = await Promise.all([
    listActiveRecurrenceRules(),
    listPeople(),
    listAllCategories(),
    listTransactionTypes(),
    listConsideredTransactionsInRange(from12, month),
    listConsideredTransactionsInRange(futureMonths[0], futureMonths[futureMonths.length - 1]),
  ]);
  const categories = allCategories.filter((c) => c.active);
  // Ambas as projeções conferem os lançamentos reais por mês. Uma leitura de cada
  // fonte atende ao histórico e aos compromissos futuros, inclusive para o casal.
  const projectionMonths = [...months, ...futureMonths];
  const projectionTransactions = [...allTransactions, ...futureAll];
  const [salaryByMonth, estimatesByMonth] = await Promise.all([
    getSalaryProjectionOccurrences(projectionMonths, people, types, projectionTransactions, personId),
    getEstimatedExpenseOccurrences(projectionMonths, "analysis", projectionTransactions),
  ]);
  return {
    month, months, futureMonths, allRules, people, categories, allCategories, types,
    allTransactions, futureAll, projectionTransactions, salaryByMonth, estimatesByMonth,
  };
}

function computeAnalysisData(
  sources: Awaited<ReturnType<typeof loadAnalysisSources>>,
  personId?: string
): AnalysisData {
  const {
    month, months, futureMonths, allRules, people, categories, allCategories, types,
    allTransactions, futureAll, projectionTransactions, salaryByMonth, estimatesByMonth,
  } = sources;
  const rules = personId ? allRules.filter((r) => r.personId === personId) : allRules;
  const transactions = personId ? allTransactions.filter((t) => t.personId === personId) : allTransactions;

  const projectionsFor = (projections: Map<string, MonthlyOccurrence[]>, m: string) =>
    (projections.get(m) ?? []).filter((o) => !personId || o.personId === personId);
  const withSalary = (m: string, occ: MonthlyOccurrence[]) => [
    ...occ,
    ...projectionsFor(salaryByMonth, m),
    ...projectionsFor(estimatesByMonth, m),
  ];

  const occurrencesByMonth = months.map((m) => withSalary(m, buildMonthOccurrences(m, transactions, rules)));
  const summaries = months.map((m, i) => summarizeMonth(m, occurrencesByMonth[i]));
  const unplannedExclusions = buildUnplannedExclusions(categories, types);
  const unplanned = months.map((m, i) => computeUnplanned(m, occurrencesByMonth[i], unplannedExclusions));
  const currentSummary = summaries[summaries.length - 1];
  const previousSummary = summaries.length > 1 ? summaries[summaries.length - 2] : null;

  const currentOccurrences = occurrencesByMonth[occurrencesByMonth.length - 1];
  const categoryBreakdown = breakdownByCategory(currentOccurrences, "expense");
  // Reutiliza as fontes já carregadas; a reserva é sempre compartilhada pelo casal.
  const householdCategoryBreakdown = personId ? breakdownByCategory([
    ...buildMonthOccurrences(month, allTransactions, allRules),
    ...(estimatesByMonth.get(month) ?? []),
  ], "expense") : categoryBreakdown;
  const unplannedByCategory = breakdownByCategory(currentOccurrences.filter((o) => isUnplannedExpense(o, unplannedExclusions)), "expense");
  const typeBreakdown = breakdownByKey(currentOccurrences, "typeId", "expense");
  const personBreakdown = breakdownByKey(currentOccurrences, "personId", "expense");

  // Compromissos já assumidos: o mês selecionado + os próximos 5 (fixos e parcelas já lançadas).
  const futureTransactions = personId ? futureAll.filter((t) => t.personId === personId) : futureAll;
  const commitments = [
    computeCommitment(month, currentOccurrences),
    ...futureMonths.map((m) =>
      computeCommitment(m, withSalary(m, buildMonthOccurrences(m, futureTransactions, rules)))
    ),
  ];

  // O que mudou: mês atual contra a média dos 3 meses anteriores que têm algum dado.
  const previousBreakdowns = [3, 2, 1]
    .map((back) => addMonths(month, -back))
    .map((m) => withSalary(m, buildMonthOccurrences(m, transactions, rules)))
    .filter((occ) => occ.some((o) => o.considered))
    .map((occ) => breakdownByCategory(occ, "expense"));
  const categoryChanges = computeCategoryChanges(categoryBreakdown, previousBreakdowns);

  const personIds = new Set(currentOccurrences.filter((o) => o.considered).map((o) => o.personId));
  const personSummaries = Array.from(personIds).map((id) => {
    const s = summarizeMonth(month, currentOccurrences.filter((o) => o.personId === id));
    return { personId: id, incomeCents: s.incomeCents, expenseCents: s.expenseCents };
  });

  const usedCategoryIds = new Set(
    projectionTransactions.map((t) => t.categoryId).filter((id): id is string => Boolean(id))
  );
  const monthsWithData = summaries.filter((s) => s.incomeCents > 0 || s.expenseCents > 0).length;

  return {
    month,
    summaries,
    currentSummary,
    previousSummary,
    categoryBreakdown,
    householdCategoryBreakdown,
    typeBreakdown,
    personBreakdown,
    commitments,
    unplanned,
    unplannedByCategory,
    unplannedOccurrences: currentOccurrences.filter((o) => isUnplannedCandidate(o, unplannedExclusions)),
    categoryChanges,
    personSummaries,
    projectedOccurrences: currentOccurrences.filter((o) => o.origin === "projected"),
    people,
    // Categorias ativas + as desativadas que ainda têm lançamentos: assim elas aparecem pelo nome, e não como "removida".
    categories: allCategories.filter((c) => c.active || usedCategoryIds.has(c.id)),
    recurrenceRules: allRules,
    types,
    hasEnoughHistory: monthsWithData >= 2,
  };
}

/** Uma única leitura das fontes do mês para alternar entre casal e pessoas sem nova ida ao servidor. */
export async function fetchAnalysisProfiles(month: string): Promise<{
  profiles: Record<string, { data: AnalysisData; transactions: MonthlyOccurrence[] }>;
}> {
  const [sources, real] = await Promise.all([loadAnalysisSources(month), listTransactionsForMonth(month)]);
  const ids = ["", ...sources.people.map((person) => person.id)];
  const profiles = Object.fromEntries(ids.map((id) => {
    const data = computeAnalysisData(sources, id);
    const rows = id ? real.filter((row) => row.personId === id) : real;
    return [id, { data, transactions: buildMovementRows(rows, data.projectedOccurrences) }];
  }));
  return { profiles };
}

export async function fetchAnalysisPageData(
  month: string,
  personId?: string
): Promise<{ data: AnalysisData; transactions: MonthlyOccurrence[] }> {
  const [data, realTransactions] = await Promise.all([
    getAnalysisData(month, personId),
    listTransactionsForMonth(month, personId),
  ]);
  return { data, transactions: buildMovementRows(realTransactions, data.projectedOccurrences) };
}

/**
 * Linhas da tabela "Todas as movimentações do mês": lançamentos reais + as ocorrências
 * fixas projetadas (ex.: um gasto fixo cadastrado num mês continua aparecendo nos meses
 * seguintes até a data de encerramento). Um lançamento real já vinculado à mesma regra
 * (mesmo que "não considerado") substitui a projeção, para nunca duplicar.
 */
function buildMovementRows(real: Transaction[], projected: MonthlyOccurrence[]): MonthlyOccurrence[] {
  const materializedRules = new Set(real.map((t) => t.recurrenceRuleId).filter((id): id is string => Boolean(id)));
  const realRows = real.map<MonthlyOccurrence>((t) => ({
    id: t.id,
    origin: "real",
    registrationDate: t.registrationDate,
    referenceMonth: t.referenceMonth,
    personId: t.personId,
    direction: t.direction,
    fixedVariable: t.fixedVariable,
    typeId: t.typeId,
    bank: t.bank,
    categoryId: t.categoryId,
    installmentCurrent: t.installmentCurrent,
    installmentTotal: t.installmentTotal,
    amountCents: t.amountCents,
    description: t.description,
    considered: t.considered,
    validated: t.validated,
    recurrenceRuleId: t.recurrenceRuleId,
    unplannedExcluded: t.unplannedExcluded,
    installmentGroupId: t.installmentGroupId,
  }));
  const projectedRows = projected.filter((o) => !o.recurrenceRuleId || !materializedRules.has(o.recurrenceRuleId));
  return [...realRows, ...projectedRows].sort((a, b) => b.registrationDate.localeCompare(a.registrationDate));
}

export async function getMonthInsight(month: string, personId?: string): Promise<string> {
  const data = await getAnalysisData(month, personId);

  if (!data.hasEnoughHistory) {
    return "Ainda não há dados suficientes para gerar um insight confiável. Cadastre lançamentos em pelo menos dois meses para comparações.";
  }

  if (!isAiConfigured()) {
    return "A geração de insights por IA ainda não está configurada. Adicione uma chave de API para habilitar esse recurso.";
  }

  const categoriesById = new Map(data.categories.map((c) => [c.id, c.name]));
  const topCategories = data.categoryBreakdown
    .slice(0, 5)
    .map((c) => `${c.categoryId ? categoriesById.get(c.categoryId) ?? "Outros" : "Sem categoria"}: R$ ${(c.amountCents / 100).toFixed(2)} (${c.percent.toFixed(1)}%)`)
    .join("; ");

  const personName = personId ? data.people.find((p) => p.id === personId)?.name : null;

  const prompt = `Dados do mês ${data.month}${personName ? ` — apenas lançamentos de ${personName}` : ""}:
Entradas: R$ ${(data.currentSummary.incomeCents / 100).toFixed(2)}
Saídas: R$ ${(data.currentSummary.expenseCents / 100).toFixed(2)}
Sobra: R$ ${(data.currentSummary.leftoverCents / 100).toFixed(2)}
${data.previousSummary ? `Mês anterior — Entradas: R$ ${(data.previousSummary.incomeCents / 100).toFixed(2)}, Saídas: R$ ${(data.previousSummary.expenseCents / 100).toFixed(2)}` : ""}
Distribuição de saídas por categoria: ${topCategories}

Gere um insight curto e objetivo sobre a evolução dos gastos.`;

  try {
    return await generateMonthInsight(prompt);
  } catch {
    return "Não foi possível gerar o insight agora. Tente novamente mais tarde.";
  }
}

/** Base completa (todos os meses, todas as pessoas) da tabela dinâmica — carregada só quando ela é aberta. */
export async function fetchPivotTransactions(): Promise<Transaction[]> {
  return listAllTransactions();
}
