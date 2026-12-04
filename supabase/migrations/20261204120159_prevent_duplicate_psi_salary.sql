begin;

-- Preserve o primeiro lançamento e remova somente a duplicata identificada de janeiro/2027.
update meudinheiro.transactions
set deleted_at = now()
where id = 'a613ee3d-8773-4adf-a068-a8d6b16f6bf2'
  and person_id = '4c48e774-1880-4bca-a0bb-fe30198061c0'
  and reference_month = '2027-01'
  and direction = 'income'
  and description = 'Salário (dashboard-psi)'
  and amount = 300
  and deleted_at is null
  and exists (
    select 1 from meudinheiro.transactions original
    where original.id = '2b27e4f7-f3b4-456d-a450-f9de2bf3c81e'
      and original.person_id = transactions.person_id
      and original.reference_month = transactions.reference_month
      and original.direction = transactions.direction
      and original.description = transactions.description
      and original.amount = transactions.amount
      and original.deleted_at is null
  );

-- A proteção vale apenas para os lançamentos automáticos identificados pela descrição.
create unique index transactions_psi_salary_month_unique
  on meudinheiro.transactions (person_id, reference_month)
  where deleted_at is null and direction = 'income'
    and description = 'Salário (dashboard-psi)';

commit;
