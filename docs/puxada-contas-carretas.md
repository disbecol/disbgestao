# Puxada pelo celular da carreta

A viagem mantém os dois motoristas reais, a ordem dos trechos, as trocas de motorista, os checklists e os indicadores. O perfil **Carreta de Puxada** usa a placa como usuário e faz todos os apontamentos pelo mesmo celular. Uma conta pode operar somente a própria carreta, nas unidades autorizadas.

O servidor registra a conta como autora dos eventos, ocorrências, arquivos e checklists. O checklist continua associado ao motorista do trecho e guarda separadamente quem o registrou. O motorista ativo da viagem continua sendo o motorista real. A fila offline conserva esse modelo, sem trocar de usuário durante a viagem.

## Ativação

Em **Puxada → Configurações → Veículos → Contas das carretas**, um administrador com `ADMIN_USERS` pode selecionar as placas e informar a senha inicial. A criação usa a API administrativa de Auth pela função `admin-users`, com a sessão do administrador. A senha não é guardada no cache, na fila offline, no código ou nos relatórios.

As placas ativas encontradas nesta preparação são MYQ4F02, OWE0499, QGK4085, QGZ7H48, RGI4G61, RGK2E68 e RQD5J45. O uso existente das sete é na unidade Matriz Caicó. O cadastro em lote atribui somente a unidade selecionada no Disb Gestão e a permissão de apontamentos. Contas existentes não têm senha ou perfil alterados. Seus acessos são preservados; somente uma conta ativa que tenha ficado sem nenhuma unidade após uma tentativa incompleta recebe a unidade solicitada.

Após criar a conta de uma placa, suas programações passam a ser iniciadas pela conta da carreta. As placas ainda sem conta mantêm temporariamente o fluxo anterior, para não interromper a operação durante a transição. Viagens iniciadas antes da mudança mantêm o proprietário e os registros anteriores; a mudança vale para as próximas viagens da placa. Não é necessário marcar viagem solo para usar um celular.

## Banco e compatibilidade

A migração `20261130194339_pull_vehicle_phone_accounts.sql` acrescenta o proprietário operacional em `pull_trips` e os campos de autoria em `pull_checklist_runs`. Atualiza o gateway autenticado, as projeções de viagem e as políticas de leitura/Storage para a conta da carreta. As permissões de planejamento, ajustes e gestão de usuários continuam separadas.

Nenhum motorista, horário ou apontamento histórico é reescrito. IDs de comandos, dependências, filas por usuário, GPS, fotos e notas permanecem nos contratos atuais. Testes locais verificam a dupla inteira em um único usuário, checklists de D1/D2, ocorrências, arquivos, GPS, bloqueios de outra placa e unidade, isolamento offline e criação de contas sem redefinir senhas existentes.

A criação das sete contas precisa ser executada na administração autenticada. A automação de navegador não iniciou no ambiente desta preparação; a implantação do recurso não equivale a afirmar que os sete acessos já foram criados.
