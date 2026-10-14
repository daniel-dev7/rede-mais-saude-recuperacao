# Retomada — 13/10/2026

> Diagnóstico inicial do checkout e19a841. Os achados abaixo foram tratados ou reconciliados com a main atual. Consulte o estado final no fim deste documento.

Os 22 arquivos excluídos foram recuperados do commit e19a841. Registro das exclusões preservado localmente em exclusoes-recuperacao.patch. Branch: diagnostico/retomada-2026-10-13.

## Arquitetura verificada no código
Next.js 15, React 19 e TypeScript. Painel em app/page.tsx, estilos em app/globals.css, autenticação e persistência Supabase. Há tela de acesso, filtros, gestão de operadores, contatos por WhatsApp e indicadores financeiros. Integração em lib/drclick.ts e app/api/integrations/drclick/. Cron em app/api/cron/drclick/route.ts, configurado para 04:00 UTC (01:00 Belém), importação D-1 e consulta de atendidos de até dez dias.

## Achados
1. Código DrClick usa /api/bots/appointmentbystatus; documentação local informa /api/reports/appointmentbystatus. Confirmar contrato antes de alterar o caminho.
2. Importação manual não aplica o filtro de serviços nem exige valor positivo, ao contrário do cron; também não grava drclick_patient_id, necessário à conciliação.
3. Conciliação busca faltosos por paciente sem restringir unit_id. Um único atendimento pode confirmar várias faltas do mesmo procedimento: matches.length verifica atendimentos por falta, não unicidade da falta recuperada. A janela é processada dia a dia, sem avaliar ambiguidade global.
4. Consulta de conciliação limita resultados a 1000 sem paginação.
5. Cron tem maxDuration=60, mas faz até onze rodadas de chamadas externas com tempo limite de vinte segundos por rodada, além das consultas ao banco. Risco de expirar antes de concluir.
6. health não propaga bearer às consultas de perfil, ao contrário de import/inspect; sob RLS, a autorização pode falhar. Informa read-only/importEnabled=false apesar da existência de importação e cron.
7. README e documentação DrClick descrevem um estágio anterior à implementação.
8. Não há estrutura do banco/migrações SQL, políticas RLS ou testes versionados. Scripts disponíveis: dev, build e start. Service role aparece nas rotas de servidor, sem referência na interface; políticas do banco ainda não verificadas.

## Próximos PRs
1. Unificar filtros e mapeamento das importações manual, histórica e automática; testar com dados fictícios.
2. Corrigir conciliação por unidade, procedimento e relação única entre atendimento e falta; paginar e testar ambiguidades.
3. Corrigir autorização/estado de health e duração/falhas parciais do cron.
4. Versionar documentação da estrutura do banco/RLS e validar perfis por unidade em homologação; depois evoluir a interface.

## Dependências externas
Documentação autorizada e resposta anonimizada DrClick; projeto Supabase correto com estrutura do banco, unicidade de external_id e políticas RLS; configuração e logs Vercel. Nenhuma sincronização real, mudança no banco ou implantação foi executada.

Referência de RLS: https://supabase.com/docs/guides/database/postgres/row-level-security

## Primeiro ajuste implementado
As três importações agora usam lib/drclick-records.ts para deduplicação, filtros e mapeamento. A importação manual aplica serviços permitidos e valor positivo e grava o identificador do paciente. A carga histórica normaliza telefones corretamente. A conciliação restringe consultas à unidade correspondente. Três testes com dados fictícios e o build passaram após os ajustes.

Ainda pendentes: ambiguidades entre múltiplas faltas/atendimentos na janela completa, paginação da conciliação, duração do cron, health e confirmação do contrato DrClick. Nenhum teste real de banco ou API foi realizado.

## Verificação local
Dependências instaladas com npm, lockfile gerado. `npm.cmd run build` passou: compilação, verificação de tipos e geração de nove páginas. `git diff --check` passou. Não há script independente de lint ou testes. O build não comprova chamadas DrClick, políticas RLS, cron em produção nem fluxos com sessão real.

## Estado final após integração remota
- Nove commits remotos até 4d8e435 integrados, preservando orçamentos em aberto, quatro status, contact_blocked, recuperação no mesmo dia da clínica, importação dos dez dias anteriores e dependências atualizadas.
- Endpoint /api/reports/appointmentbystatus confirmado pelo usuário e definido como padrão; autenticação e envelope reais ainda exigem homologação.
- Importações usam prepareMissedAppointments/missedAppointmentRow e saveMissedAppointments, preservando status/históricos e preenchendo identidade ausente.
- Conciliação por unidade, janela completa, correspondência recíproca única, rejeição de evidência duplicada conflitante, leitura de confirmações existentes e RPC transacional exclusiva de service role. Paginação por cursor até página vazia, inclusive sob limite do servidor abaixo do solicitado.
- Cron com consulta por intervalo, tempo limite por chamada, orçamento interno de execução e relatório de falhas parciais. health propaga a sessão RLS e separa configuração de validação real.
- Financeiro preservado via RPC de administrador; falha limpa resultados antigos. Filtros não extrapolam a largura no computador.
- Migrações e testes existentes da main foram preservados. RLS, grants, índices e funções Supabase inspecionados em consultas de metadados somente leitura; ver docs/SUPABASE_REVISAO.md.
- Proposta inicial de ampliar status foi descartada ao confirmar que quatro status é uma mudança intencional da main. Nenhuma alteração SQL foi aplicada.

## Limites da conclusão
Correções e testes locais não equivalem a homologação real DrClick ou implantação. Não houve leitura de pacientes, sincronização real, mudança de políticas/configuração de produção, envio de mensagens ou publicação. A proteção contra senhas vazadas permanece um ajuste externo pendente. SQLs de teste de banco existentes destinam-se a ambiente de testes, não foram executados na produção.

## Evidência final
- `npm test`: testes de domínio herdados da main, validação da API, importação, conciliação, paginação e rotas com respostas simuladas.
- `npm run test:browser`: cinco cenários passaram em Chrome, incluindo administrador, operador, erro, vazio e área visível de 390px com teclado; fotos contêm somente dados fictícios. A barra de filtros também foi inspecionada visualmente em computador.
- `npm run build` e `npm run typecheck`: passaram com Next.js 15.5.27 e os recursos da main atual.
- `git diff --check`: passou; nenhum marcador de conflito restante nos arquivos.
- Catálogo Supabase confirma ausência de acesso anon a pacientes, ausência de SELECT direto de valores para authenticated, edição limitada a status e RPC de confirmação exclusiva de service role.
- Auditoria Python da skill interface não pôde executar porque Python não está instalado. Não representa auditoria completa de acessibilidade. Foram feitas inspeção visual, verificação de tipos e testes de navegador do fluxo alterado.
- No Windows, o servidor temporário dos testes precisou ser encerrado manualmente após os cinco testes concluírem; o runner então reportou exit code 0. Servidor não foi deixado ativo.
