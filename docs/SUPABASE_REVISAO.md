# Revisão Supabase — 13/10/2026

Projeto identificado pelo nome rede-mais-saude-recuperacao. Consultas executadas apenas nos catálogos de estrutura, funções, restrições, índices, grants e políticas; nenhum registro de paciente consultado ou alterado.

## Evidências
- Nove tabelas públicas com RLS habilitada: clinic_units, operator_profiles, operator_units, missed_appointments, contact_events, audit_events, drclick_attendance_confirmations, quote_recovery e quote_contact_events.
- private.has_unit_access verifica perfil ativo, usuário não excluído, senha inicial já trocada e administrador ou vínculo de unidade. private.is_admin aplica as mesmas condições de conta ao papel admin. Funções usam search_path vazio e execução restrita a authenticated.
- Missed appointments: SELECT e UPDATE por acesso à unidade, USING e WITH CHECK. A permissão de alteração concedida a authenticated é apenas da coluna status; não concede edição de identidade/unidade/valores.
- Valores financeiros sem SELECT direto para authenticated. public.appointment_financials chama uma função privada que exige administrador e limita o lote a 500 IDs. Painel atualizado para usar essa RPC.
- external_id possui índice único. Conciliação tem índice por unidade/paciente/id.
- drclick_attendance_confirmations é protegida por RLS, sem política pública nem grants anon/authenticated. Isso é intencional para uma tabela exclusiva de servidor; o advisor informativo não exige abrir acesso.
- confirm_drclick_attendance é SECURITY INVOKER com execução exclusiva de service_role. Faz bloqueio da falta, validação do status esperado, identidade, unidade, especialidade e data, reserva única do atendimento, mudança de status e auditoria atômicas. Cliente exige timestamp estritamente posterior à falta.

## Pendências externas concretas
1. Dois CHECKs de status coexistem: o original permite seis; missed_appointments_four_statuses_check restringe a quatro, impedindo contacted e opted_out oferecidos no painel. A proposta docs/sql/REVISAR_status_faltosos.sql remove apenas o segundo CHECK e mantém o original. Não executada. A reversão exigiria conferir registros que tenham passado a usar os dois status adicionais antes de reinstalar a restrição.
2. Advisor WARN: proteção contra senhas vazadas desativada. Revisar elegibilidade/configuração no Supabase Auth: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection
3. Testar sessões reais de administrador, operador vinculado, operador de outra unidade, conta desativada e senha obrigatória em homologação. A inspeção do catálogo confirma as regras instaladas, mas não comprova o fluxo completo com JWTs.
4. A estrutura remota inclui recuperação de orçamentos, ausente neste checkout. Não presumir que este commit represente toda a aplicação atual de produção. Antes de publicar, comparar branch remota e deployment vigente para evitar regressões.

## Fontes
RLS: https://supabase.com/docs/guides/database/postgres/row-level-security
getUser: https://supabase.com/docs/reference/javascript/auth-getuser
