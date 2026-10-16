# Pacientes cancelados — consulta DrClick

Aba solicitada para consultar agendamentos cancelados **na origem DrClick**. Não cria um status de cancelamento no acompanhamento de faltosos, mantém o acompanhamento separado e não altera os indicadores de faltosos. A atualização diária D-1 passa a persistir os cancelados em estrutura própria; veja `docs/CANCELADOS_D1.md`, que substitui as referências anteriores à consulta ao vivo.

## Fluxo implementado

- Menu disponível para administradores e operadores ativos que concluíram a troca obrigatória de senha.
- Unidade individual ou Todas as unidades, sempre limitada no servidor às permissões do usuário. Reutiliza o modelo de acesso de Orçamentos: sessão Supabase com RLS; operadores exigem vínculo em `operator_units`.
- Período de até quinze dias por consulta, inicialmente ontem e os quatorze dias anteriores a ontem, em America/Belem. O limite é uma proteção desta tela, não uma afirmação de limite do fornecedor. Permite selecionar outro intervalo, inclusive agendamentos futuros cancelados.
- Busca explícita por paciente, especialidade ou unidade sobre todos os resultados autorizados, antes da paginação de vinte agendamentos. Botão de limpar reaplica a consulta sem o texto.
- Cada linha é um agendamento, não um paciente único. Deduplicação por unidade/ID de origem.
- Somente consultas, ultrassom/ultrassonografia e tomografia, usando o mesmo reconhecimento de serviço dos faltosos. Filtra no servidor durante a importação diária, antes de persistir e contar os elegíveis: `amount` finito e maior que zero. A correção confirmada pelo usuário aceita itens com `quitado: "Aberto"`, `paid_date: null` e `amount_paid` igual ao preço: nesse relatório, esse valor pode repetir o preço sem representar recebimento. Uma data de pagamento presente ou status de quitação diferente de Aberto exclui o item, mesmo se `amount_paid` for zero. Um valor pago positivo diferente do preço continua excluído como possível parcial. Respostas antigas com `amount_paid` zero e sem indicação contraditória permanecem aceitas. Dados financeiros insuficientes não são presumidos como não pagos. Números JSON e texto decimal são aceitos; booleanos, vazio, null e valores negativos não são válidos. Um duplicado inelegível também suprime o mesmo ID elegível na unidade.
- Nome, unidade, procedimento/especialidade, data do agendamento, rótulo Cancelado e botão WhatsApp. Não envia campos financeiros, CPF, notas nem credenciais ao navegador. O telefone normalizado só é retornado para a página autorizada e se não estiver bloqueado. Telefones nacionais recebem DDI 55; internacionais devem começar com 55.
- Antes de liberar contato, consulta os bloqueios existentes em `missed_appointments` por identidade de paciente ou telefone, sempre restritos à unidade e com sessão RLS. Falha nessa verificação impede retornar a lista com contatos habilitados. Telefone ausente/inválido e contato bloqueado mantêm a linha visível, mas desabilitam o botão com explicação.
- WhatsApp abre uma conversa com mensagem genérica preenchida para envio manual. A plataforma não envia a mensagem, não registra contato concluído nem grava eventos no histórico de faltosos. Não altera status de acompanhamento; a persistência diária usa tabela e migração próprias, sem registrar contatos de faltosos.
- Carregamento, vazio, erro com nova tentativa e paginação nos limites. Falha de qualquer unidade não exibe resultados parciais; uma nova consulta limpa resultados anteriores. Pedidos antigos são cancelados ao trocar filtros ou sair da aba.
- Cada página consulta os registros salvos no Supabase. A importação ocorre diariamente até D-1; a tela mostra quando cada seleção foi sincronizada. A pesquisa não depende da disponibilidade DrClick. Registros podem mudar entre páginas após a importação; não há promessa de uma fotografia imutável da consulta.

## Configuração e contrato ainda pendentes de confirmação

`GET /api/appointments/cancelled` usa a sessão RLS para ler os cancelados salvos e os bloqueios de contato. O cron utiliza o conector HTTPS de `lib/drclick.ts`, com `DRCLICK_APPOINTMENTS_PATH`, padrão `/api/reports/appointmentbystatus`. A importação exige `SUPABASE_SERVICE_ROLE_KEY` e `CRON_SECRET` já usados na rotina automática.

Requer as variáveis públicas Supabase já usadas pelo painel, `DRCLICK_API_BASE_URL`, `DRCLICK_API_TOKEN` e/ou `DRCLICK_API_KEY` conforme a autenticação contratada, e, opcionalmente, **`DRCLICK_CANCELLED_STATUS`** para sobrescrever o padrão `cancelado`, confirmado pelo usuário em 16/10/2026. Valores `faltou` e `atendido` são rejeitados; não representam cancelamento. O usuário forneceu o endpoint `/api/reports/appointmentbystatus` com `status=cancelado`, cinco IDs de clínica e o período de 01/10/2026 a 15/10/2026. A tela aceita esse intervalo de quinze dias. As chamadas continuam separadas por unidade autorizada, sem ampliar permissões nem excluir unidades mapeadas que não constavam do exemplo. Não inserir tokens em variáveis `NEXT_PUBLIC_` nem em mensagens.

Endpoint e status confirmados pelo link fornecido; o link não inclui uma resposta da API. Antes de homologar a consulta real, confirmar:

