# Workflows do n8n (análise de lançamentos)

O **contexto que o agente precisa** é montado no **backend**
(`buildAgentContext` em `pb_hooks/_lancamentos-domain.js`, chamado pelo hook
`pb_hooks/analyze.pb.js`). O n8n recebe só esse contexto no body do webhook —
a lista crua de lançamentos **não** vai mais pelo wire.

## Consultar o contexto sem chamar o n8n

`GET /agent-context?limit=100` exige JWT e retorna o mesmo contexto completo
usado pelo `/analyze-upload`, incluindo `categoriasCompletas` e `categories`.
Use `limit=0` para considerar todos os lançamentos na amostra do
`csvDescricaoCategoria`.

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

No fluxo de OCR (`/analyze-upload`) o body é o mesmo **mais** os campos do
comprovante e as categorias da aba `Categorias`:

```jsonc
{
  "upload-uri": "https://planilha.ehtudo.app/api/files/<col>/<rec>/<arquivo>.jpg",
  "record-id": "j159yy15smjersn",
  "csvDescricaoCategoria": "descricao,categoria\n\"Mercado\",\"Alimentação\"\n...",
  "categorias_unicas": ["Academia", "Aluguel", "..."],
  "categories": ["Academia", "Aluguel", "..."],   // a aba Categorias INTEIRA
  "contas_unicas": ["ITAU", "NUBANK", "..."],
  "orcamentosUnicos": ["31/10/2025", "30/11/2025"]
}
```

### Contrato campo a campo (fluxo de OCR)

| Campo | Tipo | O que é |
|---|---|---|
| `upload-uri` | `string` | URL pública do comprovante no PocketBase (montada pelo app, repassada pelo backend sem mexer) |
| `record-id` | `string` | id do registro na coleção `uploads` |
| `csvDescricaoCategoria` | `string` | CSV `descricao,categoria` — 1ª linha é o header |
| `categorias_unicas` | `string[]` | **TODAS** as categorias **usadas** nos lançamentos — é essa que o OCR usa (paridade com o fluxo antigo) |
| `categories` | `string[]` | **todas** as categorias da aba `Categorias` — vai no body mas o fluxo atual não usa; fica disponível se um dia quiser que o agente limite pela lista completa |
| `contas_unicas` | `string[]` | **TODAS** as contas existentes, sem vazio, ordenadas |
| `orcamentosUnicos` | `string[]` | **TODAS** as datas-chave (orçamento) existentes, em `DD/MM/YYYY` |

> `categoriasCompletas` (categoria + tipo + orçamento) também vai no body do
> `/analyze-upload`, mas o workflow atual não usa — fica disponível pra um
> agente que queira validar o **tipo** da categoria além do nome.

### Contrato campo a campo (fluxo de chat)

| Campo | Tipo | O que é |
|---|---|---|
| `userMessage` | `string` | a mensagem que o usuário digitou no app. Vem do body do `/analyze-chat` (frontend → backend) |
| `csvDescricaoCategoria` | `string` | CSV `descricao,categoria` — **1 linha por lançamento**, com aspas duplas em volta de cada valor e aspas internas escapadas (`""`). 1ª linha é o header `descricao,categoria` |
| `categorias_unicas` | `string[]` | **TODAS** as categorias usadas nos lançamentos, **sem vazio**, ordenadas alfabeticamente |
| `contas_unicas` | `string[]` | **TODAS** as contas existentes, **sem vazio**, ordenadas alfabeticamente |
| `orcamentosUnicos` | `string[]` | **TODAS** as datas-chave (orçamento) existentes, em `DD/MM/YYYY`, ordenadas por data |

> As listas saem da planilha **inteira** — só o `csvDescricaoCategoria` é uma
> amostra (as últimas N linhas, `limit` do endpoint). Antes as listas saíam
> só das últimas 100, porque era o Code node do n8n que recebia os
> lançamentos já cortados; no backend a leitura é completa.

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

O contrato dos **dois workflows** é coberto por `tests/n8n-workflows.test.mjs`
(`node tests/n8n-workflows.test.mjs`): falha se voltar a ter node de Code,
referência a `$('Code in JavaScript')`, `entries[]` no pinData ou host/IP
vazado no pinData.

## Importar

