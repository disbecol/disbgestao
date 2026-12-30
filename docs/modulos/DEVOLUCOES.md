# Devoluções

## Tempo insuficiente

- A aba **Tempo insuficiente** lista as devoluções dos códigos 45 e 87, incluindo registros antigos identificados apenas pelo texto e o motivo corrigido após auditoria. Selecione uma unidade autorizada e um período de até 366 dias.
- Cada linha representa cliente, mapa e dia. Abra o histórico para consultar outras devoluções pelo mesmo motivo na unidade, inclusive antes do período escolhido, em páginas de 50. Outras ocorrências no mesmo dia aparecem sem presumir sua ordem. O histórico contém apenas o que ainda está disponível na base importada.
- É necessário aplicar no Supabase a migração `supabase/migrations/20261221160000_returns_insufficient_time.sql` depois da migração de correção de motivos. A consulta exige `RETURNS_VIEW` e acesso à unidade.

## Correção do motivo após a auditoria

- Em **Devoluções auditadas**, abra **Detalhes** de uma devolução auditada e selecione o código e o motivo corrigidos. A correção vale para todas as notas da mesma unidade, cliente, mapa e dia; outras devoluções do cliente não mudam.
- A lista é carregada do catálogo de motivos da unidade. Se não puder ser carregada por completo, os detalhes informam o erro; feche-os e clique em **Atualizar** para tentar novamente.
- O código e o motivo do 03.02.24 permanecem preservados e visíveis. O motivo corrigido e o responsável cadastrado para seu código passam a valer nos indicadores e nas recorrências. A correção pode alterar a elegibilidade para penalidade; o sistema recalcula as ocorrências seguindo as regras existentes.
- A alteração exige `RETURNS_EDIT`, registra autoria e histórico e protege contra edições concorrentes. Também é possível corrigir auditorias antigas cujas notas ainda estejam disponíveis.
- Antes de usar, aplique no Supabase a migração incremental `supabase/migrations/20261221133000_returns_corrected_reason.sql`. Ela não altera a planilha nem os registros fiscais importados.

## Organização e conferência do Monitoramento

- A navegação está agrupada em Operação (Monitoramento, Devoluções auditadas e reincidentes), Análises (Acompanhamentos), Apoio diário (Prioridades por motorista), Dados e metas e Outros.
- Em Monitoramento, **Conferência no relatório** compara unidade, data da ocorrência, código do cliente e mapa com o relatório 03.02.24. “Encontrada no relatório” confirma somente que há uma linha correspondente; não valida a justificativa nem altera a auditoria. “Sem correspondência” pode indicar que a planilha ainda não foi atualizada ou que data, código ou mapa não coincidem.
- Ao abrir uma auditoria, se a tratativa do motorista estiver vazia, o formulário reaproveita a tratativa salva no Monitoramento para a mesma devolução (unidade, data, cliente e mapa). Uma tratativa já registrada na auditoria tem prioridade e não é substituída; a cópia pode ser editada antes de salvar.
- Tratativas importadas são exibidas como **Tratativa do motorista** na auditoria, separadas do motivo e do relato do cliente. Um campo de motivo vazio não oculta mais a tratativa registrada.
- Em **Devoluções reincidentes**, o período escolhido filtra as ocorrências consultadas (até 366 dias); não altera a janela fixa de 60 dias usada para calcular penalidades. **Ver** exibe a tratativa atual e as anteriores; **Histórico** reúne as tratativas auditadas e o histórico de bloqueios.
- O prazo de bloqueio começa no dia seguinte à última devolução válida, independentemente do momento da confirmação no sistema comercial. Exemplo: devolução dia 19, contagem de sete dias de 20 a 26 e liberação a partir do dia 27. A migração recalcula os bloqueios em andamento; os vencidos passam para **Liberar**, sem realizar a liberação no sistema comercial.
- Aplique a migração `supabase/migrations/20261230103000_returns_penalty_rolling_window.sql` antes de disponibilizar a nova interface. Ela recalcula imediatamente os bloqueios em andamento e pendentes de liberação conforme as ocorrências válidas da janela móvel, incluindo o dia de 60 dias atrás. A quantidade, a regra da unidade e a data da última ocorrência determinam o prazo; o cálculo também muda quando uma ocorrência sai da janela, é corrigida ou descartada, ou quando a regra é alterada. Com menos de duas ocorrências válidas, o status passa a **Liberar**. Se o prazo voltar a estar vigente antes da confirmação de liberação, o status volta a **Bloqueado**.
- A tela mantém bloqueios em andamento e liberações pendentes visíveis mesmo quando não há ocorrências no período filtrado. A coluna do período inclui todas as devoluções consultadas; a penalidade mostra separadamente as ocorrências válidas nos 60 dias. Alterações automáticas registram histórico, mas não bloqueiam nem liberam o cliente no sistema comercial. Após a confirmação manual da liberação, uma devolução válida em data posterior pode iniciar novo ciclo considerando toda a janela de 60 dias.
- A aba **Matriz de punição de vendedores** está oculta na navegação enquanto o controle é feito pela planilha. A tela e os registros existentes não foram removidos.

