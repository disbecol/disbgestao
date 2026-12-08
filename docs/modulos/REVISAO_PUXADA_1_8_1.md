# Revisão da Puxada — 08/12/2026

## Operação da carreta

Novos ciclos da conta da placa usam um único celular do início ao fim. Os dois
motoristas continuam vinculados como participantes. No fluxo em dupla há oito
marcos físicos, incluindo as chegadas aos apoios, sem `DRIVER_SWAP_OUT` ou
`DRIVER_SWAP_RETURN`. Solo mantém seis etapas; transferência, quatro.

A versão 4 é congelada ao iniciar um novo ciclo. A migração
`20261208193701_pull_vehicle_continuous_cycle.sql` não regrava eventos nem runtimes
antigos. Os checklists de troca deixam de existir nos novos ciclos; permanecem
as verificações de saída e encerramento previstas para a posição semanal.

## Registro, GPS e confirmação

- O clique é gravado em uma transação IndexedDB antes de abrir o GPS. UUID,
  sequência e horário do clique são preservados.
- Enquanto a localização é preparada, a fila não envia o comando incompleto.
  O GPS tem orçamento total de até dez segundos, incluindo permissões nativas,
  e pode ser encerrado com **Continuar sem GPS**.
- Fechar, recarregar ou ocultar a tela preserva o clique. Uma preparação
  interrompida é recuperada sem localização. Negação de permissão ou ausência
  de sinal são metadados e não impedem a etapa.
- Capturas canceláveis não iniciam o fallback nativo `getCurrentPosition`, que
  não possui API de cancelamento. Watches e callbacks tardios são descartados.
- Após a primeira tentativa de envio, o envelope não é alterado. Resposta
  perdida depois da gravação é recuperada por recibo, sem repetir a etapa.
- A interface distingue salvamento local e confirmação pelo servidor. Uma
  falha de armazenamento aparece como erro e oferece nova tentativa.
- O recibo completo do início é persistido antes de apagar sua chave de
  retentativa. Uma queda imediatamente após a confirmação não exige outro GET
  para permitir os apontamentos seguintes offline.

## Fila, arquivos e cache

Recibos incoerentes não removem comandos. Fotos/PDFs exigem confirmação de arquivo
com ID válido; trilhas exigem confirmação de todo o lote. Seleções de múltiplos
arquivos são atômicas, inclusive ao atingir a quota. Remover um arquivo durante
uma tentativa não o recria depois de uma falha. As filas continuam separadas por
usuário e não impedem o registro de etapas.

A lista do service worker é deduplicada antes de `Cache.addAll`: URLs repetidas
faziam a instalação real do cache falhar. O cache e os recursos publicados têm
identificadores novos, mantendo a versão comercial 1.8.1.

## Verificação

Resultado final: **132 testes Node + 124 testes Vitest aprovados**, TypeScript e
build de produção aprovados, além dos cinco cenários no navegador descritos abaixo.

| Cenário | Evidência |
| --- | --- |
| Conexão normal, offline, lenta e alternando | Ciclos completos com IndexedDB e funções SQL em PostgreSQL local isolado |
| Queda antes e depois de gravar | Recibos, retentativas imutáveis e ausência de eventos duplicados |
| GPS capturado, negado, timeout e sempre ausente | 36 combinações de ciclo/rede, incluindo checklist e ocorrência |
| Recarregar durante o GPS | Clique recuperado, hora/UUID preservados, próximo marco disponível |
| Falha de quota e IndexedDB | Sem confirmação falsa, sem seleção parcial, abertura recuperável |
| Resposta HTTP 2xx inválida | Comandos, arquivos e pontos permanecem na fila |
| Início confirmado, rede cai antes do GET seguinte | Snapshot persistido, próxima etapa e recarga offline disponíveis |
| Histórico anterior | Ciclo V3 existente concluído após aplicar a migração V4 no banco de teste |

Teste adicional no Edge real, com React compilado, ponte compartilhada, service
worker real e IndexedDB: ciclo completo offline com recarga durante GPS, queda
antes de gravar, perda da resposta após gravar, latência de 14 segundos e queda
imediatamente após confirmar o início. O banco desses testes é local; nenhuma
viagem fictícia é criada em produção.

Comandos de verificação:

```powershell
$pullTests = @(rg --files tests -g 'pull-*.test.mjs')
node --test $pullTests
npm --prefix modules/puxada test
npm --prefix modules/puxada run typecheck
npm run build:puxada
```

## Limites observados

**Iniciar uma viagem nova ainda exige conexão.** Depois de confirmado e salvo o
início no celular, os apontamentos seguintes podem ser registrados offline.
Início inteiramente offline exige reserva prévia da programação e contrato
próprio de validade; esta revisão não relaxa a validação de horário do servidor.

A sincronização depende de o app/navegador estar executando ou ser retomado com
conexão. Não foi realizado teste físico de GPS, permissões e suspensão por bateria
no Android. O APK utiliza recursos empacotados: publicar o site não substitui os
arquivos de um APK já instalado. A atualização nativa exige um novo pacote.

Na validação de produção, os 99 runtimes anteriores (49 V1 e 50 V2) permaneceram
nas mesmas versões e as funções internas continuaram sem acesso anônimo. O
catálogo autenticado confirmou o modo `VEHICLE`. Os avisos preexistentes gerais
do projeto no Supabase foram consultados; esta alteração não amplia permissões.
