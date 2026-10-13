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