## Prioridades da Matriz pelo Google Planilhas

- A guia `prioridades - matriz` (gid `641675492`) passa a ser a origem da lista de prioridades. Ela exige `DATA`, `COD`, `NOME`, `CIDADE`, `VENDEDOR`, `VALOR PEDIDO`, `DIA DE VISITA`, `FORA DE ROTA?`, `CLIENTE FOCO?` e `MOTIVO PRIORIDADE`.
- A migração incremental `supabase/93_returns_google_priorities.sql` deve ser aplicada depois das migrações 91 e 92. A sincronização usa a mesma leitura e publicação atômica das demais bases, preservando a última publicação válida quando houver falha.
- DATA + COD identificam uma prioridade. Linhas com DATA/COD ausente ou inválido, inclusive erros `#N/D` nesses campos, e linhas duplicadas são ignoradas; a tela **Bases do Google** informa a quantidade ignorada. Erros em campos textuais opcionais permanecem como aparecem na origem; valor e indicadores inválidos ficam sem valor.
- A Filial não tem guia de prioridades. **Prioridades por motorista** continua disponível, mas sem itens para a Filial; para a Matriz cruza prioridade, pedido e jornada por unidade, data e cliente.
- A impressão para o motorista contém somente código do PDV, nome do PDV e mapa, agrupados pelo motorista. Itens pendentes de confirmação ficam visíveis no sistema, mas não são impressos.
- O antigo cadastro **Prioridades do dia** foi removido da navegação. Dados salvos anteriormente na tabela de prioridades não são apagados, mas deixam de ser a origem consultada. Não há envio automático ao motorista.

## Atualização 1.7.93 — cadastro de clientes e novos clientes

