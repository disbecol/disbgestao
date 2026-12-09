# Folgas da Entrega

Em Escala → Entrega → Configurações, **Folgas de segunda a sexta** informa quantos motoristas e ajudantes devem folgar em cada dia útil. É uma quantidade de folgas programadas, sem converter pelo total estático do cadastro. Campos vazios mantêm o automático de até um motorista e dois ajudantes; zero é aceito. As exceções por data também aceitam somente segunda a sexta.

Sábado e domingo não têm limite de quantidade de pessoas de folga. Desde 08/12/2026, metas legadas de QLP por sábado também são ignoradas pelo sorteio e pela validação. Domingo continua sendo descanso comum, e sábados explicitamente cadastrados sem operação permanecem fechados. As validações de descanso semanal e demais conflitos continuam próprias de cada pessoa; não impõem um limite de pessoas de folga no fim de semana.

O sábado continua complementar: quem recebe a folga semanal em dia útil fica escalado no sábado; os demais recebem a folga no sábado. Os grupos fixos mantêm sábado/domingo. Domingo é descanso de todos. Feriado útil sem operação não consome a folga semanal do revezamento e ignora a meta dessa data. Férias e afastamentos não contam como folga programada.

O gerador respeita as quantidades configuradas como limites da distribuição automática e usa o histórico de equilíbrio. Quando não há vagas suficientes para garantir a folga semanal sem formar três descansos programáveis seguidos, interrompe o novo sorteio e mantém o rascunho anterior. A mensagem identifica a semana, a função e quantas vagas faltam; revise as quantidades nos ajustes por data. Conflitos em ajustes manuais preservados continuam como pendências que bloqueiam a aprovação.

## Descanso consecutivo e feriados cadastrados

O sorteio não acrescenta uma folga que crie ou prolongue três dias seguidos de descanso. Considera domingos, feriados habilitados sem operação e os calendários vizinhos salvos ou os rascunhos locais válidos, inclusive na virada do ano. Feriados desativados, opcionais ou com operação não são tratados como fechamento. Férias e afastamentos não são contados como folga programada nessa regra.

Sábado/domingo/segunda e domingo/feriado de segunda/terça são exemplos de combinações bloqueadas. O gerador também verifica a semana seguinte antes de conceder um sábado quando a segunda é a única opção possível, considerando metas e trabalho manualmente preservado. Desde 08/12/2026, o sorteio não aumenta uma meta por conta própria para acomodar as folgas. A gestão deve registrar quantidades específicas para a semana afetada pelo feriado antes de concluir a nova distribuição. Não libera uma combinação proibida nem substitui o rascunho por um sorteio incompleto.

Domingos, fechamentos e sábados das equipes fixas continuam obrigatórios. Se esses próprios dias formarem um bloco de três ou mais descansos, o sorteio mantém o bloco e impede folgas extras nas extremidades. Ajustes manuais, dias bloqueados e realizados não são reescritos: sequências evitáveis ficam como pendência nominal com o intervalo de datas, também no servidor, bloqueando a aprovação.

## Sábados sem operação

Configurações permite cadastrar **Sábados sem operação**, separados dos feriados. Nessas semanas, sábado e domingo são as duas folgas normais, e as metas úteis ficam suspensas. O trabalho manual preservado nesse sábado gera pendência. Fechamentos não entram no saldo individual de privilégios. O cadastro usa `daily_staffing.closed_saturdays` e é compartilhado por unidade.

Na Matriz e na Filial, 02/01/2027 foi cadastrado sem operação por instrução da gestão. 26/12/2026 permanece operacional para adiantamento das rotas. O cadastro de feriados continua sendo a fonte dos feriados e da indicação de adiantamento no sábado anterior.

## Cores nos PDFs

Nos relatórios semanal e quadro mensal de Entrega e Armazém, folgas por feriado são amarelas e domingos sem feriado são azuis, com legendas próprias. Um feriado no domingo mantém o amarelo. Registros de trabalho e indisponibilidade conservam sua situação real.

