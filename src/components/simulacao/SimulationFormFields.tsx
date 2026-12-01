"use client";

import { useId } from "react";
import { Label, Input, Select } from "@/components/ui/Field";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { Info } from "lucide-react";
import { Simulation } from "@/types/domain";
import type { SimulationCategory } from "@/types/db";
import type { SimulationInput } from "@/lib/data/simulations";
import { impliedInstallmentRate, netMonthlyYieldRate } from "@/lib/domain/cash-vs-installments";
import { addMonths, formatCurrencyBRL, formatMonthLabel, toISODate } from "@/lib/utils/format";

/** Campos do formulário de simulação: preço à vista (padrão) e, opcionalmente, o parcelado. */
export interface SimulationFormValue {
  description: string;
  category: SimulationCategory;
  cashPriceCents: number;
  useInstallments: boolean;
  installmentTotalCents: number;
  installments: number;
  preferredPayment: "cash" | "installment";
  startDate: string;
}

export function emptySimulationForm(): SimulationFormValue {
  return {
    description: "",
    category: "product",
    cashPriceCents: 0,
    useInstallments: false,
    installmentTotalCents: 0,
    installments: 10,
    preferredPayment: "cash",
    startDate: toISODate(new Date()),
  };
}

export function formFromSimulation(sim: Simulation): SimulationFormValue {
  const hasInstallments = sim.installments > 1;
  return {
    description: sim.description,
    category: sim.category,
    // Simulações antigas não têm preço à vista: sem parcelas, o total é o próprio preço à vista.
    cashPriceCents: sim.cashPriceCents || (hasInstallments ? 0 : sim.totalAmountCents),
    useInstallments: hasInstallments,
    installmentTotalCents: hasInstallments ? sim.totalAmountCents : 0,
    installments: hasInstallments ? sim.installments : 10,
    preferredPayment: hasInstallments ? (sim.preferredPayment ?? "installment") : "cash",
    startDate: sim.startDate,
  };
}

export function isSimulationFormValid(v: SimulationFormValue, allowMissingCashPrice = false): boolean {
  if (!v.description.trim() || !v.startDate) return false;
  if (v.cashPriceCents <= 0 && !(v.useInstallments && allowMissingCashPrice)) return false;
  return !v.useInstallments
    || (v.installmentTotalCents > 0 && Number.isInteger(v.installments) && v.installments >= 2);
}

export function simulationFormToInput(v: SimulationFormValue): SimulationInput {
  return {
    description: v.description.trim(),
    category: v.category,
    cashPriceCents: v.cashPriceCents || null,
    // Sem parcelado, o orçamento é impactado pelo preço à vista, em uma vez.
    totalAmountCents: v.useInstallments ? v.installmentTotalCents : v.cashPriceCents,
    installments: v.useInstallments ? v.installments : 1,
    preferredPayment: v.useInstallments ? v.preferredPayment : "cash",
    startDate: v.startDate,
  };
}

