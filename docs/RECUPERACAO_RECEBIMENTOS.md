# Registro de recuperação

O seletor oferece Pendente, Em atendimento, Recuperado e Não recuperado.

Ao selecionar Recuperado, um único formulário pede valor total efetivamente recebido, tipo (Com desconto ou Parcialmente pago) e motivo. Confirmar recuperação grava tudo na mesma transação, registra operador/data e libera a reserva do atendimento. O cartão vai para Recuperados sem segunda etapa. Pagamento integral excepcional é identificado como completo.

Se houver recebimentos antigos, o valor informado é o total final: somente a diferença é acrescentada. Estornos continuam exigindo contrassenha administrativa. Conclusões, receitas e auditorias antigas são preservadas.

Não recuperado exige motivo. Sem resposta é uma das opções, além de Sem interesse, Valor não aceito e Outro. Os registros antigos no status no_response são apresentados como Não recuperado com motivo Sem resposta, preservando o histórico original. Não é possível classificar como Não recuperado enquanto houver recebimentos válidos.

A função private.complete_quote_outcome usa autorização de unidade, reserva de atendimento, controle de versão e chave idempotente. Chamadas repetidas não duplicam recebimentos. O resumo quote_settlement_totals_v2 inclui o motivo atual de não recuperação, além da categoria da recuperação. Registros financeiros e indicadores continuam considerando apenas recebimentos válidos.

A migração simple_quote_outcomes complementa receipt_only_recovery e receipt_outcome_metadata. Os contratos anteriores permanecem para compatibilidade; o formulário novo usa confirm_recovery e not_recovered.

Verificação: npm test, npm run build e testes SQL com rollback em tests/simple-quote-outcomes-database.sql, tests/quote-settlement-database.sql, tests/admin-void-pin-database.sql e tests/quote-reset-database.sql. Cenários Playwright foram atualizados; a execução exige um navegador funcional.