- Configurações > Bases e importações > CLIENTES aceita o relatório PY050094 em CSV Windows-1252 e o formato anterior de referências. Filial 1/0001 corresponde a Caicó (Matriz Caicó); 6/0006 corresponde a Pau dos Ferros (Filial Pau dos Ferros). Outras filiais são ignoradas e contadas na prévia.
- A prévia valida todos os clientes antes de gravar. Nome Fantasia vazio ou com caracteres inválidos usa uma Razão Social válida, com aviso. Dados divergentes no mesmo código/filial impedem a importação. Documentos, telefones e os demais dados do relatório não são enviados.
- A gravação usa uma única transação, controlada por ADMIN_BASES e pelas unidades do usuário. Chave código + filial, preservando IDs, coordenadas e contatos. Atualiza nome, cidade e data de cadastro; dados ausentes não apagam cidade/data já conhecidas. Clientes ausentes do arquivo permanecem no banco.
- Data de Cadastro é lida pelo cabeçalho (coluna AF do relatório fornecido) e armazenada em registration_date.
- O relatório de clientes 01.05.07.04.02 / PY050094 fornece o vendedor pelo cabeçalho **Setor VDE**. A importação normaliza os zeros à esquerda e salva `customers.seller_code`, inclusive para a filial 6. Setor VDI não é usado como substituto.
- Os nomes vêm da aba **Base** da planilha Disb Gestão: grupos Matriz e Filial, cada um com código e nome em colunas vizinhas. A leitura usa os cabeçalhos do GViz, atualiza a cada dois minutos e mantém uma cópia por usuário para falhas de conexão. O catálogo de clientes da mesma unidade tem prioridade sobre os vendedores antigos dos pedidos nas telas, filtros, rankings e exportações. Identidades de autores continuam preservadas.
- A migração `20261204140835_customer_seller_catalog.sql` adiciona o código sem alterar IDs ou históricos; importações antigas sem a coluna preservam o vendedor existente. O preenchimento inicial atualizou somente esse vínculo para os 3.442 clientes presentes no relatório já disponível (2.160 Matriz e 1.282 Filial). Os outros 88 clientes permanecem cadastrados. Códigos não relacionados na Base são sinalizados como vendedor não cadastrado, sem inventar nomes.
- Nova aba Clientes novos em Acompanhamentos: considera de 0 a 60 dias entre cadastro e a data operacional da devolução (operation_date), mantendo os filtros e a regra cliente + mapa + dia. É uma avaliação histórica, sem usar a data atual do aparelho. Cadastro ausente ou posterior à ocorrência fica não classificado e é informado separadamente.
- Nenhum arquivo de clientes ou dado pessoal real é publicado no código. O arquivo fornecido foi apenas validado localmente; a gravação dos clientes ocorre quando o usuário confirma o upload na tela.
- Validação final: 388 testes passaram, zero falhas. Cobertura de CSV Windows-1252, filiais, prévia/upload, transação sem gravação parcial, preservação de IDs/GPS/contatos e limite inclusivo de 60 dias. Conferência visual no navegador indisponível neste ambiente.


## Atualização 1.7.92 — notas consolidadas e devolução parcial

- A janela de ocorrências do cliente utiliza a largura disponível, até 1800 px. Valores e datas não se quebram, nomes mantêm palavras completas e telas pequenas permitem rolagem da tabela.
- Cliente + mapa + data define uma devolução. As notas desse grupo somam valor e HL e aparecem juntas no Painel, nas maiores devoluções, no detalhe da Recorrência e no CSV. Os registros fiscais originais são preservados. Mapas ou dias distintos continuam sendo grupos distintos.
- Novo status PARCIAL, exibido como Devolução parcial no cadastro, na lista e nos filtros. Deve ser escolhido quando o cliente devolve parte das notas do pedido e fica com pelo menos uma. A classificação é manual; o sistema não presume aceite de notas ausentes na importação.
- Devoluções parciais têm contador próprio. Entram nos casos encerrados para o denominador da taxa de reversão; somente REVERTIDO entra no numerador de reversão integral. Valor/HL dos relatórios continuam somando as notas efetivamente devolvidas.
- A migração de status preserva as permissões, a revisão otimista, a autoria e o histórico. Conferência de produção: regra da tabela e função aceitam PARCIAL, RLS habilitado e execução anônima bloqueada; verificador de segurança sem novos avisos. Nenhuma devolução real foi usada em testes.
- Validação final: 376 testes passaram, zero falhas. Regras de largura e quebra de texto conferidas em 390, 1440 e 1920 px, nos dois temas; a inspeção visual no navegador falhou na inicialização do ambiente.
- Migração local alinhada à versão registrada em produção: supabase/migrations/20261117181315_returns_partial_status.sql.


## Atualização 1.7.91 — cadastro, monitoramento e clientes

