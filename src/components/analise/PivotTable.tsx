"use client";

import { DescriptionIcon } from "@/components/ui/DescriptionIcon";

import { CategoryIcon } from "@/components/ui/CategoryIcon";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { PivotViews } from "./PivotViews";
import type { PivotBookmark } from "@/lib/pivot-bookmarks";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown } from "lucide-react";
import { fetchPivotTransactions } from "@/lib/data/analysis";
import { Transaction } from "@/types/domain";
import { Person, Category, TransactionType } from "@/types/db";
import { Card } from "@/components/ui/Card";
import { formatCurrencyBRL, formatDateBR, formatDateTimeBR, formatReferenceMonthShort } from "@/lib/utils/format";
import { rowKind } from "@/lib/domain/month-rows";
import { cn } from "@/lib/utils/cn";
import { FilterButton, ValuesFilter } from "./filter-popup";

type DimensionKey =
  | "month" | "person" | "category" | "type" | "fixedVariable" | "direction" | "considered" | "bank"
  | "year" | "date" | "created" | "description" | "installment" | "kind" | "source";
type MeasureKey = "sum" | "count";
type ZoneKey = "rows" | "columns" | "values";
type TotalsMode = "none" | "row" | "column" | "both";
type TotalAggMode = "sum" | "avg";

const DIMENSIONS: { key: DimensionKey; label: string }[] = [
  { key: "bank", label: "Banco" },
  { key: "month", label: "Mês" },
  { key: "person", label: "Origem" },
  { key: "category", label: "Categoria" },
  { key: "type", label: "Tipo" },
  { key: "fixedVariable", label: "Fixo/Variável" },
  { key: "direction", label: "Direção" },
  { key: "considered", label: "Considerado" },
  { key: "year", label: "Ano" },
  { key: "date", label: "Data cadastro" },
  { key: "created", label: "Criado em" },
  { key: "description", label: "Descrição" },
  { key: "installment", label: "Parcela" },
  { key: "kind", label: "Natureza" },
  { key: "source", label: "Fonte do registro" },
];

/** Dimensões com muitos valores distintos: a tabela mostra só os primeiros grupos para não travar a UI. */
const HIGH_CARDINALITY: readonly DimensionKey[] = ["date", "created", "description"];
const MAX_ROW_GROUPS = 300;
const MAX_COLUMN_GROUPS = 60;

const SOURCE_LABEL: Record<Transaction["source"], string> = {
  manual: "Manual", audio: "Áudio", photo: "Foto", text: "Texto", pdf: "PDF", csv: "CSV",
};
const KIND_LABEL = { pontual: "Pontual", recorrente: "Recorrente", parcelado: "Parcelado" } as const;

const MEASURES: { key: MeasureKey; label: string }[] = [
  { key: "sum", label: "Soma (R$)" },
  { key: "count", label: "Quantidade" },
];

const TOTAL_AGG_LABEL: Record<TotalAggMode, string> = { sum: "Soma", avg: "Média" };

const dimensionLabel = (key: DimensionKey) => DIMENSIONS.find((d) => d.key === key)?.label ?? key;
const measureLabel = (key: MeasureKey) => MEASURES.find((m) => m.key === key)?.label ?? key;

interface PivotNode {
  path: string;
  label: string;
  level: number;
  items: Transaction[];
  children: PivotNode[];
}

// Mesmos tokens visuais do restante do app (tabelas e chips de Análise).
const TONE = {
  header: "bg-(--color-surface-secondary)",
  border: "border-(--color-border)",
  chip: "bg-(--color-surface-secondary) border-(--color-border)",
  active: "bg-(--color-primary-soft)",
};

/**
 * Tabela dinâmica de uso pontual: independe do mês e da origem selecionados na página — trabalha
 * sobre a base completa de meses, respeitando a pessoa da página. Vem recolhida e só busca os
 * dados quando é aberta pela primeira vez.
 */
