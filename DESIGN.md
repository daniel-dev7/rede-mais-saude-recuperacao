# Design da Central de Recuperação

## Contexto
Aplicação de operação da Rede Mais Saúde em português brasileiro. Datas da operação usam America/Belem. A alteração de status mantém o layout existente de dashboard, filtros e tabela.

## Identidade e fontes de estilo
`app/globals.css` é a fonte dos tokens de cor, tipografia, espaçamento e estados visuais. Preservar DM Sans, Plus Jakarta Sans, barra lateral verde escura e superfícies claras. Esta alteração não redefine tokens.

## Status e interação
`lib/appointment-status.ts` define os quatro status de atendimento: Pendente, Reagendado, Compareceu e Sem Resposta. Os seletores nativos existentes compartilham essa lista; o popup permanece sob controle do navegador. O funil conta cada status separadamente.

Os cartões de análise mostram Reagendados e Compareceu separadamente, sem o indicador agregado de pacientes contatados. Reagendados conta somente `rescheduled`; Compareceu conta somente `attended`. A taxa geral de recuperação pode somar os dois e deve ser identificada como Recuperados.

Recusa de contato é uma informação independente (`contact_blocked`), preservada pela migração dos status antigos. Ela bloqueia o botão de WhatsApp mesmo quando o status de atendimento muda. O histórico de contatos e os eventos de auditoria permanecem registrados.

Atualizações usam comparação com o status carregado para detectar alterações concorrentes. Registros legados Contatado e Não deseja contato são exibidos como Pendente; a migração deve ser aplicada antes da publicação da interface.

## Orçamentos em aberto
A aba usa consulta ao vivo por unidade e período, com paginação de seis registros, independente de faltosos e seus indicadores. O período inicial inclui hoje e os nove dias anteriores, mas pode ser ampliado. Reutilizar DatePicker, tabelas, cartões e cores existentes. Os selects de unidade e contato são nativos; a geometria do popup é controlada pelo navegador.

O acompanhamento do contato é separado do status aberto do DrClick: Pendente, Em contato, Sem Resposta e Recuperado. Abrir o WhatsApp registra somente a solicitação de abertura e não muda o resultado do contato. Valores são apresentados apenas ao administrador; operadores recebem somente campos operacionais. Não incluir CPF, endereço, data de nascimento ou observações na resposta do painel.

## Verificação da retomada de 13/10
Fluxo financeiro usa a RPC exclusiva de administrador; falha limpa resultados anteriores e apresenta uma mensagem para reaplicar filtros. A barra de filtros quebra em novas linhas no desktop quando faltar largura; a tabela mantém rolagem interna. Testes de navegador usam dados fictícios e cobrem administrador, operador, erro, vazio e tela estreita com teclado. Esta revisão preserva o visual atual, sem redefinir tokens.

## Indicadores de orçamentos
Financeiro usa `app/financial-estimates.tsx` para separar Recuperação de agendamentos e Recuperação de orçamentos. Cada grupo apresenta potencial e recuperação estimada. Agendamentos reutilizam os cálculos existentes; orçamentos reutilizam o resumo autorizado de `/api/quotes`, com todas as páginas e mínimo de R$ 300. Unidade e período aplicados são compartilhados; busca de paciente/especialidade continua limitada aos agendamentos. Sem período completo, pedir datas para os orçamentos. Carregamento ou falha dos orçamentos exibe travessão, permite nova tentativa e não substitui o resultado por zero. Consultas antigas são canceladas ao mudar filtros. Valores estimados não confirmam pagamento.
A opção Todas as unidades é padrão em Orçamentos e consolida somente unidades autorizadas no backend. Seleção individual permanece disponível em todas as abas operacionais. Na lista consolidada, a coluna Unidade identifica cada orçamento; contato e bloqueio sempre usam sua unidade de origem. Paginação e totais abrangem a seleção completa. Reutilizar seletores nativos e DatePicker existentes.
A lista aceita valor líquido a partir de R$ 300. Valor total soma todas as páginas da unidade e período. Valor recuperado total soma todos os orçamentos com contato registrado, conforme decisão do usuário; a legenda esclarece que não confirma pagamento. Valores restritos a administradores. Último contato registrado por mostra nome e data/hora, preservando RLS. Reutilizar cartões, tabela, DatePicker e tokens existentes. Falha de consulta limpa os totais; nunca apresentar totais parciais.