- Cadastro/edição identifica campos manuais em âmbar e campos preenchidos pela busca em azul, com etiquetas e legenda. As cores têm contraste nos temas claro e escuro. Campos automáticos continuam permitindo correções.
- O status pode ser alterado na própria lista por usuários com RETURNS_EDIT. A mesma função de gravação registra autor, horário e histórico; a revisão atual impede sobrescrita concorrente. Falhas recarregam a decisão do servidor. Editar e Histórico ficam alinhados na coluna Ações. Não há nova migração de banco.
- Análise por clientes é a sexta aba de Acompanhamentos. Agrupa pelo código do PDV, mesmo quando clientes distintos têm o mesmo nome, com valor, HL, devoluções, dias e participação, além dos rankings e exportação CSV. Notas do mesmo cliente/mapa/dia não multiplicam a contagem de devoluções.
- Análise de motivos não repete a tabela Devoluções do período.
- Recorrência obedece ao período e demais filtros selecionados, sem limite fixo de 30 dias. O botão Ver abre apenas as ocorrências do cliente escolhido; a lista completa de ocorrências não ocupa mais a página principal.
- Validação funcional por DOM e testes de contraste CSS nos temas claro e escuro; não houve conferência visual no navegador neste ambiente. Nenhum registro real foi alterado para testes.
- Validação final: 373 testes passaram, zero falhas, incluindo contraste dos campos, permissões e concorrência na troca de status, somas por cliente e filtros/detalhamento individual da Recorrência.


## Atualização 1.7.90 — cidades, motivos e Metas

- A cidade ignora códigos de localização do pedido quando há um nome válido no cadastro. Para PDVs ainda sem cadastro, um código só é convertido quando há uma única cidade correspondente entre os clientes da mesma unidade. Nenhum código é traduzido por suposição e nenhuma base é alterada.
- Filtros e rankings agrupam variações de caixa, acentos e pontuação. Motivos conhecidos usam um nome único, incluindo a correção Cliente Canelou → Cliente cancelou. Textos originais das auditorias permanecem armazenados. Motivos com significado diferente não são aproximados automaticamente.
- Evolução diária e gráficos omitem dias com PDVs/HL em rota zerados e sem devoluções. Devoluções sem rota continuam visíveis para não ocultar inconsistências.
- Análise por cidade não repete a lista Devoluções do período. QLP contém Motoristas e Ajudantes, sem DROP ou a lista de notas repetida.
- Entrega > Devoluções > Metas possui seleção de mês e configuração dos percentuais por unidade. O Resumo não contém mais a configuração. Consulta e edição mantêm as permissões existentes (RETURNS_VIEW e RETURNS_EDIT); salvar usa a mesma função de metas, com registro de autoria e horário.
- Migração de nomes gerada pelo CLI oficial e alinhada à versão registrada pelo MCP em supabase/migrations/20261117170852_returns_city_names.sql, aplicada no projeto de produção em 17/11/2026. Apenas funções de leitura foram alteradas. MAPAS e as bases de negócio permanecem preservadas.
- Verificação de produção: todas as cidades das devoluções retornaram nomes, sem códigos nem nomes pendentes. Helper interno bloqueado para acesso anônimo e clientes; avisos do verificador de segurança permaneceram iguais aos anteriores. Suíte completa: 367 testes passaram, zero falhas. A interface foi validada por DOM/CSS; a conferência visual em navegador não estava disponível neste ambiente.


## Atualização 1.7.89 — Google Planilhas e Acompanhamentos

