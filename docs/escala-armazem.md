# Escala de Armazém

Disponível em **Escala → Armazém**, com calendário, funcionários, configurações, relatórios e histórico. Usa os colaboradores e vínculos de unidade do Cadastro de Equipes, sem criar perfis de acesso. A escala da Entrega permanece independente.

## Planejamento automático

- O modo padrão é **Sorteio automático**. A imagem enviada é referência de turnos e coberturas; não é necessário preencher semanas de ciclo para gerar a escala.
- O conferente cujo turno principal é o primeiro turno tem folga fixa **segunda e domingo** e trabalha no sábado quando há operação. A regra segue o turno cadastrado, independentemente do nome do colaborador, tanto no automático quanto nos ciclos manuais. Bloqueios, realizações e remanejamentos preservados não são sobrescritos; trabalhar na segunda gera uma pendência no rascunho.
- O sistema organiza as coberturas dos conferentes e distribui o sábado dos empilhadores, a folga compensatória durante a semana e as coberturas de turno, usando os horários cadastrados e o histórico salvo. Alysson mantém sábado e domingo fixos conforme definido; essa opção pode ser alterada individualmente nas configurações.
- Ajudantes de armazém: turno noturno inicial de 19h às 4h, editável. Domingo mais uma folga de segunda a sábado, com distribuição semanal e equilíbrio de segundas e sábados usando o histórico salvo.
- A data inicial é escolhida pela gestão. Antes da segunda-feira cadastrada, o calendário mostra “Sem programação”. Se o mês aberto for anterior ao início, **Sortear escala** abre o mês inicial e gera o rascunho na semana correta.
- O modo **Usar ciclos manuais** mantém as matrizes editáveis da referência como alternativa. O sorteio automático considera o turno principal de cada pessoa, sem depender dessas matrizes.

## Operação

Escolha o início e revise os turnos principais em Configurações; use **Salvar e sortear escala** ou salve e use **Sortear escala** no Calendário. **Sortear novamente** refaz os três grupos. O rascunho gerado deve ser revisado e salvo para compartilhar; a geração não aprova nem publica o mês. Os sete dias da semana são exibidos juntos, inclusive na virada de mês, com opção mensal. Cada função abre e fecha separadamente e seu contador mostra as pessoas disponíveis. Disponíveis são verdes, folgas comuns vermelhas, domingos e feriados azuis.

Arrastar ou editar um nome altera somente a situação daquela pessoa no dia de destino, sem trocar com um colega. Registros fora do mês, dias bloqueados, realizados, domingos e feriados sem operação são protegidos. Rascunhos com pendências podem ser salvos; a aprovação exige resolver os erros verificados no servidor. O Armazém não configura QLP: considera todos os colaboradores conforme seus turnos, folgas, férias e afastamentos. O QLP da Entrega permanece independente.

Os horários são vinculados à data de entrada; saídas de madrugada recebem “+1 dia”. A validação usa os horários registrados, seus intervalos e os limites configurados para identificar jornadas longas, descanso curto entre turnos e menos de duas folgas semanais. O intervalo dos turnos diurnos de 06h–16h e 07h–17h foi confirmado como **12h–14h**, resultando em oito horas efetivas. As coberturas usam os turnos cadastrados, incluindo a entrada às 15h quando necessária para o descanso após o noturno. Quando uma folga coincide com feriado útil, a geração procura outro dia de folga. As horas mostradas são duração efetiva dos turnos, sem cálculo de folha, adicional ou conversão de hora noturna.

Configurações mostra início, turno principal e fins de semana fixos; os turnos detalhados e as regras avançadas ficam recolhidos. As matrizes de ciclos aparecem somente no modo manual. Rascunhos do modelo anterior são recalculados ao carregar, mantendo remanejamentos manuais, bloqueios e realizações. A nova versão abre a semana inicial cadastrada e exige salvar o rascunho revisado. Calendários aprovados permanecem protegidos. O modo automático usa os campos JSON das configurações existentes, sem nova migração ou redução das permissões e da autoria do histórico.

## PDFs para divulgação

Os relatórios de Entrega e Armazém oferecem **PDF para compartilhar**, com mês completo ou semana selecionada. O PDF usa A4 horizontal, nomes completos agrupados por função, sete dias lado a lado, legenda, revisão, situação de aprovação e páginas numeradas. No Armazém mostra disponibilidade e folgas, sem horários de entrada, saída ou intervalos; domingos e feriados de descanso são azuis. Usa a escala exibida, inclusive quando ainda está em rascunho, sem gravar dados ao exportar. Dias de outro mês não recebem disponibilidade inventada; os horários cadastrados continuam sendo usados internamente para planejar e validar a escala. Quadros maiores continuam em páginas adicionais com os mesmos cabeçalhos.

A opção adicional **Quadro mensal** coloca todos os dias do mês lado a lado em A3 horizontal. Mantém nomes agrupados por função, cores de situação, total de folgas por pessoa e contagem de disponíveis por dia. No Armazém, D identifica os disponíveis, sem códigos ou legendas de horários. Listas extensas continuam em páginas adicionais, repetindo os cabeçalhos. Os modelos A4 por semana continuam disponíveis.

Alterações de configuração não reescrevem horários históricos: cada calendário guarda a configuração usada. Novas gravações usam revisão otimista e identificador idempotente; ajustes mantêm responsável, justificativa e conteúdo anterior no histórico.

## Verificação

- Testes do motor: ciclos, folgas dos ajudantes, equilíbrio entre meses, madrugada, feriados, disponibilidade, remanejamento e proteção de registros.
- Testes React: leitura sem gravações, início indefinido, edição de horários, semana/mês, virada de mês, arrastar, permissões e recuperação de rascunho após conflito.
- Banco local com PostgreSQL/PGlite: permissões, unidade, RLS, validação dos dados, aprovação, bloqueio, histórico e reenvio idempotente.
- Revisão visual com navegador em tema claro/escuro e celular, usando dados fictícios.

Migrações: `20261127182813_escala_warehouse_schedules.sql` cria as tabelas e funções do Armazém; `20261127194737_warehouse_rest_and_breaks_fix.sql` corrige valores reconhecidos do primeiro modelo e retira a validação de QLP do Armazém. Não escolhem uma data inicial nem alteram calendários existentes.

As exportações Excel/CSV do Armazém mostram data, função, colaborador, situação e observação, sem colunas de turno e horário. A impressão do calendário também oculta os horários dos colaboradores.
