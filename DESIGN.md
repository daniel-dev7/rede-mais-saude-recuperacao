# Projeto visual da Central de Recuperação

## Pacientes cancelados

Lista de cancelados salvos, separada dos faltosos. A rotina diária às 01h (Brasília/Belém) importa até D-1, sem depender da abertura da tela. A consulta lê o Supabase e mostra última sincronização, cobertura das unidades, atraso e espera pela primeira importação; nunca apresenta dado antigo como sincronizado hoje. Reutilizar barra lateral, `DatePicker` de `app/page.tsx`, seletor nativo de unidade, filtros, tabela semântica, botões, avisos e tokens de `app/globals.css`. A geometria da lista de unidades é controlada pelo navegador; o calendário continua sendo o componente existente. O rótulo Cancelado é informativo e não oferece transição de status. Não incluir valores financeiros nesta consulta. Conforme a solicitação de atualização, mostrar somente consultas, ultrassom e tomografia com valor positivo e sem recebimento identificado. Correção confirmada pelo usuário: quando quitado é Aberto, paid_date é null e amount_paid repete exatamente o preço, esse último campo não comprova recebimento e o registro deve aparecer. Qualquer data de pagamento ou status de quitação diferente de Aberto impede a inclusão; valor pago positivo diferente do preço continua excluído como possível parcial. Respostas antigas com amount_paid zero e sem indicação contraditória continuam aceitas. Excluir itens zerados e informação financeira insuficiente antes da contagem/paginação. Reutilizar o botão WhatsApp das telas irmãs para abertura manual com mensagem genérica. Desabilitar com explicação se o telefone for inválido/ausente ou o contato estiver bloqueado; consultar os bloqueios existentes por identidade ou telefone na unidade autorizada. Abrir o link não comprova contato e não altera indicadores ou histórico de faltosos. O telefone normalizado é retornado apenas para registros da página autorizada e não é exibido como coluna.

Filtros por unidade e período de até quinze dias, inicialmente os quinze dias encerrados em D-1; busca explícita antes da paginação de vinte agendamentos. A busca nominal permanece transitória, sem URL de navegação ou armazenamento persistente, seguindo o cuidado com dados de pacientes. Carregamento, vazio e erro ocupam a área da tabela; falhas limpam os resultados e permitem nova tentativa. A altura mínima pertence ao painel, preservando a rolagem natural das outras abas. Datas seguem pt-BR e America/Belem. Contrato externo e limites em `docs/PACIENTES_CANCELADOS.md`; não presumir homologação DrClick.

## Importação persistente de orçamentos — decisão de 15/10/2026

Orçamentos e seus indicadores financeiros passam a ler os registros salvos no banco. A conta proprietária com perfil administrador tem uma ação separada, Importar do DrClick (até 10 dias), usando unidade e datas dos filtros existentes. O período inicial inclui hoje e os nove dias anteriores. A importação atualiza pela chave orçamento/unidade, sem alterar contatos; a consulta não depende da API DrClick. Esta decisão substitui as referências à consulta ao vivo neste documento.

Reutilizar DatePicker, seletores nativos, botões, avisos com região de status e tokens existentes. Bloquear reenvio durante a importação, apresentar progresso e permitir nova tentativa em falha. O status de origem representa a situação na importação; não há conciliação de pagamento ou remoção automática de ausentes. Migração e políticas novas exigem revisão antes de ativação. Detalhes em docs/IMPORTACAO_ORCAMENTOS.md.

## Contexto
Aplicação de operação da Rede Mais Saúde em português brasileiro. Datas da operação usam America/Belem. A alteração de status mantém a organização visual existente de painel, filtros e tabela.

## Identidade e fontes de estilo
`app/globals.css` é a fonte das variáveis de estilo de cor, tipografia, espaçamento e estados visuais. Preservar DM Sans, Plus Jakarta Sans, barra lateral verde escura e superfícies claras. Esta alteração não redefine variáveis de estilo.

## Status e interação
`lib/appointment-status.ts` define os quatro status de atendimento: Pendente, Reagendado, Compareceu e Sem Resposta. Os seletores nativos existentes compartilham essa lista; o janela suspensa permanece sob controle do navegador. O funil conta cada status separadamente.

Os cartões de análise mostram Reagendados e Compareceu separadamente, sem o indicador agregado de pacientes contatados. Reagendados conta somente `rescheduled`; Compareceu conta somente `attended`. A taxa geral de recuperação pode somar os dois e deve ser identificada como Recuperados.