- Acompanhamentos reúne Resumo, Painel de devoluções, Análise por cidade, Análise por QLP e Análise de motivos em cinco abas horizontais. Recorrência e Devolução auditada continuam acessíveis separadamente. Os filtros de período são compartilhados entre as cinco visões.
- As quatro bases têm abas próprias para MATRIZ e FILIAL na mesma planilha do Google. A antiga 17.03 vazia foi identificada como 17.03 - MATRIZ; MAPAS e SYNC_MAPAS_LOG não receberam alterações de conteúdo ou formatação.
- Bases do Google substitui a importação por arquivo na interface. A leitura usa valores brutos do Google (inclusive datas), evitando interpretar o formato visual como dado. PEDIDOS permite informar cidade e vendedor junto da nota.
- Perfis com RETURNS_IMPORT e RETURNS_VIEW verificam as bases ao abrir o módulo, ao voltar à tela e a cada dois minutos enquanto a área estiver aberta. Não há agendamento quando o aplicativo está fechado. Outros perfis consultam os dados já sincronizados e continuam recebendo a auditoria em tempo real.
- Migração 88: uma única atualização por unidade, com prazo renovável; as bases validadas são publicadas juntas. Uma falha preserva todas as versões anteriores. Abas vazias não apagam dados. Uma edição válida substitui as linhas da mesma origem nos meses presentes na planilha; períodos anteriores e importações antigas de outras origens são preservados.
- Para o 17.03 diário, preencher DATA, PDVS EM ROTA e HL EM ROTA. Para o relatório original, manter seu cabeçalho na primeira linha e informar MES_REFERENCIA em AZ1 e 01/mm/aaaa em AZ2 quando o próprio relatório não contiver datas do mês.
- As auditorias, suas tratativas, os status e o histórico de alterações permanecem no banco. A sincronização das bases não modifica essas decisões.
- Migração 88 aplicada no projeto de produção em 17/11/2026, versão 20261117134509. RLS habilitado, escrita direta bloqueada e funções sem execução anônima. Nenhuma nota ou auditoria de teste foi criada. As oito abas foram conferidas pela API e pela mesma leitura JSON usada pelo aplicativo; estavam vazias, prontas para preenchimento.
- Validação da interface por DOM e CSS em temas claro/escuro e largura de celular. A atualização periódica preserva o formulário e os filtros em digitação. A conferência visual em navegador nesta atualização ficou indisponível por falha de inicialização do ambiente de automação.
- Suíte completa final: 358 testes passaram, zero falhas. Cobertura inclui a atualização atômica das bases, isolamento por unidade, preservação de períodos anteriores, alteração de origem, concorrência, interrupção da leitura e navegação pelas cinco abas.

| Base | Matriz | Filial |
| --- | --- | --- |
| Devoluções | 03.02.24 - MATRIZ (17030001) | 03.02.24 - FILIAL (17030005) |
| Pedidos | PEDIDOS - MATRIZ (17030002) | PEDIDOS - FILIAL (17030006) |
| Equipe | BASE JORNADA LIQ - MATRIZ (17030003) | BASE JORNADA LIQ - FILIAL (17030007) |
| Rota | 17.03 - MATRIZ (1816877762) | 17.03 - FILIAL (17030008) |

As seções seguintes registram a implantação inicial 1.7.88. A rotina de atualização por Google Planilhas descrita acima é a interface vigente a partir de 1.7.89.

Entrega > Devoluções reúne importação, seis visões da planilha e o acompanhamento de devoluções auditadas. A edição continua disponível depois do cadastro. A base MAPAS da conferência não deve ser alterada.

## Fontes e recortes

- Relatório 03.02.24: somente F:Y. A:E são cálculos auxiliares e não entram na importação. Campos: mapa, data de operação, UNB da nota, nota, série, UNB do cliente, código, nome, telefone, área, setor, placa, valor devolvido, volume em HL, data da devolução, código e descrição do motivo, origem do pedido, usuário e hora.
- BASE JORNADA LIQ ou a base MAPAS existente: data, mapa, motorista e dois ajudantes. Serve de associação por unidade + mapa + data, sem editar a origem.
- Planilha de monitoramento: base 030237-MAP CLI MOT, separada por Matriz/Filial, para identificar pedidos por cliente e data, nota e valor total do pedido. Serve de consulta; não substitui o relatório de devoluções. Mais de um mapa para o mesmo cliente/data exige escolha explícita.
- Aba 17.03: criada pelo usuário em 17/11/2026 na planilha indicada, gid 1816877762. Leitura somente dessa aba; MAPAS permanece intacta. Aceita a tabela DATA / PDVS EM ROTA / HL EM ROTA / UNIDADE ou o relatório original, com os indicadores 697 (PDVs com entrega) e 563 (HL de saída), por filial e colunas Dia 01…31. Nesse segundo formato o operador informa o mês. A aba 17.03 não substitui o relatório principal de devoluções.
- Cadastros existentes: cidade, nome e vendedor do cliente, respeitando a unidade.

