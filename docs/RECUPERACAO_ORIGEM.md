# Origem da recuperação de agendamentos

Regra confirmada pelo responsável em 16/10/2026:

- **Ativa:** reagendamento registrado pela equipe na plataforma antes da confirmação do retorno, quando houver confirmação.
- **Passiva:** comparecimento confirmado pelo DrClick sem esse registro de reagendamento.
- **Origem não identificada:** status recuperado sem histórico suficiente, comparecimento manual sem reagendamento ou eventos simultâneos cuja ordem não possa ser comprovada.

Contato confirmado e abertura do WhatsApp, isoladamente, não tornam a recuperação ativa. Um registro posterior à confirmação do retorno não recebe crédito retroativo. Um retorno a Pendente inicia um novo ciclo; eventos anteriores não atribuem a recuperação atual.

`lib/recovery-origin.ts` classifica o histórico já autorizado pela RPC `appointment_contact_history`. O sistema não grava uma origem presumida no banco e não altera o cron, políticas de acesso ou regras de correspondência com atendimentos. Cada agendamento atualmente Reagendado ou Compareceu entra uma única vez na divisão; não se trata de contagem de pessoas únicas.

O Painel usa `app/dashboard-charts.tsx` para apresentar contagens, percentuais e valores por gráficos. Reagendamentos e Financeiro compartilham `app/recovery-breakdown.tsx`, com contagens e valores estimados. Os valores permanecem exclusivos de administradores em todas as apresentações. A aba Reagendamentos permite filtrar por origem. Unidade, período e pesquisa continuam obedecendo ao comportamento existente de cada aba. Enquanto carrega o histórico, ou se houver falha, as contagens e valores de origem ficam indisponíveis; falha permite nova tentativa. O carregamento do Painel e Financeiro solicita histórico apenas dos registros com status recuperado.

Os valores usam o preço de consulta já autorizado, não comprovam pagamento e não alteram os indicadores de orçamentos. Registros legados sem eventos ficam sem origem identificada. O DrClick atualmente confirma comparecimentos, mas não fornece ao fluxo os reagendamentos feitos em outros canais antes do comparecimento; portanto, esses reagendamentos passivos ainda não são contabilizados antecipadamente.

Não houve migração, importação real ou alteração de dados de pacientes para implementar esta divisão.
