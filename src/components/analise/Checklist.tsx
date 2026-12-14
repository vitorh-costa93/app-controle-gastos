"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { setTransactionsValidated } from "@/lib/data/transactions";

type ChecklistState = {
  overrides: Record<string, boolean>;
  saving: boolean;
  failed: boolean;
  toggle: (id: string, value: boolean) => void;
};

const Context = createContext<ChecklistState | null>(null);
export function useChecklist() {
  const state = useContext(Context);
  if (!state) throw new Error("Checklist indisponível");
  return state;
}

// A fila continua ativa ao fechar a gaveta e alternar entre perfis.
export function Checklist({ children, onSaved, drawerOpen }: {
  children: ReactNode;
  onSaved: (ids: string[], value: boolean) => void;
  drawerOpen: boolean;
}) {
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState(false);
  const queued = useRef(new Map<string, boolean>());
  const running = useRef(false);
  const saving = Object.keys(overrides).length > 0;

  useEffect(() => {
    if (!saving) return;
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true; }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saving]);

  async function flush() {
    if (running.current) return;
    running.current = true;
    const queue = queued.current;
    while (queue.size) {
      const value = queue.values().next().value!;
      const ids = Array.from(queue.keys()).filter((id) => queue.get(id) === value).slice(0, 100);
      ids.forEach((id) => queue.delete(id));
      const saved = await setTransactionsValidated(ids, value).catch((): string[] => []);
      if (saved.length) onSaved(saved, value);
      // Uma resposta antiga nunca desfaz um clique mais recente.
      const finished = ids.filter((id) => !queue.has(id));
      if (finished.some((id) => !saved.includes(id))) setFailed(true);
      setOverrides((previous) => {
        const next = { ...previous };
        finished.forEach((id) => delete next[id]);
        return next;
      });
    }
    running.current = false;
  }

  function toggle(id: string, value: boolean) {
    if (!running.current) setFailed(false);
    queued.current.set(id, value);
    setOverrides((previous) => ({ ...previous, [id]: value }));
    void flush();
  }

  return <Context.Provider value={{ overrides, toggle, saving, failed }}>
    {!drawerOpen && failed && <p role="alert">Não foi possível salvar todas as marcações. Revise a conferência.</p>}
    {!drawerOpen && saving && <p className="fixed bottom-4 right-4 z-50 rounded-lg bg-white p-2 text-sm shadow" role="status">Salvando conferência…</p>}
    {children}
  </Context.Provider>;
}
