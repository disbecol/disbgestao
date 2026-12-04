# Férias e lista de Avarias de Entrega

Férias: 13 abas analisadas, 24 meses/unidades reconciliados com volume líquido e dimensionamento da referência, 12 premissas mensais por unidade carregadas no banco. As 26 indicações sem datas completas foram preservadas como referência. Nenhum período de férias de produção foi criado para testes.

Avarias: cliente, entrega, produtos, andamento e ação ficam em colunas separadas. A prévia mostra até dois produtos e expande os demais sob demanda, mantendo todos os dados e a comparação com NRI acessíveis. A etapa selecionada prioriza os produtos correspondentes na prévia. Paginação, pesquisa e CSV mantêm todos os registros filtrados; a exportação não se limita à página visível.

Regressão inicial: 122 testes do frontend TypeScript e 233 testes Node passaram. Conferências no Edge com dados fictícios cobrem temas claro/escuro e larguras de 1600/390 px, sem erro de JavaScript nem transbordamento da página. Em Férias, recuperação local, falha de rede, reenvio idempotente, filtros de área, atualização de premissas e salvamento foram exercitados. Em Avarias, os cinco painéis de detalhe, evidências, assinatura, histórico, comparação NRI e as três etapas de cadastro continuam funcionais.

A migração foi aplicada no projeto autorizado. Teste de consulta com identidade administrativa confirmou 39 colaboradores de Entrega/Armazém da Matriz, 12 meses e as 13 abas de origem; o banco permaneceu com zero férias reais cadastradas. RLS e funções mantêm unidades isoladas; acesso anônimo e escrita direta são recusados. A comparação dos consultores de segurança antes/depois não encontrou novos grupos de alertas. Testes adicionais cobrem a proteção das indisponibilidades vinculadas às férias confirmadas.
