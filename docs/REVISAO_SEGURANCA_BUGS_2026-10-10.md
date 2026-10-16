# Revisão de segurança e bugs — 10/10/2026

Escopo: código versionado da aplicação, rotas HTTP, autenticação, importação DrClick, conciliação e dependências declaradas. Não foram feitas alterações na aplicação nem chamadas ao banco ou à DrClick.

Atualização após autorização de correção: os achados abaixo descrevem o estado anterior. Consulte [as correções e validações](CORRECOES_SEGURANCA_2026-10-10.md) para o estado atual. As permissões do banco foram posteriormente inspecionadas e a migration foi validada com rollback; não foi aplicada permanentemente.

## Achados prioritários

### 1. Alta — troca obrigatória de senha pode ser contornada nas APIs administrativas

Local: `app/api/admin/operators/route.ts:11`, `app/api/admin/operators/route.ts:85`, `app/api/admin/backfill/route.ts:15`, `app/api/integrations/drclick/import/route.ts:17` e `app/api/integrations/drclick/inspect/route.ts:22`.

A interface bloqueia o painel quando `must_change_password` é verdadeiro (`app/page.tsx:108`), mas essas rotas verificam apenas identidade e perfil ativo. Uma conta administrativa com senha provisória consegue chamar diretamente a API de usuários ou de importação antes de trocar a senha. As operações com service role ultrapassam eventuais restrições de RLS.

Correção recomendada: recusar nessas rotas usuários com troca obrigatória pendente, mantendo a rota de troca acessível. Aplicar a mesma restrição nas políticas de acesso a dados. As políticas atuais não estão disponíveis neste repositório.

### 2. Alta — conciliação confirma faltas sem limitar a unidade e pode reutilizar um atendimento

Local: `app/api/cron/drclick/route.ts:64` e `:67`.

A consulta de faltas usa o ID do paciente, mas não filtra `unit_id`, apesar de os atendimentos serem buscados por clínica. Um atendimento na unidade A pode confirmar uma falta na unidade B. Além disso, cada falta é avaliada isoladamente: duas faltas anteriores do mesmo paciente e especialidade podem ser marcadas como atendidas por um único atendimento posterior. Isso infla indicadores e valores recuperados. Depende de pacientes compartilharem o ID entre unidades ou terem múltiplas faltas, respectivamente.

Correção recomendada: restringir a unidade, definir uma regra explícita para vincular falta e retorno, e persistir o ID do atendimento usado para impedir reutilização. Validar a identidade do procedimento com campos estruturados quando disponíveis.

### 3. Alta — normalização de especialidades remove letras comuns

Local: `app/api/cron/drclick/route.ts:56`.

As expressões `/[\\u0300-\\u036f]/g` e `/\\s+/g` têm barras adicionais. A primeira remove letras comuns; a segunda não compacta espaços comuns. Reprodução em JavaScript com a função existente: `Consulta` vira `onslta`, `Tomografia` vira `omograia`, e `Consulta` e `onsulta` passam a ser iguais. `Consulta  Geral` e `Consulta Geral` continuam diferentes. Há risco de falsos positivos e falsos negativos na confirmação automática.

Correção recomendada: usar `/[\u0300-\u036f]/g` e `/\s+/g`, com casos de acentos, espaços e especialidades distintas.

### 4. Média — versão declarada do Next.js possui correções de segurança pendentes

Local: `package.json:12` (`next: 15.5.12`). Não existe lockfile versionado.

