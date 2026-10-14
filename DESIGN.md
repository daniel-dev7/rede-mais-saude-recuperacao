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

## Organização das abas e histórico
Dashboard apresenta indicadores e gráficos, sem tabela de pacientes. Faltosos concentra a lista importada e suas ações. Contatos inclui pacientes com eventos confirmados de contato ou comparecimento registrado, sem considerar abertura isolada do WhatsApp como contato. Reagendamentos conserva sua lista específica. Financeiro apresenta somente indicadores financeiros, com recuperação total estimada e categorias separadas de agendamentos e orçamentos; não recebe tabela de pacientes nem busca nominal.

Status e autoria de agendamentos são gravados numa transação pela RPC record_appointment_activity. Registrar contato confirma uma abordagem feita; abrir WhatsApp continua registrando apenas a abertura. O histórico usa um disclosure nativo em cada linha, com nome do operador, evento e data/hora. A autoria de recuperação prioriza o último reagendamento registrado; confirmar comparecimento depois não substitui o responsável pelo reagendamento. Comparecimento manual sem reagendamento exibe Comparecimento registrado por. Dados antigos sem autoria não são atribuídos retroativamente. A consulta de nomes é restrita a eventos de unidades autorizadas, sem liberar a lista global de operadores.

### Estimativas financeiras
Financeiro usa `app/financial-estimates.tsx` para separar Recuperação de agendamentos e Recuperação de orçamentos. Cada grupo apresenta potencial e recuperação estimada. Agendamentos reutilizam os cálculos existentes; orçamentos reutilizam o resumo autorizado de `/api/quotes`, com todas as páginas e mínimo de R$ 300. Unidade e período aplicados são compartilhados; busca de paciente/especialidade continua limitada aos agendamentos. Sem período completo, pedir datas para os orçamentos. Carregamento ou falha dos orçamentos exibe travessão, permite nova tentativa e não substitui o resultado por zero. Consultas antigas são canceladas ao mudar filtros. Valores estimados não confirmam pagamento.
## Indicadores de orçamentos
A opção Todas as unidades é padrão em Orçamentos e consolida somente unidades autorizadas no backend. Seleção individual permanece disponível em todas as abas operacionais. Na lista consolidada, a coluna Unidade identifica cada orçamento; contato e bloqueio sempre usam sua unidade de origem. Paginação e totais abrangem a seleção completa. Reutilizar seletores nativos e DatePicker existentes.
A lista aceita valor líquido a partir de R$ 300. Valor total soma todas as páginas da unidade e período. Valor recuperado total soma todos os orçamentos com contato registrado, conforme decisão do usuário; a legenda esclarece que não confirma pagamento. Valores restritos a administradores. Último contato registrado por mostra nome e data/hora, preservando RLS. Reutilizar cartões, tabela, DatePicker e tokens existentes. Falha de consulta limpa os totais; nunca apresentar totais parciais.

## Pesquisa e troca de senha
Pesquisas bloqueiam o botão durante a consulta e exibem Pesquisando ou Consultando. A consulta financeira mantém o bloqueio até terminar também o resumo de orçamentos. Troca de senha só retorna ao login após logout confirmado; falha permite repetir apenas o logout, sem reenviar a senha. Recuperação concluída tem estado próprio, separado de link expirado.

## Importação exclusiva
O botão de importação manual só aparece para a conta proprietária ativa após confirmação de permissão no servidor. Outros administradores e operadores não recebem o botão e são recusados também pelas APIs. Durante a execução, o botão fica desabilitado; o resumo mostra a unidade e o motivo de falha, além das contagens parciais. Não incluir dados de pacientes, credenciais ou erros brutos no resumo.

## Referência do login
Login usa duas colunas iguais no desktop: formulário branco de 368 px, marca vermelha, título em duas linhas e CTA verde; painel institucional com degradê verde escuro, título branco e cruz discreta no canto inferior. Reutiliza DM Sans e Plus Jakarta Sans. A classe login-entry delimita o estilo. Em telas até 720 px, mostrar somente o formulário centralizado, com margens de 24 px. Preservar o fluxo de primeiro acesso e recuperação de senha.
