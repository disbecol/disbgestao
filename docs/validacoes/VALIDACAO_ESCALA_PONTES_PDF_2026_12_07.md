# Escala: descanso contínuo e PDFs — 07/12/2026

## Mudança

- Algoritmo individual `escala-individual-7-rest-sequences`: evita acrescentar folgas em blocos de três descansos, usando feriados cadastrados e contexto anterior/futuro, sem reescrever esses calendários.
- Preserva ajustes manuais, grupos fixos, bloqueios, realizados e fechamentos obrigatórios; conflitos evitáveis permanecem pendências para revisão.
- Considera elegibilidade e capacidade da próxima semana antes de conceder sábado. Mantém a segunda folga em caso de metas incompatíveis e sinaliza os excedentes necessários.
- Sábados sem operação em configuração por unidade; 02/01/2027 adicionado somente à Matriz, preservando metas existentes e mantendo 26/12 aberto.
- PDFs semanal e mensal nas duas áreas: feriado amarelo e domingo azul, sem alterar contagens ou situações de trabalho.

## Banco

Migração criada pela CLI e aplicada como `20261207175337_escala_consecutive_rest_and_closed_saturdays.sql`. Reutiliza o envelope JSON validado, mantém consultas e comandos com autorização por unidade, revisões, idempotência e auditoria. Não reescreve históricos nem calendários existentes. Testes locais cobrem permissões, validação de datas, fronteiras não salvas, snapshots, indisponibilidade, salvamento e aprovação.

O cadastro do fechamento foi feito pelo comando autenticado `RULES_SAVE`, com teste transacional prévio e preservação das configurações existentes. Janeiro ainda não possuía escala salva; os calendários serão gerados/revisados pelo fluxo normal.

## Verificação

Testes de modelo cobrem sáb/dom/seg, feriados ativos/inativos/com operação, Natal, Ano-Novo, períodos mensais, duas folgas semanais, manuais conflitantes, excedentes de metas e os dois casos de antecipação da próxima semana. Testes de integração conferem contadores, arraste, configurações, rascunhos e PDF. Quatro PDFs foram renderizados e inspecionados (Entrega/Armazém × semanal/mensal), com contraste e legendas conferidos.

As consultas de segurança mantiveram somente as categorias de alertas preexistentes; as novas funções auxiliares têm execução revogada para acesso direto, autorização explícita nas operações e `search_path` definido.

Resultado final: 163 testes de modelo e 100 testes de integração/banco/PDF passaram. Build TypeScript/Vite e verificação de diff passaram. Edge validou 1440/390 px em temas claro/escuro, com metas, complemento do sábado, preservação manual e limpeza/recuperação; mais dois cenários de fechamento operacional conferiram adicionar/remover sábado, duas folgas e preservação de metas, sem erros de página. A consulta autenticada em produção confirmou os dois feriados fechados e seis dias adjacentes de dezembro ao abrir janeiro. Os contadores de segurança permaneceram em 13/10/77/188/1 para as cinco categorias previamente existentes.

Atualização de 08/12/2026: a permissão de exceder automaticamente metas úteis foi removida. Consulte VALIDACAO_ESCALA_LIMITES_2026_12_08.md para o comportamento atual e os ajustes por data aprovados pela gestão.