Conferência somente de leitura no banco de produção em 17/11/2026: clientes e MAPAS não possuem coluna `unit`. Clientes são associados por código + revenda (Caicó / Pau dos Ferros). MAPAS só fornece equipe quando existe uma nota/pedido importado da unidade para aquele mapa/data, a referência é única e não há colisão com registros de outra unidade. Caso contrário, a equipe deve ser informada ou importada em BASE JORNADA LIQ, sem preencher um colaborador por suposição.

Os arquivos de referência e suas extrações ficam somente em `tmp/returns-sources/`, ignorado pelo Git. Nenhum dado real de clientes ou colaboradores é publicado no código.

## Visões de referência

| Aba azul | Conteúdo |
| --- | --- |
| RESUMO | Totais, devolução diária, percentuais PDV/HL sobre rota, metas, vendedores, dias da semana e maiores devoluções. |
| PAINEL DEVOLUÇÕES | Lista por período com data, mapa, PDV, cliente, cidade, valor, HL, motivo, vendedor e tratativa. |
| ANÁLISE POR CIDADE | Quantidade, valor, HL, participação, top cidades e detalhe da cidade selecionada. |
| ANÁLISE POR QLP | Motoristas, ajudantes e DROP, com quantidade, HL e valor. |
| RECORRÊNCIA | Clientes com ocorrências em mais de um dia no período e filtros selecionados; detalhe individual pelo botão Ver. |
| ANÁLISE MOTIVOS | Quantidade, valor, HL e participação por motivo, maiores devoluções por motivo. |

Acrescentar os indicadores do acompanhamento: aguardando repasse, devolvido, revertido, reversão sobre casos encerrados e sobre o total, comparação de motivos do motorista e do cliente. Não inferir reversão pela ausência no relatório importado.

## Regras de consistência

- Unidades e permissões são validadas no servidor, além da interface.
- Importação tem prévia e validação; nova importação não duplica notas nem altera justificativas e decisões manuais.
- Valores são acumulados em centavos; porcentagens usam totais do período, não a média de percentuais diários. Denominador ausente não vira zero.
- PDVs são contados por cliente + data + mapa, sem multiplicar por número de notas.
- Registro auditado mantém motivo do motorista, tratativa e motivo/justificativa do cliente. O status interno permanece salvo para compatibilidade dos indicadores, mas não é exibido nem editável: os registros desta área já são devoluções realizadas.
- Edição usa revisão otimista. Uma alteração concorrente preserva o formulário local e exige recarregar o registro antes de salvar.
- Cada alteração registra autor, data e valores anteriores/novos. Não há exclusão física na interface.
- Realtime por unidade, atualização ao voltar à tela e consulta periódica de recuperação. A tela informa conexão e atualização pendente.

## Implementação e publicação

1. Análise estrutural das duas planilhas concluída; seis abas azuis identificadas.
2. Correções visuais de permissões e disponibilidade de módulos incluídas na camada de aparência.
3. Domínio/importadores em `src/devolucoes/returns.js`, leitor seletivo XLSX em `src/devolucoes/returns-file.js`, interface em `src/devolucoes/returns-ui.js` e estilos em `src/devolucoes/returns.css`. Todos são empacotados para web e Android.
4. Migração 87 preparada e testada em PostgreSQL local (PGlite): acessos por unidade, bloqueio de escrita direta, importação em lotes com publicação atômica, revisão otimista, idempotência e histórico de alterações. Nenhum dado de exemplo foi inserido em produção.
5. Interface conferida no navegador com dados fictícios, incluindo formulário preservado durante atualização, temas e largura de celular. Capturas ficam em `tmp/`.
6. A migração 87 foi aplicada no projeto Disb Gestão em 17/11/2026. Conferência em produção: RLS habilitado nas tabelas; acesso anônimo e escrita direta bloqueados; helper interno não exposto; módulo ativo, três permissões iniciais somente para ADMIN. Zero notas ou auditorias de teste criadas. Ela cria as permissões RETURNS_VIEW / RETURNS_EDIT / RETURNS_IMPORT, inicialmente para ADMIN; outros colaboradores devem recebê-las pelo cadastro de usuários, junto das unidades autorizadas. Consultar devoluções é necessário para abrir o módulo.

