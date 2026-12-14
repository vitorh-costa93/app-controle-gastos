import Form from "next/form";
import Link from "next/link";
import type { Person, Category } from "@/types/db";
import type { buildAttention } from "@/lib/domain/attention";
import { formatCurrencyBRL, formatMonthLabel } from "@/lib/utils/format";
import { PageHeader } from "@/components/layout/PageHeader";
import { CadastroTabs } from "@/components/cadastro/CadastroTabs";
import { DuplicateReviewList } from "./DuplicateReviewList";

function conference(month: string, personId?: string, category?: string, bank?: string) {
  const params = new URLSearchParams({ view: "conference", month });
  if (personId) params.set("personId", personId);
  if (category) params.set("category", category);
  if (bank) params.set("bank", bank);
  return `/analise?${params}`;
}

export function AtencaoView({
  review: { pairs, missing, differences }, month, personId, people, categories,
}: {
  review: ReturnType<typeof buildAttention>;
  month?: string;
  personId?: string;
  people: Person[];
  categories: Category[];
}) {
  const missingCount = missing.reduce((sum, [, count]) => sum + count, 0);
  const total = missingCount + differences.length + pairs.length;
  const section = "mb-3 rounded-2xl border bg-surface p-4 text-sm";
  const summary = "cursor-pointer font-semibold";
  const link = "flex flex-wrap items-center justify-between gap-2 border-t py-3 hover:bg-primary-soft";
  return (
    <div>
      <PageHeader title="Cadastro" subtitle="Revise as pendências das despesas por mês e por pessoa." />
      <CadastroTabs active="atencao" attentionCount={total} />
      <Form action="/cadastro" key={`${month}:${personId}`} className="mb-4 flex flex-wrap items-end gap-2 text-sm">
        <input type="hidden" name="tab" value="atencao" />
        <label className="grid gap-1">Mês
          <input name="month" type="month" defaultValue={month} className="h-10 rounded-lg border bg-surface px-2" />
        </label>
        <label className="grid gap-1">Pessoa
          <select name="personId" defaultValue={personId ?? ""} className="h-10 rounded-lg border bg-surface px-2">
            <option value="">Casal</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <button className="h-10 rounded-lg bg-primary-soft px-3 font-medium text-blue-800">Filtrar</button>
        <Link href="/cadastro?tab=atencao" className="p-2 text-blue-800">Limpar</Link>
      </Form>
      <p className="mb-3 text-sm text-text-tertiary">
        {month ? formatMonthLabel(month) : "Todos os meses"} · {total ? "Uma despesa pode aparecer em mais de uma revisão." : "Nenhuma pendência encontrada."}
      </p>
      <details className={section} open={missingCount > 0 && missing.length <= 3}>
        <summary className={summary}>Sem categoria · {missingCount}</summary>
        <p className="my-3 text-text-tertiary">Despesas reais consideradas no total. Selecione o mês para classificar na conferência.</p>
        {missing.map(([period, count]) => (
          <Link key={period} className={link} prefetch={false} href={conference(period, personId, "none")}>
            {formatMonthLabel(period)} <span className="text-blue-800">Conferir ({count}) →</span>
          </Link>
        ))}
      </details>
      <details className={section} open={differences.length > 0 && differences.length <= 3}>
        <summary className={summary}>Previsto e realizado · {differences.length}</summary>
        <p className="my-3 text-text-tertiary">Diferenças entre o valor da recorrência vigente no mês e uma única despesa vinculada. Abra a conferência para revisar.</p>
        {differences.map(({ row, expectedCents }) => (
          <Link key={row.id} className={link} prefetch={false} href={conference(row.referenceMonth, row.personId, row.categoryId ?? "none", row.bank ?? "none")}>
            <span className="min-w-0 break-words">
              <strong>{row.description || "Sem descrição"}</strong>
              <span className="block text-text-tertiary">{formatMonthLabel(row.referenceMonth)} · {people.find((p) => p.id === row.personId)?.name}</span>
            </span>
            <span className="tabular-nums">Previsto {formatCurrencyBRL(expectedCents)} · Realizado {formatCurrencyBRL(row.amountCents)}
              <span className="block font-semibold text-blue-800">{formatCurrencyBRL(Math.abs(row.amountCents - expectedCents))} {row.amountCents > expectedCents ? "acima" : "abaixo"} →</span>
            </span>
          </Link>
        ))}
      </details>
      <details className={section} open={pairs.length > 0}>
        <summary className={summary}>Possíveis duplicatas · {pairs.length}</summary>
        <p className="my-3 text-text-tertiary">Aprovar mantém os dois lançamentos. Recusar exclui o repetido, incluindo todas as suas parcelas.</p>
        <DuplicateReviewList key={pairs.map((p) => p.key).join(",")} pairs={pairs} people={people} categories={categories} />
      </details>
    </div>
  );
}
