# Workflows do n8n (análise de lançamentos)

O **contexto que o agente precisa** é montado no **backend**
(`buildAgentContext` em `pb_hooks/_lancamentos-domain.js`, chamado pelo hook
`pb_hooks/analyze.pb.js`). O n8n recebe só esse contexto no body do webhook —
a lista crua de lançamentos **não** vai mais pelo wire.

## O que o backend manda no body do webhook

Fluxo de **chat** (`POST` no webhook do n8n):

```jsonc
{
  "userMessage": "gasto com a Clinica Pghini valor de 250 ontem",
  "csvDescricaoCategoria": "descricao,categoria\n\"Mercado\",\"Alimentação\"\n...",
  "categorias_unicas": ["Academia", "Aluguel", "..."],
  "contas_unicas": ["ITAU", "NUBANK", "..."],
  "orcamentosUnicos": ["31/10/2025", "30/11/2025"]
}
```

No fluxo de OCR (`/analyze-upload`) vão também `upload-uri`, `record-id`,
`categories` (nomes da aba Categorias) e `categoriasCompletas`.

### Contrato campo a campo (fluxo de chat)

| Campo | Tipo | O que é |
|---|---|---|
| `userMessage` | `string` | a mensagem que o usuário digitou no app. Vem do body do `/analyze-chat` (frontend → backend) |
| `csvDescricaoCategoria` | `string` | CSV `descricao,categoria` — **1 linha por lançamento**, com aspas duplas em volta de cada valor e aspas internas escapadas (`""`). 1ª linha é o header `descricao,categoria` |
| `categorias_unicas` | `string[]` | categorias usadas nos lançamentos, **sem vazio**, ordenadas alfabeticamente |
| `contas_unicas` | `string[]` | contas existentes, **sem vazio**, ordenadas alfabeticamente |
| `orcamentosUnicos` | `string[]` | datas-chave (orçamento) existentes, em `DD/MM/YYYY`, ordenadas por data |

Regras que o backend já garante (não precisa reproduzir no n8n):

- **Nenhum lançamento cru vai pelo wire** — só o contexto acima.
- Categoria vazia é **descartada** de `categorias_unicas`.
- Lançamento **sem orçamento** não gera data-chave (não vem `30/12/1899`).
- Datas-chave nunca vêm como `NaN/NaN/NaN` — o backend parseia a data.
- `csvDescricaoCategoria` mantém a **ordem dos lançamentos** (mais recentes
  primeiro, como o app lista).

### Exemplo pronto pra colar no Webhook node

`exemplo-payload-chat.json` é um body real gerado pelo backend (rodando o
código de `pb_hooks/_lancamentos-domain.js`). Serve pra:

- **Test Data** do node Webhook (n8n: node → *Test Data* → *Save* / *JSON*);
- ou como *Example* no payload do endpoint, pra documentar o contrato.

```bash
# no n8n: Webhook node → Test Data → (colar o JSON) → Save
```

Pra conferir o que o n8n recebeu: o Webhook node expõe
`{{ $json.body.userMessage }}` etc. — o body chega **dentro** de `body`,
porque o webhook é `POST` com `Content-Type: application/json`.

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
credencial. Uma **URL completa por fluxo**:

```bash
# fluxo de OCR (comprovante/imagem)
N8N_WEBHOOK_OCR_URL=https://n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-upload

# fluxo de chat (texto natural)
N8N_WEBHOOK_CHAT_URL=https://n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-chat
```

**Não existe base compartilhada** — cada agente pode rodar num servidor
diferente (o OCR num host, o chat noutro). Os fluxos são independentes: sem a
variável de um deles, só aquele endpoint responde **503**; o outro continua
funcionando.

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
> bater com o que você põe na env var `N8N_WEBHOOK_CHAT_URL` (é a URL
> completa que você cadastra — copie do n8n).

## Fluxo de OCR

O workflow de OCR (`.../analise-upload`) precisa do mesmo ajuste: remover o
node de Code, rewirar `Webhook -> AI Agent` e trocar as expressões pelo
body do webhook. Se você exportar o JSON dele, eu gero a versão ajustada
igual fiz com o de chat.