## Uso

1. Em Entrega > Devoluções > Bases do Google, conferir a unidade e abrir a aba correspondente. Em 03.02.24, colar os dados de F:Y em A:T, abaixo do cabeçalho. As quatro abas de cada unidade têm cabeçalhos e instruções próprios.
2. Preencher PEDIDOS para a busca por cliente/data, incluindo cidade e vendedor quando disponíveis. BASE JORNADA LIQ associa motorista e ajudantes por mapa/data. O fallback para MAPAS continua somente de leitura e exige referência inequívoca da unidade.
3. Preencher 17.03 com totais diários ou o relatório original e o mês de referência. Com a área Devoluções aberta por um perfil autorizado a atualizar bases, aguardar a verificação automática ou clicar em “Atualizar bases agora”. Erros são exibidos por aba e preservam a última base válida. Não há importação por arquivo na interface vigente.
4. No Monitoramento, selecionar um motivo pergunta se deseja inserir a justificativa padrão correspondente; o texto pode ser editado e, ao recusar, o relato atual é preservado. Em Devoluções auditadas, importar as tratativas ou cadastrar uma auditoria para uma devolução existente; buscar cliente/data e escolher o mapa quando houver mais de um. Editar e Histórico permanecem disponíveis após salvar, sem controle de status.

As bases do Google substituem suas próprias linhas nos meses recebidos, preservando períodos anteriores e dados de outras origens. Abas totalmente vazias não excluem dados. As importações antigas por arquivo permanecem preservadas. Percentuais por rota usam a base diária da unidade e são suspensos ao filtrar cidade, motorista, motivo ou pesquisa. Metas são configuradas por mês, sem assumir as metas de novembro para outros meses.
# Status do Monitoramento — 08/12/2026

O Monitoramento exige escolher manualmente um status ao cadastrar ou editar o apontamento. A lista geral tem uma coluna **Status**, com alteração direta para quem possui RETURNS_EDIT. Cores: Em tratamento azul; Aguardando repasse roxo; Devolvido vermelho; Devolvido parcial amarelo; Revertido verde. Consulta mostra a classificação sem conceder edição.

O status operacional é independente de “Encontrada no relatório”. Os registros antigos sem classificação permanecem como “Selecionar status”, sem inferência a partir da planilha. A busca de pedidos e as atualizações de dados preservam a escolha manual. Mudanças diretas alteram apenas o status, com revisão, autoria, auditoria e operação idempotente; falhas mantêm o valor anterior e permitem nova tentativa. As migrações não reclassificam registros antigos.

### Consulta de reincidências por período

A migração 20261208112457_returns_penalty_period_snapshot.sql disponibiliza a consulta do período selecionado, preservando as tratativas atuais e históricas. A API pública usa uma fachada invoker e a implementação privada verifica permissão e unidade. A consulta não muda as penalidades e não permite execução anônima. O aviso antigo de migração 87 foi substituído por uma indicação específica dessa consulta.

### Valor do pedido no Monitoramento

A lista mostra **Valor do pedido** logo após o cliente. O valor é consultado na base ORDERS por unidade, data, cliente e mapa, somando as notas do pedido correspondente. É um dado automático, atualizado com a base e disponível também para apontamentos antigos; não é gravado na informação manual nem inferido a partir do valor devolvido ou de outro mapa. Zero é exibido como R$ 0,00 e a ausência de base como Não informado.
