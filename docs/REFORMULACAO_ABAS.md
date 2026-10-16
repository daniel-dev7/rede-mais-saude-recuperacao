# Reformulação das abas e autoria da recuperação

- Painel: indicadores e gráficos, sem tabela de pacientes.
- Faltosos: fila importada, filtros, status, registro explícito de contato e histórico.
- Contatados: abordagens registradas de faltosos, cancelados e orçamentos. Abrir WhatsApp e comparecimento automático não comprovam contato. Eventos antigos sem autoria não recebem atribuição retroativa. Veja [o fluxo unificado e sua migração](CONTATADOS.md).
- Reagendamentos: somente registros com reagendamento comprovado pela equipe no ciclo atual, incluindo os que já compareceram depois do reagendamento.
- Financeiro: somente indicadores financeiros, recuperação total estimada e divisão entre agendamentos e orçamentos. Mantém potenciais e mínimos de R$ 300 para orçamentos; não contém pacientes nem busca nominal.
- Orçamentos: histórico completo, com autoria de contato e recuperação, além da identificação da unidade.

## Gravação e acesso

`record_appointment_activity` bloqueia a linha, verifica acesso e status esperado, muda somente o status e grava o evento com `auth.uid()` na mesma transação. Registrar contato não altera o status. Abertura do WhatsApp mantém seu evento próprio. Uma falha na gravação reverte também a alteração do status.

O responsável pelo último reagendamento registrado continua sendo identificado quando outra pessoa confirma o comparecimento. Sem reagendamento registrado, a interface identifica apenas quem registrou manualmente o comparecimento. Comparecimentos importados sem eventos de recuperação aparecem sem autoria de recuperação na plataforma.

Auditorias de comparecimento do DrClick entram no histórico como evento automático, sem atribuição a operador. O resumo remove o ID externo do atendimento e não retorna o texto bruto da auditoria. Históricos de orçamentos também exibem todos os eventos e identificam o operador que registrou Recuperado.

As RPCs de histórico retornam nomes apenas vinculados a eventos de agendamentos/orçamentos de unidades autorizadas. Não abrem leitura global de `operator_profiles`, não retornam e-mails ou IDs de operador e não retornam observações livres. As funções privadas usam autorização explícita, search_path vazio e execução revogada para PUBLIC/anon; as funções públicas de leitura e gravação são SECURITY INVOKER.

## Ordem de publicação

1. Revisar e autorizar a migração `20261013173944_appointment_contact_history.sql` no Supabase.
2. Aplicar a migração não destrutiva e conferir suas assinaturas/grants. Ela cria funções, sem atualização de pacientes, backfill ou alteração das políticas RLS existentes.
3. Executar `tests/appointment-history-database.sql`, que usa somente dados de teste fictícias e encerra com rollback. Não commitar as dados de teste no banco.
4. Após os testes do banco, publicar a interface pelo PR e conferir o implantação.

Não publicar a interface antes da migração: a tela usa as novas RPCs e exibirá erro recuperável se elas não existirem. A migração appointment_contact_history foi aplicada com autorização. Os testes SQL da etapa de histórico passaram e o rollback das dados de teste foi confirmado. O arquivo local foi alinhado ao timestamp registrado no Supabase. A migração quote_kanban_status também foi autorizada e aplicada, registrada como 20261013175649_quote_kanban_status.sql. Os testes SQL completos passaram, incluindo Não Recuperados, autoria por operador e restrições de unidade, com rollback das dados de teste.

## Pendências adaptadas à organização final

MAC/Kanban é uma opção de visualização na aba Orçamentos, com os mesmos filtros, paginação, valores mínimos e histórico da lista. Os estados Pendente e Sem Resposta são preservados; Não Recuperados é acrescentado sem apagar eventos anteriores. Faixas Bronze/Prata/Ouro/Diamante são classificações visíveis apenas aos administradores. O quadro organiza os registros da página atual; os indicadores continuam abrangendo toda a seleção.

Os rascunhos antigos de snapshots, janela D-2 e nova sincronização no cron foram substituídos pela consulta existente, sem habilitar importação adicional de pacientes ou excluir orçamentos válidos com base em data de atualização ainda não homologada. As condições de desconto dos rascunhos não são publicadas como política comercial. Essa adaptação mantém a solicitação mais recente como fonte de verdade. Os rascunhos locais foram preservados em stash e a cópia principal foi atualizada com a versão do PR.

## Validação reproduzível

Para a organização atual de 16/10, usar `tests/browser/contacted-patients.spec.cjs` e `tests/browser/recovery-origin.spec.cjs`, além dos testes de banco de `docs/CONTATADOS.md`. O script manual Windows abaixo documenta a validação histórica da reformulação de 13/10; não representa o fluxo atual de Contatados.

`npm test`, `npm run typecheck`, `npm run build` e `git diff --check`. O teste `tests/browser/reformulation.check.cjs` usa Playwright/Edge com respostas simuladas fictícios e valida as abas, contato confirmado, autoria, histórico de orçamentos, acesso de operador, área visível de 390 px e erro/nova tentativa. Iniciar um servidor local na porta 3117 com `NEXT_PUBLIC_SUPABASE_URL=https://mock.supabase.co` e uma chave pública fictícia; executar `node tests/browser/reformulation.check.cjs`. Nenhuma chamada desse teste consulta pacientes reais.

Metadados de banco verificados em modo somente leitura: não havia triggers de histórico em missed_appointments/contact_events; contacts_read/insert respeitam a unidade e o operador autenticado; profiles_read é limitado ao próprio usuário ou administrador. A migração fornece a consulta restrita de nomes para o histórico, sem ampliar a política dessa tabela.
