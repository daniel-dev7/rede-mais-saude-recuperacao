# Pacientes cancelados — consulta DrClick

Aba solicitada para consultar agendamentos cancelados **na origem DrClick**. Não cria um status de cancelamento no acompanhamento de faltosos, não grava pacientes e não altera indicadores, cron ou esquema do Supabase.

## Fluxo implementado

- Menu disponível para administradores e operadores ativos que concluíram a troca obrigatória de senha.
- Unidade individual ou Todas as unidades, sempre limitada no servidor às permissões do usuário. Reutiliza o modelo de acesso de Orçamentos: sessão Supabase com RLS; operadores exigem vínculo em `operator_units`.
- Período de até quinze dias por consulta, inicialmente hoje e os quatorze dias anteriores, em America/Belem. O limite é uma proteção desta tela, não uma afirmação de limite do fornecedor. Permite selecionar outro intervalo, inclusive agendamentos futuros cancelados.
- Busca explícita por paciente, especialidade ou unidade sobre todos os resultados autorizados, antes da paginação de vinte agendamentos. Botão de limpar reaplica a consulta sem o texto.
- Cada linha é um agendamento, não um paciente único. Deduplicação por unidade/ID de origem.
- Somente nome, unidade, procedimento/especialidade, data do agendamento e rótulo Cancelado. Não envia campos financeiros, telefone, CPF, notas nem credenciais ao navegador.
- Carregamento, vazio, erro com nova tentativa e paginação nos limites. Falha de qualquer unidade não exibe resultados parciais; uma nova consulta limpa resultados anteriores. Pedidos antigos são cancelados ao trocar filtros ou sair da aba.
- Cada página faz nova consulta ao DrClick. Os dados podem mudar entre páginas; não há cópia persistida, cache de pacientes ou garantia de uma mesma fotografia entre consultas.

## Configuração e contrato ainda pendentes de confirmação

`GET /api/appointments/cancelled` usa, exclusivamente no servidor, o conector HTTPS existente de `lib/drclick.ts` e seu caminho `DRCLICK_APPOINTMENTS_PATH`, padrão `/api/reports/appointmentbystatus`.

Requer as variáveis públicas Supabase já usadas pelo painel, `DRCLICK_API_BASE_URL`, `DRCLICK_API_TOKEN` e/ou `DRCLICK_API_KEY` conforme a autenticação contratada, e, opcionalmente, **`DRCLICK_CANCELLED_STATUS`** para sobrescrever o padrão `cancelado`, confirmado pelo usuário em 16/10/2026. Valores `faltou` e `atendido` são rejeitados; não representam cancelamento. O usuário forneceu o endpoint `/api/reports/appointmentbystatus` com `status=cancelado`, cinco IDs de clínica e o período de 01/10/2026 a 15/10/2026. A tela aceita esse intervalo de quinze dias. As chamadas continuam separadas por unidade autorizada, sem ampliar permissões nem excluir unidades mapeadas que não constavam do exemplo. Não inserir tokens em variáveis `NEXT_PUBLIC_` nem em mensagens.

Endpoint e status confirmados pelo link fornecido; o link não inclui uma resposta da API. Antes de homologar a consulta real, confirmar:

1. Autenticação e acesso HTTPS ao endpoint confirmado.
2. Se `start_date` e `end_date` filtram **a data do agendamento**, compatível com `scheduled_date`, ou a data do cancelamento. A implementação atual usa a primeira interpretação e rejeita registros fora dela; adaptar caso o contrato real seja diferente.
3. Envelope e campos, inclusive resposta vazia e eventual paginação do fornecedor. O parser compartilhado exige `success: true`, lista reconhecida de agendamentos, ID/data/status/unidade consistentes. Não considera um envelope desconhecido como resultado vazio.
4. Se a API entrega o conjunto completo do período. A implementação limita a dez mil registros de origem por unidade e não presume suporte a paginação upstream não documentada.

Com sobrescrita de status inválida ou sem configuração de integração, a API retorna 503 e a tela informa a pendência, sem simular uma lista vazia. Não houve consulta real, importação, migração ou implantação durante a implementação.

## Organização e verificação

- Interface: `app/cancelled-appointments-panel.tsx`, incorporada a `app/page.tsx`.
- Autorização e consulta: `app/api/appointments/cancelled/route.ts`.
- Período e tipo público: `lib/cancelled-appointments.ts`.
- Testes de contrato/autorização: `tests/cancelled-appointments.test.cjs`.
- Testes de interface com respostas fictícias: `tests/browser/cancelled-appointments.spec.cjs`.

Busca nominal e filtros permanecem transitórios na aba, seguindo as telas irmãs. Não persistir dados de pesquisa de pacientes em URLs de navegação ou armazenamento local. O transporte HTTP para a API usa `Cache-Control: no-store`.

## Verificação desta implementação

- `npm test`: 105 testes passaram, incluindo doze novos testes de cancelamentos.
- `npm run build` e `npm run typecheck`: passaram.
- Playwright com Chromium do ambiente e a configuração auxiliar de onboarding: 28 testes passaram, incluindo quatro novos fluxos da aba (sucesso/busca/paginação, erro/nova tentativa, vazio, operador em tela estreita com teclado/calendário e carregamento).
- Após o link fornecido pelo usuário: status padrão `cancelado` e intervalo de quinze dias atualizados; os 105 testes de lógica, os quatro testes de navegador da aba e o build foram executados novamente e passaram. O exemplo 01/10–15/10 é coberto por teste de limite de período.
- Capturas com dados fictícios conferidas em computador e celular. A navegação de volta a Faltosos também foi exercitada.
- `git diff --check`: passou. Não há script de lint/formatador no projeto.
- `designmd lint DESIGN.md`: zero erros, um aviso de ausência de YAML no documento já existente; os tokens continuam pertencendo a `app/globals.css`.
- Auditoria estática premium em modo estrito: sete ocorrências preexistentes de formulários sem `noValidate` nas telas de acesso, redefinição de senha e gestão de usuários. A comparação com os mesmos arquivos do HEAD confirmou as sete ocorrências anteriores. Nenhuma ocorrência nova na aba; a auditoria global continua reprovada por esse legado, cuja correção não integra esta alteração.

Os testes não confirmam o contrato externo de cancelamento. Nenhuma credencial real foi usada e não houve publicação.