export function PivotTable({
  refreshKey = 0,
  pageMonth,
  people,
  categories,
  types,
  personId = "",
  initialExpanded = false,
  scopedBank,
  scopedCategory,
  scopeMonth = false,
}: {
  /** Muda quando a Análise grava/recarrega dados; a pivot reconsulta a base se estiver aberta. */
  refreshKey?: number;
  pageMonth: string;
  people: Person[];
  categories: Category[];
  types: TransactionType[];
  personId?: string;
  initialExpanded?: boolean;
  scopedBank?: string;
  scopedCategory?: string;
  scopeMonth?: boolean;
}) {
  const [expanded, setExpanded] = useState(initialExpanded);
  const [currentMonthOnly, setCurrentMonthOnly] = useState(initialExpanded);
  const [transactions, setTransactions] = useState<Transaction[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    if (!initialExpanded) return;
    let cancelled = false;
    fetchPivotTransactions().then((items) => { if (!cancelled) setTransactions(items); }).catch(() => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; };
  }, [initialExpanded]);

  const cardScope = scopeMonth && (scopedBank === "picpay" || scopedBank === "nubank");
  const scopedTransactions = useMemo(() => (transactions ?? []).filter((item) =>
    (!personId || item.personId === personId)
    && (!scopeMonth || (item.referenceMonth === pageMonth && (cardScope || item.direction === "expense") && item.considered))
    && (!scopedBank || scopedBank === "all" || (item.bank ?? "none") === scopedBank)
    && (!scopedCategory || scopedCategory === "all" || (item.categoryId ?? "none") === scopedCategory)
  ), [transactions, personId, scopeMonth, cardScope, pageMonth, scopedBank, scopedCategory]);

  const [rowDims, setRowDims] = useState<DimensionKey[]>(["category"]);
  const [colDims, setColDims] = useState<DimensionKey[]>([]);
  const [measures, setMeasures] = useState<MeasureKey[]>(["sum"]);
  const [descDims, setDescDims] = useState<DimensionKey[]>([]);
  const [expandTo, setExpandTo] = useState<number | null>(null);
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const [totals, setTotals] = useState<TotalsMode>("both");
  const [totalAgg, setTotalAgg] = useState<TotalAggMode>("sum");
  const [directionFilter, setDirectionFilter] = useState<"expense" | "income" | "all">(cardScope ? "all" : "expense");
  const [dragOverZone, setDragOverZone] = useState<ZoneKey | null>(null);
  const [dragging, setDragging] = useState<{ kind: "dimension" | "measure"; key: string; fromShelf: boolean } | null>(null);
  const [valueFilters, setValueFilters] = useState<Partial<Record<DimensionKey, Set<string>>>>({});
  const [openFilter, setOpenFilter] = useState<DimensionKey | null>(null);
  const [valueSort, setValueSort] = useState<{ colKey: string; measure: MeasureKey; dir: "asc" | "desc" } | null>(null);

  const peopleById = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);
  const categoriesById = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const typesById = useMemo(() => new Map(types.map((t) => [t.id, t.name])), [types]);

  const lastRefreshKey = useRef(refreshKey);
  useEffect(() => {
    if (lastRefreshKey.current === refreshKey) return;
    lastRefreshKey.current = refreshKey;
    if (!expanded || transactions === null) {
      // Recolhida/ainda não carregada: descarta o cache para recarregar na próxima abertura.
      if (transactions !== null) setTransactions(null);
      return;
    }
    fetchPivotTransactions()
      .then(setTransactions)
      .catch(() => setLoadError(true));
  }, [refreshKey, expanded, transactions]);

  function toggleExpanded() {
    const next = !expanded;
    setExpanded(next);
    if (next && transactions === null) {
      setLoadError(false);
      fetchPivotTransactions()
        .then(setTransactions)
        .catch(() => setLoadError(true));
    }
  }

  function dimValue(dim: DimensionKey, t: Transaction): string {
    switch (dim) {
      case "bank":
        return t.bank === "picpay" ? "PicPay" : t.bank === "nubank" ? "Nubank" : "Sem banco";
      case "month":
        return formatReferenceMonthShort(t.referenceMonth);
      case "person":
        return peopleById.get(t.personId) ?? "—";
      case "category":
        return t.categoryId ? categoriesById.get(t.categoryId) ?? "—" : "Sem categoria";
      case "type":
        return t.typeId ? typesById.get(t.typeId) ?? "—" : "Sem tipo";
      case "fixedVariable":
        return t.fixedVariable === "fixed" ? "Fixo" : "Variável";
      case "direction":
        return t.direction === "income" ? "Entrada" : "Saída";
      case "considered":
        return t.considered ? "Sim" : "Não";
      case "year":
        return t.referenceMonth.slice(0, 4);
      case "date":
        return formatDateBR(t.registrationDate);
      case "created":
        return t.createdAt ? formatDateTimeBR(t.createdAt).split(" ")[0] : "—";
      case "description":
        return t.description?.trim() || "Sem descrição";
      case "installment":
        return `${t.installmentCurrent}/${t.installmentTotal}`;
      case "kind":
        return KIND_LABEL[rowKind(t)];
      case "source":
        return SOURCE_LABEL[t.source] ?? t.source;
    }
  }

  /** Chave de ordenação: meses e datas seguem o calendário, parcelas a ordem numérica, o resto segue o texto. */
  function dimSortKey(dim: DimensionKey, t: Transaction): string {
    switch (dim) {
      case "month":
        return t.referenceMonth;
      case "date":
        return t.registrationDate;
      case "created":
        return dimValue(dim, t).split("/").reverse().join("-");
      case "installment":
        return `${String(t.installmentTotal).padStart(3, "0")}/${String(t.installmentCurrent).padStart(3, "0")}`;
      default:
        return dimValue(dim, t);
    }
  }

  function aggregate(list: Transaction[], measure: MeasureKey): number {
    if (measure === "count") return list.length;
    return list.reduce((s, t) => s + (cardScope && t.direction === "income" ? -t.amountCents : t.amountCents), 0);
  }

  function formatValue(measure: MeasureKey, v: number): string {
    return measure === "count" ? String(v) : formatCurrencyBRL(v);
  }

  const filtered = useMemo(() => {
    const all = scopedTransactions.filter((t) => !currentMonthOnly || t.referenceMonth === pageMonth);
    const byDirection = directionFilter === "all" ? all : all.filter((t) => t.direction === directionFilter);
    const active = Object.entries(valueFilters).filter(([, set]) => set && set.size > 0) as [DimensionKey, Set<string>][];
    if (active.length === 0) return byDirection;
    return byDirection.filter((t) => active.every(([dim, set]) => set.has(dimValue(dim, t))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopedTransactions, currentMonthOnly, pageMonth, directionFilter, valueFilters, peopleById, categoriesById, typesById]);

  /** Valores elegíveis de cada dimensão (na base completa) para os popups de filtro. */
  const optionsByDimension = useMemo(() => {
    const result = {} as Record<DimensionKey, string[]>;
    for (const dim of DIMENSIONS) {
      const seen = new Map<string, string>();
      for (const t of scopedTransactions) {
        const label = dimValue(dim.key, t);
        if (!seen.has(label)) seen.set(label, dimSortKey(dim.key, t));
      }
      result[dim.key] = [...seen.entries()].sort(([, a], [, b]) => a.localeCompare(b, "pt-BR")).map(([label]) => label);
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopedTransactions, peopleById, categoriesById, typesById]);

  /** Transações de uma linha que caem numa coluna ("" ou "__total__" = todas). */
  function columnItems(items: Transaction[], colKey: string): Transaction[] {
    if (colKey === "" || colKey === "__total__") return items;
    return items.filter((t) => colDims.map((d) => dimValue(d, t)).join(" › ") === colKey);
  }

  const tree = useMemo<PivotNode[]>(() => {
    if (rowDims.length === 0) return [{ path: "/total", label: "Total", level: 0, items: filtered, children: [] }];

    function build(items: Transaction[], level: number, parentPath: string): PivotNode[] {
      if (level >= rowDims.length) return [];
      const dim = rowDims[level];
      const groups = new Map<string, { sortKey: string; items: Transaction[] }>();
      for (const t of items) {
        const label = dimValue(dim, t);
        const group = groups.get(label);
        if (group) group.items.push(t);
        else groups.set(label, { sortKey: dimSortKey(dim, t), items: [t] });
      }
      const direction = descDims.includes(dim) ? -1 : 1;
      const spec = valueSort;
      const valueOf = (items: Transaction[]) => (spec ? aggregate(columnItems(items, spec.colKey), spec.measure) : 0);
      return [...groups.entries()]
        .sort(([, a], [, b]) =>
          spec
            ? (spec.dir === "asc" ? 1 : -1) * (valueOf(a.items) - valueOf(b.items))
            : direction * a.sortKey.localeCompare(b.sortKey, "pt-BR")
        )
        .slice(0, MAX_ROW_GROUPS)
        .map(([label, group]) => {
          const path = `${parentPath}/${label}`;
          return { path, label, level, items: group.items, children: build(group.items, level + 1, path) };
        });
    }
    return build(filtered, 0, "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, rowDims, colDims, descDims, valueSort, peopleById, categoriesById, typesById]);

  const columnLabels = useMemo(() => {
    if (colDims.length === 0) return [""];
    const seen = new Map<string, string>();
    for (const t of filtered) {
      const label = colDims.map((d) => dimValue(d, t)).join(" › ");
      if (!seen.has(label)) seen.set(label, colDims.map((d) => dimSortKey(d, t)).join("|"));
    }
    const direction = descDims.includes(colDims[0]) ? -1 : 1;
    return [...seen.entries()].sort(([, a], [, b]) => direction * a.localeCompare(b, "pt-BR")).slice(0, MAX_COLUMN_GROUPS).map(([label]) => label);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, colDims, descDims, peopleById, categoriesById, typesById]);

  const hasCols = colDims.length > 0;
  const levelsShown = Math.max(1, Math.min(expandTo ?? rowDims.length, Math.max(rowDims.length, 1)));
  const showTotalRow = (totals === "row" || totals === "both") && rowDims.length > 0;
  const showTotalColumn = (totals === "column" || totals === "both") && hasCols;

  function isExpanded(node: PivotNode): boolean {
    const byDefault = node.level < levelsShown - 1;
    return toggled.has(node.path) ? !byDefault : byDefault;
  }

  const visibleRows = useMemo(() => {
    const out: PivotNode[] = [];
    function walk(nodes: PivotNode[]) {
      for (const node of nodes) {
        out.push(node);
        if (node.children.length > 0 && isExpanded(node)) walk(node.children);
      }
    }
    walk(tree);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, levelsShown, toggled]);

  /** Transações de uma linha separadas por coluna, mais o total da linha. */
  function cellsFor(items: Transaction[]): { perColumn: Transaction[][]; all: Transaction[] } {
    if (!hasCols) return { perColumn: [items], all: items };
    const buckets = new Map<string, Transaction[]>();
    for (const t of items) {
      const label = colDims.map((d) => dimValue(d, t)).join(" › ");
      const arr = buckets.get(label);
      if (arr) arr.push(t);
      else buckets.set(label, [t]);
    }
    return { perColumn: columnLabels.map((c) => buckets.get(c) ?? []), all: items };
  }

  /**
   * Valor de uma medida na coluna/linha Total. Soma (R$) segue a "Agregação do total": soma dos
   * lançamentos (padrão) ou média das somas de cada coluna. Quantidade sempre soma.
   */
  function totalCellValue(measure: MeasureKey, perColumn: Transaction[][], all: Transaction[]): number {
    if (measure === "sum" && totalAgg === "avg" && hasCols) {
      if (perColumn.length === 0) return 0;
      const sums = perColumn.map((bucket) => aggregate(bucket, "sum"));
      const total = sums.reduce((s, v) => s + v, 0);
      return Math.round(total / sums.length);
    }
    return aggregate(all, measure);
  }

  const valueColumnCount = columnLabels.length * measures.length + (showTotalColumn ? measures.length : 0);

  // ---- Edição dos shelves (arrastar, clicar na lista ou remover pelo ×) ----

  function resetRowState(next: DimensionKey[]) {
    setRowDims(next);
    setExpandTo(null);
    setToggled(new Set());
  }

  /** Insere `item` em `list` na posição `index` (fim se omitido), movendo se já existir (sem duplicar). */
  function insertAt<T>(list: T[], item: T, index?: number): T[] {
    const at = index ?? list.length;
    const prev = list.indexOf(item);
    const next = list.filter((x) => x !== item);
    next.splice(prev !== -1 && prev < at ? at - 1 : at, 0, item);
    return next;
  }

  function addDimension(zone: "rows" | "columns", dim: DimensionKey, index?: number) {
    const nextRows = zone === "rows" ? insertAt(rowDims, dim, index) : rowDims.filter((d) => d !== dim);
    const nextCols = zone === "columns" ? insertAt(colDims, dim, index) : colDims.filter((d) => d !== dim);
    resetRowState(nextRows);
    setColDims(nextCols);
  }

  function removeDimension(dim: DimensionKey) {
    resetRowState(rowDims.filter((d) => d !== dim));
    setColDims(colDims.filter((d) => d !== dim));
  }

  function addMeasure(measure: MeasureKey, index?: number) {
    setMeasures((prev) => insertAt(prev, measure, index));
  }

  function toggleValueSort(colKey: string, measure: MeasureKey) {
    setValueSort((prev) =>
      !prev || prev.colKey !== colKey || prev.measure !== measure
        ? { colKey, measure, dir: "desc" }
        : prev.dir === "desc"
          ? { colKey, measure, dir: "asc" }
          : null
    );
  }

  function toggleDimensionValue(dim: DimensionKey, value: string) {
    if (dim === "month") setCurrentMonthOnly(false);
    setValueFilters((prev) => {
      const next = new Set(prev[dim] ?? []);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return { ...prev, [dim]: next };
    });
  }

  /** Cabeçalho de medida: clicar ordena as linhas por esse valor (maior → menor → menor → maior → padrão). */
  function measureTh(colKey: string, m: MeasureKey) {
    const active = valueSort?.colKey === colKey && valueSort.measure === m;
    const Icon = !active ? ArrowUpDown : valueSort.dir === "asc" ? ArrowUp : ArrowDown;
    return (
      <th
        key={`${colKey}-${m}`}
        aria-sort={active ? (valueSort.dir === "asc" ? "ascending" : "descending") : "none"}
        className={cn("border-b px-3 py-2 text-right text-xs font-medium text-(--color-text-tertiary)", TONE.header, TONE.border)}
      >
        <button
          type="button"
          onClick={() => toggleValueSort(colKey, m)}
          className={cn("inline-flex items-center gap-1 hover:text-(--color-text-primary)", active && "text-(--color-text-primary)")}
        >
          {measureLabel(m)}
          <Icon size={12} className={active ? "" : "opacity-40"} />
        </button>
      </th>
    );
  }

  function toggleSortDirection(dim: DimensionKey) {
    setDescDims((prev) => (prev.includes(dim) ? prev.filter((d) => d !== dim) : [...prev, dim]));
  }

  function toggleFromList(kind: "dimension" | "measure", key: string) {
    if (kind === "measure") {
      const measure = key as MeasureKey;
      setMeasures((prev) => (prev.includes(measure) ? prev.filter((m) => m !== measure) : [...prev, measure]));
      return;
    }
    const dim = key as DimensionKey;
    if (rowDims.includes(dim) || colDims.includes(dim)) removeDimension(dim);
    else addDimension("rows", dim);
  }

  function handleDrop(zone: ZoneKey, e: React.DragEvent) {
    e.preventDefault();
    setDragOverZone(null);
    setDragging(null);
    const kind = e.dataTransfer.getData("kind");
    const key = e.dataTransfer.getData("key");
    // Posição: antes/depois do chip sob o cursor; sem chip, vai para o fim.
    let index: number | undefined;
    const chip = (e.target as HTMLElement).closest<HTMLElement>("[data-chip-index]");
    if (chip) {
      const rect = chip.getBoundingClientRect();
      index = Number(chip.dataset.chipIndex) + (e.clientX > rect.left + rect.width / 2 ? 1 : 0);
    }
    if (zone === "values") {
      if (kind === "measure") addMeasure(key as MeasureKey, index);
      return;
    }
    if (kind === "dimension") addDimension(zone, key as DimensionKey, index);
  }

  /** Soltar um chip de volta na lista de campos remove-o. */
  function handleDropOnList(e: React.DragEvent) {
    e.preventDefault();
    setDragOverZone(null);
    setDragging(null);
    const kind = e.dataTransfer.getData("kind");
    const key = e.dataTransfer.getData("key");
    if (kind === "measure") setMeasures((prev) => prev.filter((m) => m !== key));
    else if (kind === "dimension") removeDimension(key as DimensionKey);
  }

  function handleDragStart(kind: "dimension" | "measure", key: string, e: React.DragEvent, fromShelf = false) {
    e.dataTransfer.setData("kind", kind);
    e.dataTransfer.setData("key", key);
    e.dataTransfer.effectAllowed = "copyMove";
    setDragging({ kind, key, fromShelf });
  }

  function handleDragEnd() {
    setDragging(null);
    setDragOverZone(null);
  }

  const usedDimensions = new Set<DimensionKey>([...rowDims, ...colDims]);
  const bookmarkConfig: PivotBookmark["config"] = {
    rowDims, colDims, measures, descDims, expandTo, toggled: [...toggled], totals, totalAgg,
    directionFilter, currentMonthOnly, valueSort,
    valueFilters: Object.fromEntries(Object.entries(valueFilters).map(([key, values]) => [key, [...(values ?? [])]])),
  };
  function applyBookmark(c: PivotBookmark["config"]) {
    setRowDims(c.rowDims); setColDims(c.colDims); setMeasures(c.measures);
    setDescDims(c.descDims); setExpandTo(c.expandTo); setToggled(new Set(c.toggled));
    setTotals(c.totals); setTotalAgg(c.totalAgg); setDirectionFilter(c.directionFilter);
    setValueFilters(Object.fromEntries(Object.entries(c.valueFilters).map(([key, values]) => [key, new Set(values)])));
    setCurrentMonthOnly(c.currentMonthOnly); setValueSort(c.valueSort); setOpenFilter(null);
  }
  const rowHeaderLabel = rowDims.length > 0 ? rowDims.map(dimensionLabel).join(" › ") : "Total";
  const controlClass =
    "h-8 rounded-(--radius-md) border border-[#cbd8d5] bg-(--color-surface) px-2 text-xs text-(--color-text-primary)";

  return (
    <Card className="min-w-0 p-5">
      <button
        type="button"
        onClick={toggleExpanded}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between text-left"
      >
        <span>
          <span className="block text-[15px] font-semibold">Tabela dinâmica</span>
          <span className="block text-xs text-(--color-text-tertiary)">
            {personId ? `Lançamentos de ${peopleById.get(personId) ?? "pessoa selecionada"}` : "Visão consolidada do casal"} · somente reais. {scopeMonth ? "Escopo da conferência preservado." : "Use “Mês Atual” para acompanhar o mês da página."}
          </span>
        </span>
        <ChevronDown
          size={18}
          className={cn("shrink-0 text-(--color-text-tertiary) transition-transform", expanded && "rotate-180")}
        />
      </button>

      {expanded && <PivotViews config={bookmarkConfig} onApply={applyBookmark} />}

      {expanded && transactions === null && (
        <p className="py-8 text-center text-xs text-(--color-text-tertiary)">
          {loadError ? "Não foi possível carregar os lançamentos. Recolha e abra de novo." : "Carregando..."}
        </p>
      )}

      {expanded && transactions !== null && (
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
          {/* Lista de campos */}
          <aside
            onDragOver={(e) => dragging?.fromShelf && e.preventDefault()}
            onDrop={handleDropOnList}
            className={cn(
              "h-fit rounded-(--radius-lg) border p-3 transition-colors",
              TONE.border,
              dragging?.fromShelf && "border-dashed border-(--color-negative)"
            )}
          >
            <p className="mb-2 text-[11px] font-semibold tracking-wider text-(--color-text-secondary)">DIMENSÕES</p>
            <ul className="mb-4 space-y-1">
              {DIMENSIONS.map((d) => (
                <li key={d.key} className="flex items-center gap-1">
                  <button
                    type="button"
                    draggable
                    onDragStart={(e) => handleDragStart("dimension", d.key, e)}
                    onDragEnd={handleDragEnd}
                    onClick={() => toggleFromList("dimension", d.key)}
                    className={cn(
                      "flex min-w-0 flex-1 cursor-grab items-center justify-between rounded-md border px-2.5 py-1.5 text-left text-sm active:cursor-grabbing",
                      dragging?.kind === "dimension" && dragging.key === d.key && "opacity-50",
                      usedDimensions.has(d.key)
                        ? cn(TONE.active, TONE.border)
                        : "border-(--color-border) bg-(--color-surface) hover:bg-(--color-surface-secondary)"
                    )}
                  >
                    {d.label}
                    {usedDimensions.has(d.key) && (
                      <span className="text-[11px] font-semibold text-(--color-text-secondary)">
                        {rowDims.includes(d.key) ? "L" : "C"}
                      </span>
                    )}
                  </button>
                  <FilterButton
                    active={(valueFilters[d.key]?.size ?? 0) > 0 || (d.key === "month" && currentMonthOnly)}
                    open={openFilter === d.key}
                    onToggle={() => setOpenFilter((cur) => (cur === d.key ? null : d.key))}
                    onClose={() => setOpenFilter(null)}
                    align="left"
                  >
                    {d.key === "month" && (
                      <label className="mb-2 flex cursor-pointer items-center gap-2 border-b border-(--color-border) px-2 py-2 text-xs">
                        <input type="checkbox" checked={currentMonthOnly} onChange={(e) => {
                          setCurrentMonthOnly(e.target.checked);
                          setValueFilters((prev) => ({ ...prev, month: new Set() }));
                        }} />
                        Mês Atual ({formatReferenceMonthShort(pageMonth)})
                      </label>
                    )}
                    <ValuesFilter
                      options={optionsByDimension[d.key]}
                      selected={valueFilters[d.key] ?? new Set()}
                      onToggle={(v) => toggleDimensionValue(d.key, v)}
                      onClear={() => setValueFilters((prev) => ({ ...prev, [d.key]: new Set() }))}
                    />
                  </FilterButton>
                </li>
              ))}
            </ul>
            <p className="mb-2 text-[11px] font-semibold tracking-wider text-(--color-text-secondary)">MEDIDAS</p>
            <ul className="space-y-1">
              {MEASURES.map((m) => (
                <li key={m.key}>
                  <button
                    type="button"
                    draggable
                    onDragStart={(e) => handleDragStart("measure", m.key, e)}
                    onDragEnd={handleDragEnd}
                    onClick={() => toggleFromList("measure", m.key)}
                    className={cn(
                      "flex w-full cursor-grab items-center rounded-md border px-2.5 py-1.5 text-left text-sm active:cursor-grabbing",
                      dragging?.kind === "measure" && dragging.key === m.key && "opacity-50",
                      measures.includes(m.key)
                        ? cn(TONE.active, TONE.border, "font-semibold")
                        : "border-(--color-border) bg-(--color-surface) hover:bg-(--color-surface-secondary)"
                    )}
                  >
                    {m.label}
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <div className="min-w-0">
            {/* Shelves lado a lado */}
            <div className="mb-3 grid grid-cols-1 gap-3 md:grid-cols-3">
              <Shelf
                label="LINHAS"
                isOver={dragOverZone === "rows"}
                onDragOver={() => setDragOverZone("rows")}
                onDragLeave={() => setDragOverZone(null)}
                onDrop={(e) => handleDrop("rows", e)}
                isEmpty={rowDims.length === 0}
              >
                {rowDims.map((d, i) => (
                  <ShelfChip
                    key={d}
                    index={i}
                    isDragging={dragging?.kind === "dimension" && dragging.key === d}
                    onDragStart={(e) => handleDragStart("dimension", d, e, true)}
                    onDragEnd={handleDragEnd}
                    label={dimensionLabel(d)}
                    arrow={descDims.includes(d) ? "←" : "→"}
                    onArrow={() => toggleSortDirection(d)}
                    onRemove={() => removeDimension(d)}
                  />
                ))}
              </Shelf>
              <Shelf
                label="COLUNAS"
                isOver={dragOverZone === "columns"}
                onDragOver={() => setDragOverZone("columns")}
                onDragLeave={() => setDragOverZone(null)}
                onDrop={(e) => handleDrop("columns", e)}
                isEmpty={colDims.length === 0}
              >
                {colDims.map((d, i) => (
                  <ShelfChip
                    key={d}
                    index={i}
                    isDragging={dragging?.kind === "dimension" && dragging.key === d}
                    onDragStart={(e) => handleDragStart("dimension", d, e, true)}
                    onDragEnd={handleDragEnd}
                    label={dimensionLabel(d)}
                    arrow={descDims.includes(d) ? "←" : "→"}
                    onArrow={() => toggleSortDirection(d)}
                    onRemove={() => removeDimension(d)}
                  />
                ))}
              </Shelf>
              <Shelf
                label="VALORES"
                isOver={dragOverZone === "values"}
                onDragOver={() => setDragOverZone("values")}
                onDragLeave={() => setDragOverZone(null)}
                onDrop={(e) => handleDrop("values", e)}
                isEmpty={measures.length === 0}
              >
                {measures.map((m, i) => (
                  <ShelfChip
                    key={m}
                    index={i}
                    isDragging={dragging?.kind === "measure" && dragging.key === m}
                    onDragStart={(e) => handleDragStart("measure", m, e, true)}
                    onDragEnd={handleDragEnd}
                    label={measureLabel(m)}
                    onRemove={() => setMeasures((prev) => prev.filter((x) => x !== m))}
                  />
                ))}
              </Shelf>
            </div>

            {/* Controles */}
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-(--color-text-secondary)">
              <label className="flex items-center gap-2">
                Expandir até
                <select
                  className={controlClass}
                  value={levelsShown}
                  disabled={rowDims.length < 2}
                  onChange={(e) => {
                    setExpandTo(Number(e.target.value));
                    setToggled(new Set());
                  }}
                >
                  {(rowDims.length > 0 ? rowDims : (["category"] as DimensionKey[])).map((d, i) => (
                    <option key={d} value={i + 1}>
                      {dimensionLabel(d)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2">
                Totais
                <select className={controlClass} value={totals} onChange={(e) => setTotals(e.target.value as TotalsMode)}>
                  <option value="both">Ambos</option>
                  <option value="row">Só linha total</option>
                  <option value="column">Só coluna total</option>
                  <option value="none">Nenhum</option>
                </select>
              </label>
              <label className="flex items-center gap-2">
                Agregação do total
                <select
                  className={controlClass}
                  value={totalAgg}
                  disabled={totals === "none" || !hasCols}
                  onChange={(e) => setTotalAgg(e.target.value as TotalAggMode)}
                >
                  <option value="sum">{TOTAL_AGG_LABEL.sum}</option>
                  <option value="avg">{TOTAL_AGG_LABEL.avg}</option>
                </select>
              </label>
              <label className="flex items-center gap-2">
                Direção
                <select
                  className={controlClass}
                  value={directionFilter}
                  onChange={(e) => setDirectionFilter(e.target.value as "expense" | "income" | "all")}
                >
                  <option value="expense">Saídas</option>
                  <option value="income">Entradas</option>
                  <option value="all">Entradas e saídas</option>
                </select>
              </label>
              {usedDimensions.size > 0 && [...usedDimensions].some((d) => HIGH_CARDINALITY.includes(d)) && (
                <span className="text-(--color-negative)">
                  Campo com muitos valores: mostrando só os {MAX_ROW_GROUPS} primeiros grupos nas linhas e {MAX_COLUMN_GROUPS} nas colunas (os totais gerais consideram tudo).
                </span>
              )}
              <span className="text-(--color-text-tertiary)">
                {visibleRows.length} {visibleRows.length === 1 ? "linha" : "linhas"} · {valueColumnCount} {valueColumnCount === 1 ? "coluna" : "colunas"} de valor
              </span>
            </div>

            {/* Tabela */}
            {measures.length === 0 ? (
              <p className="py-8 text-center text-xs text-(--color-text-tertiary)">
                Arraste (ou clique em) uma medida para começar.
              </p>
            ) : (
              <div className={cn("min-w-0 overflow-x-auto rounded-md border", TONE.border)}>
                <table className="w-full border-collapse text-sm">
                  <thead>
                    {hasCols ? (
                      <>
                        <tr>
                          <th
                            rowSpan={2}
                            className={cn("border-b px-3 py-2 text-left align-bottom text-xs font-medium text-(--color-text-tertiary)", TONE.header, TONE.border)}
                          >
                            {rowHeaderLabel}
                          </th>
                          {columnLabels.map((c) => (
                            <th
                              key={c}
                              colSpan={measures.length}
                              className={cn("border-b px-3 py-2 text-center text-xs font-medium text-(--color-text-tertiary)", TONE.header, TONE.border)}
                            >
                              {c.split(" › ").map((label, index) => <Fragment key={index}>{index > 0 && " › "}<span className="reference-label">{(colDims[index] === "category" || colDims[index] === "bank") && <CategoryIcon name={label} size={15} />}{colDims[index] === "description" && <DescriptionIcon description={label} size={15} />}{label}</span></Fragment>)}
                            </th>
                          ))}
                          {showTotalColumn && (
                            <th
                              colSpan={measures.length}
                              className={cn("border-b px-3 py-2 text-center text-xs font-medium text-(--color-text-tertiary)", TONE.header, TONE.border)}
                            >
                              Total{totalAgg === "avg" ? " (média)" : ""}
                            </th>
                          )}
                        </tr>
                        <tr>
                          {columnLabels.map((c) => measures.map((m) => measureTh(c, m)))}
                          {showTotalColumn && measures.map((m) => measureTh("__total__", m))}
                        </tr>
                      </>
                    ) : (
                      <tr>
                        <th className={cn("border-b px-3 py-2 text-left text-xs font-medium text-(--color-text-tertiary)", TONE.header, TONE.border)}>
                          {rowHeaderLabel}
                        </th>
                        {measures.map((m) => measureTh("", m))}
                      </tr>
                    )}
                  </thead>
                  <tbody>
                    {visibleRows.map((node) => {
                      const { perColumn, all } = cellsFor(node.items);
                      const canToggle = node.children.length > 0;
                      const open = canToggle && isExpanded(node);
                      return (
                        <tr key={node.path} className={cn(canToggle && "font-medium")}>
                          <td className={cn("border-b px-3 py-1.5", TONE.border)} style={{ paddingLeft: 12 + node.level * 18 }}>
                            {canToggle ? (
                              <button
                                type="button"
                                aria-label={open ? "Recolher" : "Expandir"}
                                aria-expanded={open}
                                onClick={() =>
                                  setToggled((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(node.path)) next.delete(node.path);
                                    else next.add(node.path);
                                    return next;
                                  })
                                }
                                className="mr-1.5 inline-block w-3 text-[10px] text-(--color-text-tertiary)"
                              >
                                {open ? "▾" : "▸"}
                              </button>
                            ) : (
                              <span className="mr-1.5 inline-block w-3" />
                            )}
                            <span className="reference-label">{(rowDims[node.level] === "category" || rowDims[node.level] === "bank") && <CategoryIcon name={node.label} size={15} />}{rowDims[node.level] === "description" && <DescriptionIcon description={node.label} size={15} />}{node.label}</span>
                          </td>
                          {perColumn.map((bucket, ci) =>
                            measures.map((m) => (
                              <td
                                key={`${ci}-${m}`}
                                className={cn("border-b px-3 py-1.5 text-right tabular-nums", TONE.border)}
                              >
                                {formatValue(m, aggregate(bucket, m))}
                              </td>
                            ))
                          )}
                          {showTotalColumn &&
                            measures.map((m) => (
                              <td
                                key={`t-${m}`}
                                className={cn(
                                  "border-b px-3 py-1.5 text-right font-semibold tabular-nums",
                                  TONE.header,
                                  TONE.border
                                )}
                              >
                                {formatValue(m, totalCellValue(m, perColumn, all))}
                              </td>
                            ))}
                        </tr>
                      );
                    })}
                    {filtered.length === 0 && (
                      <tr>
                        <td colSpan={valueColumnCount + 1} className="px-3 py-8 text-center text-(--color-text-tertiary)">
                          Nenhuma movimentação encontrada.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {showTotalRow && filtered.length > 0 && (
                    <tfoot>
                      <tr className="font-semibold">
                        <td className={cn("border-b px-3 py-2", TONE.header, TONE.border)}>Total geral</td>
                        {(() => {
                          const { perColumn, all } = cellsFor(filtered);
                          return (
                            <Fragment>
                              {perColumn.map((bucket, ci) =>
                                measures.map((m) => (
                                  <td
                                    key={`${ci}-${m}`}
                                    className={cn("border-b px-3 py-2 text-right tabular-nums", TONE.header, TONE.border)}
                                  >
                                    {formatValue(m, aggregate(bucket, m))}
                                  </td>
                                ))
                              )}
                              {showTotalColumn &&
                                measures.map((m) => (
                                  <td
                                    key={`t-${m}`}
                                    className={cn("border-b px-3 py-2 text-right tabular-nums", TONE.header, TONE.border)}
                                  >
                                    {formatValue(m, totalCellValue(m, perColumn, all))}
                                  </td>
                                ))}
                            </Fragment>
                          );
                        })()}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

function Shelf({
  label,
  isOver,
  isEmpty,
  onDragOver,
  onDragLeave,
  onDrop,
  children,
}: {
  label: string;
  isOver: boolean;
  isEmpty: boolean;
  onDragOver: () => void;
  onDragLeave: () => void;
  onDrop: (e: React.DragEvent) => void;
  children: React.ReactNode;
}) {
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        onDragOver();
      }}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={cn(
        "flex min-h-14 flex-col gap-1.5 rounded-(--radius-lg) border p-2.5 transition-colors",
        isOver ? "border-(--color-primary) bg-(--color-primary-soft)/40" : cn("border-dashed", TONE.border)
      )}
    >
      <span className="text-[11px] font-semibold tracking-wider text-(--color-text-secondary)">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {children}
        {isEmpty && <span className="text-xs text-(--color-text-tertiary)">Solte um campo aqui</span>}
      </div>
    </div>
  );
}

function ShelfChip({
  label,
  arrow,
  onArrow,
  onRemove,
  index,
  isDragging,
  onDragStart,
  onDragEnd,
}: {
  label: string;
  arrow?: string;
  onArrow?: () => void;
  onRemove: () => void;
  index: number;
  isDragging: boolean;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
}) {
  return (
    <span
      draggable
      data-chip-index={index}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={cn(
        "inline-flex cursor-grab items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium active:cursor-grabbing",
        TONE.chip,
        isDragging && "opacity-50"
      )}
    >
      {label}
      {arrow && (
        <button
          type="button"
          onClick={onArrow}
          aria-label={arrow === "→" ? "Ordem crescente (clique para inverter)" : "Ordem decrescente (clique para inverter)"}
          title={arrow === "→" ? "Ordem crescente" : "Ordem decrescente"}
          className="text-(--color-text-secondary) hover:text-(--color-text-primary)"
        >
          {arrow}
        </button>
      )}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remover ${label}`}
        className="text-(--color-text-tertiary) hover:text-(--color-negative)"
      >
        ×
      </button>
    </span>
  );
}