Recusa de contato é uma informação independente (`contact_blocked`), preservada pela migração dos status antigos. Ela bloqueia o botão de WhatsApp mesmo quando o status de atendimento muda. O histórico de contatos e os eventos de auditoria permanecem registrados.

Atualizações usam comparação com o status carregado para detectar alterações concorrentes. Registros legados Contatado e Não deseja contato são exibidos como Pendente; a migração deve ser aplicada antes da publicação da interface.

## Orçamentos em aberto
A aba usa consulta ao vivo por unidade e período, com paginação de seis registros, independente de faltosos e seus indicadores. O período inicial inclui hoje e os nove dias anteriores, mas pode ser ampliado. Reutilizar DatePicker, tabelas, cartões e cores existentes. Os seletores de unidade e contato são nativos; a geometria do janela suspensa é controlada pelo navegador.

A visualização alterna entre Lista (padrão) e Kanban, reutilizando filtros, status e ações. A Lista mantém seis registros por página e busca na página atual. O Kanban consulta todos os registros do período e das unidades autorizadas, com busca no conjunto completo e paginação local independente de seis cartões por coluna. Cada coluna informa página, intervalo visível e total, com Anterior/Próxima bloqueados nos limites e durante gravação. Alterar a busca, consultar filtros ou recarregar após salvar reinicia as páginas; os indicadores continuam considerando o período completo. Assim, os contatos contabilizados nos indicadores não ficam escondidos em outras páginas. Históricos e bloqueios são consultados em lotes de até 100 IDs. Usa o componente QuotesBoard e os estilos mac-board existentes, com colunas A recuperar / em atendimento, Recuperados e Não recuperados. Mudanças de status usam a mesma gravação da lista, sem arrastar cartões. Autoria, histórico e bloqueios são preservados; valores permanecem exclusivos de administradores. A preferência permanece durante filtros e paginação na aba. Pesquisa, novas tentativas e paginação respeitam o estado de carregamento.

O acompanhamento do contato é separado do status aberto do DrClick: Pendente, Em contato, Sem Resposta e Recuperado. Abrir o WhatsApp registra somente a solicitação de abertura e não muda o resultado do contato. Valores são apresentados apenas ao administrador; operadores recebem somente campos operacionais. Não incluir CPF, endereço, data de nascimento ou observações na resposta do painel.

## Verificação da retomada de 13/10
Fluxo financeiro usa a RPC exclusiva de administrador; falha limpa resultados anteriores e apresenta uma mensagem para reaplicar filtros. A barra de filtros quebra em novas linhas no computador quando faltar largura; a tabela mantém rolagem interna. Testes de navegador usam dados fictícios e cobrem administrador, operador, erro, vazio e tela estreita com teclado. Esta revisão preserva o visual atual, sem redefinir variáveis de estilo.

## Organização das abas e histórico
Painel apresenta indicadores e gráficos, sem tabela de pacientes. Faltosos concentra a lista importada e suas ações. Contatos inclui pacientes com eventos confirmados de contato ou comparecimento registrado, sem considerar abertura isolada do WhatsApp como contato. Reagendamentos conserva sua lista específica. Financeiro apresenta somente indicadores financeiros, com recuperação total estimada e categorias separadas de agendamentos e orçamentos; não recebe tabela de pacientes nem busca nominal.

Status e autoria de agendamentos são gravados numa transação pela RPC record_appointment_activity. Registrar contato confirma uma abordagem feita; abrir WhatsApp continua registrando apenas a abertura. O histórico usa um seção expansível nativo em cada linha, com nome do operador, evento e data/hora. A autoria de recuperação prioriza o último reagendamento registrado; confirmar comparecimento depois não substitui o responsável pelo reagendamento. Comparecimento manual sem reagendamento exibe Comparecimento registrado por. Dados antigos sem autoria não são atribuídos retroativamente. A consulta de nomes é restrita a eventos de unidades autorizadas, sem liberar a lista global de operadores.

