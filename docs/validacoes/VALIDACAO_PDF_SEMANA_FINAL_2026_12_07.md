# PDFs da Escala: última semana completa

O quadro mensal agora estende as colunas até o domingo da última semana, mantendo todos os dias do mês selecionado. Dezembro/2026 passa a mostrar até 03/01/2027. Colunas externas têm cabeçalho distinto e data com mês; o total “Folgas no mês” exclui os dias externos.

Entrega e Armazém priorizam calendários adjacentes salvos ou rascunhos já carregados. Dias ainda ausentes podem receber uma prévia calculada com o mês selecionado como referência, sem gravação e sem alterar o calendário de origem. Esses dias recebem asterisco e nota explícita. A falta de configuração suficiente conserva “Sem programação”. O modelo semanal também recebe esses dados para a semana da virada.

Verificação: TypeScript/Vite, 43 testes de interface de Entrega/Armazém e 19 testes de PDF passaram. Os testes incluem dezembro/janeiro, mês terminado no domingo, fevereiro bissexto, prioridades de dados salvos/manuais, sábado fechado, feriado, domingo, totais mensais, ausência de configuração, mês vazio e imutabilidade. Os PDFs mensal de dezembro, mensal de novembro (seis dias extras) e semanal de Armazém foram renderizados com Poppler e inspecionados: cabeçalhos, legendas, última semana e totais legíveis, sem cortes ou sobreposição. Os quadros atuais continuam em uma folha A3 horizontal; o semanal permanece A4 horizontal.
