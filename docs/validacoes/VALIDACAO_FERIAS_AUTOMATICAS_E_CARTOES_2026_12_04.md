# Férias automáticas, dimensionamento do Armazém e lista de Avarias

- 130 testes de modelos/frontend aprovados, incluindo o dimensionamento por cargo/equipamento, cobertura por turno e geração dia a dia.
- 70 regressões de interface e banco aprovadas: férias, Armazém, Avarias, comparação de lotes, revisão e registro.
- Edge com dados fictícios: filtros por cargo, edição e persistência de equipamentos, prévia sem gravações, falha de rede preservando proposta, reenvio com mesma chave, temas claro/escuro e largura de 390 px sem transbordamento da página.
- Avarias: cartões com cliente/entrega, produtos/quantidades e andamento/ação. Conferidos expansão, paginação, abertura dos cinco painéis de detalhe, comparação NRI, fotos, histórico, assinatura e passos de cadastro.
- Banco local PostgreSQL/PGlite: lote atômico, revisão, isolamento, acesso negado a consulta/anon, configuração inválida, mudança das premissas, falta de cobertura/equipamento e preservação de férias anteriores.
- Migração criada pela CLI e aplicada no Supabase; o nome do arquivo foi alinhado à versão registrada pelo servidor: `20261204195827_vacations_warehouse_capacity_and_auto_plan.sql`.
- Consulta autenticada em produção confirmou o estado da Matriz/2027, os equipamentos informados, a referência de cargos e as regras de cobertura. Nenhuma férias real foi criada nos testes ou na migração.
- RLS habilitada na nova tabela; funções públicas invocadoras, implementação privada e funções auxiliares sem execução direta por usuários. Advisor de segurança manteve os mesmos grupos e contagens anteriores à migração.

Limite operacional: os parâmetros iniciais do Armazém são uma estimativa por referência de volume, quadro atual e estoque informado. A produtividade não foi medida. A tela identifica isso e permite calibrar mínimos, dias de operação, referência e disponibilidade antes da confirmação individual.
