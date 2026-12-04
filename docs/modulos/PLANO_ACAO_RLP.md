# Plano de ação — aba RLP

## Objetivo

Criar uma área para preparar a apresentação semanal de RLP, reunindo os dados de devoluções do sistema. A consulta deve separar **Matriz** e **Filial** e permitir escolher o período.

As etapas abaixo estão ordenadas da menor para a maior estimativa de esforço. As estimativas são relativas e podem mudar conforme a validação das bases.

## Etapas

### 1. Confirmar fontes e chaves dos dados — esforço baixo

- Mapear os campos já disponíveis nas devoluções importadas e nas devoluções auditadas.
- Confirmar quais bases fornecem total de HL, total de PDVs, valores, motivos, vendedor e tratativa.
- Definir como associar uma devolução auditada à devolução correspondente, evitando duplicidades.
- Confirmar como a unidade atual do sistema identifica Matriz e Filial.

**Resultado:** fontes, campos e critérios de associação documentados antes de montar os relatórios.

### 2. Criar a navegação da RLP e o filtro de período — esforço baixo

- Adicionar a área RLP à navegação de Devoluções.
- Criar áreas separadas para Matriz e Filial.
- Incluir filtros de data inicial e final, aplicados às informações da área.

**Resultado:** acesso à RLP com unidade e período claramente identificados.

### 3. Exibir a quantidade de devoluções por motivo — esforço baixo

- Agrupar as devoluções pelo motivo dentro do período e da unidade selecionados.
- Exibir a quantidade por motivo, incluindo motivos sem ocorrências apenas se isso fizer sentido para a leitura.

**Resultado:** visão rápida de motivos recorrentes, como “PDV fechado”.

### 4. Montar o resumo de HL e PDV — esforço médio

- Exibir as linhas HL e PDV com as colunas **Indicador**, **Total**, **Devolvido**, **%** e **Meta**.
- Calcular o percentual como `devolvido ÷ total`.
- Usar as metas informadas: **1,77% para HL** e **1,81% para PDV**.
- Tratar total igual a zero sem apresentar um percentual incorreto.

**Resultado:** resumo do período pronto para consulta e apresentação.

### 5. Exibir devoluções e tratativas auditadas — esforço médio

- Montar a tabela com **Data**, **Mapa**, **Cód. cliente**, **Nome**, **Cidade**, **Valor**, **Volume**, **Motivo**, **Vendedor** e **Tratativa**.
- Usar a tratativa registrada nas devoluções auditadas.
- Permitir consultar os registros conforme unidade e período filtrados.

**Resultado:** lista detalhada das devoluções com o acompanhamento já realizado.

### 6. Criar a consulta de clientes reincidentes — esforço alto

- Permitir escolher a quantidade exata de devoluções a consultar.
- Contar reincidências por cliente dentro do período escolhido no filtro próprio de reincidências, independente do filtro do resumo.
- Exibir código, cliente, cidade, vendedor e datas das devoluções.
- Para cada devolução, mostrar motivo, tratativa e valor.
- Calcular o início e o fim da penalidade de sete dias a partir da data da devolução, sem executar bloqueios no sistema.
- Verificar como ocorrências repetidas — por exemplo, várias notas do mesmo cliente, mapa e dia — devem ser contadas, respeitando o critério usado pelo sistema.

**Resultado:** histórico de reincidência por cliente, com os dados necessários para avaliar a penalidade.

### 7. Validar o fluxo completo — esforço alto

- Conferir os resultados de Matriz e Filial com exemplos conhecidos.
- Testar períodos sem registros, limites de datas, totais zerados e clientes com diferentes quantidades de reincidências.
- Conferir se motivos, valores, volumes e tratativas correspondem às devoluções de origem.
- Verificar a apresentação em telas menores e tabelas extensas.

**Resultado:** RLP conferida de ponta a ponta e pronta para uso semanal.

## Critérios de conclusão

- Matriz e Filial não misturam seus dados.
- O resumo, os motivos e as auditorias respeitam o período principal; as reincidências usam seu próprio período.
- Os indicadores usam as fórmulas e metas especificadas.
- As tratativas exibidas vêm das devoluções auditadas.
- A reincidência mostra clientes com a quantidade exata selecionada e o histórico correspondente.
- As datas da penalidade refletem os sete dias contados a partir da devolução.
