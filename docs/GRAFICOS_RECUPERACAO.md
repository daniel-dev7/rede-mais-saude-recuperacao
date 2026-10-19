# Gráficos de recuperação

Painel: composição financeira em rosca para recuperação ativa, passiva e valor a recuperar de agendamentos. As três parcelas recompõem o potencial dos registros filtrados. Pela decisão de 19/10/2026, o grupo antes não identificado integra a passiva (outros canais), conforme RECUPERACAO_ORIGEM.md. O valor pendente reúne Pendente e Sem Resposta; reagendados e comparecimentos contam como recuperados estimados conforme regra existente. Valores exclusivos de administradores.

Financeiro: série diária de todos os indicadores de recuperação disponíveis, selecionáveis por tipo: valores, quantidades e taxa. Recuperação total estimada soma agendamentos recuperados e orçamentos com contato registrado. Valores monetários são somados em centavos. Regra de origem compartilhada com `lib/recovery-origin.ts`, documentada em [RECUPERACAO_ORIGEM.md](RECUPERACAO_ORIGEM.md). Potencial e recuperação de orçamentos mantêm `quoteSummary` e seus critérios de contato.

## Significado das datas

Preferência confirmada pelo usuário: evolução diária no próprio período. Cada ponto agrupa agendamentos pela data do agendamento e orçamentos pela data de criação em America/Belem, com sua **situação atual**. Não reconstrói o estado do painel em uma data passada, nem atribui receitas à data do pagamento, do contato ou do retorno. Alterar status hoje pode alterar pontos de datas anteriores. A explicação permanece visível na tela.

Dias sem registros apresentam zero. Período completo de até 366 dias, com D-1 como padrão existente. Os demais indicadores continuam consultáveis em intervalos maiores. O dia selecionado mostra crescimento/redução em relação ao dia imediatamente anterior, incluindo dias zerados. Não há comparação fora do filtro. Base anterior zero gera “Sem base percentual”; taxa usa pontos percentuais. Aumento de pendência não recebe classificação automática de sucesso.

## Consulta e interação

Reutiliza unidade/período aplicados. Busca nominal continua restrita a agendamentos no Painel; Financeiro ignora essa busca conforme contrato existente. A seleção do indicador é nativa; o controle deslizante permite escolher o dia por toque e teclado. Tabela alternativa expansível, quinze dias por página, com rolagem interna horizontal em telas estreitas. Sem envio ou alteração de dados.

`GET /api/quotes?view=financial` requer administrador ativo e conserva autorização por unidade. Carrega todas as páginas de dados persistidos, aplica filtro de categoria existente quando informado, retorna somente `summary` e `daily` e não consulta históricos individuais ou bloqueios. O formato diário tem `day`, `openCount`, `contactedCount`, `openAmount` e `contactedAmount`; dias ausentes são completados no cliente. O cliente valida reconciliação entre série e totais. Resposta ausente, inconsistente ou com falha não vira gráfico zerado.

Carregamento e falha de histórico impedem classificar origem. Falhas têm nova tentativa; consultas antigas são canceladas ao trocar filtros. Falha nos agendamentos permite reaplicar filtros. Controles não solicitam importação DrClick. Não exige migração ou alteração de permissões.

## Verificação

Testes usam somente dados fictícios: partição de valores, centavos, dias vazios, fuso na meia-noite UTC, anos bissextos, base zero, pontos percentuais, totais de orçamentos, autorização e resposta sem dados pessoais. Navegador cobre consultas, crescimento/redução, teclado, celular, vazio, erro/nova tentativa e restrição de operadores.

Validação local em 16/10/2026: 127 testes Node aprovados; suíte completa de 37 cenários de navegador aprovada, seguida de seis cenários dos gráficos aprovados após os ajustes finais (incluindo um novo de paginação). Checagem de tipos, build de produção e diff sem erros. Capturas de computador e celular inspecionadas com dados fictícios. Auditoria estática sem novos achados: mantém sete achados anteriores em formulários fora do escopo; lint de DESIGN.md sem erros e com o aviso anterior de ausência de frontmatter YAML. Não houve consulta a pacientes de produção, migração, importação ou publicação em produção nesta implementação.
