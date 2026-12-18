# SPO — Indicadores de Vendas
- **RN:** use um login individual existente ou crie-o em Admin → Usuários. Atribua a unidade e a permissão **Meus indicadores** (padrão do perfil Vendedor). Em Vendas → SPO → Gerenciar indicadores, vincule esse login na unidade correta. Nenhuma conta é criada ou convidada automaticamente.
- **Gestão:** a permissão **Gerenciar indicadores** é independente da consulta individual e disponível para administradores. Conceda-a explicitamente somente a quem deve cadastrar e consultar os resultados dos RNs nas suas unidades.
- Cadastre o indicador por unidade, com o formato (número, percentual ou R$) e o sentido da meta. Selecione o RN e a competência; informe meta e realizado. O valor 0 é diferente de não haver lançamento. Para percentual, digite 85,5 para 85,5%.
- O gap é a distância desfavorável até a meta, nunca negativo; em percentuais, é expresso em pontos percentuais. A variação compara com o mês imediatamente anterior, sem preencher dados ausentes. A evolução mostra até seis competências.
- Alterações em resultados registram versão, autor, antes e depois. A consulta do RN é limitada ao próprio login e à unidade. Não há envio de convites, ranking coletivo, sincronização automática de planilhas ou dados disponíveis sem conexão.

## Navegação do RN

Abra **Vendas → SPO → Visão geral** para ver a situação dos indicadores. Cada indicador cadastrado para a unidade aparece automaticamente no menu SPO, mesmo se ainda estiver sem lançamento. Ao escolhê-lo, a tela mostra apenas aquele indicador: realizado, meta, gap e evolução. No celular, também é possível escolher o indicador no seletor da tela. Todos os valores continuam individuais.

## Validação e publicação
1. Execute `node --test tests/sales-kpi-database.test.mjs tests/sales-kpi-ui.test.mjs` a partir do repositório com as dependências instaladas.
2. Aplique a nova migração primeiro no ambiente de validação e teste um RN e uma conta de gestão em cada unidade, sem dados reais. Revise o acesso antes do rollout.
3. No lançamento aprovado, aplique a migração antes de publicar os arquivos web. O painel usa o login existente; as unidades e perfis reais devem ser conferidos no cadastro. O site web pode ser acessado pelo celular após publicação. Um APK instalado precisa receber o pacote Android atualizado para incluir o recurso.

## Lançamentos em lote

Em **Vendas → SPO → Gerenciar indicadores**, abra **Importar resultados em lote**.

1. Selecione a unidade e a competência no painel. **Baixar modelo Excel** gera um arquivo para aquela unidade, com logins dos RNs vinculados, uma coluna por indicador cadastrado, Data e Unidade. Ele não leva resultados já gravados.
2. Preencha uma linha por RN e competência. Use o login do RN, sobretudo se houver nomes iguais. Pode usar uma data do mês ou o próprio mês/ano. Informe apenas os valores realizados; campos vazios não apagam nada e zero é gravado.
3. Aceita Excel (.xlsx) e CSV UTF-8 (.csv). No Excel, use a aba Lançamentos ou a primeira aba se não houver uma com esse nome. Use cabeçalhos RN, Data e os nomes dos indicadores. Para CSV com decimais em vírgula, prefira o separador ponto e vírgula; se incluir Unidade, os valores devem bater com a unidade selecionada. Cole valores, não fórmulas. Indicadores percentuais aceitam, por exemplo, 3,5 e 3,5%, inclusive no formato percentual do Excel.
4. Clique **Conferir arquivo**. Corrija todas as pendências para habilitar a importação. Confira os valores anteriores, novos e metas antes de **Confirmar importação**. Limite de 3 MB e 1.000 valores por lote.
5. A importação não altera meta existente. Lançamentos novos podem ficar sem meta; use a tela de lançamento manual para acrescentá-la. A prévia não grava, e um conflito de revisão bloqueia todo o lote para evitar sobrescrever alterações recentes.

