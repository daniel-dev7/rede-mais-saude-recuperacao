# Rede Mais Saúde — Central de Recuperação

Aplicação web de gestão de faltosos, reagendamentos, comparecimentos e indicadores financeiros.

## Estado
Código recuperado e implementado em Next.js 15, React 19 e TypeScript, com Supabase e integração DrClick. Há tela de acesso, painel, filtros, gestão de operadores, importação e conciliação de comparecimentos. Homologação externa pendente. Consulte [o diagnóstico de retomada](docs/DIAGNOSTICO_2026-10-13.md).

## Execução local

Instale com `npm ci`, execute `npm run dev` e verifique com `npm run build`, `npm test` e `npm run test:browser`. No PowerShell com scripts bloqueados, use `npm.cmd`. Testes usam dados fictícios e respostas simuladas. Os testes de navegador usam Chrome instalado no Windows; em outros sistemas, instale o Chromium do Playwright. Não há script independente de lint.

Configure `.env.local` com as variáveis abaixo, sem publicar valores:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` — somente servidor.
- `DRCLICK_API_BASE_URL`
- `DRCLICK_APPOINTMENTS_PATH` — opcional, padrão `/api/reports/appointmentbystatus`, confirmado pelo usuário.
- `DRCLICK_API_TOKEN` e/ou `DRCLICK_API_KEY` — autenticação a confirmar.
- `DRCLICK_CLINIC_ID` — alternativa padrão do conector.
- `DRCLICK_CANCELLED_STATUS` — opcional; padrão `cancelado`, confirmado pelo endpoint fornecido para a aba Pacientes cancelados. Consulte [o fluxo e as pendências de homologação](docs/PACIENTES_CANCELADOS.md).
- `CRON_SECRET`

Interface em `app/page.tsx`, com orçamentos em `app/quotes-panel.tsx`; conector em `lib/drclick.ts`; rotas em `app/api/`. Cron em `vercel.json`: 04:00 UTC (01:00 Belém). Importação e conciliação usam os dez dias anteriores a hoje; confirmação exige correspondência única e é atômica e idempotente no banco. Comparecimento no mesmo dia da clínica é permitido. Quatro status de atendimento e bloqueio de contato independente preservados da main atual. Administradores carregam valores pela RPC `appointment_financials`; operadores não recebem valores financeiros.

A estrutura e as políticas do Supabase foram consultadas em modo somente leitura. Veja [a revisão do banco](docs/SUPABASE_REVISAO.md) e [o contrato implementado DrClick](docs/INTEGRACAO_DRCLICK.md). A estrutura completa do banco ainda não é um ambiente local reproduzível; não aplicar SQL ao banco sem revisão.

## Importação persistente de orçamentos

A aba Orçamentos passa a ler os dados salvos no Supabase. A conta proprietária com perfil administrador pode usar **Importar do DrClick** para salvar o período selecionado, respeitando o intervalo escolhido e sem datas futuras. A consulta dos registros já salvos não precisa das credenciais DrClick.

A lista de orçamentos permite alternar entre **Lista** e **Kanban**, com os mesmos filtros, busca e paginação. O quadro apresenta somente os registros da página atual; status, WhatsApp e histórico usam o acompanhamento existente. Os valores permanecem restritos a administradores.

Antes de publicar esta versão, revisar e aplicar `supabase/migrations/20261015110728_imported_quotes.sql` em ambiente de testes e executar `tests/imported-quotes-database.sql`. A migração adiciona tabelas protegidas por unidade, valores financeiros exclusivos de administrador e uma RPC de gravação exclusiva de `service_role`. Não foi aplicada automaticamente. A importação exige `SUPABASE_SERVICE_ROLE_KEY`, `DRCLICK_API_BASE_URL` e `DRCLICK_API_TOKEN` e/ou `DRCLICK_API_KEY` no servidor, além das variáveis públicas Supabase já documentadas.

O lote é validado integralmente antes de uma gravação transacional. Reimportar atualiza pela chave orçamento/unidade e preserva status e histórico. Os registros são uma cópia dos orçamentos abertos elegíveis no momento da importação, a partir de R$ 300; não há conciliação automática de fechamento/pagamento nem exclusão de registros ausentes em novas consultas. Veja [o fluxo e seus limites](docs/IMPORTACAO_ORCAMENTOS.md).

## Mensagens
Consulte [a organização das abas e a autoria da recuperação](docs/REFORMULACAO_ABAS.md) para a divisão entre Painel, Faltosos, Contatos, Financeiro e Orçamentos. Essa reformulação depende da migração não destrutiva de histórico descrita no documento; aplicar e testar o banco antes de publicar a interface.

O envio pelo WhatsApp Business será manual, via link pré-preenchido, sem integração com API de mensageria.

## Segurança
Não armazenar credenciais de autenticação, senhas nem dados reais de pacientes neste repositório. Configurar autenticação e controle de acesso antes de importar informações sensíveis.

## Cancelados em D-1

A atualização diária dos cancelados passa a usar o cron existente, com persistência no Supabase e janela de quinze dias até ontem. A migração nova deve ser aplicada antes de publicar esta versão; veja [a ordem de ativação e os limites](docs/CANCELADOS_D1.md).

## Gráficos de recuperação

Painel com valores de recuperação ativa, passiva e pendente; Financeiro com evolução diária selecionável, variação entre dias e consulta tabular. As séries refletem a situação atual por data do agendamento/criação do orçamento, sem confirmar pagamento ou reconstruir snapshots históricos. Valores exclusivos de administradores, sem nova migração. Consulte [os critérios e a interação dos gráficos](docs/GRAFICOS_RECUPERACAO.md).

## Pacientes, contatos e reagendamentos

A aba Pacientes reúne o histórico de contatos registrados em faltosos, cancelados e orçamentos, além da lista de reagendamentos comprovados pela equipe. Cancelados recebem a ação Registrar contato; WhatsApp e comparecimentos automáticos não comprovam contato. **Aplicar a migração nova antes de publicar esta versão**; veja [critérios, testes e ordem de ativação](docs/CONTATADOS.md).

Ao iniciar uma interação, o paciente fica atribuído ao operador nas três listas. Os demais operadores veem quem está atendendo, mas não podem iniciar outra interação; administradores podem acompanhar, assumir ou finalizar o atendimento. A ação **Finalizar atendimento** libera a reserva. Aplicar `supabase/migrations/20261106150000_patient_contact_assignments.sql` antes de publicar; veja [detalhes e testes](docs/CONTATADOS.md#reserva-de-pacientes).

## Painel executivo e análise por origem

Painel claro com pizzas, oportunidades por origem, ranking de clínicas/especialidades/exames com faltosos e cancelados, séries diárias e concentração por horário. Dados agregados de unidades autorizadas; valores exclusivos de administradores. **Aplicar a migração de detalhes/preços antes de publicar**. Veja [limites dos indicadores, preenchimento D-1 e ativação](docs/PAINEL_EXECUTIVO.md).


## Descontos e recebimentos de orçamentos

Em Orçamentos em aberto, use **Desconto e recebimentos** para registrar o valor negociado, cada recebimento e a data. O valor original fica preservado no primeiro lançamento. Negociações não podem ficar abaixo do valor já recebido, nem acima do original. Pagamentos não podem exceder o saldo ou usar data futura.

O status vem do saldo: Parcialmente recuperado enquanto houver saldo; Recuperados quando o total negociado for recebido; Parcial encerrado quando a equipe encerrar o restante com motivo. Encerrar o saldo não aumenta a receita. Correções usam estorno com motivo, sem apagar o lançamento. O autor do recebimento ou um administrador pode estorná-lo.

O painel e o relatório somam somente recebimentos válidos, incluindo parcelas. Descontos e saldo encerrado são exibidos separadamente para o administrador. Cada orçamento com recebimento conta uma vez para o responsável pelo primeiro recebimento; cada parcela mantém também seu próprio autor. A equipe visualiza os valores recebidos nas unidades autorizadas. A negociação individual exige acesso à unidade e respeita a exclusividade do atendimento.

A API autenticada `/api/quotes/settlement` utiliza RPCs com versão e identificador idempotente. O histórico e os recebimentos ficam em tabelas privadas, sem escrita direta por operadores. Aplicar as migrações de negociação e de proteção de contatos antes de publicar o aplicativo atualizado. Nenhuma variável de ambiente nova é necessária.

Os filtros e gráficos continuam agrupados pela **data de criação do orçamento**, não pela data do recebimento. Os registros são manuais, sem conciliação automática de pagamento com o DrClick. Orçamentos antigos marcados sem recebimentos não geram receita presumida; devem receber seus lançamentos reais.

Validação: `npm test`, `npm run typecheck`, `npm run build`. Os cenários SQL de `tests/quote-settlement-database.sql`, `tests/quote-dashboard-database.sql` e `tests/quote-manual-recovery-database.sql` usam fixtures fictícias e ROLLBACK. O teste de parcelas exige o perfil ativo Teste Operador e um administrador ativo; os dois testes de unidades exigem duas unidades autorizadas para o operador.

