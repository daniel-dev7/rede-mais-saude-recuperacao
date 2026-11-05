# Importação persistente de orçamentos

## Revisão da falha após publicação — 15/10/2026

O banco foi consultado somente por contagens: nenhuma importação nem auditoria de sucesso havia sido registrada na ocasião. A mensagem genérica da tela não distinguia validação da resposta, total, página, resposta incompleta, duplicidade ou tempo limite. Não se atribui uma causa específica ao DrClick sem evidência de uma tentativa real.

A revisão aceita inteiros decimais em texto para `total` e `page`, preservando rejeição de valores inválidos. Uma primeira página com lista vazia e total zero pode omitir `page`, pois não há paginação restante. Páginas não vazias continuam exigindo metadados consistentes, e a importação continua rejeitando totais parciais ou duplicados. Esses casos foram testados com respostas fictícias; o formato real não foi presumido.

Falhas agora informam unidade e código seguro (`SOURCE_TOTAL`, `SOURCE_PAGE`, `SOURCE_INCOMPLETE`, entre outros). A auditoria `quote_import_failed` registra operador, código interno, ID da unidade e tipos de campos de metadados em caminhos fixos; não registra valores da resposta DrClick, chaves desconhecidas, mensagens brutas, nomes/telefones de pacientes ou credenciais. Não é necessária uma nova migração. Os 84 testes de domínio/rotas passaram, incluindo um teste de não exposição de conteúdo na auditoria. A primeira tentativa após essa revisão ainda é necessária para confirmar o comportamento real.

## Decisão de produto

Solicitação de 15/10/2026: importar e salvar no banco, permitindo trabalhar depois sem consultar o DrClick. Esta decisão substitui a consulta ao vivo descrita anteriormente em ORCAMENTOS.md e DESIGN.md, inclusive para os indicadores de orçamentos do Financeiro.

## Fluxo

- Consultar: `GET /api/quotes` lê `imported_quotes`, complementa valores exclusivamente para administradores por `imported_quote_amounts` e reutiliza acompanhamento, autoria e bloqueios existentes. Todas as páginas do banco são lidas para compor os totais; a resposta continua paginada em seis registros.
- Importar: `POST /api/quotes` recebe `unit`, `start`, `end`, exige sessão válida, senha definitiva, perfil administrador ativo e conta proprietária. Não há limite fixo de dias, mas datas futuras são rejeitadas; o período inicial da tela é hoje e os nove dias anteriores. Períodos grandes podem exceder o tempo de execução disponível e devem ser importados em etapas.
- Mantém o contrato documentado de `/api/customerquotes`, `status=aberto`, `limit=6` e campos existentes. Não presume um endpoint novo. Consulta até três páginas de uma unidade simultaneamente, com até três tentativas limitadas para falhas transitórias. Não repete rejeição de credencial.
- Valida todas as páginas, duplicidade, estabilidade do total e quantidade de registros retornados antes de gravar. Falha de qualquer unidade impede a chamada de gravação.
- A RPC `save_imported_quotes`, exclusiva de serviço e com `security invoker`, grava metadados, valores e auditoria numa transação, com serialização de importações. A chave composta evita duplicação entre reexecuções e distingue unidades. Não altera `quote_recovery` nem `quote_contact_events`.
- A auditoria registra somente operador e quantidade; erros não devolvem respostas brutas, credenciais ou dados pessoais.

## Persistência e limites

Os dados importados representam a seleção aberta e elegível no momento da carga. Reimportar atualiza os registros presentes, mas não remove nem encerra registros que desapareceram da seleção DrClick. Portanto, os totais representam a carteira importada, não um saldo financeiro conciliado em tempo real. Contatos, recuperação manual e bloqueios continuam separados do pagamento. Um limite de tempo do DrClick em uma página é diferente do orçamento total da função; a tela apresenta mensagens separadas para falha de conexão com a API e para período que excede o tempo de importação.

Consultas antigas aos registros salvos continuam usando cancelamento e proteção contra resposta obsoleta. A importação é manual; não foi adicionada ao cron de faltosos. O limite atual é 10.000 registros de origem por unidade e a execução tem orçamento de tempo de 260 segundos. Períodos densos podem precisar de seleção por unidade. Em resposta incerta após gravação, consultar e repetir é seguro quanto à duplicação; não se promete que uma interrupção de rede significa ausência de gravação.

## Ativação e revisão

1. Revisar a migração `20261015110728_imported_quotes.sql`, sem modificar políticas existentes.
2. Aplicar em ambiente de testes e executar `tests/imported-quotes-database.sql`, que usa dados fictícios e rollback. Validar isolamento por unidade, acesso financeiro, falta de permissão de escrita para operadores e reimportação preservando contatos.
3. Homologar a credencial DrClick com uma resposta autorizada do endpoint existente. A implementação local não comprova o contrato remoto.
4. Aplicar a migração antes de publicar o aplicativo, mediante aprovação. Sem ela, a tela informa falha de estrutura, em vez de simular uma lista vazia.
5. Importar o período desejado pela conta proprietária. Não executado automaticamente nesta alteração.

## Verificação local

Testes de domínio e rotas usam respostas fictícias para janela de dez dias, tentativas limitadas, isolamento de valores e gravação única após validação completa. Os testes de navegador simulam autenticação, consulta e importação. O teste SQL foi preparado para ambiente de testes; não equivale a uma validação do banco real.

Evidências desta alteração: 81 testes de domínio/rotas passaram; verificação TypeScript e build local passaram. Os três cenários novos de navegador passaram, incluindo teclado e área visível de 390 px. Na suíte ampla, 15 de 16 cenários passaram inicialmente; o teste `auth-search.spec.cjs` media a pesquisa antes da consulta inicial automática. A espera pela carga inicial foi corrigida somente no teste, que passou na repetição isolada (1/1). Os processos temporários do primeiro runner precisaram ser encerrados após travarem na limpeza no Windows. A auditoria Python não executou porque Python não está instalado. Não houve chamada autenticada ao DrClick, execução dos testes SQL, importação real ou publicação.
