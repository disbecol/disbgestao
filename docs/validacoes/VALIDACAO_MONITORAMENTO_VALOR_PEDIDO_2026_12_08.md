# Monitoramento — Valor do pedido — 08/12/2026

- Coluna Valor do pedido incluída após PDV / cliente, com moeda brasileira e valores sem quebra de linha.
- Migração aplicada: 20261208140959_returns_monitoring_order_amount.sql. A RPC mantém a assinatura e a verificação RETURNS_VIEW por unidade, com fachada pública invoker e implementação privada. Os pedidos são agregados em lote no período filtrado; não há consultas adicionais por linha no navegador.
- O total usa exclusivamente ORDERS por unidade, data, cliente e mapa. Soma as notas correspondentes e preserva a distinção entre zero e falta de base. Apontamentos e auditorias existentes não são alterados.
- Uma edição que altera o vínculo invalida o preço anterior enquanto aguarda nova consulta. Uma atualização de status com falha posterior de conexão mantém o último valor conhecido para o mesmo vínculo.
- 102 testes de interface e banco passaram. Novos cenários cobrem soma, outro mapa/data/cliente/unidade, valor devolvido diferente, zero, ausência de pedido, atualização da base sem alterar a revisão, acesso de consulta, bloqueio de anônimo e invalidação do preço após edição.
- Verificação autenticada de 08/12/2026: os três apontamentos da Matriz receberam valor, sem diferenças em relação à RPC canônica returns_lookup. A Filial não tinha apontamentos nessa data. Nenhuma escrita de dados foi necessária.
- A consulta restringe unidade, tipo e data, cobertos pelos índices existentes. A atualização não adiciona índices, tabelas de dados nem permissões anônimas.

- Conferência visual no Edge em tema claro/escuro, larguras 1440 e 390 px: coluna após cliente, moeda, zero e ausência de base corretos; rolagem horizontal contida na tabela e nenhum erro JavaScript.