export function SimulationFormFields({
  value,
  onChange,
  cdiAnnualPercent,
  percentOfCdi,
  allowMissingCashPrice = false,
}: {
  value: SimulationFormValue;
  onChange: (next: SimulationFormValue) => void;
  cdiAnnualPercent: number;
  percentOfCdi: number;
  allowMissingCashPrice?: boolean;
}) {
  const id = useId();
  const set = (patch: Partial<SimulationFormValue>) => onChange({ ...value, ...patch });
  const hasInstallments = value.useInstallments && Number.isInteger(value.installments) && value.installments >= 2;
  const installmentAmountCents =
    hasInstallments ? Math.round(value.installmentTotalCents / value.installments) : 0;

  const preview =
    hasInstallments && value.cashPriceCents > 0 && value.installmentTotalCents > 0
      ? {
          impliedMonthlyRate: impliedInstallmentRate(value.cashPriceCents, value.installmentTotalCents, value.installments),
          netMonthlyRate: netMonthlyYieldRate(cdiAnnualPercent, percentOfCdi, value.installments),
        }
      : null;
  const extraCents = value.installmentTotalCents - value.cashPriceCents;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div>
        <Label htmlFor={`${id}-description`}>Descrição</Label>
        <Input
          id={`${id}-description`}
          value={value.description}
          onChange={(e) => set({ description: e.target.value })}
          placeholder="Ex.: Viagem para Gramado"
        />
      </div>

      <div>
        <Label htmlFor={`${id}-category`}>Categoria</Label>
        <Select
          id={`${id}-category`}
          value={value.category}
          onChange={(e) => set({ category: e.target.value === "travel" ? "travel" : "product" })}
        >
          <option value="product">Produto</option>
          <option value="travel">Viagem</option>
        </Select>
      </div>

      <div className="sm:col-span-2">
        <Label htmlFor={`${id}-cash`}>
          Preço à vista{allowMissingCashPrice && value.useInstallments ? " (opcional)" : ""}
        </Label>
        <CurrencyInput id={`${id}-cash`} valueCents={value.cashPriceCents} onChange={(cents) => set({ cashPriceCents: cents })} />
      </div>

      <div className="space-y-3 rounded-(--radius-lg) border border-dashed border-(--color-border) p-4 sm:col-span-2">
        <label className="flex cursor-pointer items-start justify-between gap-3">
          <span>
            <span className="block text-sm font-medium">Também vou considerar parcelar</span>
            <span className="block text-xs text-(--color-text-tertiary)">
              Opcional — ativa o comparativo à vista × parcelado
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={value.useInstallments}
            onChange={(e) =>
              set({
                useInstallments: e.target.checked,
                preferredPayment: e.target.checked ? value.preferredPayment : "cash",
              })
            }
            className="mt-1 h-4 w-4 accent-(--color-primary)"
          />
        </label>

        {value.useInstallments && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-(--radius-md) bg-black/[0.03] px-3 py-2">
              <div>
                <span className="block text-xs font-semibold text-(--color-text-primary)">
                  Prioridade nos gráficos
                </span>
                <span className="block text-[11px] text-(--color-text-tertiary)">
                  Define como este cenário entra nas 2 linhas/barras abaixo (os 3 cards não mudam).
                </span>
              </div>
              <div className="inline-flex rounded-(--radius-md) bg-black/5 p-1" role="group" aria-label="Prioridade nos gráficos">
                <button
                  type="button"
                  aria-pressed={value.preferredPayment === "cash"}
                  onClick={() => set({ preferredPayment: "cash" })}
                  className={`t-press rounded-[calc(var(--radius-md)-4px)] px-2.5 py-1 text-xs font-semibold ${
                    value.preferredPayment === "cash"
                      ? "bg-(--color-surface) text-(--color-text-primary) shadow-(--shadow-sm)"
                      : "text-(--color-text-secondary)"
                  }`}
                >
                  À vista
                </button>
                <button
                  type="button"
                  aria-pressed={value.preferredPayment === "installment"}
                  onClick={() => set({ preferredPayment: "installment" })}
                  className={`t-press rounded-[calc(var(--radius-md)-4px)] px-2.5 py-1 text-xs font-semibold ${
                    value.preferredPayment === "installment"
                      ? "bg-(--color-surface) text-(--color-text-primary) shadow-(--shadow-sm)"
                      : "text-(--color-text-secondary)"
                  }`}
                >
                  Parcelado
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <Label htmlFor={`${id}-installment-total`}>Valor total parcelado</Label>
                <CurrencyInput
                  id={`${id}-installment-total`}
                  valueCents={value.installmentTotalCents}
                  onChange={(cents) => set({ installmentTotalCents: cents })}
                />
              </div>
              <div>
                <Label htmlFor={`${id}-installments`}>Nº de parcelas</Label>
                <Input
                  id={`${id}-installments`}
                  type="number"
                  min={2}
                  step={1}
                  value={value.installments}
                  onChange={(e) => set({ installments: Math.max(2, Number(e.target.value) || 2) })}
                />
              </div>
              <div>
                <Label htmlFor={`${id}-installment-amount`}>Valor da parcela</Label>
                <Input
                  id={`${id}-installment-amount`}
                  readOnly
                  value={installmentAmountCents ? formatCurrencyBRL(installmentAmountCents) : "—"}
                  className="bg-black/[0.03] text-(--color-text-secondary)"
                />
              </div>
            </div>
            {preview && (
              <p className="flex items-start gap-2 rounded-(--radius-md) bg-(--color-warning-soft) px-3 py-2 text-xs text-(--color-text-secondary)">
                <Info size={14} className="mt-0.5 shrink-0 text-(--color-warning)" />
                <span>
                  {extraCents > 0 ? (
                    <>
                      Parcelar custa <b>{formatCurrencyBRL(extraCents)} a mais</b> (juros implícitos de{" "}
                      <b>{(preview.impliedMonthlyRate * 100).toFixed(2).replace(".", ",")}% a.m.</b>).
                    </>
                  ) : (
                    <>Parcelar não tem juros embutidos neste valor.</>
                  )}{" "}
                  A Caixinha rende {(preview.netMonthlyRate * 100).toFixed(2).replace(".", ",")}% a.m. líquido de IR.
                </span>
              </p>
            )}
          </>
        )}
      </div>

      <div>
        <Label htmlFor={`${id}-start-date`}>Data de início</Label>
        <Input id={`${id}-start-date`} type="date" value={value.startDate} onChange={(e) => set({ startDate: e.target.value })} />
      </div>
      {value.useInstallments && value.startDate && (
        <div>
          <Label htmlFor={`${id}-first-installment`}>1ª parcela</Label>
          <Input
            id={`${id}-first-installment`}
            readOnly
            value={value.cashPriceCents > 0
              ? formatMonthLabel(addMonths(value.startDate.slice(0, 7), 1))
              : formatMonthLabel(value.startDate.slice(0, 7))}
            className="bg-black/[0.03] text-(--color-text-secondary)"
          />
        </div>
      )}
    </div>
  );
}
