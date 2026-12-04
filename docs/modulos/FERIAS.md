# Férias na Escala

Escala → Férias → Planejamento anual organiza Entrega e Armazém a partir do Cadastro de Equipes, sem criar contas de acesso. A tela inicial abre 2027. O quadro por nome mostra os períodos no ano, os dias corridos, o estado planejado ou confirmado e permite filtrar pessoa, área, cargo e mês. Entrega alterna Motoristas/Ajudantes; Armazém alterna Conferentes/Empilhadores/Ajudantes de armazém. Outros cargos existentes mantêm uma opção própria. A exportação CSV acompanha os filtros; trocar o cargo não altera o dimensionamento geral da área.

## Dimensionamento da Entrega

A referência fornecida, **2027 - DIMENSIONAMENTO FROTA E QLP.xlsx**, foi analisada nas 13 abas, inclusive ocultas. Os 24 conjuntos de premissas mensais de Matriz e Filial foram carregados no banco por unidade. Não há necessidade de enviar novamente a planilha. Arquivo original, dados de funcionários e valores comerciais não são publicados como ativos do site.

As entradas editáveis são cerveja, NAB, marketplace, venda de balcão, dias úteis, produtividade, frota planejada, fator de ajudantes e reserva de motoristas. Volume para entrega é a soma das três categorias menos balcão. Volume diário divide esse valor pelos dias úteis. A frota por volume divide o volume diário pela produtividade; a referência utiliza 45 HL/veículo/dia, exceto novembro e dezembro da Filial, com 43,5.

A base **Volume** arredonda a frota necessária para cima. A alternativa **Planejada** utiliza a frota contratada informada. Motoristas necessários são frota escolhida mais reserva, arredondados para cima; ajudantes são essa necessidade antes do arredondamento multiplicada pelo fator, arredondados para cima. A comparação com a frota planejada permanece visível. O quadro usa pessoas ativas do cadastro atual, sem contar intermitentes como QLP fixo. Não substitui a validação diária de folgas semanais da Escala.

A margem desconta o pico simultâneo de férias planejadas/confirmadas e afastamentos por pessoa. Períodos em meses diferentes não são somados como se fossem simultâneos; o mesmo funcionário não é descontado duas vezes quando também possui uma indisponibilidade.

## Dimensionamento do Armazém

Dimensionamento alterna Entrega/Armazém. O Armazém possui uma referência independente: volume bruto de cerveja, NAB e marketplace, incluindo balcão, dias de operação e trabalho adicional em HL equivalentes. Recebimentos e transferências só devem entrar como adicional quando não estiverem contemplados na referência, para evitar dupla contagem. A base inicial usa o maior volume diário previsto e o quadro ativo por cargo; é uma **estimativa comparativa**, sem produtividade medida ou conversão presumida de paletes.

O índice de volume de cada mês divide HL/dia pela referência. A necessidade por cargo é o maior valor entre quadro de referência × índice, arredondado para cima, mínimo total e soma dos mínimos por turno. Os turnos principais vêm das configurações do Armazém; cada combinação cadastrada começa com mínimo de uma pessoa, editável. O gerador verifica a cobertura do turno de quem sai, além do total do cargo. Quando não houver substituto, informa a pendência em vez de deixar o turno sem cobertura.

Equipamentos são calculados separadamente: unidades de referência × índice de volume ÷ disponibilidade, arredondado para cima. A referência deve representar sua utilização ao longo dos turnos, sem somar novamente a mesma máquina por turno. A disponibilidade permite descontar manutenção/paradas. Isso expressa capacidade equivalente e não substitui levantamento técnico da operação ou operador habilitado. Foram registradas para Matriz/2027 as quantidades informadas pela gestão: duas empilhadeiras e quatro paleteiras; não se presumiu o tipo das paleteiras nem se replicaram esses estoques para a Filial.

## Geração automática

