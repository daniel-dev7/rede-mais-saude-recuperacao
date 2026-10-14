# Importação automática de faltosos

O agendamento em `vercel.json` chama `/api/cron/drclick` diariamente às 04:00 UTC (01:00 em Belém e São Paulo).

A cada execução, todas as unidades mapeadas são consultadas no DrClick com `start_date` igual a hoje menos 10 dias e `end_date` igual a ontem, no fuso `America/Belem`. A janela avança automaticamente e exclui hoje. A consulta usa um único intervalo por unidade, evitando dez chamadas por unidade.

Registros existentes não são duplicados nem têm seu status ou histórico sobrescrito. IDs de pacientes ausentes podem ser preenchidos. Falhas por unidade são informadas na resposta HTTP, e a janela é consultada novamente na próxima execução. A confirmação de comparecimento consulta os atendimentos da mesma janela de 10 dias, com correspondência única por paciente, unidade e procedimento e evidência persistida para impedir reutilização.

Não é necessário abrir o sistema nem acionar a importação na gestão de usuários. A execução manual é exclusiva da conta proprietária: a interface confirma a permissão por `GET /api/admin/backfill`, e ambas as rotas de importação manual recusam outros administradores e operadores. A conta precisa continuar ativa e sem troca obrigatória de senha pendente.

A execução manual envia o intervalo dos dez dias anteriores em uma requisição e consulta duas unidades por vez, com uma chamada DrClick por unidade. Erros temporários de transporte ou HTTP 429/502/503/504 recebem uma nova tentativa; falhas de autenticação não são repetidas. A resposta e a interface identificam a unidade, preservam contagens parciais e apresentam códigos de banco quando disponíveis, sem retornar mensagens brutas ou dados de pacientes. Reexecuções continuam usando deduplicação por external_id, sem substituir status ou contatos.

As correções de 14/10/2026 foram verificadas com respostas simuladas, build e testes de navegador. Não foi executada sincronização real nessa validação; a causa exata das falhas anteriores não pôde ser comprovada porque a interface antiga descartava os detalhes por unidade e o acesso aos logs de execução da Vercel foi recusado.

O comparecimento é comparado pela data no fuso America/Belem: no mesmo dia da falta conta mesmo em horário anterior, e em dias posteriores também. Atendimentos em dias anteriores à falta são excluídos. As verificações de paciente, unidade, procedimento e correspondência única continuam obrigatórias.

Para executar em produção, a versão atualizada deve estar publicada na Vercel, com `CRON_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DRCLICK_API_BASE_URL` e uma credencial DrClick (`DRCLICK_API_TOKEN` ou `DRCLICK_API_KEY`) configurados. O endpoint exige `Authorization: Bearer <CRON_SECRET>`.

A configuração do cron no repositório não confirma sua execução em produção. Validar os logs e a resposta da rotina após a publicação; a resposta inclui `startDate`, `endDate`, os resultados por unidade e `success`.