1. Autenticação e acesso HTTPS ao endpoint confirmado.
2. Se `start_date` e `end_date` filtram **a data do agendamento**, compatível com `scheduled_date`, ou a data do cancelamento. A implementação atual usa a primeira interpretação e rejeita registros fora dela; adaptar caso o contrato real seja diferente.
3. Envelope e campos, inclusive resposta vazia e eventual paginação do fornecedor. O parser compartilhado exige `success: true`, lista reconhecida de agendamentos, ID/data/status/unidade consistentes. Não considera um envelope desconhecido como resultado vazio.
4. Se a API entrega o conjunto completo do período. A implementação limita a dez mil registros de origem por unidade e não presume suporte a paginação upstream não documentada.

Falha de configuração DrClick afeta a importação, não a leitura dos dados já salvos. A tela informa se falta a primeira execução ou se a sincronização está atrasada. Sem a migração, a leitura falha e não é apresentada como uma lista vazia. A ativação da rotina e o SQL em produção permanecem etapas externas à validação local.

## Organização e verificação

- Interface: `app/cancelled-appointments-panel.tsx`, incorporada a `app/page.tsx`.
- Autorização e consulta: `app/api/appointments/cancelled/route.ts`.
- Período e tipo público: `lib/cancelled-appointments.ts`.
- Testes de contrato/autorização: `tests/cancelled-appointments.test.cjs`.
- Testes de interface com respostas fictícias: `tests/browser/cancelled-appointments.spec.cjs`.

Busca nominal e filtros permanecem transitórios na aba, seguindo as telas irmãs. Não persistir dados de pesquisa de pacientes em URLs de navegação ou armazenamento local. O transporte HTTP para a API usa `Cache-Control: no-store`.

## Verificação desta implementação

### Correção do significado de pagamento no relatório

O usuário confirmou que uma consulta aberta, com `paid_date: null` e `amount_paid` repetindo o preço, não tinha recebimento no financeiro. A suposição anterior de que todo `amount_paid` positivo comprovava pagamento estava incorreta para esse caso. A correção usa exatamente essa combinação, sem considerar qualquer status Aberto ou qualquer data nula como prova suficiente isoladamente. Possíveis pagamentos parciais continuam excluídos. O caso é reproduzido com dados fictícios, sem copiar identificadores, nomes ou telefones fornecidos na conversa. Os números agregados do DrClick continuam distintos: pacientes, agendamentos e itens não são a mesma contagem; não se promete que todos os itens brutos passem pelos filtros.

Validação da correção: 118 testes de lógica, cinco testes de navegador da aba, build e checagem de tipos passaram. Há regressões para o caso confirmado, data de recebimento, status quitado, possível parcial e paginação com mais de vinte registros elegíveis. Uma resposta fictícia no formato `data.service_general.all_patients`, com agregados separados, também foi validada. Auditoria estática permanece com as sete ocorrências antigas; lint de DESIGN.md teve zero erros e o aviso antigo de ausência de YAML.

### Atualização de filtros e WhatsApp

- Regra confirmada pelo usuário: excluir qualquer pagamento, inclusive parcial. Os filtros são aplicados no servidor antes de totais e páginas, sem retornar valores financeiros.
- `npm test`: 115 testes passaram, incluindo exclusões por serviço, pagamento/valor ausente ou inválido, pagamento parcial, duplicado pago, normalização de telefone e bloqueios por paciente/telefone/unidade.
- `npm run build` e `npm run typecheck`: passaram.
- Playwright completo: 31 testes passaram, incluindo abertura manual do WhatsApp por teclado, mensagem/URL normalizada, ausência de telefone, bloqueio de contato e acesso ao botão em tela estreita. A abertura é interceptada no navegador de testes; nenhuma mensagem foi enviada e nenhuma conversa real foi aberta.
- Auditoria estática: permanecem as sete ocorrências antigas de formulários sem `noValidate`, sem nova ocorrência na aba. Lint de `DESIGN.md`: zero erros e o aviso preexistente de documento sem YAML.
- Sem migração ou alteração de políticas de acesso. As verificações usam dados fictícios e não homologam os valores de pagamento retornados pelo fornecedor em produção.

### Implantação inicial da aba

- `npm test`: 105 testes passaram, incluindo doze novos testes de cancelamentos.
- `npm run build` e `npm run typecheck`: passaram.
- Playwright com Chromium do ambiente e a configuração auxiliar de onboarding: 28 testes passaram, incluindo quatro novos fluxos da aba (sucesso/busca/paginação, erro/nova tentativa, vazio, operador em tela estreita com teclado/calendário e carregamento).
- Após o link fornecido pelo usuário: status padrão `cancelado` e intervalo de quinze dias atualizados; os 105 testes de lógica, os quatro testes de navegador da aba e o build foram executados novamente e passaram. O exemplo 01/10–15/10 é coberto por teste de limite de período.
- Capturas com dados fictícios conferidas em computador e celular. A navegação de volta a Faltosos também foi exercitada.
- `git diff --check`: passou. Não há script de lint/formatador no projeto.
- `designmd lint DESIGN.md`: zero erros, um aviso de ausência de YAML no documento já existente; os tokens continuam pertencendo a `app/globals.css`.
- Auditoria estática premium em modo estrito: sete ocorrências preexistentes de formulários sem `noValidate` nas telas de acesso, redefinição de senha e gestão de usuários. A comparação com os mesmos arquivos do HEAD confirmou as sete ocorrências anteriores. Nenhuma ocorrência nova na aba; a auditoria global continua reprovada por esse legado, cuja correção não integra esta alteração.

Os testes não confirmam o contrato externo de cancelamento. Nenhuma credencial real foi usada e não houve publicação.
