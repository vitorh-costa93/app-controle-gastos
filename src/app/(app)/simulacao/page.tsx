export const dynamic = "force-dynamic";
// Gerar a foto da simulação leva de 10 a 40s — mais que o timeout padrão da função.
export const maxDuration = 60;

import { listActiveSimulations, listArchivedSimulations } from "@/lib/data/simulations";
import { getSimulationBudget } from "@/lib/data/simulation-budget";
import { SimulacaoPageClient } from "@/components/simulacao/SimulacaoPageClient";
import { listPeople } from "@/lib/data/reference";

export default async function SimulacaoPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const [scope, simulations, archived] = await Promise.all([
    listPeople().then(async (people) => {
      const personId = typeof sp.personId === "string" && people.some((p) => p.id === sp.personId) ? sp.personId : "";
      return { people, personId, budget: await getSimulationBudget(personId || undefined) };
    }),
    listActiveSimulations(),
    listArchivedSimulations(),
  ]);
  const { people, personId, budget } = scope;

  return (
    <SimulacaoPageClient
      people={people}
      personId={personId}
      initialSimulations={simulations}
      initialArchived={archived}
      {...budget}
    />
  );
}
