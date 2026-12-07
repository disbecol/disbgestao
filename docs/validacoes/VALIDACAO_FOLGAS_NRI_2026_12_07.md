# Metas de folga, rascunhos e motoristas de NRI

## Entrega

- Configuração agora informa pessoas de folga, somente de segunda a sexta, com exceções por data útil e zero permitido. Compatibilidade com metas antigas de escalados é explícita no envelope.
- Testes reproduzem segunda com dois motoristas/quatro ajudantes e demais úteis um/dois, resultando em seis motoristas/doze ajudantes escalados no sábado em um quadro fictício de dez/dezessete com dois grupos fixos.
- Feriados fechados e afastamentos não consomem a meta de folga; metas inviáveis aparecem como pendências sem retirar os descansos.
- Resorteio preserva manuais por pessoa, dias legados manuais, fixos, bloqueios e realizações. Pessoas sem dias permitidos não distorcem o cálculo do sábado.
- Limpeza exige confirmação, conserva a base/revisão e fica escopada ao usuário/unidade/mês. Não apaga a escala salva, cadastros ou históricos. Salvar/exportar a nova distribuição depende de novo sorteio.
- Atualização de feriados e cadastros não pode regenerar silenciosamente um rascunho limpo.
- Edge claro/escuro, 1440/390 px: formulário, zero/exceções, sábado complementar, arraste e novo sorteio, limpeza e recuperação após recarregar. Nenhum erro de JavaScript ou transbordamento da página.

## NRI

- A lista mescla motoristas manuais com nomes de contas ativas de motoristas de puxada vinculadas à unidade do formulário, sem duplicar cadastros.
- O RPC projeta somente nomes. Perfil ativo, permissão NRI_CREATE/NRI_PRINT, unidade ativa e vínculo do solicitante são verificados. Não amplia leitura direta de profiles ou user_units.
- Cache separado por usuário/unidade; reabrir a NRI e trocar a unidade atualiza o catálogo. Respostas após mudança de contexto/logout são descartadas. Puxada e Marketplace mantêm seus valores fixos.
- Testes incluem lista manual, duplicatas, contas inativas/arquivadas, unidades, permissões, cache offline, concorrência e restauração de seleção. Nenhuma NRI real foi criada na validação.
- Consulta autenticada em produção confirmou o motorista reportado nas duas unidades autorizadas. Nenhuma conta, função de acesso ou linha de drivers foi alterada.

## Migrações

Arquivos criados pela CLI e alinhados às versões registradas pelo servidor após aplicação:

- `20261207131605_escala_weekday_rest_targets.sql`
- `20261207132112_nri_unit_driver_catalog.sql`

As migrações acrescentam suporte e validação, sem reescrever calendários ou configurações existentes. As tabelas continuam com suas permissões; funções auxiliares privadas permanecem sem execução anônima. O catálogo privado exige autorização e retorna somente nomes, inclusive quando chamado diretamente por authenticated.
