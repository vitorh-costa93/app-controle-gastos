// Uma instância por tela. Nenhum valor financeiro vai para o armazenamento persistente.
export function monthCache<T>(fetchMonth: (month: string) => Promise<T>) {
  const values = new Map<string, { result: T; until: number }>();
  const pending = new Map<string, Promise<T>>();

  function save(month: string, result: T) {

    values.delete(month);
    values.set(month, { result, until: Date.now() + 60_000 });
    if (values.size > 3) values.delete(values.keys().next().value!);
  }

  function read(month: string) {
    const entry = values.get(month);
    return entry && entry.until > Date.now() ? entry.result : undefined;
  }

  function load(month: string) {

    const current = pending.get(month);
    if (current) return current;
    const request = fetchMonth(month).then((result) => {
      if (pending.get(month) === request) save(month, result);
      return result;
    }).finally(() => {
      if (pending.get(month) === request) pending.delete(month);
    });
    pending.set(month, request);
    return request;
  }

  return { save, read, load, clear() { pending.clear(); values.clear(); } };
}