O quadro mensal mostra somente semanas completas, de segunda a domingo. Acrescenta apenas os dias necessários do mês anterior para completar a primeira semana, e os dias do mês seguinte até o domingo da última. Não acrescenta uma semana anterior inteira. Na Entrega, os relatórios do sorteio de dezembro/2026 começam em 14/12 nas duas unidades; a última semana vai até 03/01 por contexto, sem somar janeiro aos totais do sorteio. O calendário continua mostrando os dias anteriores. Colunas externas têm cabeçalho distinto e data com mês; o total de folgas continua contando somente o mês selecionado. Os dias anteriores usam os registros salvos ou os rascunhos já carregados, sem inventar histórico. Dias futuros ainda ausentes podem receber uma prévia apenas para consulta, identificada por asterisco, sem gravação ou alteração dos calendários. Sem histórico ou configuração suficiente, mantém “Sem programação”. O PDF semanal utiliza o mesmo contexto para não deixar vazios os dias da virada.

## Novo sorteio e ajustes manuais

Novos sorteios preservam os remanejamentos manuais por pessoa, inclusive após salvar/reabrir. Também preservam fixos, bloqueios e realizações. As pessoas que não foram alteradas continuam participando do sorteio. Marcadores antigos de edição do dia inteiro são preservados por compatibilidade, pois não identificam individualmente as pessoas alteradas.

Na Entrega da Matriz e da Filial, o sorteio de dezembro de 2026 começa em 14/12 (semana de 14 a 20). Os registros de 01 a 13/12 ficam como estão e continuam sendo usados para verificar a transição entre semanas. A partir de janeiro de 2027, o sorteio abrange o mês inteiro.

## Limpar rascunho do mês

O botão no Calendário exige confirmação e remove a distribuição editável e seus ajustes locais, mantendo o mesmo mês, id e revisão de base. Cadastros, históricos, grupos fixos, dias bloqueados e registros realizados não são apagados. A limpeza vale para o usuário/unidade/mês e fica guardada neste aparelho; não exclui uma escala salva no servidor. Para recomeçar, sorteie novamente e salve a nova distribuição.

Até um novo sorteio, Salvar, imprimir e exportar a distribuição ficam indisponíveis. A recuperação da limpeza exige a mesma revisão do servidor. Atualizações de cadastro e feriados preservam essa intenção de limpeza. Desfazer alterações permite voltar à versão salva.

## Compatibilidade e acesso

`daily_staffing.mode = REST` identifica metas de folga. Registros legados sem modo, ou com AVAILABLE, mantêm seu significado de pessoas escaladas. O formulário converte esses valores para revisão e somente muda o modo ao salvar. A migração não reescreve configurações ou calendários existentes.

A validação do servidor aceita apenas dias úteis em REST e confere falta/excesso da meta com as mesmas regras do cliente. O marcador booleano de edição por pessoa é validado e preservado no salvamento. Permanecem as permissões ESCALA_CONFIG, ESCALA_MANAGE, ESCALA_VIEW e ESCALA_APPROVE, o isolamento por unidade, a revisão otimista e o reenvio idempotente.

### Conferência antes de salvar

No Calendário da Entrega e do Armazém, o botão **Ver resumo e relatórios** abre o resumo do rascunho em tela, inclusive os PDFs mensal e semanal. Não exige salvar nem aprovar o mês. A prévia identifica alterações não salvas; fechar a janela mantém a distribuição e os ajustes. A página Relatórios também recupera o rascunho local. Um rascunho limpo precisa de novo sorteio antes da conferência.

### Sugestão de ajuste por data no sorteio individual

Se os limites úteis não forem suficientes (por exemplo, na semana do Natal após remover as exceções), o calendário pode mostrar uma proposta por data e função. A tabela mostra o limite atual, o sugerido e a diferença em cada dia útil da semana afetada, inclusive onde não há mudança. A sugestão busca o menor pico de folgas por função e distribui o restante tão uniformemente quanto a disponibilidade permite, sem mudar a cobertura de sábado. O cálculo reaproveita as vagas normais e a elegibilidade do sorteio; se a distribuição não for viável ou se as regras continuarem em conflito, mantém o rascunho e informa o problema.

A prévia não grava nada. Um usuário com permissão para editar e configurar a escala pode clicar em **Aplicar ajuste e recalcular** para guardar somente essas exceções na unidade atual. A distribuição permanece como rascunho até **Salvar escala**. Os limites semanais recorrentes, as demais exceções, os ajustes manuais, os dias bloqueados e os registros realizados não são sobrescritos pela proposta.
