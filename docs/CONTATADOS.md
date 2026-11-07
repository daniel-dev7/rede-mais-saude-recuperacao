# Contatados e reagendamentos da equipe

Decisão do usuário em 16/10/2026: a aba Reagendamentos deve conter somente pacientes reagendados pela equipe; Contatados deve reunir os contatos registrados no painel em faltosos, cancelados e orçamentos.

Apresentação atual: os contatos e os reagendamentos são seções da aba **Pacientes**, sem abas de navegação separadas.

## Registros incluídos

- Faltosos: eventos de contato confirmado, reagendamento, tentativa sem resposta ou recusa de contato atribuídos a uma conta da equipe. Abertura de WhatsApp, retorno a Pendente e marcação isolada de comparecimento não comprovam abordagem e ficam fora.
- Orçamentos: eventos `status_updated` com resultado diferente de Pendente. Abertura de WhatsApp fica fora. O contato permanece no histórico mesmo que o status atual volte a Pendente. Orçamentos antigos sem cópia importada continuam com um grupo próprio, identificado como paciente não identificado, sem inferir nome/identidade.
- Cancelados: nova ação explícita **Registrar contato**, após a abordagem. Abertura do WhatsApp continua independente. O registro usa nome e identificação obtidos no servidor a partir do cancelado autorizado; cliente não informa esses campos. O histórico permanece se o cancelado sair da lista elegível após nova sincronização.

A lista é um histórico de abordagens registradas, incluindo Sem resposta, não uma prova de conversa concluída, pagamento ou autorização para contato futuro. Não há envio automático de mensagem, importação ou atribuição retroativa de contatos sem registro. Cancelados antigos sem evento não podem ser reconstruídos a partir das aberturas anteriores de WhatsApp, que não eram salvas.

## Agrupamento e filtros

Seção de contatos na aba **Pacientes** para administrador e operador. Um grupo por paciente DrClick e unidade autorizada, abrangendo todas as origens. Sem identificação DrClick, agrupar apenas eventos do mesmo registro de origem; nunca juntar por nome ou telefone. O mesmo paciente em duas unidades aparece em grupos separados.

Sem datas, consulta todo o histórico disponível, inclusive contatos de hoje. Datas filtram a **realização do contato**, em America/Belem, e não a data do agendamento/criação do orçamento. Há filtro de unidade/origem e pesquisa no conjunto completo antes de paginar vinte grupos. Cada grupo informa origens, último contato, responsável, total de registros de contato e até dez eventos recentes nos filtros aplicados. Eventos antigos sem nome não recebem autoria inventada. O total é de grupos, não de pessoas únicas em toda a rede.

A lista é somente de leitura; ações continuam nas abas de origem. Carregamento, falha, ausência de registros e nova tentativa seguem as telas existentes; pesquisas transitórias não são persistidas em URL/storage. Mudanças de filtros cancelam a consulta anterior. A paginação é ajustada quando a última página deixa de existir.

## Reagendamentos

Reutiliza `recoveryOrigin` e mostra apenas origem `active`, com evidência de reagendamento da equipe no ciclo atual. Inclui pacientes já comparecidos quando há reagendamento anterior comprovado; retornos passivos, casos desconhecidos e ciclos reiniciados sem novo reagendamento ficam fora. A tabela e os cartões usam o mesmo conjunto. O filtro por origem deixa de existir, pois a aba tem uma única origem. Painel e Financeiro continuam mostrando ativa, passiva e desconhecida, sem mudança nos indicadores gerais.

## Banco e autorização

Migração nova: `supabase/migrations/20261016220000_unified_contacted_patients.sql`.

