// Uma instância por tela. Nenhum valor financeiro vai para o armazenamento persistente.
export function monthCache<T>(fetchMonth: (month: string, person?: string) => Promise<T>) {
  const values = new Map<string, { result: T; until: number }>();
  const pending = new Map<string, Promise<T>>();
  const key = (month: string, person: string) => month + "|" + person;

  function save(month: string, person: string, result: T) {
    const id = key(month, person);
    values.delete(id);
    values.set(id, { result, until: Date.now() + 60_000 });
    if (values.size > 6) values.delete(values.keys().next().value!);
  }

  function read(month: string, person: string) {
    const entry = values.get(key(month, person));
    return entry && entry.until > Date.now() ? entry.result : undefined;
  }

  function load(month: string, person: string) {
    const id = key(month, person);
    const current = pending.get(id);
    if (current) return current;
    const request = fetchMonth(month, person || undefined).then((result) => {
      if (pending.get(id) === request) save(month, person, result);
      return result;
    }).finally(() => {
      if (pending.get(id) === request) pending.delete(id);
    });
    pending.set(id, request);
    return request;
  }

  return { save, read, load, clear() { pending.clear(); values.clear(); } };
}
