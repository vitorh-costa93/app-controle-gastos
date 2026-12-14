import "server-only";
import { cache } from "react";

/**
 * "Valor Recebido" mensal do dashboard-psi (consultório da Jaqueline), lido direto do Supabase
 * daquele projeto — mesma regra do KPI (api/operational.js e lib/wellz.js do dashboard-psi):
 *   1. sessões: valor_final efetivamente recebido, como no KPI do dashboard;
 *   2. Wellz semanal (tabela wellz_semanas, a partir de set/2026): quantidades × tarifa de cada tipo;
 *   3. Wellz histórico (tabela wellz_historico): valor mensal fixo.
 * É a fonte do salário variável, no lugar de digitar o valor todo mês.
 *
 * Só leitura. Sem PSI_SUPABASE_URL / PSI_SUPABASE_SERVICE_KEY configuradas (ou se o projeto do
 * psi estiver fora do ar), devolve um mapa vazio e o app segue usando os valores digitados.
 */
export function isPsiRevenueConfigured(): boolean {
  return Boolean(process.env.PSI_SUPABASE_URL && process.env.PSI_SUPABASE_SERVICE_KEY);
}

interface SessionRow {
  data_sessao: string;
  valor_final: number | string | null;
}

interface WellzWeekRow {
  semana_ref: string;
  [key: string]: string | number | null;
}

interface WellzHistoryRow {
  mes: string;
  valor: number | string | null;
}

/** Tarifas por tipo de atendimento do Wellz — cópia de TARIFAS em lib/wellz.js do dashboard-psi. */
const WELLZ_TARIFAS: Record<string, number> = {
  faltas: 10,
  acolh_antes: 25,
  acolh_apos: 35,
  real_antes: 50,
  real_apos: 60,
};

async function fetchAllRows<T>(url: string, key: string, path: string, pageSize: number): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const res = await fetch(`${url}/rest/v1/${path}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Range: `${from}-${from + pageSize - 1}` },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`dashboard-psi respondeu ${res.status} em ${path.split("?")[0]}`);
    const page = (await res.json()) as T[];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}

export interface PsiRevenueBreakdown {
  sessionsCents: number;
  wellzWeeklyCents: number;
  wellzHistoryCents: number;
}

const emptyBreakdown = (): PsiRevenueBreakdown => ({ sessionsCents: 0, wellzWeeklyCents: 0, wellzHistoryCents: 0 });

/** Igual a fetchMonthlyRevenueCents, mas mantém os três totais por fonte separados — só para
 *  comparar pedaço por pedaço com o dashboard-psi quando o total bate diferente. */
async function fetchMonthlyRevenueBreakdown(): Promise<Record<string, PsiRevenueBreakdown>> {
  const url = process.env.PSI_SUPABASE_URL;
  const key = process.env.PSI_SUPABASE_SERVICE_KEY;
  if (!url || !key) return {};

  const [sessions, weeks, history] = await Promise.all([
    fetchAllRows<SessionRow>(
      url,
      key,
      "sessoes?select=data_sessao,valor_final,pacientes!inner(id)&order=data_sessao.asc,id.asc",
      1000
    ),
    fetchAllRows<WellzWeekRow>(url, key, "wellz_semanas?select=*&order=semana_ref.asc", 1000),
    fetchAllRows<WellzHistoryRow>(url, key, "wellz_historico?select=*&order=mes.asc", 1000),
  ]);

  const byMonth: Record<string, PsiRevenueBreakdown> = {};
  const add = (month: string, key: keyof PsiRevenueBreakdown, cents: number) => {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    const entry = byMonth[month] ?? (byMonth[month] = emptyBreakdown());
    entry[key] += cents;
  };

  for (const row of sessions) {
    add(String(row.data_sessao ?? "").slice(0, 7), "sessionsCents", Math.round((Number(row.valor_final) || 0) * 100));
  }
  for (const week of weeks) {
    const cents = Object.entries(WELLZ_TARIFAS).reduce(
      (sum, [type, rate]) => sum + (Number(week[type]) || 0) * rate * 100,
      0
    );
    add(String(week.semana_ref ?? "").slice(0, 7), "wellzWeeklyCents", cents);
  }
  for (const row of history) {
    add(String(row.mes ?? "").slice(0, 7), "wellzHistoryCents", Math.round((Number(row.valor) || 0) * 100));
  }

  return byMonth;
}

// Uma leitura por renderização, compartilhada entre sincronização, projeção e diagnóstico.
// O cache do React expira no fim do pedido. Os fetches continuam com no-store.
const readBreakdown = cache(fetchMonthlyRevenueBreakdown);

export async function readPsiRevenue(): Promise<
  { status: "ready"; months: Record<string, number> } | { status: "disabled" | "error" }
> {
  if (!isPsiRevenueConfigured()) return { status: "disabled" };
  try {
    const all = await readBreakdown();
    const months = Object.fromEntries(
      Object.entries(all)
        .map(([month, b]) => [month, b.sessionsCents + b.wellzWeeklyCents + b.wellzHistoryCents] as const)
        .filter(([, cents]) => cents > 0)
    );
    return { status: "ready", months };
  } catch (error) {
    console.error("getPsiMonthlyRevenueCents failed:", error);
    return { status: "error" };
  }
}

/** As projeções mantêm a alternativa manual se o dashboard estiver indisponível. */
export async function getPsiMonthlyRevenueCents(): Promise<Record<string, number>> {
  const result = await readPsiRevenue();
  return result.status === "ready" ? result.months : {};
}

/** Mesmo dado de getPsiMonthlyRevenueCents, mas com o total de cada mês aberto por fonte
 *  (sessões / Wellz semanal / Wellz histórico) — usado só para diagnosticar uma divergência. */
export async function getPsiMonthlyRevenueBreakdown(): Promise<Record<string, PsiRevenueBreakdown>> {
  if (!isPsiRevenueConfigured()) return {};
  try {
    return await readBreakdown();
  } catch (error) {
    console.error("getPsiMonthlyRevenueBreakdown failed:", error);
    return {};
  }
}