- Cria `cancelled_contact_events` e índices de período, sem alterar registros ou políticas das tabelas existentes.
- Habilita RLS na tabela nova, permite apenas leitura por unidade e impede gravação direta por usuários autenticados.
- RPC `record_cancelled_contact(uuid,text,uuid)` valida usuário/unidade, existência do cancelado e bloqueios existentes por paciente/telefone. Nome, paciente e operador são obtidos no servidor. UUID de tentativa fornece idempotência: repetir após erro de conexão não duplica a mesma tentativa.
- RPC `contacted_patients(uuid,date,date,text,text,integer)` reúne eventos autorizados das três origens, agrupa antes da paginação e retorna JSON sem telefone, preço, e-mail, IDs de operador ou observações livres. Autoria é consultada somente para eventos autorizados.
- Funções privadas com autorização explícita e `search_path` vazio; wrappers públicos SECURITY INVOKER. Sem EXECUTE para PUBLIC/anon. `private.has_unit_access` preserva as verificações atuais de conta ativa, unidade e senha provisória.
- Não altera cron, regras financeiras nem estados de recuperação.

## Ativação

1. Revisar a migração e executar os testes locais: `bash tests/run-contacts-database.sh` (PostgreSQL 17 efêmero, sem rede e sem portas, dados fictícios e rollback).
2. Aplicar a migração revisada no SQL Editor do Supabase antes da publicação. As migrações anteriores de histórico, orçamentos e cancelados D-1 devem existir. Executar somente a migração nova; os arquivos de bootstrap são exclusivos de testes locais.
3. Conferir funções/política, publicar e validar um registro autorizado pela equipe. Sem a migração, a aba mostra erro recuperável e não inventa uma lista vazia.

Nenhuma aplicação em produção, chamada de importação ou contato real foi realizada durante o desenvolvimento.

Os totais de eventos não representam conversas únicas: uma abordagem pode gerar mais de uma atualização de resultado. O agrupamento de pacientes não depende dessa contagem.

## Validação local em 16/10/2026

132 testes Node e suíte completa de 41 cenários de navegador aprovados; três cenários de Contatados repetidos após os ajustes finais de texto e gravação. Checagem de tipos e build aprovados. Migração real e testes SQL executados em PostgreSQL 17 isolado, com rollback e limpeza do contêiner, cobrindo agrupamento das origens, identidades ausentes, autorização por unidade, conta inativa/senha provisória, bloqueio de contato, idempotência, registros antigos sem orçamento importado, preservação do contato após remoção de cancelado, paginação e limite de histórico. Telas de computador/celular inspecionadas com dados fictícios. Auditoria estática sem achados novos (sete achados anteriores em formulários fora do escopo); DESIGN.md sem erros e com o aviso anterior de ausência de frontmatter YAML.

### Reexecução da instalação

O SQL de ativação pode ser executado novamente quando a estrutura esperada já existe: preserva contatos, reutiliza tabelas/índices, atualiza as funções e recria a política na mesma transação. Uma verificação inicial das colunas, tipos, nulabilidade e chave primária interrompe a execução caso a tabela seja de outra versão; não apagar tabelas para contornar esse erro. Atualizar a consulta do SQL Editor com o arquivo completo mais recente. O teste local executa a migração repetidamente, inclusive com um contato fictício salvo, e verifica igualdade integral do registro e manutenção das permissões.

## Reserva de pacientes

A migração `supabase/migrations/20261106150000_patient_contact_assignments.sql` atribui o paciente ao operador ao abrir o WhatsApp, registrar contato ou alterar o resultado em qualquer uma das três origens. A identificação é compartilhada entre faltosos, cancelados e orçamentos por `unit_id` e `patient_id`; quando o DrClick não fornece identificação, a reserva fica limitada ao registro de origem e não une nomes ou telefones.

As outras pessoas da equipe continuam vendo o registro e o nome do responsável, mas não podem iniciar contato nem alterar o acompanhamento. A verificação é atômica no banco, então duas tentativas concorrentes não podem assumir o mesmo paciente. Administradores veem as atribuições e podem assumir ou finalizar o atendimento. O responsável também pode usar **Finalizar atendimento**, que libera a reserva nas três listas. Não há liberação automática por tempo; uma falha ao consultar as atribuições desabilita as interações até a nova tentativa.

Antes de publicar, revisar e aplicar a migração após as estruturas de histórico, orçamento e cancelados D-1. O teste `tests/patient-assignments-database.sql`, executado por `tests/run-contacts-database.sh`, cobre compartilhamento entre origens, conflito entre operadores, finalização, administração e isolamento por unidade. A migração não é aplicada automaticamente; não foi executada em produção.