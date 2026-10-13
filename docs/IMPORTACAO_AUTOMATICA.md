# Importação automática de faltosos

O agendamento em `vercel.json` chama `/api/cron/drclick` diariamente às 04:00 UTC (01:00 em Belém e São Paulo).

A cada execução, todas as unidades mapeadas são consultadas no DrClick com `start_date` igual a hoje menos 10 dias e `end_date` igual a ontem, no fuso `America/Belem`. A janela avança automaticamente e exclui hoje. A consulta usa um único intervalo por unidade, evitando dez chamadas por unidade.

Registros existentes não são duplicados nem têm seu status ou histórico sobrescrito. IDs de pacientes ausentes podem ser preenchidos. Falhas por unidade são informadas na resposta HTTP, e a janela é consultada novamente na próxima execução. A confirmação de comparecimento consulta os atendimentos da mesma janela de 10 dias, com correspondência única por paciente, unidade e procedimento e evidência persistida para impedir reutilização.

Não é necessário abrir o sistema nem acionar a importação na gestão de usuários. O botão existente permite uma execução manual adicional.

O comparecimento é comparado pela data no fuso America/Belem: no mesmo dia da falta conta mesmo em horário anterior, e em dias posteriores também. Atendimentos em dias anteriores à falta são excluídos. As verificações de paciente, unidade, procedimento e correspondência única continuam obrigatórias.

Para executar em produção, a versão atualizada deve estar publicada na Vercel, com `CRON_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DRCLICK_API_BASE_URL` e uma credencial DrClick (`DRCLICK_API_TOKEN` ou `DRCLICK_API_KEY`) configurados. O endpoint exige `Authorization: Bearer <CRON_SECRET>`.

A configuração do cron no repositório não confirma sua execução em produção. Validar os logs e a resposta da rotina após a publicação; a resposta inclui `startDate`, `endDate`, os resultados por unidade e `success`.
