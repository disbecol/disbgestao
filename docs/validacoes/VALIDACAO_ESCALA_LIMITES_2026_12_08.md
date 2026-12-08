# Limites de folga na Matriz e na Filial — 08/12/2026

## Causa e correção

O fallback da versão 7 adicionava capacidade extra aos dias úteis quando as restrições de feriado e três descansos seguidos impediam o atendimento das metas. Isso preservava o descanso semanal, mas criava excesso de folgas sem configuração correspondente.

A versão escala-individual-8-strict-rest-targets remove essa expansão. Se faltar capacidade, o sorteio informa semana, função e vagas faltantes e mantém a escala atual. A recuperação de versões antigas também mantém o rascunho quando as quantidades precisam ser revistas. Equipes fixas, ajustes manuais, dias bloqueados e realizados continuam preservados.

## Configurações aplicadas em produção

O usuário escolheu manter a proibição de três descansos programáveis seguidos e revisar as quantidades nas semanas de feriado. Exceções foram aplicadas por RULES_SAVE, com permissão do perfil e revisão otimista, sem alterar o padrão semanal ou salvar as escalas mensais.

| Unidade | Data | Motoristas | Ajudantes |
|---|---|---:|---:|
| Matriz | 22/12/2026 | 2 | 4 |
| Matriz | 23/12/2026 | 2 | 3 |
| Matriz | 24/12/2026 | 2 | 3 |
| Filial | 21/12/2026 | 2 | 3 |
| Filial | 22/12/2026 | 3 | 4 |
| Filial | 23/12/2026 | 3 | 4 |
| Filial | 24/12/2026 | 3 | 3 |

As demais datas mantêm o padrão semanal já cadastrado. O fechamento de 02/01/2027, solicitado anteriormente e já registrado na Matriz, foi incluído na Filial. 26/12/2026 permanece com operação. As regras resultantes têm revisões Matriz 6 e Filial 4; demais campos de regras foram comparados e permanecem iguais.

## Validação

- TypeScript e build de produção concluídos.
- 168 testes do frontend, incluindo capacidades sem expansão, bloqueio de sorteio inviável, recuperação do rascunho antigo, duas folgas e ausência de sequências programáveis de três dias. Cenários sintéticos das duas unidades foram repetidos com 20 sementes cada.
- Dados das duas unidades foram usados localmente com nomes anonimizados, preservando cadastros, feriados, histórico, metas e ajustes protegidos. Mais 30 sorteios por unidade não geraram excesso de folgas, perda de descanso semanal ou três descansos programáveis seguidos.
- A Matriz contém ajustes manuais já salvos em 07, 08, 10 e 12/12. Eles permanecem protegidos e podem continuar sinalizando falta de pessoas de folga em relação à meta; não foram corrigidos à força.
- As RPCs de consulta e salvamento transacional da versão 8 foram conferidas nas duas unidades como usuário autorizado. O teste de MONTH_SAVE foi encerrado com rollback; escalas reais permaneceram DRAFT, revisões Matriz 16 e Filial 4.
- Os ajustes de regras foram gravados; nenhuma escala mensal foi sorteada e salva automaticamente em produção.

- Mais 51 testes de interface e banco passaram, incluindo falha do sorteio sem alterar o rascunho, prévia de relatórios, fins de semana sem limites e isolamento por unidade. Total das suítes executadas nesta etapa: 219 testes, além dos 60 sorteios com os dados reais anonimizados.
