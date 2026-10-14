# Correções de segurança e bugs — 10/10/2026

Implementação local dos achados da revisão. A aplicação ainda não foi publicada e a migration não foi aplicada permanentemente no banco conectado.

## Alterações

- APIs administrativas e de integração recusam sessões com `must_change_password` pendente. O cadastro de usuários utiliza a mesma verificação dos demais métodos.
- Cron, importação manual e importação histórica compartilham validação, normalização de telefone, categorias permitidas, valores positivos e preenchimento do ID do paciente. Registros existentes mantêm status e histórico; apenas IDs ausentes são preenchidos.
- Importação manual retorna `success:false` e HTTP 502 em falhas. Falhas de auditoria são explicitadas, incluindo contagens já persistidas quando disponíveis.
- O diagnóstico da integração envia o bearer também nas consultas ao banco.
- O WhatsApp registra uma solicitação de abertura, sem usar o retorno nulo de `window.open` como indicação de bloqueio.
- Atualizações de status comparam o estado anterior e exigem uma linha efetivamente alterada para atualizar a interface.
- A conciliação usa a mesma unidade e especialidade normalizada, exige relação um a um e deixa casos ambíguos sem confirmação automática. O banco registra o ID do atendimento e impede reutilização entre execuções concorrentes e retries. Confirmação e auditoria são transacionais.
- Valores financeiros são obtidos por RPC protegida por verificação do administrador atual; a consulta comum retorna apenas campos operacionais.
- Next.js atualizado para 15.5.27; React e React DOM para 19.2.8. PostCSS fixado em 8.5.29 por override para corrigir avisos transitivos mantendo Next.js 15. Lockfile gerado.
- Adicionados `.gitignore`, testes de regressão e scripts `test` e `typecheck`.

## Banco de dados

Migration: `supabase/migrations/20261010123353_security_recovery_hardening.sql`.

A migration verifica a flag de troca de senha nos dados atuais do Auth, restringe permissões a leitura operacional e atualização de status, remove permissões de TRUNCATE, protege valores financeiros e adiciona a evidência permanente de conciliação.

As funções privadas que precisam acessar tabelas protegidas usam `SECURITY DEFINER`, `search_path` vazio e verificação explícita de identidade/perfil ativo. A RPC pública financeira usa `SECURITY INVOKER`; a RPC de confirmação é acessível apenas à `service_role`.

**Aplicar a migration junto com a publicação desta versão.** A interface anterior consulta diretamente colunas financeiras; revogar esse acesso antes de atualizar a aplicação interromperia essas consultas. A versão nova também depende da RPC financeira, da RPC de conciliação e do novo resultado de contato.

Não houve alteração permanente de contas, pacientes, políticas ou tabelas no banco em produção. A migration foi executada e testada em uma transação finalizada com ROLLBACK.

## Validação

- Sete testes de regressão em JavaScript: telefones formatados, entradas inválidas, datas impossíveis, acentos/espaços, diferenças de unidade/paciente/especialidade, ambiguidade e duplicação de atendimentos.
- `npm run typecheck` passou.
- `npm run build` passou após as atualizações de dependências.
- `npm audit` retornou zero vulnerabilidades na árvore instalada em 10/10/2026.
- Testes SQL com dados sintéticos confirmaram restrição financeira por perfil, bloqueio de senha provisória, limites de privilégios e persistência de uma única confirmação/auditoria em retries. Script reproduzível em `tests/security-database.sql`; executar dentro da mesma transação da migration, substituindo seu COMMIT pelo script de teste, que termina em ROLLBACK.

Node.js 22.23.3 foi usado a partir de uma pasta temporária, com checksum do download oficial verificado. Os testes TypeScript via `--experimental-strip-types` exigem Node.js compatível.

Limite: não houve teste completo com tela de acesso real, envio de recuperação de senha ou chamadas reais à DrClick. A conciliação ainda depende de especialidades textuais oferecidas pela integração; casos ambíguos exigem revisão humana. Registros confirmados incorretamente antes desta versão não foram alterados automaticamente.