**Gerar férias automaticamente** abre uma prévia para Todas/Entrega/Armazém e períodos de 30, 20 ou 15 dias como hipótese de planejamento. O algoritmo busca janelas dentro do ano, com início de segunda a quarta e antecedência mínima de 30 dias, evita feriados e seus dois dias anteriores e prioriza períodos de menor volume. Cada dia usa o dimensionamento de seu próprio mês. Pessoas com menos janelas são avaliadas primeiro; conforme são alocadas, a capacidade é descontada dos próximos candidatos. É uma busca de janelas viáveis, sem promessa de solução ótima global.

Preserva férias existentes e desconta afastamentos, sem duplicar a mesma pessoa. Intermitentes, cargos sem dimensionamento, pessoas sem turno e quem não possui janela viável aparecem com o motivo. A geração não força todos a sair quando falta QLP, equipamento ou cobertura. Nenhum período aquisitivo, saldo efetivo, abono, aviso ou consentimento é inventado. A opção de 15/20 dias propõe apenas essa parcela; o RH deve completar e conferir o saldo.

A prévia não grava até **Salvar proposta como planejamento**. O lote aceita somente registros novos em DRAFT, com validação novamente no servidor, isolamento por unidade e transação atômica. Se qualquer item falhar, nenhum novo período do lote permanece. Alterar pessoas, premissas, feriados, férias ou afastamentos invalida a prévia. O reenvio após falha conserva a chave idempotente, evitando duplicações. A proposta é recuperável localmente por usuário/unidade/ano. A confirmação permanece individual e continua exigindo as informações do RH.

## Referência e divergências

Planilha de origem lista as abas analisadas, notas de conferência, indicações mensais e células de referência com as fórmulas disponíveis. Os blocos laterais de QLP diferem da linha de frota contratada em seis meses da Matriz e em janeiro da Filial. A linha de frota contratada foi preservada como entrada identificada, e o cálculo por volume permanece independente. As 24 referências `#REF!` de uma aba auxiliar não alimentam este módulo.

As 26 indicações de nomes nas abas de férias da Matriz não têm datas completas. Elas foram mantidas como referência, sem associar automaticamente apelidos a funcionários, inventar períodos ou transferir os nomes para a Filial. Nenhuma férias real foi criada nessa carga inicial.

## Cadastro e confirmação

Planejamentos podem ser salvos antes da confirmação das informações do RH. Para confirmar, o servidor confere sobreposição, período aquisitivo, dias de direito, abono, parcelas, concordância com fracionamento, aviso entregue, início e prazo concessivo. A referência é a [CLT, arts. 130–135](https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm#art130). O sistema registra a data de um aviso já entregue; não comunica o funcionário nem substitui a folha ou o cadastro do RH.

Somente férias confirmadas criam indisponibilidade na Escala. Entrega e Armazém consideram os períodos nos próximos sorteios. Rascunhos de escala já existentes devem ser revisados; o módulo não reescreve calendários aprovados, bloqueios ou realizações. Cancelamentos preservam o registro e liberam o período quando a escala não está protegida. As indisponibilidades vinculadas às férias não podem ser desvinculadas pelas telas antigas: a alteração deve passar por Férias.

Consulta usa ESCALA_VIEW; organização, ESCALA_MANAGE; confirmação, ESCALA_APPROVE; dimensionamento, ESCALA_CONFIG. O banco usa RLS por unidade, funções públicas invocadoras, implementação privada, revisão otimista, identificador idempotente e auditoria. Escrita direta e acesso anônimo são recusados. O formulário preserva o preenchimento na falha de rede e recupera um rascunho local por usuário, unidade e ano.

## Validação

Os cálculos de volume líquido e dimensionamento foram reconciliados com os resultados armazenados da planilha nos 24 meses/unidades. Testes cobrem limites e arredondamento, pico simultâneo, virada de ano, cadastro ativo, ausência de duplicação, isolamento, permissões, revisão, reenvio, aprovação protegida e integração de férias no gerador do Armazém. Conferência no Edge em temas claro e escuro, 1600 e 390 px, inclui filtros, recuperação real do formulário, falha de salvamento, reenvio e edição de premissas.
