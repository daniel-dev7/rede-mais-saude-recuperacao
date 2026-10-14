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
- `CRON_SECRET`

Interface em `app/page.tsx`, com orçamentos em `app/quotes-panel.tsx`; conector em `lib/drclick.ts`; rotas em `app/api/`. Cron em `vercel.json`: 04:00 UTC (01:00 Belém). Importação e conciliação usam os dez dias anteriores a hoje; confirmação exige correspondência única e é atômica e idempotente no banco. Comparecimento no mesmo dia da clínica é permitido. Quatro status de atendimento e bloqueio de contato independente preservados da main atual. Administradores carregam valores pela RPC `appointment_financials`; operadores não recebem valores financeiros.

A estrutura e as políticas do Supabase foram consultadas em modo somente leitura. Veja [a revisão do banco](docs/SUPABASE_REVISAO.md) e [o contrato implementado DrClick](docs/INTEGRACAO_DRCLICK.md). A estrutura completa do banco ainda não é um ambiente local reproduzível; não aplicar SQL ao banco sem revisão.

## Mensagens
Consulte [a organização das abas e a autoria da recuperação](docs/REFORMULACAO_ABAS.md) para a divisão entre Painel, Faltosos, Contatos, Financeiro e Orçamentos. Essa reformulação depende da migração não destrutiva de histórico descrita no documento; aplicar e testar o banco antes de publicar a interface.

O envio pelo WhatsApp Business será manual, via link pré-preenchido, sem integração com API de mensageria.

## Segurança
Não armazenar credenciais de autenticação, senhas nem dados reais de pacientes neste repositório. Configurar autenticação e controle de acesso antes de importar informações sensíveis.
