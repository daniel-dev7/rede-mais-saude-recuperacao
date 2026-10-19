# Origem da recuperação de agendamentos

Regra atualizada pelo responsável em 19/10/2026:

- **Ativa:** reagendamento registrado pela equipe na plataforma antes da confirmação do retorno, quando houver confirmação.
- **Passiva:** reagendamento ou comparecimento sem comprovação de reagendamento pela equipe no painel, incluindo registros antigos, confirmação manual sem reagendamento e eventos simultâneos sem ordem comprovada. Conforme a regra de negócio, esses registros abrangem outros canais, como presencial, call center e mídias sociais; o histórico não identifica o canal específico.
- O grupo anteriormente não identificado passa a integrar a passiva. Os campos internos `unknown` permanecem zerados para compatibilidade do contrato de agregação; não são exibidos nos gráficos ou seletores.

Contato confirmado e abertura do WhatsApp, isoladamente, não tornam a recuperação ativa. Um registro posterior à confirmação do retorno não recebe crédito retroativo. Um retorno a Pendente inicia um novo ciclo; eventos anteriores não atribuem a recuperação atual.

`lib/recovery-origin.ts` classifica o histórico já autorizado pela RPC `appointment_contact_history`. O sistema não grava uma origem presumida no banco e não altera o cron, políticas de acesso ou regras de correspondência com atendimentos. Cada agendamento atualmente Reagendado ou Compareceu entra uma única vez na divisão; não se trata de contagem de pessoas únicas.

Painel e Financeiro compartilham o classificador; o Painel usa a composição em rosca e o Financeiro usa `app/recovery-breakdown.tsx`, com contagens e, apenas para administradores, valores estimados. Conforme a atualização de 16/10 em [CONTATADOS.md](CONTATADOS.md), Reagendamentos mostra somente a origem ativa comprovada pela equipe, sem filtro de origens. Unidade, período e pesquisa continuam obedecendo ao comportamento existente de cada aba. Enquanto carrega o histórico, ou se houver falha, as contagens e valores de origem ficam indisponíveis; falha permite nova tentativa. O carregamento do Painel e Financeiro solicita histórico apenas dos registros com status recuperado.

Os valores usam o preço de consulta já autorizado, não comprovam pagamento e não alteram os indicadores de orçamentos. Registros legados recuperados sem eventos entram na passiva pela regra autorizada. O DrClick atualmente confirma comparecimentos, mas não fornece ao fluxo os reagendamentos feitos em outros canais antes do comparecimento; portanto, reagendamentos externos ainda não presentes na base continuam sem ser contabilizados antecipadamente.

Não houve migração, importação real ou alteração de dados de pacientes para implementar esta divisão.