Somente quem tem permissão para gerenciar indicadores na unidade ativa pode baixar os logins e importar. RNs continuam vendo apenas seus próprios resultados. Aplicar as migrações do painel (individual, importação em lote e catálogo SPO) antes de publicar a atualização web.

## Diário e mensal

Na gestão e em Meus indicadores, **Mensal** usa a competência e exibe até seis meses; **Diário** usa a data exata e exibe os últimos sete dias até a data escolhida. Os resultados e metas são independentes. O painel não soma dias para criar o mês automaticamente, porque indicadores como percentuais exigem critérios próprios.

Selecione **Diário** antes de lançar ou importar resultados de um dia. Informe a Data completa no Excel ou CSV (por exemplo, 15/12/2026). É permitida uma linha por RN e dia, inclusive vários dias do mesmo mês. O modelo gerado indica a frequência na própria planilha para evitar importar um arquivo diário no modo mensal ou vice-versa. Arquivos mensais anteriores continuam aceitos no modo Mensal.

### Desvincular um RN

Em **Vendas → SPO → Gerenciar indicadores**, escolha a unidade e abra **Desvincular um RN**. Confira o login e confirme. O login e os resultados diários e mensais ficam preservados; o RN perde acesso ao SPO apenas nessa unidade. Se for vinculado novamente, volta a ter acesso ao histórico.

### Meta diária padrão do mês

Em **Gerenciar indicadores → Diário**, escolha uma data do mês e o RN. Abra **Meta diária padrão do mês**, selecione o indicador e use **Salvar para todo o mês**. A meta vale para cada dia do mês, inclusive dias ainda sem resultado. Uma meta específica já lançada para um dia tem prioridade. Para voltar ao padrão em um dia, deixe a meta específica em branco ao salvar seu resultado. Para retirar o padrão do mês, use **Remover meta padrão**. O valor realizado e a meta da visão Mensal não mudam.

### Detalhamento de Aderência por cliente: dois relatórios originais

1. Em **Vendas → SPO → Gerenciar indicadores → Dados por cliente · Aderência**, selecione o indicador cadastrado que receberá esse detalhe.
2. Vincule, por unidade, cada setor do relatório ao login correto de um RN já vinculado ao SPO. Não reaproveite um perfil de outra pessoa. Sem vínculo válido os PDVs ficam fora da visão do RN.
3. Envie o **Relatório BI por PDV (Coleta TTC e Execução)**, com a data da posição, e o **BEES Force**, com a Data Visita. Use arquivos completos, sem filtros de setor/PDV. Prefira CSV se a extração mensal em Excel ficar grande. Arquivos originais de BI, não a planilha gerencial com fórmulas.
4. Use **Conferir arquivo**, veja unidade, data, linhas lidas e registros sem RN, e confirme a cobertura antes de **Liberar para os RNs**. Reenviar a mesma fonte, unidade e data substitui só aquele recorte; a prévia não altera dados. Exporte BEES Force diariamente e renove o BI por PDV quando sair uma nova posição.
5. No indicador, o RN abre **Por cliente**. **Rota do dia** usa o dia habitual e o BEES Force na data selecionada, não confirma visita remarcada. **Minha carteira** usa só os PDVs do RN na posição publicada. O filtro não altera o placar do RN. Sem arquivo BEES Force não significa zero oportunidades.

O cruzamento usa unidade, PDV e setor. “Execução não validada” exige PDV já aderido, ainda não executado e tarefa TTC aberta e não validada, na data escolhida. Tarefas de menu/cardápio TTC, faixa externa precificada e cardápio físico são separadas; um PDV com várias tarefas conta uma vez. Tarefa aberta e não validada não significa que falta tirar a foto: confira no BEES Force se ela já foi enviada. Somente Aderência recebe esta fonte; os outros indicadores mantêm a aba Por cliente com “Sem fonte de detalhe” até que haja um relatório próprio.
