# Monitoramento: status obrigatório e edição pela lista

Restauradas cinco classificações manuais, com cores específicas em temas claro e escuro. A coluna Status permite alteração direta sem editar os demais campos. O formulário exige escolha e preserva o valor durante busca de pedido e atualização periódica. Os 19 registros antigos sem status permanecem sem classificação.

Migração `20261208110636_returns_monitoring_manual_status.sql`, criada pela CLI e alinhada ao registro do servidor: valida status em novos salvamentos e cria endpoint público invoker com implementação privada guardada por RETURNS_VIEW/RETURNS_EDIT e unidade. A alteração mantém revisão otimista, idempotência e auditoria, sem modificar casos auditados ou a correspondência com relatórios.

94 testes de interface e banco passaram. O Edge validou 1440/390 px, claro/escuro: seleção obrigatória, cores reais calculadas, edição direta, preservação na busca, falha de conexão, nova tentativa e perfil de consulta. Nenhum erro de página. Teste autenticado transacional em produção comprovou cadastro, alteração de status, preservação da tratativa e repetição idempotente, com rollback completo.

# Escala: limites somente em dias úteis

Migração `20261208110643_escala_weekday_limits_only.sql`: metas de sábado de configurações antigas deixam de limitar as folgas. Preserva domingo de descanso, sábados fechados e metas de segunda a sexta. Quatro testes de configuração e 14 de banco passaram. A verificação em produção confirmou sábado legado sem meta. Build TypeScript/Vite passou; os testes finais de Devoluções, Monitoramento e banco da Escala totalizaram 132 aprovações. Os contadores de segurança permaneceram iguais à base anterior (13/10/77/188/1).

# Filial: investigação do salvamento

Na Filial Pau dos Ferros, dezembro/2026 possui rascunho individual salvo, revisão 4. Foram testados o reenvio desse rascunho e um novo sorteio de 31 dias/25 pessoas com os dados atuais da unidade: ambos salvaram dentro de transações revertidas, incluindo pendências RULES_REVIEW e REST_CAPACITY. Nenhuma distribuição ou configuração real foi sobrescrita. A mensagem apresentada no navegador foi solicitada para diagnosticar a falha específica relatada.

Conferida também a queda de conexão depois da confirmação do servidor: a resposta confirmada atualiza o registro exibido antes da recarga, preservando o status salvo quando a consulta seguinte falha. O teste adicional passou junto aos 59 testes da interface de Devoluções.