### Estimativas financeiras
Financeiro usa `app/financial-estimates.tsx` para separar Recuperação de agendamentos e Recuperação de orçamentos. Cada grupo apresenta potencial e recuperação estimada. Agendamentos reutilizam os cálculos existentes; orçamentos reutilizam o resumo autorizado de `/api/quotes`, com todas as páginas e mínimo de R$ 300. Unidade e período aplicados são compartilhados; busca de paciente/especialidade continua limitada aos agendamentos. Sem período completo, pedir datas para os orçamentos. Carregamento ou falha dos orçamentos exibe travessão, permite nova tentativa e não substitui o resultado por zero. Consultas antigas são canceladas ao mudar filtros. Valores estimados não confirmam pagamento.
## Indicadores de orçamentos
A opção Todas as unidades é padrão em Orçamentos e consolida somente unidades autorizadas no servidor. Seleção individual permanece disponível em todas as abas operacionais. Na lista consolidada, a coluna Unidade identifica cada orçamento; contato e bloqueio sempre usam sua unidade de origem. Paginação e totais abrangem a seleção completa. Reutilizar seletores nativos e DatePicker existentes.
A lista aceita valor líquido a partir de R$ 300. Valor total soma todas as páginas da unidade e período. Valor recuperado total soma todos os orçamentos com contato registrado, conforme decisão do usuário; a legenda esclarece que não confirma pagamento. Valores restritos a administradores. Último contato registrado por mostra nome e data/hora, preservando RLS. Reutilizar cartões, tabela, DatePicker e variáveis de estilo existentes. Falha de consulta limpa os totais; nunca apresentar totais parciais.

## Pesquisa e troca de senha

Pesquisas bloqueiam o botão durante a consulta e exibem Pesquisando ou Consultando. A consulta financeira mantém o bloqueio até terminar também o resumo de orçamentos. Troca de senha só retorna à tela de acesso após o encerramento confirmado da sessão; falha permite repetir apenas o encerramento da sessão, sem reenviar a senha. Recuperação concluída tem estado próprio, separado de link expirado.

## Idioma da interface
Os textos da aplicação usam português brasileiro: Painel para a visão de indicadores e tela de acesso para autenticação. Nomes de bibliotecas, comandos, caminhos, identificadores de banco e contratos de API permanecem com sua grafia técnica original.

## Filtro por categoria de orçamento
O seletor Categoria reutiliza as faixas de lib/quote-mac.ts: Bronze, Prata, Ouro e Diamante, com Todas as categorias como padrão. É restrito ao administrador, pois as faixas revelam informação financeira. A API valida a categoria e a permissão e filtra o conjunto completo antes dos indicadores e da paginação. A seleção vale para Lista e Kanban, preserva a busca e reinicia a página. Não altera o escopo da importação do DrClick.

## Recuperação ativa e passiva
Decisão confirmada em 16/10/2026, detalhada em docs/RECUPERACAO_ORIGEM.md. Reagendamento registrado na plataforma antes do retorno é ativo; retorno confirmado pelo DrClick sem esse registro é passivo. Histórico insuficiente permanece com origem não identificada. A classificação é compartilhada por lib/recovery-origin.ts e app/recovery-breakdown.tsx no Painel, Reagendamentos e Financeiro. A lista de Reagendamentos oferece filtro por origem e as listas indicam a origem de cada recuperação. Reutilizar cartões, seletores nativos e tokens existentes; não alterar status, cron ou políticas de acesso. Contagens aguardam o histórico completo e permitem nova tentativa em falha. Somente administradores veem valores estimados.

## Nome do responsável no histórico
ActivityTimeline identifica cada evento com Realizado por e o nome retornado pela RPC autorizada do histórico. Ações de integração continuam identificadas como Integração DrClick; eventos sem nome retornado exibem Responsável não identificado, sem usar o usuário que está visualizando como substituto.

Gestão de Usuários permite ao administrador corrigir o nome de exibição da conta por um formulário inline compartilhado em app/operator-name-editor.tsx. O endpoint existente valida o nome com 2 a 120 caracteres, salva apenas display_name quando a alteração é somente de nome e confirma a linha atualizada. Reutilizar botões, cores e tabela existentes. Bloquear reenvio durante gravação, manter o texto em falha e restaurar o foco ao salvar/cancelar; Escape cancela a edição. Atualizar o nome da própria conta também atualiza sua identificação visual.

O histórico usa o nome atual do perfil associado ao operator_id já registrado; não há reatribuição de eventos ou snapshot novo. Corrigir um nome cadastrado reflete nos eventos dessa mesma conta. Uma conta compartilhada não identifica qual pessoa a usou; cada responsável deve usar conta individual. Não inferir nomes nem trocar o responsável de eventos antigos. Esta alteração não exige migração, ampliação de RLS ou consulta global de usuários por operadores.
