# Painel executivo de recuperação

Reformulação solicitada em 16/10/2026, com preferência confirmada por tema claro, verde e azul. O Painel reúne análises dos dados persistidos de faltosos, cancelados elegíveis e orçamentos, sem consultar DrClick durante a visualização.

## Leitura dos indicadores

Regra autorizada em 19/10/2026: reagendados e atendidos sem reagendamento comprovado pela equipe no painel são classificados como recuperação passiva, incluindo dados antigos e outros canais (presencial, call center e mídias sociais). O histórico não determina qual desses canais foi usado. O grupo anteriormente não identificado passa a compor a passiva em todas as telas e séries; a ativa permanece dependente de comprovação no ciclo atual. Não altera status, contatos, valores totais ou registros persistidos. Falha ao consultar histórico continua sendo erro explícito, nunca uma classificação passiva presumida.


- Recuperação estimada segue a regra existente: preços de faltosos reagendados/comparecidos + valores de orçamentos com contato registrado. É acompanhamento operacional, não receita ou pagamento confirmado. Operadores veem somente quantidades.
- Oportunidades ficam **separadas por origem**: faltosos pendentes/sem resposta, preços conhecidos dos cancelados e orçamentos sem contato. As origens podem representar o mesmo atendimento; não há soma nova apresentada como ganho líquido nem deduplicação presumida entre orçamentos e agendamentos.
- Cancelados conservam os critérios autorizados: consultas, ultrassom e tomografia, preço positivo e sem recebimento identificado, incluindo a exceção documentada de Aberto + paid_date null + amount_paid repetindo o preço. Não representam todos os cancelados brutos do DrClick.
- Rankings medem quantidade de agendamentos/registros, não pacientes únicos nem taxa de falta/cancelamento sobre a agenda completa. O denominador total da agenda não existe na base atual.
- No ranking de especialidades, USG/ultrassom/ultrassonografia são agrupados em **ULTRASSONOGRAFIA**, e TC/tomografia em **TOMOGRAFIA**, conforme solicitado em 19/10/2026; o ranking de exames mantém cada exame individual. A regra vale para faltosos e cancelados, sem alterar registros, valores ou totais. As demais categorias usam o nome real importado do DrClick. Registros antigos usam a descrição já salva, sem inventar especialidades. Exames identificáveis incluem ultrassom, ultrassonografia, USG e tomografia nos nomes. Um nome genérico como Imagem não permite inferir o exame; cobertura de detalhes fica visível.
- Preço ausente em cancelado não vira zero: mostrar cobertura e valor parcial conhecido; se nenhum preço for conhecido e houver registros, mostrar travessão. Primeiro carregamento, sincronização parcial/atrasada e erro têm estados distintos.

## Organização e interação

`app/executive-dashboard.tsx` substitui os blocos antigos redundantes do Painel: filtros no topo, cartões gerais, oportunidades por origem, pizzas de recuperação e cancelamentos por clínica, rankings de clínicas/categorias/exames, linhas diárias de quantidade e valores e mapa de concentração por dia da semana/horário.

A análise tem uma janela própria: quinze dias até D-1 por padrão, Todas as unidades autorizadas, máximo de 366 dias. Os filtros aplicados controlam **todas as fontes e gráficos do Painel**. Abas operacionais e Financeiro preservam seus filtros anteriores. Alterar o rascunho não consulta até Atualizar análise. Novas consultas cancelam a anterior; erros não são substituídos por zero. Cada origem pode falhar independentemente, com aviso e nova tentativa; totais combinados exigem as origens necessárias completas.

Pizzas têm legendas acionáveis com valores e percentuais, sem depender de hover. Rankings mostram cinco entradas inicialmente e Ver todos com dez por página. Linhas têm seleção por controle deslizante e tabela alternativa com rolagem interna limitada a 366 dias. Mapa de horários agrega faixas de duas horas e permite consultar cada célula por teclado/toque. O mapa se refere ao horário **do agendamento**, não ao horário do contato, e não mede atividade da equipe. As linhas agrupam a situação **atual** pela data do agendamento/criação do orçamento, sem reconstruir saldos históricos ou pagamentos por dia. O último dia e a faixa de maior concentração são os pontos de leitura iniciais.

