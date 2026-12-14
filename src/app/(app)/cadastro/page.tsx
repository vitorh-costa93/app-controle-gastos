export const dynamic = "force-dynamic";
// Envio de várias fotos processa cada lote em paralelo na IA, mas ainda pode passar
// do timeout padrão da função serverless com muitas imagens de uma vez.
export const maxDuration = 60;

import { listAllTransactions, listTransactionsForMonth } from "@/lib/data/transactions";
import { listPeople, listCategories, listTransactionTypes } from "@/lib/data/reference";
import { listActiveRecurrenceRules } from "@/lib/data/recurrence";
import { listInstallmentGroups } from "@/lib/data/installments";
import { getEstimateAverages, getEstimatedExpenses } from "@/lib/data/estimates";
import { syncSalaryIncomeTransactions } from "@/lib/data/salary";
import { CadastroPageClient } from "@/components/cadastro/CadastroPageClient";
import { RecorrenciasView } from "@/components/recorrencias/RecorrenciasView";
import { AtencaoView } from "@/components/atencao/AtencaoView";
import { listAttention } from "@/lib/data/duplicates";
import { buildMonthRows } from "@/lib/domain/month-rows";

export default async function CadastroPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;

  // Antes de listar: reflete no lançamento real de Salário qualquer atualização do
  // dashboard-psi (mesmo em mês já fechado) — sem isso, a lista aqui ficava presa no
  // valor de quando o lançamento foi criado.
  await syncSalaryIncomeTransactions();

  const [people, categories, types, recurrenceRules] = await Promise.all([
    listPeople(),
    listCategories(),
    listTransactionTypes(),
    listActiveRecurrenceRules(),
  ]);
  const personId = typeof sp.personId === "string" && people.some((person) => person.id === sp.personId) ? sp.personId : undefined;

  if (sp.tab === "recorrencias") {
    const [installmentGroups, estimatedExpenses] = await Promise.all([
      listInstallmentGroups(),
      getEstimatedExpenses(),
    ]);
    const scopedEstimates = personId ? estimatedExpenses.filter((item) => item.personId === personId) : estimatedExpenses;
    const estimateAverages = await getEstimateAverages(scopedEstimates);
    return (
      <RecorrenciasView
        recurrenceRules={personId ? recurrenceRules.filter((item) => item.personId === personId) : recurrenceRules}
        installmentGroups={personId ? installmentGroups.filter((item) => item.personId === personId) : installmentGroups}
        estimatedExpenses={scopedEstimates}
        estimateAverages={estimateAverages}
        people={people}
        categories={categories}
        types={types}
        scopePersonId={personId ?? null}
      />
    );
  }

  const month = typeof sp.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : undefined;
  if (sp.tab === "atencao") {
    const review = await listAttention(recurrenceRules, month, personId);
    return <AtencaoView review={review} month={month} personId={personId} people={people} categories={categories} />;
  }

  const filters = {
    personId,
    direction: sp.direction === "income" || sp.direction === "expense" ? sp.direction : undefined,
    typeId: typeof sp.typeId === "string" && sp.typeId ? sp.typeId : undefined,
    fixedVariable:
      sp.fixedVariable === "fixed" || sp.fixedVariable === "variable" ? sp.fixedVariable : undefined,
  } as const;

  const allTransactions = month ? await listTransactionsForMonth(month) : await listAllTransactions();
  const transactions = allTransactions.filter((t) =>
    (!month || t.referenceMonth === month) &&
    (!filters.personId || t.personId === filters.personId) &&
    (!filters.direction || t.direction === filters.direction) &&
    (!filters.typeId || t.typeId === filters.typeId) &&
    (!filters.fixedVariable || t.fixedVariable === filters.fixedVariable)
  );
  // Mesmo se um filtro ocultar o real, sua regra não pode reaparecer como projeção.
  const monthRows = month ? buildMonthRows(
    month, transactions, recurrenceRules, filters,
    allTransactions.filter((t) => t.referenceMonth === month)
  ) : undefined;

  return (
    <CadastroPageClient
      key={[month, filters.personId, filters.direction, filters.typeId, filters.fixedVariable, sp.action === "new" ? "new" : "list"].join(":")}
      transactions={monthRows ? [] : transactions}
      monthRows={monthRows}
      people={people}
      categories={categories}
      types={types}
      recurrenceRules={recurrenceRules}
    />
  );
}
