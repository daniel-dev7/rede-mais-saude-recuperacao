# Recuperação por recebimentos

Registre apenas o original importado e os recebimentos efetivos. Não há edição de valor negociado; negociações antigas permanecem no histórico.

- Uma parcela mantém o orçamento em **Em atendimento**.
- **Finalizar recuperação** exige motivo e resultado: **Com desconto** ou **Parcialmente pago**. Ambos vão para **Recuperados**.
- A diferença só é desconto quando esse resultado for explicitamente escolhido.
- Recebimento integral excepcional conclui como pagamento completo, sem inventar desconto.
- Reabrir exige motivo. Estorno exige contrassenha e reabre a recuperação para revisão.
- Painel, financeiro e relatório usam o original como total e recebimentos válidos como valor recuperado. Diferenças encerradas não são receitas nem saldo aberto.

As migrações receipt_only_recovery e receipt_outcome_metadata preservam lançamentos, estornos, auditoria e conclusões históricas. closure_kind registra discount, partial ou paid. O campo legado negotiated_amount no resumo agora representa o original; a coluna original de negociação permanece armazenada para consulta histórica.

quote_settlement_totals_v2 adiciona a categoria para operadores sem expor valores administrativos. Escritas mantêm versão, idempotência, permissão de unidade e reserva de atendimento. Novas negociações e estorno sem PIN são bloqueados.

Validação: npm test, npm run build e fixtures SQL com rollback em quote-settlement-database.sql, admin-void-pin-database.sql e quote-reset-database.sql. O teste de interface em tests/browser/quotes-board.spec.cjs exige navegador Playwright funcional.
