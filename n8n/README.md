# Workflows do n8n (análise de lançamentos)

O **contexto que o agente precisa** é montado no **backend**
(`buildAgentContext` em `pb_hooks/_lancamentos-domain.js`, chamado pelo hook
`pb_hooks/analyze.pb.js`). O n8n recebe só esse contexto no body do webhook —
a lista crua de lançamentos **não** vai mais pelo wire.

## O que o backend manda no body do webhook

```jsonc
{
  "userMessage": "gasto com a Clinica Pghini valor de 250 ontem", // só no fluxo de chat
  "csvDescricaoCategoria": "descricao,categoria\n\"Mercado\",\"Alimentação\"\n...",
  "categorias_unicas": ["Academia", "Aluguel", "..."],
  "contas_unicas": ["ITAU", "NUBANK", "..."],
  "orcamentosUnicos": ["31/10/2025", "30/11/2025"]
}
```

No fluxo de OCR (`/analyze-upload`) vão também `upload-uri`, `record-id`,
`categories` (nomes da aba Categorias) e `categoriasCompletas`.

## O que mudou no workflow

O node **"Code in JavaScript"** foi removido (a lógica dele virou o
`buildAgentContext` do backend) e o fluxo ficou:

```
Webhook  ->  AI Agent  ->  Respond to Webhook
```

As 4 referências do *system message* do AI Agent apontam agora pro body do
webhook:

| Antes | Agora |
|---|---|
| `{{ $('Code in JavaScript').item.json.csvDescricaoCategoria }}` | `{{ $node["Webhook"].json["body"]["csvDescricaoCategoria"] }}` |
| `{{ $('Code in JavaScript').item.json.categorias_unicas }}` | `{{ $node["Webhook"].json["body"]["categorias_unicas"] }}` |
| `{{ $('Code in JavaScript').item.json.contas_unicas }}` | `{{ $node["Webhook"].json["body"]["contas_unicas"] }}` |
| `{{ $('Code in JavaScript').item.json.orcamentosUnicos }}` | `{{ $node["Webhook"].json["body"]["orcamentosUnicos"] }}` |

O *prompt* continua `{{ $node["Webhook"].json["body"]["userMessage"] }}` e o
*Structured Output Parser* + *Respond to Webhook* não mudam.

## Importar

`planilha-eh-tudo-analise-chat.json` é o workflow já ajustado (nodes,
conexões e pinData no formato novo). No n8n: **Workflows → Import from File**.

> O pinData vem preenchido com o payload novo — dá pra testar o agent
> direto no n8n, sem chamar o backend.

## Fluxo de OCR

O workflow de OCR (`.../analise-upload`) precisa do mesmo ajuste: remover o
node de Code, rewirar `Webhook -> AI Agent` e trocar as expressões pelo
body do webhook. Se você exportar o JSON dele, eu gero a versão ajustada
igual fiz com o de chat.
