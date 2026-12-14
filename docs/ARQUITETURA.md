# MeuDinheiro · avaliação de arquitetura

Dezembro de 2026

## Como os dados chegam à tela

O Next.js monta as rotas no servidor. Os módulos em `src/lib/data` consultam o Supabase e o dashboard-psi. Funções em `src/lib/domain` transformam esses registros em ocorrências, saldos e projeções. Os componentes React selecionam o recorte visível e enviam alterações ao servidor. Para uma família, essa divisão permite manter um único aplicativo e concentrar as otimizações em consultas, volume transferido e atualização das telas.

| Área | Decisão nesta entrega | Custo restante e próximo passo |
| --- | --- | --- |
| Visão do mês | Uma leitura compartilhada das fontes alimenta os três perfis. A tela mantém o mês corrente e antecipa os adjacentes. | Os resumos individuais ampliam a resposta inicial. Medir bytes comprimidos e tempo de hidratação. Se necessário, enviar movimentações e categorias comuns uma única vez e derivar os recortes localmente. |
| Salário | Sincronização antes da análise inicial, consulta compartilhada durante o render e atualização manual. Detalhes deixam de usar o cache de 120 segundos que podia divergir do total. | Latência do PSI e conciliação continuam afetando a primeira abertura. Instrumentar etapas separadamente e preservar a confirmação da fonte antes de exibir o horário. |
| Reserva, custos e contas | A reserva usa a família. Os outros dois painéis filtram a leitura mensal em memória. | Ainda existem chamadas separadas após a montagem. Medir a fila de Server Actions e avaliar leitura conjunta com tratamento independente de falhas. |
| Conferência e tabela dinâmica | A conferência recebe os dados do mês. A tabela carrega código sob demanda e mantém o histórico na troca de pessoa. | A abertura da tabela ainda busca todo o histórico. Medir a cardinalidade e considerar agregação no banco para históricos extensos. |
| Cadastro | Com mês selecionado, a busca limita o período no banco e conserva todas as pessoas para resolver recorrências. Paginação determinística também para intervalos da análise. | Consultas sem mês e detecção de pares ainda percorrem o histórico. A comparação de duplicatas cresce de forma quadrática dentro de grupos semelhantes. Preservar pares entre meses nos testes de qualquer otimização. |
| Simulação | Listas de cenários e orçamento iniciam em paralelo assim que suas dependências permitem. CDI e saldo inicial podem carregar durante a sincronização. | A troca de perfil ainda depende do orçamento no servidor. Avaliar resumos compartilhados por horizonte mantendo o saldo inicial exclusivo do casal. |
| Configurações e integrações | Leitura conjunta dos salários efetivos e detalhamento do PSI. | Separar tempos das integrações externas, importações e IA do caminho de leitura mensal. Acompanhar falhas sem registrar descrições, extratos ou valores. |

## Critérios de qualidade

1. Em uma janela nova, abrir a análise e aguardar a estabilização. Alternar duas vezes entre as duas pessoas e o casal. Medir até a primeira pintura com perfil e resumo corretos. Meta inicial de 100 ms para a seleção local, sem POST causado pelo filtro durante a janela de atualização.
2. Repetir a troca com uma sincronização em andamento e depois de salvar uma alteração. O resultado de uma leitura anterior não deve substituir o mês mais recente. A reserva deve permanecer consolidada e a quitação de grupo precisa valer em todas as visões.
3. Conferir falhas do PSI e de gravação com dados simulados. Uma consulta sem confirmação não pode ser identificada como sincronizada. Validar totais com mais de uma página de registros.
4. Avaliar separadamente abertura fria, reabertura, troca de mês, seleção de pessoa e tempo de atualização completa. Comparar p50 e p95 em rede móvel e desktop. Um ensaio de laboratório não representa a distribuição em aparelhos reais.

## Próximas decisões

- **P0** — Validar controle de acesso no servidor para páginas e ações financeiras. Confirmar identidade e autorização familiar antes de acessar dados privados. Priorizar correções de segurança nas dependências.
- **P1** — Medir antes de alterar região ou índices. Cruzar latência de banco e aplicação, volume retornado e planos de execução. Só considerar índices no schema do aplicativo diante de evidência de custo.
- **P1** — Reduzir o custo da abertura inicial e levar a filtragem local às áreas em que a medição confirmar benefício. Evitar armazenar extratos no dispositivo.
- **P2** — Validar o comparador com dados fictícios. Para uma integração futura, usar a mesma base da simulação e exibir a dívida que ultrapassa o período escolhido. Só criar lançamentos mediante ação explícita.
