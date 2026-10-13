# Orçamentos em aberto

Fonte informada pelo usuário: GET `/api/customerquotes`, parâmetros `status=aberto`, `start_date`, `end_date`, `changelogs=true`, `idclinica`, `page` e `limit=6`. Resposta: `success=true`, lista `data.customer_quotes`, `total` e `page`. A consulta pública sem credencial retornou 401; a homologação autenticada depende das permissões da credencial já configurada no backend.

Os campos confirmados são `idorcamento`, `codigo`, `status`, `idclinica`, `idpaciente`, `datacriacao`, `quantidadedeitems`, `valorliquido` e `paciente.nomepaciente` / telefones. IDs ou dados fornecidos pelo usuário não são incluídos em fixtures; os testes usam valores fictícios.

A aba lê uma unidade por vez diretamente do DrClick. Paginação, período e resultados são independentes dos faltosos. Orçamentos quitados ou de outra unidade são omitidos. Não há importação de orçamentos para a tabela de faltosos nem inclusão de valores nos indicadores de faltas. Não há envio automático de mensagens.

`/api/quotes` exige sessão válida, perfil ativo, senha provisória trocada e permissão para a unidade antes de consultar a API. O backend devolve uma lista restrita de campos e exclui valores para operadores. Usa as credenciais DrClick exclusivamente no servidor.

O banco guarda somente IDs de orçamento/unidade, andamento do contato e eventos de acompanhamento. `record_quote_contact` grava status e histórico numa transação, exige acesso à unidade e rejeita alterações concorrentes. Abertura do WhatsApp não marca o orçamento como contatado ou recuperado. O resultado Recuperado é registrado manualmente pela equipe, sem alterar o DrClick.

Aplicar `20261013140000_quote_recovery.sql` antes de publicar a interface. Executar `tests/quotes-database.sql` para conferir permissões com fixtures sintéticas revertidas por rollback. A consulta autenticada a dados reais e a navegação na aba ainda precisam de homologação em produção.

Validação local: 16 testes unitários e TypeScript passaram; build de produção passou. Navegador Edge com API e autenticação fictícias confirmou paginação, persistência do status após trocar página, omissão de valores para operadores, bloqueio do botão sem telefone ou com recusa registrada, busca/limpeza, calendário, estado vazio e recuperação de erro. Foram inspecionadas telas de administrador em desktop e operador em viewport de 390 px. Testes SQL de permissões e concorrência passaram; fixtures revertidas. Isso não substitui a homologação da credencial DrClick com o endpoint de orçamentos.
