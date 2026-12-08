# Garrafeira transparente de 600 ml — 08/12/2026

- Ativo de Giro: GFA TRANSPARENTE 600ML, ativo, ordem 25, entre a garrafa verde e os itens de 300 ml. Códigos SAP/ativo não informados, mantidos nulos. Cadastro existente preservado.
- Conferência: Garrafeira de 600 ml transparente, campo g600_clear, 24 garrafas por garrafeira. Valor de referência igual ao 600 ml verde (parâmetro atual 83) e garrafa avulsa R$ 2, conforme orientação do usuário. Cálculos existentes de preços preservados.
- Registro, vendas vazias/avulsas/completas, histórico, resumo, CSV e compartilhamento usam o novo tipo independente das demais cores. Fallback para RPC antigo bloqueado quando há quantidade transparente para impedir perda silenciosa.
- Bases MAPAS: coluna separada e opcional. Campo ausente mantém base desconhecida em vez de inventar zero. A sincronização aceita a nova coluna e preserva seu saldo quando um cliente antigo não a enviar; zero explícito continua sendo zero. Importação CSV também reconhece os rótulos transparente.
- Migração aplicada: 20261208115209_clear_600ml_asset_and_conference.sql. Fachada de criação mantém a assinatura antiga, usa invoker e delega a implementação privada, com autorização CONF_CREATE e conferente ativo. Autenticação por segredo da sincronização foi preservada.
- 37 testes passaram: cálculos, formulário, importação, histórico, contraste, conversões existentes e banco. Os seis testes de banco incluem gravação e compartilhamento, cliente antigo, quantidade negativa, vendas inválidas, permissão e sincronização.
- Verificação autenticada em produção, encerrada com rollback: novo ativo visível; duas garrafeiras transparentes e uma venda avulsa persistidas e devolvidas pelo compartilhamento, sem alterar a quantidade verde. Nenhuma conferência de teste ficou gravada.
- As conversões específicas de paletes e lastros existentes não foram alteradas nem inferidas para o novo ativo.

- Ativo de Giro converte 24 unidades em uma caixa/garrafeira transparente. Paletes e lastros permanecem com as quantidades informadas, sem proporções presumidas.
