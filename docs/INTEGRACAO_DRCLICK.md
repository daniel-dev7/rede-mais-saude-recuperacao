# Integração DrClick — preparação segura

## Endpoint informado
GET https://api-maissaude.drclick.com.br/api/reports/appointmentbystatus

Parâmetros: idclinica=3fe2145e-ec64-442b-a967-864afb4d4393, status=faltou, start_date e end_date no formato YYYY-MM-DD.

## Estado atual
Importação manual, carga histórica e cron implementados. O usuário confirmou `/api/reports/appointmentbystatus` em 13/10/2026, agora caminho padrão. A configuração opcional `DRCLICK_APPOINTMENTS_PATH` aceita apenas os caminhos reports e bots. O PDF local “DrClick - API Pacientes Faltosos” documenta o caminho bots e `data.analytic_results_appointments`; a resposta de reports observada pelo usuário não contém esse campo.

O parser exige `success: true`. Prioriza a lista documentada quando presente; em outro envelope, identifica uma única lista não vazia de objetos com `idagendamento` dentro de `data` (até três níveis de objetos) e aplica todas as validações de campos, status e unidade. Listas ambíguas, vazias de formato desconhecido e dados malformados continuam bloqueados. Não selecionar automaticamente uma lista genérica de pacientes nem converter objetos ou strings em listas. `rawShape` indica o contêiner selecionado; nomes desconhecidos e valores são ocultados. Na ausência de lista reconhecível, o erro apresenta somente estrutura e tipos, sem dados de pacientes. A validação contra a resposta real de reports continua pendente; os testes da compatibilidade usam dados fictícios.

## Variáveis de servidor
- DRCLICK_API_BASE_URL: origem HTTPS, sem credenciais embutidas.
- DRCLICK_APPOINTMENTS_PATH: opcional; padrão /api/reports/appointmentbystatus.
- DRCLICK_API_TOKEN: apenas se a documentação confirmar Authorization: Bearer.
- DRCLICK_API_KEY: apenas se a documentação confirmar x-api-key.
Nunca prefixar com NEXT_PUBLIC_. Nunca salvar valores reais no GitHub.

## Operação implementada
As três importações aplicam a mesma validação: consultas, ultrassonografias e tomografias, valor positivo finito, data e contato válidos, deduplicação por external_id e mapeamento de unidade. Upsert ignora registros existentes para preservar status e contatos. A importação manual e a carga histórica podem preencher identificadores de paciente ausentes sem substituir os já existentes.

Cron: 04:00 UTC / 01:00 Belém; importa os dez dias anteriores a hoje, recuperando execuções perdidas. Consulta a mesma janela completa de atendidos em uma chamada por unidade. Só confirma correspondências únicas nos dois sentidos por paciente, unidade e procedimento, no mesmo dia da clínica ou depois da falta (America/Belem). Falha na consulta da janela bloqueia a conciliação daquela unidade. Consultas ao banco usam paginação por cursor, inclusive quando o servidor limita a página abaixo de 500 registros.

Confirmação usa `public.confirm_drclick_attendance`, verificada no Supabase: bloqueio da falta, checagem de estado esperado, reserva única de atendimento por unidade e auditoria na mesma transação. RPC exclusiva de service role. Prazo do cron: 300 segundos, orçamento interno de 280 segundos e tempo limite de 20 segundos por chamada. Falhas retornam HTTP 502 com contagens parciais, sem dados de pacientes. O suporte do implantação a 300 segundos deve ser verificado antes de publicar.

## Antes de homologar
1. Confirmar o mecanismo de autenticação, permissões e política de acesso à API.
2. Obter um exemplo de resposta anonimizado, para mapear ID do agendamento, unidade, nome, telefone, especialidade, data e valor.
3. Testar em homologação preview autenticado e reexecução idempotente com dados fictícios, depois conciliação completa e falhas parciais.
4. Conferir configuração efetiva, duração permitida e logs do cron na Vercel.
5. Preservar os quatro status da main atual e a informação independente contact_blocked. A restrição de banco foi confirmada como intencional; não precisa de alteração.
6. Revisar a configuração de proteção contra senhas vazadas no Supabase. RLS e grants foram inspecionados sem leitura de pacientes; isso não substitui testes de sessão reais por perfil.

## Endpoint de diagnóstico
GET /api/integrations/drclick/health com Authorization: Bearer <token de sessão Supabase de administrador>.
Retorna apenas configuração, com importEnabled/automaticSyncConfigured e validated=false, sem pacientes ou credenciais. Não chama DrClick. Propaga a sessão para as consultas RLS e exige administrador ativo com troca obrigatória de senha concluída.