- `planilha-eh-tudo-analise-chat.json` — fluxo de chat já ajustado.
- `planilha-eh-tudo-analise-upload.json` — fluxo de OCR já ajustado.

No n8n: **Workflows → Import from File**.

> O pinData vem preenchido com o payload novo — dá pra testar o agent
> direto no n8n, sem chamar o backend.
>
> O path do webhook no workflow (`v1/planilha-eh-tudo-analise-chat` /
> `v1/planilha-eh-tudo-analise-upload`) tem que bater com o que você põe na
> env var correspondente (`N8N_WEBHOOK_CHAT_URL` / `N8N_WEBHOOK_OCR_URL`) — é a
> URL completa que você cadastra (copie do n8n).

> ⚠️ **Guarde o histórico de execução do n8n:** o payload do OCR tem a URL do
> comprovante e (na opção B) o token do usuário. Nada disso deve ser pinned
> num workflow versionado.

## Fluxo de OCR (`planilha-eh-tudo-analise-upload.json`)

Mesmo tratamento do chat: o node **"Code in JavaScript"** foi removido (a
lógica dele virou o `buildAgentContext` do backend) e o fluxo ficou:

```
Webhook  ->  GET-imageUri  ->  AI Agent  ->  Respond to Webhook
```

> O `GET-imageUri` continua no meio — ele baixa a imagem do comprovante
> (`upload-uri`) e entrega o binário pro agente de visão
> (`qwen/qwen3-vl-30b-a3b-instruct`).

As 4 referências do *system message* apontam pro body do webhook:

| Antes | Agora |
|---|---|
| `{{ $('Code in JavaScript').item.json.csvDescricaoCategoria }}` | `{{ $node["Webhook"].json["body"]["csvDescricaoCategoria"] }}` |
| `{{ $('Code in JavaScript').item.json.categorias_unicas }}` | `{{ $node["Webhook"].json["body"]["categorias_unicas"] }}` |
| `{{ $('Code in JavaScript').item.json.contas_unicas }}` | `{{ $node["Webhook"].json["body"]["contas_unicas"] }}` |
| `{{ $('Code in JavaScript').item.json.orcamentosUnicos }}` | `{{ $node["Webhook"].json["body"]["orcamentosUnicos"] }}` |

**A lista de categorias continua sendo `categorias_unicas`** (as que já
foram usadas nos lançamentos) — exatamente como o fluxo antigo. O body do
`/analyze-upload` também traz `categories` (a aba `Categorias` inteira), que
fica disponível se um dia você quiser que o agente limite pela lista completa.

### ⚠️ Achado: o n8n não consegue baixar a imagem (regra de acesso — com você)

O node `GET-imageUri` faz `GET` na URL do comprovante **sem autenticação**. A
coleção `uploads` do PocketBase está com `viewRule: null` (bloqueada), então
o download responde **404** e o agente de visão nunca recebe a imagem:

```
GET https://dev.planilha.ehtudo.app/api/files/pbc_121766130/<id>/<arquivo>.jpg
→ 404  {"code":404,"message":"The requested resource wasn't found."}
```

Isso não é do n8n nem do workflow — é a **regra de acesso** da coleção
`uploads`. As regras do banco são tuas (o banco já está em produção, então
nenhuma migration entra no repo por aqui): sem liberar a leitura do arquivo,
o OCR continua parando **antes** do agente.

> **Vazamento à parte (independe do OCR):** a `listRule` da coleção `uploads`
> está **pública** (`""`) — `GET /api/collections/uploads/records` devolve os
> comprovantes de **todos** os usuários (nome do arquivo + `user_id`). No
> staging eram 25 registros de 2 usuários. Isso deve ser fechado junto com a
> correção acima.

O `pinData` do fluxo foi limpo: sem os 629 lançamentos crus da planilha, sem
`webhookUrl` e sem os headers de debug (vazavam IP do usuário e host interno
do n8n).

### Exemplo pronto pra colar no Webhook node

`exemplo-payload-upload.json` é o body real do `/analyze-upload` (gerado
rodando `pb_hooks/_lancamentos-domain.js` sobre 100 lançamentos). Serve de
*Test Data* do node Webhook, igual ao `exemplo-payload-chat.json`.
