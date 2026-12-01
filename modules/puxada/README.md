# Puxada integrada

Interface React do projeto isolado, executada dentro do Disb Gestão com a sessão, as unidades, o tema e as permissões do aplicativo principal. O código original do projeto isolado não é alterado por esta compilação.

Na raiz do repositório:

```sh
npm ci
npm --prefix modules/puxada ci
npm run build:puxada
npm --prefix modules/puxada test
npm run prepare:web
```

`build:puxada` valida TypeScript, compila para `src/puxada-app` e atualiza a lista de arquivos do service worker principal. `prepare:web` executa essa compilação antes de copiar os arquivos para o Android. A pasta gerada não contém credenciais ou um login próprio.

O banco existente é acessado pelo adaptador em `src/puxada/app-bridge.js`, através do gateway autenticado `pull_app_request`. A migração está em `supabase/migrations/20261123171055_puxada_isolated_integration.sql`. As tabelas operacionais, o vínculo de NRI, os IDs e as filas offline anteriores são preservados.

`functions/` contém apenas o suporte dos testes herdados do projeto isolado. Não é um serviço a publicar: o backend desta integração é o Supabase do Disb Gestão.

## Conectividade e GPS — verificação de 01/12/2026

A rodada passou em 51 testes do módulo e 127 testes da integração, incluindo apresentação e cache. A matriz nova executa 18 viagens completas contra PostgreSQL isolado com as migrações da conta da carreta: dupla, solo e transferência, cada uma com rede normal, sem rede após carregar a viagem, rede lenta, queda antes da gravação, perda da resposta após gravar e sinal alternando. Todas passam pelos checklists exigidos e pelo início/encerramento de ocorrência, reabrem o armazenamento IndexedDB e terminam sem pendências ou etapas duplicadas. Os horários originais, IDs dos comandos, autoria da placa e motoristas avaliados são conferidos.

Uma rodada adicional no navegador executou seis viagens de dez etapas usando o aplicativo compilado, a ponte de integração e o service worker reais, com servidor PostgreSQL isolado. Foram conferidos cliques repetidos, timeout HTTP de 12 segundos após a gravação, GPS sem resposta até o limite de dez segundos, permissão negada, recarga da página durante a operação offline e sincronização posterior de foto e PDF. As seis viagens terminaram com dez etapas únicas, sem erros JavaScript. Os cinco procedimentos principais do banco isolado foram comparados ao código instalado em produção, sem escrever registros de teste no banco compartilhado.

O teste de reabertura encontrou uma URL da ponte diferente da URL pré-carregada pelo service worker. A geração do cache agora usa exatamente as referências do `index.html`, incluindo os parâmetros de versão. O teste de regressão reproduz a falha anterior e verifica o carregamento dos três recursos de integração sem rede.

Condições de uso:

- A primeira abertura, o login e o início da viagem precisam de internet. A programação não pode ser iniciada offline; a viagem deve estar iniciada e carregada no aparelho antes de perder a conexão.
- As etapas posteriores, os checklists, ocorrências e arquivos ficam no aparelho até a confirmação do servidor. O GPS indisponível é registrado como metadado, com localização vazia, sem inventar coordenadas.
- Se a saída inicial foi gravada e a resposta se perdeu, o recibo permite recuperá-la sem duplicar. Se ela não chegou ao servidor e a solicitação ficou mais de cinco minutos antiga, o servidor exige uma nova confirmação. Esse início não participa da fila operacional automática das etapas seguintes.
- Falhas de armazenamento e conflitos de acesso ou sequência continuam visíveis e não equivalem a confirmação no servidor. Não limpar os dados do aplicativo enquanto houver pendências.

Os testes usam falhas de rede e GPS controladas; não substituem ensaio com sinal real e suspensão do sistema em aparelho Android físico.

O APK 1.8.1, código 309, foi compilado com a correção do cache. Seus 910 arquivos web foram comparados com a cópia final. A correção permanece local e no APK; publicação no sistema compartilhado depende da autorização já solicitada para o branch principal.