## Dados e autorização

`GET /api/analytics/overview?unit=Todas&start=YYYY-MM-DD&end=YYYY-MM-DD` valida sessão, senha provisória, perfil ativo e unidade usando o controle compartilhado de Contatados. `lib/load-overview.ts` lê todas as páginas de cada unidade autorizada; valores de faltosos usam a RPC administrativa existente e histórico usa a RPC autorizada já existente. Nenhum nome/telefone/ID de paciente, nota de contato ou nome de operador é enviado na resposta de análises. Consultas de registros não solicitam colunas pessoais. Agregação pura em `lib/overview-analytics.ts`; origem da recuperação permanece com `lib/recovery-origin.ts` e resumo de orçamentos com `lib/quote-summary.ts`.

Operadores não consultam colunas financeiras nem recebem campos de valor nos agregados. O Painel não carrega mais a lista pessoal de faltosos no navegador em segundo plano; essa leitura continua somente nas abas operacionais que a utilizam.

## Migração e importação

Aplicar **antes de publicar** `supabase/migrations/20261016230000_analytics_service_details.sql`:

1. Acrescenta categoria/item em faltosos e categoria em cancelados, sem alterar status, preço ou registros históricos por suposição.
2. Cria `cancelled_appointment_amounts`, com RLS exclusiva de administrador autorizado e gravação somente pela credencial de serviço. A coluna de preço não fica na tabela operacional acessível a operadores.
3. Atualiza `save_imported_cancelled` mantendo assinatura, validações, trava por unidade, rejeição de lote antigo, auditoria e transação; preço/categoria entram no mesmo lote atômico. Remover um cancelado explicitamente inelegível remove seu preço pela chave estrangeira. Ausência na resposta preserva os dados anteriores.
4. Cria `save_missed_service_details`, exclusiva de serviço: atualiza somente categoria/item por unidade e ID externo, inclusive em reimportações de faltosos existentes. Não altera status, identidade do paciente ou valores.
5. Aceita chamadas antigas de cancelados sem preço, com cobertura desconhecida. Migração aditiva e reexecutável, com verificação de tipos/referência; divergência deve ser revisada, sem apagar tabelas.

Os dados adicionais serão preenchidos pela rotina existente às 01h (Belém/Brasília), nas janelas já usadas: faltosos dez dias, cancelados quinze dias até D-1. Não altera o agendamento nem executa importação manual. Dados anteriores à janela continuam com os detalhes históricos disponíveis; não há backfill automático, conciliação de ausência ou recuperação de preços desconhecidos fora da janela. Orçamentos continuam seguindo sua importação existente.

## Verificação local

Testes somente com dados fictícios. `bash tests/run-analytics-database.sh` usa PostgreSQL 17 efêmero sem rede/portas e rollback: migração repetida, preços restritos, lote inválido sem alteração parcial, atualização de metadados sem alterar status/preço, ausência preservada e remoção explícita com cascata. Bootstrap é exclusivo de teste local e nunca deve ser executado no Supabase real. Testes de Node verificam soma em centavos, partição de recuperação, detalhes ausentes, fuso, páginas completas e resposta sem valores para operadores. Navegador verifica filtros, pizzas, rankings, leitura diária, erros/nova tentativa, primeiro carregamento e celular com teclado.

Validação desta entrega: 137 testes de Node aprovados; 46 cenários de navegador verificados (45 aprovados na execução completa e o cenário de D-1, após fixar seu relógio de teste, aprovado junto aos outros cinco cenários de cancelados). Migração aplicada duas vezes no PostgreSQL efêmero com verificações de permissões e preservação de dados aprovadas. Capturas desktop/celular revisadas com dados fictícios. Auditoria estática sem novos apontamentos: permanecem sete formulários antigos sem `noValidate`, fora deste escopo. Nenhuma consulta a dados reais, sincronização, migração ou publicação de produção foi executada nesta entrega.

Compilação otimizada de produção (`npm run build`) e verificação TypeScript (`npm run typecheck`) aprovadas.
