export const dynamic = "force-dynamic";
export const maxDuration = 60;

import { getPlanning } from "@/lib/data/planning";
import { fetchAnalysisPageData } from "@/lib/data/analysis";
import { syncSalaryIncomeTransactions } from "@/lib/data/salary";
import { toReferenceMonth, addMonths } from "@/lib/utils/format";
import { AnalisePageClient } from "@/components/analise/AnalisePageClient";

export default async function AnalisePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  // Painel abre por padrão no mês seguinte ao atual (ex.: hoje em setembro → outubro).
  const month = typeof sp.month === "string" ? sp.month : addMonths(toReferenceMonth(new Date()), 1);
  const personId = typeof sp.personId === "string" ? sp.personId : "";

  // Antes de calcular os KPIs: reflete no lançamento real de Salário qualquer atualização
  // do dashboard-psi, mesmo em mês já fechado — sem isso, a Análise prioriza o lançamento
  // real e ele fica preso no valor de quando foi criado, ignorando o psi mudar depois.
  const planning = getPlanning().catch(() => null);
  await syncSalaryIncomeTransactions();

  const { data, transactions } = await fetchAnalysisPageData(month, personId || undefined);

  return (
    <AnalisePageClient
      initialPlanning={await planning}
      initialMonth={month}
      initialPersonId={personId}
      initialData={data}
      initialTransactions={transactions}
    />
  );
}
