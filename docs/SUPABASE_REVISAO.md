# Revisão Supabase — 13/10/2026

Projeto identificado pelo nome rede-mais-saude-recuperacao. Consultas executadas apenas nos catálogos de estrutura, funções, restrições, índices, grants e políticas; nenhum registro de paciente consultado ou alterado.

## Evidências
- Nove tabelas públicas com RLS habilitada: clinic_units, operator_profiles, operator_units, missed_appointments, contact_events, audit_events, drclick_attendance_confirmations, quote_recovery e quote_contact_events.
- private.has_unit_access verifica perfil ativo, usuário não excluído, senha inicial já trocada e administrador ou vínculo de unidade. private.is_admin aplica as mesmas condições de conta ao papel admin. Funções usam search_path vazio e execução restrita a authenticated.
- Missed appointments: SELECT e UPDATE por acesso à unidade, USING e WITH CHECK. A permissão de alteração concedida a authenticated é apenas da coluna status; não concede edição de identidade/unidade/valores.
- Valores financeiros sem SELECT direto para authenticated. public.appointment_financials chama uma função privada que exige administrador e limita o lote a 500 IDs. A main remota já usa essa RPC; o fluxo foi preservado e testado.
- external_id possui índice único. Conciliação tem índice por unidade/paciente/id.
- drclick_attendance_confirmations é protegida por RLS, sem política pública nem grants anon/authenticated. Isso é intencional para uma tabela exclusiva de servidor; o advisor informativo não exige abrir acesso.
- confirm_drclick_attendance é SECURITY INVOKER com execução exclusiva de service_role. Faz bloqueio da falta, validação do status esperado, identidade, unidade, especialidade e data, reserva única do atendimento, mudança de status e auditoria atômicas. A main atual permite comparecimento no mesmo dia da clínica, mesmo com horário anterior; regra preservada no cliente.

## Pendências externas concretas
1. Dois CHECKs de status coexistem: o original permite seis e missed_appointments_four_statuses_check restringe a quatro. Após consultar os nove commits mais recentes, confirmou-se que a redução é intencional. Interface e regras atualizadas foram integradas: Pendente, Reagendado, Compareceu e Sem Resposta; bloqueio de contato é independente. A proposta inicial de remover a restrição foi descartada; nenhuma mudança de banco é necessária para esse ponto.
2. Advisor WARN: proteção contra senhas vazadas desativada. Revisar elegibilidade/configuração no Supabase Auth: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection
3. Testar sessões reais de administrador, operador vinculado, operador de outra unidade, conta desativada e senha obrigatória em homologação. A inspeção do catálogo confirma as regras instaladas, mas não comprova o fluxo completo com JWTs.
4. Os nove commits remotos até 4d8e435 foram integrados nesta branch, incluindo recuperação de orçamentos, quatro status, recuperação no mesmo dia e dependências corrigidas. Confirmar implantação e configuração efetiva antes de publicar.

## Fontes
RLS: https://supabase.com/docs/guides/database/postgres/row-level-security
getUser: https://supabase.com/docs/reference/javascript/auth-getuser
