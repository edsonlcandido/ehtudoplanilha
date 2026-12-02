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

## Configurar a URL do n8n (variável de ambiente)

A URL do webhook **não fica no código** — o repo é público e essa URL é
credencial. O backend resolve no arranque, por esta ordem:

1. `N8N_WEBHOOK_CHAT_URL` / `N8N_WEBHOOK_OCR_URL` — URL **completa** de cada
   fluxo (tem prioridade sobre a base).
2. `N8N_WEBHOOK_BASE_URL` — base dos dois fluxos; o path é acrescentado
   automaticamente:
   - `<base>/planilha-eh-tudo-analise-upload`
   - `<base>/planilha-eh-tudo-analise-chat`

Exemplo (base já com o prefixo de versão):

```bash
N8N_WEBHOOK_BASE_URL=https://n8n.exemplo.com/webhook/v1
```

Sem nenhuma delas, `/analyze-chat` e `/analyze-upload` respondem **503** —
falha explícita, em vez de tentar chamar uma URL inexistente.

Onde definir:

- **Produção**: variável de ambiente do serviço no Easypanel (container do
  PocketBase).
- **Dev local**: arquivo `.env` na raiz do repo (gitignored).

A resolução está em `pb_hooks/_n8n-helper.js` (`resolveWebhookConfig`) e é
coberta por `tests/n8n-helper.test.mjs`.

## Importar

`planilha-eh-tudo-analise-chat.json` é o workflow já ajustado (nodes,
conexões e pinData no formato novo). No n8n: **Workflows → Import from File**.

> O pinData vem preenchido com o payload novo — dá pra testar o agent
> direto no n8n, sem chamar o backend.
>
> O path do webhook no workflow (`v1/planilha-eh-tudo-analise-chat`) tem que
> bater com o que o backend monta a partir da base. Se você mudar o path no
> n8n, ajuste `PATH_CHAT`/`PATH_OCR` em `pb_hooks/_n8n-helper.js` (ou use a
> URL completa via env var).

## Fluxo de OCR

O workflow de OCR (`.../analise-upload`) precisa do mesmo ajuste: remover o
node de Code, rewirar `Webhook -> AI Agent` e trocar as expressões pelo
body do webhook. Se você exportar o JSON dele, eu gero a versão ajustada
igual fiz com o de chat.