A versão declarada está no intervalo afetado por [GHSA-wfc6-r584-vfw7](https://github.com/vercel/next.js/security/advisories/GHSA-wfc6-r584-vfw7), relativo a cache poisoning em respostas RSC. A exploração depende de caches compartilhados que não separem corretamente as variantes de resposta. A configuração real do implantação não foi inspecionada.

O [comunicado oficial de agosto de 2026](https://nextjs.org/blog/august-2026-security-release) publica correções em 15.5.24 para outras falhas, algumas críticas com pré-condições específicas. Não há evidência nesta revisão de que essas pré-condições se apliquem a este projeto.

Correção recomendada: atualizar para a versão corrigida mais recente compatível, verificar os avisos aplicáveis e versionar o lockfile. React/React DOM também devem ser revisados em conjunto; não foi auditada a árvore efetivamente instalada.

### 5. Média — importação histórica não limpa telefones formatados

Local: `app/api/admin/backfill/route.ts:31` e `:32`.

`/\\D/g` procura uma barra literal seguida de D, em vez de caracteres não numéricos. Reprodução em JavaScript: `(91) 99999-9999` permanece intacto e tem comprimento 15, sendo excluído, apesar de conter 11 dígitos válidos. Outros formatos podem ser persistidos sem limpeza quando seu comprimento bruto passa pelo filtro.

Correção recomendada: usar `/\D/g` e compartilhar a validação de telefone com o cron, incluindo rejeição de números compostos apenas por zeros.

### 6. Média — abertura do WhatsApp interrompe o registro de contato

Local: `app/page.tsx:75`.

`window.open` usa `noopener,noreferrer`, mas o código interpreta retorno nulo como bloqueio do navegador e retorna antes de inserir `contact_events`. Com `noopener`, o retorno nulo é esperado mesmo quando a aba abre, conforme a [documentação de window.open](https://developer.mozilla.org/en-US/docs/Web/API/Window/open#noopener). O usuário recebe uma mensagem incorreta e o evento deixa de ser registrado.

Correção recomendada: preservar `noopener,noreferrer`, mas não usar o retorno como prova de bloqueio. Registrar a tentativa de abertura com uma descrição que não afirme envio de mensagem.

### 7. Média — endpoint de diagnóstico consulta perfil sem o token da sessão

Local: `app/api/integrations/drclick/health/route.ts:10` e `:13`.

O token é passado a `auth.getUser`, mas o cliente usado na consulta da tabela não recebe Authorization global nem uma sessão. A consulta do perfil usa a chave pública; com RLS que exige autenticação, um administrador legítimo recebe 403. Se o perfil estiver legível anonimamente, o endpoint pode funcionar, mas isso exige revisar a exposição da tabela.

Correção recomendada: propagar o bearer para as consultas, como já ocorre nas rotas inspect e import. A [documentação de getUser](https://supabase.com/docs/reference/javascript/auth-getuser) descreve a consulta de identidade pelo JWT; ela não configura uma sessão no cliente de banco.

### 8. Média — importação manual aplica critérios diferentes e perde IDs necessários à conciliação

Local: `app/api/integrations/drclick/import/route.ts:42` e `:46`.

Ao contrário do cron e do backfill, a importação manual não exige valor positivo nem `isAllowedMissedService`. Também não salva `drclick_patient_id`. Assim, aceita registros fora dos critérios adotados nos outros fluxos, e os registros inseridos não são encontrados pela conciliação por ID de paciente. O cron posterior usa `ignoreDuplicates:true`, portanto não preenche automaticamente esse campo nos registros já existentes.

Correção recomendada: compartilhar a transformação e os critérios de elegibilidade entre os três caminhos e salvar o ID do paciente validado.

### 9. Média — importação manual retorna HTTP 200 mesmo quando falha

Local: `app/api/integrations/drclick/import/route.ts:62`, `:64` e `:66`.

Erros de consulta/persistência são colocados nos resumos, mas a resposta final permanece 200 e não tem sinalizador de sucesso global. Uma falha em todas as clínicas pode ser interpretada como sucesso por clientes que verificam apenas HTTP. O resultado da inserção em `audit_events` também é ignorado, permitindo sucesso sem auditoria.

Correção recomendada: retornar resultado agregado explícito, status de falha quando aplicável, contagens de progresso parcial e tratar o erro de auditoria.

### 10. Média — atualização de status pode mostrar sucesso sem alterar o banco

Local: `app/page.tsx:74`.

A atualização verifica somente `error` e altera o estado local. Uma atualização que afete zero linhas, por exemplo após mudança de permissões/RLS, pode não produzir erro e será mostrada como concluída. Também não compara o status anterior, podendo sobrescrever uma atualização concorrente de outro operador ou do cron.

Correção recomendada: retornar e validar a linha modificada e aplicar controle de concorrência pelo status anterior ou por versão do registro.

## Segurança do banco: pendente de verificação

Não há SQL, migrations ou políticas RLS versionadas disponíveis. Como o navegador acessa tabelas diretamente, esconder a aba Financeiro e omitir colunas na consulta não garante sigilo dos valores. É necessário confirmar no Supabase as permissões de coluna/tabela, RLS por unidade, bloqueio de contas inativas, restrições de alteração do próprio perfil e validação de `must_change_password`. Isso é uma lacuna de evidência, não uma vulnerabilidade de banco confirmada.

Confirmar também revogação de sessões nas redefinições/exclusões. Tokens de acesso existentes não devem ser considerados imediatamente inválidos apenas por apagar uma conta; ver [segurança de sessões do Supabase](https://supabase.com/docs/guides/auth/sessions). As rotas administrativas consultam o perfil ativo, mas o acesso direto a dados depende das políticas efetivas.

## Verificação e limites

- Revisão de todos os arquivos TypeScript/TSX e das configurações versionadas.
- Reprodução das duas expressões regulares problemáticas em JavaScript, sem dados reais.
- Consulta a avisos oficiais de segurança e documentação das APIs relevantes.
- Nenhuma credencial real foi identificada nos arquivos inspecionados; UUIDs de clínicas e fundador são identificadores, não segredos. O histórico completo do Git não foi auditado.
- Node.js não está no PATH nem nos caminhos padrão inspecionados; não há `node_modules`. Não foi possível executar build, TypeScript, testes ou `npm audit` neste ambiente.
- Sem validação ao vivo de Supabase, DrClick, políticas RLS, SMTP ou implantação. Nenhum acesso a dados reais foi feito.
- `tsconfig.json` já usa `strict:true`; não foi identificado problema específico nele por inspeção estática.

Prioridade sugerida: proteger APIs com senha provisória; corrigir a conciliação; atualizar dependências; corrigir backfill e WhatsApp; uniformizar importação e resultados; verificar permissões no banco antes de considerar a revisão completa de produção.
