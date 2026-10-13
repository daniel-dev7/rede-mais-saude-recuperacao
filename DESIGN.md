---
version: alpha
name: Rede Mais Saúde — Central de Recuperação
description: Painel interno de recuperação de pacientes, com identidade verde e tabelas operacionais.
colors:
  ink: "#172d35"
  muted: "#82929b"
  green: "#207e69"
  border: "#e6edeb"
  background: "#f6f8f9"
typography:
  sans:
    fontFamily: '"DM Sans", Arial, sans-serif'
  display:
    fontFamily: '"Plus Jakarta Sans", sans-serif'
omitted:
  - section: rounded
    reason: Raios existentes definidos por componente em app/globals.css.
  - section: spacing
    reason: Espaçamento existente definido por componente em app/globals.css.
components:
  button: {}
  table: {}
  filters: {}
---

# Contexto visual e de produto

Operadores e administradores da Rede Mais Saúde usam este painel para localizar faltosos, registrar contatos e acompanhar recuperação. Interface em português brasileiro; moeda BRL; datas operacionais em America/Belem. O registro é operacional, com navegação lateral, superfícies claras, destaque verde e tabelas densas. Preservar a identidade existente ao corrigir fluxos.

## Fonte dos tokens
app/globals.css é a fonte canônica; este documento espelha os valores atuais, sem gerar CSS. Os tokens ink/muted/green/border/background correspondem a --ink/--muted/--green/--border/--bg em :root. DM Sans é usado em html/body; Plus Jakarta Sans em títulos e marca. Não foram alterados valores visuais nesta correção.

## Comportamento
Financeiro é exclusivo de administrador, carregado por appointment_financials. Operadores não recebem valores financeiros. Carregamento e erro devem ser visíveis; falha não deve manter resultados antigos como se fossem atuais. Preservar foco de teclado e rolagem horizontal dentro da tabela em telas estreitas. Não expor dados reais em testes ou capturas.

## Limite da revisão
Esta etapa corrige dados e permissões. Não representa uma reformulação visual nem auditoria completa de acessibilidade de todos os fluxos administrativos.
