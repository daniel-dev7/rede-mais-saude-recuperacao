# Cancelados: importação diária até D-1

## Comportamento

O cron existente `/api/cron/drclick`, às 04h UTC / 01h Brasília e Belém, passa a incluir cancelados. Não exige navegador aberto. A janela contém quinze dias, encerrando em ontem em America/Belem; hoje nunca é importado. Por exemplo, em 16/10/2026 a rotina consulta 01/10–15/10. A janela móvel recupera falhas dos dias anteriores. Os faltosos continuam usando sua janela de dez dias, e a conciliação existente permanece separada.

Cada unidade é gravada em uma transação pela RPC `save_imported_cancelled`. A chave unidade/ID DrClick evita duplicidade. Nome, telefone normalizado, procedimento e data são armazenados; valores financeiros não são persistidos. Permanecem os critérios confirmados de serviço, preço positivo e interpretação de pagamento, além dos bloqueios de contato na leitura da página. Uma falha da unidade preserva seus dados e a data da última execução concluída; importações antigas não podem sobrescrever uma mais recente.

Registros retornados que agora não atendem aos filtros são removidos da lista salva. Ausência na resposta **não** comprova exclusão: a completude/paginação upstream não foi homologada. Portanto não há limpeza por ausência. Se o agendamento mudar de status e deixar de ser retornado, ou se mudar fora da janela de quinze dias, esta rotina não confirma essa mudança automaticamente. O histórico fora da janela permanece salvo. As datas dos registros são interpretadas no fuso da clínica e validadas antes de gravar.

A API da aba consulta somente o Supabase com sessão do usuário e RLS, lendo todas as páginas do período antes da busca/paginação de vinte linhas. Não chama DrClick. Informa a cobertura de unidades, data mais conservadora de sincronização, espera pela primeira importação, sincronização parcial e atraso em D-1. A tela se atualiza ao abrir/consultar; os dados são alimentados mesmo com ela fechada. Não há garantia de contato realizado ao abrir WhatsApp, nem mudança de indicadores de faltosos.

## Ordem de ativação

1. Revisar e aplicar primeiro em homologação `supabase/migrations/20261016200000_imported_cancelled_appointments.sql`; executar `tests/cancelled-appointments-database.sql` no banco de testes. Reutiliza `private.has_unit_access`, `clinic_units` e `audit_events` já existentes. As tabelas novas têm RLS por unidade; somente service role executa a RPC. Não ampliar permissões nem fornecer credenciais pelo chat.
2. Aplicar a migração revisada ao Supabase de produção pelo SQL Editor/canal administrativo autorizado. O SQL cria somente tabelas, índices, políticas e função novos; não migra nem altera as tabelas de faltosos/orçamentos.
3. Publicar esta versão na Vercel **depois** do SQL. O cron usa as configurações existentes: `CRON_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DRCLICK_API_BASE_URL`, `DRCLICK_API_TOKEN` e/ou `DRCLICK_API_KEY`; status padrão `cancelado`. Não há novo horário/segredo obrigatório.
4. Aguardar a próxima execução de 01h ou executar uma carga inicial pelo canal administrativo protegido, mediante autorização. A rota existente também importa faltosos e concilia comparecimentos; não acioná-la como um teste inofensivo. Verificar `cancellations.success`, contagens por unidade e período na resposta/logs, sem registrar dados de pacientes. Conferir a última sincronização na aba.

Publicar sem o SQL quebra a leitura da aba e faz a etapa de cancelados do cron falhar. O desenvolvimento local não tem credenciais do Supabase/Vercel de produção: não houve aplicação de migração ou execução real. O teste PostgreSQL isolado usa dados fictícios e uma estrutura mínima equivalente para validar o novo SQL; não homologa o banco remoto nem o contrato completo DrClick.

## Verificação

- Testes de janela D-1 na virada UTC e de mês; validação de registros fora do dia clínico.
- Sincronização por unidade, reexecução, erros de API/banco/mapeamento e cancelamento de execução.
- Cron mantém importação/conciliação antigas e sinaliza falha de cancelados no resultado geral.
- PostgreSQL: migração, idempotência, isolamento RLS, privilégios, rollback por registro inválido/auditoria, rejeição de importação antiga, limite de lote e bloqueio de dia atual/futuro.
- API de leitura: unidades autorizadas, ausência de chamada DrClick, dados sem valores financeiros, paginação e bloqueios de contato preservados.
- Navegador: primeira sincronização, cobertura parcial, atualização atrasada e data D-1, além de busca, filtros, erros e WhatsApp manual.

Resultados locais: 123 testes de lógica e 32 testes de navegador passaram; build e `typecheck` passaram. Migração e testes SQL passaram no PostgreSQL 17 efêmero, isolado de rede. Reproduzir com `bash tests/run-cancelled-database.sh` (Docker necessário; o contêiner é removido ao terminar). O bootstrap mínimo em `tests/helpers/cancelled-db-bootstrap.sql` é exclusivo desse teste e nunca deve ser aplicado no Supabase real. Auditoria estática mantém as sete ocorrências preexistentes em outros formulários; lint de DESIGN.md teve zero erros e o aviso preexistente de ausência de YAML.
