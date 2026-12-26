# AGENTS.md — ehtudoplanilha

> Memória de projeto para o agente Mavis (e qualquer outro agente) trabalhar
> neste repo sem precisar perguntar o básico pro Edson. **Documento vivo** —
> atualize ao mexer em coisas que mudam premissas aqui.

---

## 1. O que é o projeto

**Planilha Eh Tudo** — SaaS financeiro multi-tenant onde cada usuário gerencia
lançamentos numa **planilha do Google Sheets própria** (do Drive do user).
O backend sincroniza entre o app e a planilha.

- **Live**: <https://planilha.ehtudo.app>
- **Repo**: <https://github.com/edsonlcandido/ehtudoplanilha>
- **Stack**:
  - Backend: **PocketBase** (SQLite) + JSVM hooks
  - Front web (`src/`): **Vite + TypeScript + Vanilla JS** (sem framework)
  - Front PWA (`pwa/`): **Vue 3 + Vite + vite-plugin-pwa**
  - Integrações: **Google OAuth 2.0** (PKCE), **Sheets API v4**, **Drive API v3**
  - Deploy: **Docker** (multi-stage) em **EasyPanel + Hostinger VPS**
- **Modelo de negócio**: gratuito (básico) + premium (OCR de comprovantes com IA via webhook n8n, app Android nativo em roadmap)

### Conceitos centrais

| Conceito | Onde fica | Quem controla |
|---|---|---|
| Usuários e auth | `users` (collection nativa PB) | PocketBase |
| Tokens Google + sheet_id | `google_infos` (collection) | PocketBase |
| Lançamentos | Planilha Google Sheets do user (aba `Lançamentos`) | Google Sheets |
| Categorias | Planilha Google Sheets do user (aba `Categorias`) | Google Sheets |
| Cache | localStorage do browser | Frontend |

**Premissa fundamental:** os dados financeiros ficam no Drive do próprio
usuário, não no nosso servidor. O PocketBase só guarda tokens + sheet_id.
Isso significa que se o user apagar a planilha, os dados morrem.

---

## 2. Topologia dos DOIS apps dentro do repo

Esse é o ponto onde mais gente se confunde. **São dois apps distintos
no mesmo monorepo**, com builds separados, que o Dockerfile junta em `pb_public/`:

```
ehtudoplanilha/
├── src/                  ← APP 1: Dashboard web (Vite + TS + Vanilla JS)
│   └── dist/             ← output do build (ignorado pelo git)
│
├── pwa/                  ← APP 2: PWA mobile (Vue 3 + Vite)
│   └── pwa/              ← output do build (ignorado pelo git)
│
├── pb_hooks/             ← Backend JS: custom endpoints PB
├── pb_migrations/        ← Schema versionado do PB
├── pb_data/              ← SQLite + storage (ignorado pelo git)
├── pb_public/            ← ⚠️ OUTPUT, regenerado pelo Dockerfile
│   ├── index.html        ← dashboard do APP 1
│   ├── dashboard/        ← páginas do APP 1
│   └── pwa/              ← APP 2 montado aqui
│
└── Dockerfile            ← multi-stage: builda src/ + pwa/ → monta pb_public
```

### APP 1: `src/` — Dashboard web

- **Stack**: Vite 6, TypeScript 5.7, Vanilla JS (módulos ES6), CSS BEM
- **Bibliotecas**: `pocketbase` (SDK JS)
- **Entry**: `src/main.ts` (instancia PB), `src/index.ts` (init de cada página)
- **Roteamento**: baseado em páginas HTML estáticas — cada página tem seu
  próprio `<script>` e importa o que precisa
- **Páginas**: `index.html`, `login.html`, `registro.html`, `dashboard/index.html`,
  `dashboard/lancamentos.html`, `dashboard/categorias.html`, `dashboard/configuracao.html`
- **Blog**: `src/blog/` — posts estáticos (um HTML por post) + `src/blog/index.html`
  (índice). CSS próprio em `src/css/pages/blog.css`. Sai em `dist/blog/`
  (servido pela rota `/blog/{path...}` do PB — vide §9)
- **Componentes**: `src/components/*.ts` (modais, listas, cards, toasts, menu)
- **Serviços**: `src/services/{auth,auth-oauth,google-oauth,sheets,cache,lancamentos}.ts`
- **CSS**: `src/css/` organizado em `base/`, `components/`, `layout/`, `pages/`
- **Build**: `src/dist/` → copiado para `pb_public/` (raiz) pelo Dockerfile

### APP 2: `pwa/` — PWA mobile

- **Stack**: Vue 3 (`<script setup>`), Vite 7, `vite-plugin-pwa`, vue-router 4
- **Foco**: **instalar no celular** (manifest + share target API pra aparecer
  no menu de share de imagens)
- **Entry**: `pwa/src/main.js` (cria app, router, injeta PB)
- **Roteamento**: SPA com `vue-router` (`/`, `/login`, `/agent`, `/dashboard`,
  `/lancamentos`, `/categorias`, `/contas`)
- **Pages**: `pwa/src/components/{HomePage,LoginPage,EntryModal,UploadArea,ChatFAB,CartaoItem,BottomNav}.vue`
  + `pwa/src/pages/{DashboardPage,LancamentosPage,CategoriasPage,ContasPage}.vue`
  (telas do app web migradas para dentro do PWA)
- **Componentes do dashboard**: `pwa/src/components/dashboard/` —
  `BalanceSection`, `BudgetCard`, `DonutChart`, `TopCategories`,
  `CustomCardsSection`, `BalanceAdjustModal`
- **Camada de dados do dashboard**: `pwa/src/services/dashboard.ts` (fala com
  `/get-dashboard-data`, `/get-dashboard-details`, `/get-sheet-entries` e
  `/append-entry`) + DTOs em `pwa/src/types/dashboard.ts`
- **State**: composables (`pwa/src/composables/useAppendEntry.ts`)
- **Config**: `pwa/vite.config.js` define `base: '/pwa/'` e `outDir: 'pwa'`
- **Build**: `pwa/pwa/` → copiado para `pb_public/pwa/` pelo Dockerfile
- **Dev**: roda em `:5174` (porta fixa), proxy `/api` e os 30 custom
  endpoints do PB → PB em `:8090` (vide `vite.config.js`)
- **Shell com largura FIXA**: `.app-content` (`App.vue`) tem `width: 100%` +
  `box-sizing: border-box` e o `html` (`style.css`) tem
  `scrollbar-gutter: stable`. **NÃO remover nenhum dos dois**: `.app-content`
  é item de um flex-column, então o `margin: 0 auto` do desktop desliga o
  `stretch` e a caixa passa a ser **fit-content** — a largura virava
  dependente do conteúdo e clicar num card de orçamento (que cresce e rola a
  página) fazia a tela **encolher e depois crescer sozinha** no desktop
  (corrigido em 2026-12-19, branch `fix/pwa-dashboard-cards-click`).
- **Tela do Agente com altura DEFINIDA**: o `BottomNav` é `position: fixed`
  (70px, token `--bottom-nav-height`), então ele flutua POR CIMA do conteúdo.
  A rota `/agent` (chat) recebe duas classes no `App.vue`:
  `.app-container--agent` (`height: 100dvh` + `overflow: hidden` — sem altura
  DEFINIDA o container cresce com o conteúdo e a conversa longa empurrava o
  campo de texto para baixo do menu) e `.app-content--agent` (flex column +
  `min-height: 0` + `padding-bottom` que reserva a altura do menu).
  **NÃO voltar a usar `height: calc(100dvh - 4.5rem)` na `.agent-page`**: o
  "4.5rem" chutava a altura do cabeçalho e não descontava o menu. Medido em
  2026-12-22: o campo termina 8px acima do menu, com a lista rolando por
  dentro (branch `fix/pwa-agent-input-acima-da-nav`).
- **`100dvh` no shell**: `#app` (`style.css`) e `#app-container` (`App.vue`)
  usam `min-height: 100vh` + `min-height: 100dvh` (fallback). Com só `100vh`
  o app fica mais alto que a área visível no celular (barra de endereço /
  teclado) e o campo de texto do Agente fica escondido.
- **Cache da conversa do Agente (por DIA)**: `pwa/src/services/agent-cache.ts`
  guarda a conversa do chat no `localStorage` **do dispositivo**, com a chave
  por usuário (`agentChat:<id do user>`). Regras:
  - abrir o chat no mesmo dia → restaura a conversa e **não** chama
    `POST /agent-chat` (a mensagem de apresentação só sai quando não há
    cache);
  - virou o dia → o cache é descartado e o agente se apresenta de novo;
  - "Nova conversa" → limpa o cache na hora;
  - o `conversationId` (memória do agente no n8n) é guardado junto — se o
    agente não reconhece mais a conversa (memória reiniciou no n8n), o app
    começa uma conversa nova e tenta de novo **uma vez**.
  ⚠️ O cache guarda só o **texto** das mensagens: o HTML é re-renderizado na
  hora (`marked` + DOMPurify). Limite de 80 mensagens (a conversa inteira
  continua no n8n).

#### Migração das telas do dashboard para dentro do PWA

**Rodada 1 (feito, branch `feat/migrar-dashboard-pwa`):** a tela do Dashboard
passou a ser servida pelo PWA (`/pwa/dashboard`), em Vue, reaproveitando o
backend (as regras continuam em `pb_hooks/`). O que foi portada:
saldo e contas (com faturas do cartão), cards de orçamento (seleção/details),
gráfico de rosca "Gastos por tipo", top 10 categorias + lançamentos da
categoria, "Meus cards" (personalização do dispositivo) e ajuste de saldo.
O botão "+" abre o `EntryModal.vue` que o PWA já usava.

**Rodada 2 (feito, branch `feat/migrar-lancamentos-pwa`):** a tela de
Lançamentos (`/pwa/lancamentos`), em Vue: busca (com debounce), ordenação,
camada de tipo (consolidado/futuro), painel de filtros (bottom sheet),
resumo dos filtros aplicados (pills + total), lista em cards com
editar/copiar/excluir e os modais de edição e de confirmação de exclusão.
O CRUD de lançamentos ficou em `pwa/src/services/lancamentos.ts`
(`/get-sheet-entries`, `/append-entry`, `/edit-sheet-entry`,
`/delete-sheet-entry`); os helpers de formatação, em
`pwa/src/utils/format.ts`.

**Rodada 3 (feito, branch `feat/migrar-lancamentos-pwa`):** a tela de
Categorias (`/pwa/categorias`), em Vue: lista de categorias com badge de
tipo (Receita/Despesa), criar/editar/excluir e **arrastar para reordenar**.
O arrasto é por **Pointer Events** (`pwa/src/composables/useSortable.ts`) —
o drag-and-drop nativo do HTML5 não funciona em touch. A camada de dados
ficou em `pwa/src/services/categorias.ts` (`/get-sheet-categories-complete`
e `/post-categories`) e os DTOs em `pwa/src/types/categorias.ts`.
⚠️ O `POST /post-categories` **sobrescreve a aba inteira** — por isso a tela
sempre envia a lista completa (é assim que o app web funciona também).

**Rodada 4 (feito, branch `feat/migrar-lancamentos-pwa`):** a tela de Contas
(`/pwa/contas`), em Vue: registro de contas (criar/editar/excluir), cartões
de crédito (dia de fechamento/vencimento/limite), "Saldo inicial" (que vira
um lançamento) e a seção de **faturas** (status, valor, compras da fatura e
o botão "Pagar fatura"). O "Pagar fatura" monta a **transferência** (dois
lançamentos, categoria `Transferência`, com a nota `fatura DD-MM-AAAA`) que
quita a fatura — o usuário só escolhe a conta de origem. A camada de dados
ficou em `pwa/src/services/contas.ts` (`/get-contas`, `/post-contas`,
`/ensure-contas-tab`, `/get-card-invoices`) e os DTOs em
`pwa/src/types/contas.ts`. As regras (cartão fora do saldo, derivação da
fatura, status) continuam NO BACKEND.

**Rodada 5 (feito, branch `feat/migrar-lancamentos-pwa`):** o **menu do FAB**
do Dashboard (`/pwa/dashboard`) ganhou as 4 opções do app web
(`src/components/fab-menu.ts`):

- 💲 **Receita/despesa** — o `EntryModal.vue` que o PWA já tinha;
- 📅 **Lançamento futuro** — `components/dashboard/FutureEntryModal.vue`;
  grava com **data e conta VAZIAS** (é isso que o backend marca como
  "futuro") e o orçamento já vem com `meta.proximoOrcamento`;
- ⇄ **Transferência** — `components/dashboard/TransferEntryModal.vue`; são
  DOIS lançamentos (categoria `Transferência`, nota na descrição das duas
  pernas) e origem ≠ destino;
- ⚖️ **Ajuste de saldo** — o `BalanceAdjustModal.vue` (que já existia desde
  a rodada 1) passou a aceitar ser aberto **sem conta pré-definida**: o
  menu mostra um select de contas e o saldo atual acompanha a escolha.

⚠️ **A bottom nav virou componente** (`pwa/src/components/BottomNav.vue`) e é
renderizada pelo `App.vue` — é ela que faz a navegação entre as telas do PWA.

**Migração CONCLUÍDA:** as quatro telas do dashboard (Dashboard, Lançamentos,
Categorias e Contas) já vivem dentro do PWA — e o menu do FAB tem as mesmas
4 opções do app web.

### Por que dois apps?

- **Dashboard** (`src/`): uso no PC, mais denso, planilha + análise visual
- **PWA** (`pwa/`): uso no celular, focado em **lançar rápido** e **compartilhar
  comprovante/imagem** direto do app de share do Android/iOS

> **Convergindo**: as telas do dashboard estão sendo **migradas para dentro do
> PWA** (Vue), uma por etapa — o app web continua existindo e é o destino das
> telas ainda não migradas. Vide a subseção "Migração das telas do dashboard
> para dentro do PWA" em §2.

---

## 3. ⚠️ Regra sagrada: `pb_public/` é OUTPUT, não editar

**O conteúdo de `pb_public/` é regenerado pelo Dockerfile a cada build.**
Ele está no `.dockerignore` (entra no container só via `COPY` dos builds),
**mas continua versionado no git** (40 arquivos de um build antigo) — o
Dockerfile regenera tudo em `/app/pb_public/`, então o que está commitado
é só um artefato desatualizado (vide §15). O `build-and-deploy.sh` faz:

1. Roda `npm run build` em `src/` → `src/dist/`
2. **Apaga quase tudo de `pb_public/`** (preserva só `js/` + `pwa/`)
3. Copia `src/dist/*` pra `pb_public/`
4. O PWA é montado separado pelo Dockerfile direto do `pwa/pwa/` (output do build)

**NUNCA** edite manualmente `pb_public/*.html` achando que está salvando
o trabalho — o próximo build **apaga**.

**Dev local sem Docker:** pra rodar `./pocketbase serve --dev` sem buildar
antes, é preciso popular `pb_public/` local (rodando `npm run build` em
`src/` e `pwa/` e copiando os outputs). O `build-and-deploy.sh` faz isso.

### História: por que `pb_public/` tinha conteúdo legado

O projeto **começou como JS puro** (HTML + ES modules direto em `pb_public/`,
servido pelo PocketBase, sem build step). O foco inicial era aprender JS.
Depois migrou pra **Vite + TypeScript** (`src/` e `pwa/`) e o build virou
multi-stage (Dockerfile).

A estrutura legada ficou commitada por um tempo em `pb_public/js/` (com
código antigo, cópia local do SDK do PocketBase, lodash, etc.) até ser
removida em 2026-08-06 nessa rodada de limpeza. Hoje:
- `pb_public/` é diretório vazio no repo
- O Dockerfile monta o conteúdo em runtime a partir dos builds
- Comentários "Migrado de `pb_public_/js/...`" nos headers de arquivos
  em `src/components/` e `src/services/` ainda referenciam o caminho
  antigo — é histórico, não impede nada, mas se você for reescrever
  algum desses arquivos, pode atualizar a referência.

---

## 4. Setup e dev local

### Pré-requisitos
- Node 18+ (Docker usa node 22-alpine; Vite 7 quer Node 20+)
- PocketBase binary (já commitado em `./pocketbase` no repo, v0.31+)
- Conta Google Cloud com OAuth client (pra testar OAuth)
- *(Sem template no Drive — a planilha é criada do zero pelo hook)*

### Variáveis de ambiente
Arquivo `.env` na raiz (gitignored):

```bash
GOOGLE_CLIENT_ID=seu_client_id
GOOGLE_CLIENT_SECRET=seu_client_secret
GOOGLE_REDIRECT_URI=http://localhost:8090/google-oauth-callback

# Webhooks do n8n (análise de lançamentos) — ver §6.2
N8N_WEBHOOK_OCR_URL=https://n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-upload
N8N_WEBHOOK_CHAT_URL=https://n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-chat
# canal "API" do agente (sessão de chat) — a URL termina em /responses
N8N_WEBHOOK_AGENT_URL=https://n8n.exemplo.com/agent-webhook/<agentId>/responses
```

⚠️ O `.env.example` na raiz **só tem `GOOGLE_REDIRECT_URI`** e o resto
fica em outro lugar — a config completa do OAuth pro login fica
configurada **diretamente no PocketBase Admin UI** (`/_/`), não no `.env`.

⚠️ **A URL do n8n NÃO pode ser hardcoded no repo** (é público e a URL do
webhook é credencial). Sem `N8N_WEBHOOK_OCR_URL` / `N8N_WEBHOOK_CHAT_URL`,
`/analyze-upload` e `/analyze-chat` respondem **503**; sem
`N8N_WEBHOOK_AGENT_URL`, `/agent-chat` responde **503**.

### Comandos (Windows / PowerShell)

```powershell
# 1) Subir o PB (carrega .env)
./pocketbase.exe serve --dev

# 2) Dev do dashboard (src/)
cd src
npm install
npm run dev          # http://localhost:5173 (dashboard, porta fixa)

# 3) Dev do PWA (pwa/)
cd pwa
npm install
npm run dev          # http://localhost:5174 (PWA, porta fixa)
```

### Build local (sem Docker)

```bash
# Dashboard
cd src && npm install && npm run build    # gera src/dist/

# PWA
cd pwa && npm install && npm run build   # gera pwa/pwa/

# Copiar pro pb_public (raiz do repo)
# Em Windows pode usar o build-and-deploy.sh via WSL/Git Bash
# ou rodar manualmente:
Copy-Item -Path src\dist\* -Destination pb_public\ -Recurse -Force
```

---

## 5. Build e deploy (Docker)

O `Dockerfile` (raiz) é multi-stage:

1. **Estágio 1** (`frontend-builder`): builda `src/` com Node 22 → `/build/dist/`
2. **Estágio 2** (`pwa-builder`): builda `pwa/` com Node 22 → `/build/pwa/`
3. **Estágio 3** (imagem final): Alpine 3.22 + PocketBase + os dois builds
   montados em `/app/pb_public/`

```dockerfile
COPY --from=frontend-builder /build/dist/  /app/pb_public/   # dashboard
COPY --from=pwa-builder      /build/pwa/   /app/pb_public/pwa/  # PWA
COPY pb_hooks/ pb_migrations/ /app/        # backend
```

**Roda em `:8090`** (PB serve o `pb_public/` como static files + hooks + admin).

Há também `dockerfile.vite` (legado, sem PWA) — **provavelmente pode ser
removido** se ninguém usa mais.

### Deploy
- **Onde**: Easypanel (Hostinger VPS)
- **Como**: push pro GitHub, Easypanel detecta e rebuilda
- **TLS**: Easypanel termina TLS e passa pro container
- **Domínio**: `planilha.ehtudo.app`

---

## 6. PocketBase — convenções críticas

### Coleções

| Collection | Regra de acesso | Notas |
|---|---|---|
| `users` | `read/write: @request.auth.id = @record.id` | Nativa do PB |
| `google_infos` | `read/write: @request.auth.id = @record.user_id` | Tokens + sheet_id, **1:1 com user** |

Schema de `google_infos` (vide `pb_data/types.d.ts`):
```
user_id            (rel users)
access_token       (text, hidden — não filtrável pelo client)
refresh_token      (text, hidden)
expires_at         (date, opcional)
sheet_id           (text, opcional)
sheet_name         (text, opcional — só informativo, vide §10)
last_success_append_at  (date, opcional)
```

### ⚠️ Regras dos hooks JSVM (PocketBase)

> **Essas regras valem pra QUALQUER hook neste projeto.** Foram aprendidas
> na marra — vide MEMORY.md do agente pra referência completa.

1. **Cada handler roda em contexto isolado** (não existe `globalThis` compartilhado entre `.pb.js`)
2. **`require()` funciona DENTRO do handler, NÃO no top-level**
3. **Helper compartilhado deve ser `.js` puro** (não `.pb.js`)
   - Errado: `_google-sheets-helper.pb.js` (PB rejeita: `module is not defined`)
   - Certo: `_google-sheets-helper.js`
4. **`import` ESM não funciona em nenhum lugar** (PB 0.31+)
5. **Path wildcard no `routerAdd` usa sintaxe Go ServeMux, NÃO path-to-regexp**:
   - Errado: `routerAdd('GET', '/pwa/*', ...)` (nunca faz match)
   - Certo: `routerAdd('GET', '/pwa/{path...}', ...)`
6. **Versão PB**: 0.31+ (do CHANGELOG). `require()` foi adicionado em v0.25.5.
7. **Regra AUTOMÁTICA (trava o bug)**: `node tests/pb-hooks-escopo.test.mjs`
   falha se algum `.pb.js` declarar `const`/`let`/`var`/`function`/`class` no
   top-level e usar isso DENTRO de um corpo de função. Foi exatamente esse bug
   que quebrou `/analyze-chat` e `/analyze-upload` em 2026-12-01
   (`DEFAULT_LIMIT is not defined` → HTTP 500). Rode o teste ANTES de commitar
   qualquer hook.

### Padrão de helper compartilhado

```js
// pb_hooks/_google-sheets-helper.js   ← extensão .js pura!
module.exports = {
  SHEET_NAME_DEFAULT: 'Lançamentos',
  getGoogleInfo(userId) { ... },
  refreshAccessToken(googleInfo) { ... },
  callWithRefresh(googleInfo, request) { ... },
  buildAppendUrl(range, query) { ... },
  parseRowIndexFromRange(updatedRange) { ... }
};
```

```js
// pb_hooks/append-entry.pb.js
routerAdd('POST', '/append-entry', (c) => {
  // require() DENTRO do handler:
  const gsheets = require(`${__hooks}/_google-sheets-helper.js`);

  // ... usa gsheets.callWithRefresh(...)
});
```

**Um helper `.js` pode chamar `require()` de OUTRO helper** — de dentro de uma
função dele: o `require` do JSVM e os globals (`$app`, `$os`, `$http`) ficam
disponíveis no módulo carregado. Ex.: `pb_hooks/_analyze-context.js` carrega
`_google-sheets-helper.js` e `_lancamentos-domain.js` assim.

### Endpoints custom existentes

| Método | Path | Hook | Função |
|---|---|---|---|
| GET | `/auth-check` | `auth-check.pb.js` | **Valida a sessão no servidor** (fonte da verdade). 200 = `{success, authenticated, user}`; 401 = token inválido/expirado. Usado pra limpar o `pocketbase_auth` lixo do localStorage. |
| GET | `/google-oauth-callback` | `google-oauth-callback.pb.js` | Callback OAuth Google |
| POST | `/google-refresh-token` | `google-refresh-token.pb.js` | Renova access_token |
| POST | `/provision-sheet` | `provision-sheet.pb.js` | **Cria planilha do zero** no Drive do user (abas `Lançamentos` + `Categorias` + `Contas` hardcoded, header de Lançamentos e categorias padrão). Idempotente — se já tem `sheet_id`, retorna existing. Nome do endpoint é legado. Lógica toda em `pb_hooks/_provision-helper.js`: tenta a **Sheets API** e, se o Google recusar (403), cai no **fallback da Drive API** (mesmo escopo `drive.file`) — vide §7.4. |
| GET | `/onboarding-status` | `onboarding.pb.js` | O que falta pro user: `hasRefreshToken`, `hasSheetId`, `sheet_id`, `sheet_name`, `precisaConfigurar` — **nunca devolve token** (vide §6.4) |
| GET | `/list-google-sheets` | `google-endpoints.pb.js` | Lista planilhas do user no Drive |
| GET | `/get-current-sheet` | `google-endpoints.pb.js` | sheet_id atual do user |
| POST | `/save-sheet-id` | `google-endpoints.pb.js` | Salva planilha selecionada |
| POST | `/clear-sheet-content` | `google-endpoints.pb.js` | Limpa lançamentos (preserva header) |
| POST | `/delete-sheet-config` | `google-endpoints.pb.js` | Desvincula planilha (zera sheet_id/name) |
| POST | `/revoke-google-access` | `google-endpoints.pb.js` | Revoga tokens Google + limpa config |
| GET | `/config-status` | `google-endpoints.pb.js` | Status de config (token + sheet) |
| GET | `/check-refresh-token` | `google-endpoints.pb.js` | User tem refresh_token? |
| GET | `/env-variables` | `google-endpoints.pb.js` | CLIENT_ID + REDIRECT_URI (público) |
| POST | `/append-entry` | `append-entry.pb.js` | Adiciona lançamento |
| POST | `/edit-sheet-entry` | `edit-sheet-entry.pb.js` | Edita lançamento |
| POST | `/delete-sheet-entry` | `delete-sheet-entry.pb.js` | Deleta lançamento |
| GET | `/get-sheet-entries` | `get-sheet-entries.pb.js` | Lançamentos **já filtrados/ordenados/normalizados** (ver §6.1) |
| GET | `/get-dashboard-data` | `get-dashboard-data.pb.js` | Agregados do dashboard (cards, contas, orçamentos em destaque) — consumido pelo app web **e pelo PWA** (`/pwa/dashboard`) |
| GET | `/get-dashboard-details` | `get-dashboard-details.pb.js` | Detalhes (top 10 categorias, gráfico por tipo) dos orçamentos selecionados — consumido pelo app web **e pelo PWA** (`/pwa/dashboard`) |
| GET | `/get-sheet-categories` | `get-sheet-categories.pb.js` | Lista categorias (legado — **só o PWA** consome) |
| GET | `/get-sheet-categories-complete` | `get-sheet-categories-complete.pb.js` | Categorias com tipo + orcamento |
| POST | `/post-categories` | `post-categories.pb.js` | Sobrescreve aba Categorias |
| GET | `/get-contas` | `contas.pb.js` | Registro de contas da aba `Contas` (+ `tabExists`: a aba existe?) |
| POST | `/post-contas` | `contas.pb.js` | Sobrescreve a aba `Contas` (cria a aba se faltar) |
| POST | `/ensure-contas-tab` | `contas.pb.js` | Cria a aba `Contas` (idempotente) pra planilha antiga, populada com as contas detectadas |
| GET | `/get-card-invoices` | `contas.pb.js` | **Faturas dos cartões de crédito** (PRD-014 Fase 2) — deriva das lançamentos + do registro (ver §6.3) |
| POST | `/analyze-upload` | `analyze.pb.js` | **Análise via n8n (OCR de comprovante)** — monta o contexto e chama o webhook (ver §6.2) |
| POST | `/analyze-chat` | `analyze.pb.js` | **Análise via n8n (texto natural)** — monta o contexto e chama o webhook (ver §6.2) |
| GET | `/agent-context` | `analyze.pb.js` | **Contexto completo do agente** — retorna o mesmo contexto usado pelo OCR, incluindo categorias completas |
| GET | `/planejamento-proximo-mes` | `planejamento-proximo-mes.pb.js` | **Rascunho de previsões do próximo orçamento pro agente** — recorrentes do orçamento de origem, parcelas avançadas (final não repete), QUERO só o comprometido, anti-duplicado com o mês alvo. **Só leitura**: o agente apresenta no chat, o usuário aprova e só então grava via `/append-entry` sem data/conta (regra em `buildPlanejamentoProximoMes`, teste `tests/planejamento-proximo-mes.test.mjs`) |
| POST | `/agent-chat` | `agent-chat.pb.js` | **Sessão de chat com o agente n8n (canal "API")** — repassa a mensagem com o token anexado e devolve a resposta (ver §6.2) |
| GET | `/pwa/{path...}` | `pwa-spa-fallback.pb.js` | SPA fallback pro PWA |
| GET | `/{$}`, rotas literais da raiz, `/dashboard/{path...}`, `/blog/{path...}` | `static-html-cache.pb.js` | HTMLs do site com `Cache-Control: no-cache` (vide §9) |

> **Endpoints legados removidos (2026-12-01):** `/get-financial-summary`
> e `/get-available-months` (hooks `get-financial-summary.pb.js` e
> `get-available-months.pb.js`) — eram o "resumo do mês" e a "lista de
> meses" do frontend pré-migração. Ambos usavam a chave de orçamento no
> formato **"MM/YYYY"**, que **não existe mais**: o orçamento é a
> **DATA-CHAVE** (serial do dia, ex.: 45991 = 30/11/2025). Foram
> substituídos por `/get-dashboard-data` + `/get-sheet-entries`.
> **Não reintroduzir** — o `get-sheet-categories` também é legado, mas vive
> porque o PWA ainda consome.

---

## 6.1. Camada de domínio (onde mora a regra de negócio)

> **Desde 2026-11-25 toda regra de negócio de lançamentos foi pro backend.**
> O frontend (`src/`) só monta o estado da tela e renderiza a resposta.

### Arquivos

| Arquivo | Papel |
|---|---|
| `pb_hooks/_lancamentos-domain.js` | **FONTE ÚNICA** das regras: conversão de data, normalização, classificação, filtros, ordenação, agregações, rótulos de tela (`buildActiveFilters`) e datas-chave sugeridas (`resolveProximoOrcamento` / `resolveOrcamentoMesAtual`). É JS puro (CommonJS) — sem `$app`/`$http` — então roda/testa fora do PB. |
| `pb_hooks/_contas-domain.js` | Regras do **registro de contas** (aba `Contas`, PRD-014): normalização das linhas, parsing de `tipo`/`dia_fechamento`/`dia_vencimento`/`limite`, comparação de nomes de conta (case-insensitive, **sem acento** — `String.prototype.normalize` NÃO existe no goja, então a dobra é por tabela) e `annotateAccounts` (a regra: **cartão de crédito fica fora do saldo total**). **Fase 2**: as regras de **fatura** (`resolveFatura`, `resolveVencimento`, `statusFatura`, `alocarPagamentos`, `buildFaturas`) — ver §6.3. JS puro, testa fora do PB. |
| `pb_hooks/_google-sheets-helper.js` | Leitura da planilha + cache curto (30s) em `$app.store()`. Também lê/cria a aba `Contas` (cache 5min) e cria abas via `batchUpdate addSheet`. `callWithRefresh` aceita `request.sheetId` (ler/escrever numa planilha ainda não configurada). |
| `pb_hooks/_analyze-context.js` | Montagem do CONTEXTO do agente (n8n) a partir da planilha: `csvDescricaoCategoria`, `categorias_unicas`, `contas_unicas`, `orcamentosUnicos`. É `.js` puro, carregado via `require()` DENTRO do handler (top-level de `.pb.js` não é visível no handler — §6 regra 1). |
| `pb_hooks/_onboarding-domain.js` | Regras do onboarding (JS puro): formato do `state` do OAuth (`<userId>|<caminho>`), validação de caminho interno (sem open redirect), `ehSheetIdValido` (o id entra na URL da API), `analisarAbas` (quais abas faltam) e `precisaConfigurar`. |
| `tests/lancamentos-domain.test.mjs` | Teste diferencial: as regras novas precisam bater com as do frontend pré-migração (cópia literal no próprio arquivo). `node tests/lancamentos-domain.test.mjs` (62 verificações) |
| `tests/contas-domain.test.mjs` | Teste do registro de contas: normalização, matching de nome (case/acento), a regra do cartão fora do total **e as regras de fatura** (composição, vencimento, status, alocação do pagamento, adiantamento). `node tests/contas-domain.test.mjs` (63 verificações) |
| `tests/n8n-helper.test.mjs` | Teste da resolução da URL do n8n (env var → URL) + guarda contra URL hardcoded no repo. `node tests/n8n-helper.test.mjs` (12 verificações) |
| `tests/pb-hooks-escopo.test.mjs` | **Guarda do escopo do JSVM**: falha se um `.pb.js` usar, dentro de função, algo declarado no top-level (§6 regra 1 e §13). `node tests/pb-hooks-escopo.test.mjs` (34 verificações) |
| `tests/onboarding-domain.test.mjs` | Regras do onboarding: `state` (formato antigo e novo), caminho interno, `sheet_id` válido, análise das abas, `precisaConfigurar`. `node tests/onboarding-domain.test.mjs` (22 verificações) |

### DTO do lançamento (o que o backend devolve)

```jsonc
{
  "rowIndex": 2,
  "data": 45961.6027777778,        // CRU (compat com PWA) — não usar pra exibir
  "dataSerial": 45961.6027777778,
  "dataLabel": "31/10/2025 14:28",  // pronto pra tela
  "dataInput": "2025-10-31T14:28",  // pronto pro <input datetime-local>
  "conta": "Carteira",
  "valor": -150.5,
  "descricao": "Mercado",
  "categoria": "Alimentação",
  "orcamento": 45961,              // CRU
  "orcamentoSerial": 45961,        // serial do dia = identidade do orçamento
  "orcamentoLabel": "31/10/2025",
  "orcamentoInput": "2025-10-31",  // pronto pro <input date>
  "obs": "compras",
  "isFuturo": false,               // sem data
  "isTransferencia": false,        // categoria "Transferência"
  "isReceita": false,
  "isDespesa": true
}
```

### Regras que hoje moram no backend (não replique no frontend!)

- **Consolidado x futuro**: sem data → `isFuturo: true`. A camada de tipo
  (`tipo`) tem 4 estados: `todos` (os dois checkboxes), `consolidado`,
  `futuro` e `nenhum` (os dois desmarcados).
- **Resumo**: `summarize(entries)` soma **exatamente o conjunto que recebe**
  (exceção: lançamento sem data-chave não entra).
  - **Página de Lançamentos**: o conjunto já vem filtrado pela pilha de
    filtros, incluindo a camada de tipo → se o checkbox "mostrar futuros"
    estiver marcado os futuros entram na soma; se só "futuros" estiver
    marcado a soma é só dos futuros.
  - **Dashboard**: não tem filtro de tipo → soma tudo, **inclusive os
    futuros** — mas **sem a categoria "Transferência"** (ver a regra abaixo).
    O "só executados" do legado era a camada de tipo `consolidado` (estado
    padrão da página de Lançamentos).
- **Transferência**: categoria "Transferência" (**com acento** — mesma regra
  do `isTransferencia`).
  - **Página de Lançamentos**: entra nos somatórios como qualquer outro
    lançamento (pelo sinal do valor: entrada = receita, saída = despesa) e
    conta no `count` do resumo. Não é receita nem despesa "real" (é dinheiro
    trocando de conta), mas **tem de compor o total**: quando o filtro isola
    UMA conta, só entra uma das duas pernas — ignorar a perna deixava o
    "Total de filtros aplicados" divergindo do saldo da conta.
  - **Resumos do dashboard** (`budgets` e `resumo` de `/get-dashboard-data`):
    **IGNORADA** — `domain.semTransferencias(entries)` antes de agregar.
    Somar as duas pernas inflava os dois lados do mês. Um orçamento que só
    tem transferência **não gera card**. O **saldo por conta** (`accounts`)
    continua somando: a transferência move o saldo real. `budgetsInInterval`,
    `meta` e `totalLancamentos` seguem com **todos** os lançamentos.
  - ⚠️ O painel de detalhes (`/get-dashboard-details`) **não** foi alterado.
- **Resumo** (`resumo`): ignora lançamentos **sem orçamento** (data-chave)
- **Intervalo do dashboard**: `hoje-5 .. hoje+35`, calculado a partir do
  `hoje` que o **cliente** manda (o fuso do servidor não pode decidir isso)
- **Gráfico por tipo**: ignora tipos `TRANSFERÊNCIA`, `TRANSFERENCIA`,
  `SALDO`, `RENDA`, `RECEITA`; JOIN com a aba Categorias é case-insensitive
  (fallback "Sem Tipo")
- **Orçamento sem data-chave**: não gera orçamento "31/12/1899" (bug antigo)
- **Orçamento É a data**: a identidade do orçamento é a **data-chave** (serial do
  dia, ex.: 45991 = 30/11/2025). Não existe chave de mês "MM/YYYY" em lugar
  nenhum — nem no DTO, nem nos filtros, nem nas agregações. Duas datas no
  mesmo mês são **dois orçamentos** (um card cada no dashboard).
- **Orçamento sempre como DATA COMPLETA** ("30/11/2026") na tela: coluna
  Orçamento, `<option>` do filtro e pill de filtro mostram a data. Filtrar por
  orçamento não pode mudar a visualização do lançamento.
- **Corte da lista**: a página de Lançamentos mostra no máximo 100 itens —
  o corte é feito pelo backend (`limit=100`), não no frontend.

### Endpoints de leitura

**`GET /get-sheet-entries`** — query params opcionais:
`limit` (100 default, 0 = todas), `offset`, `q`, `conta`, `categoria`,
`orcamento` (serial da data-chave: "45991" — aceita também "30/11/2025" e
"2025-11-30"), `dataInicio`, `dataFim` (`YYYY-MM-DD`),
`tipo` (`todos|consolidado|futuro|nenhum`), `tipoCategoria`
(`QUERO|PRECISO|RENDA|...`, tipo da categoria na aba Categorias —
case-insensitive; nao confundir com `tipo`), `sort` (`original|date|budget_date`),
`hoje` (`YYYY-MM-DD`, dia local do cliente), `fresh=1` (ignora o cache do
servidor).

Resposta: `{ success, entries[], total, count, limit, offset, meta, resumo, filtros }`
- `total` = quantidade que passou pelos filtros (independe do `limit`)
- `meta` = opções dos filtros (`contas`, `categorias`, `descricoes`,
  `orcamentos`) calculadas sobre **todos** os lançamentos (não só os filtrados)
  + `proximoOrcamento` / `orcamentoMesAtual` (datas-chave sugeridas, prontas
  pro `<input type="date">`)
  + `descricoesCategorias` = par **descrição → categoria** pro autocomplete
  (chave = descrição normalizada em minúsculas, ex.: `"mercado": "Alimentação"`)
  — com ele o modal preenche a categoria sozinho quando o usuário escolhe uma
  descrição já usada, sem o front precisar baixar a planilha inteira
- `resumo` = `{ receitas, despesas, saldo, count }` do conjunto filtrado
- `filtros` = eco dos filtros + `ativos[]`: lista dos filtros realmente
  aplicados, cada um com `{tipo, rotulo, valor}` já escrito
  (ex.: `{tipo:'orcamento', rotulo:'Orçamento', valor:'30/11/2026'}`).
  É ela que o frontend usa pra desenhar os pills de "Filtros aplicados" e
  pra decidir se mostra o resumo (lista vazia = nenhum filtro ativo).

**`GET /get-dashboard-data?hoje=YYYY-MM-DD`** — `{ budgets[], budgetsInInterval[],
accounts[], meta, resumo, intervalo }`

**`GET /get-dashboard-details?orcamentos=45961,45963`** — `{ topCategorias[],
contas[], totalGeral, grafico[], graficoTotal, entradasPorCategoria{} }`

## 6.2. Análise via n8n (OCR e chat)

> **A chamada ao n8n mora no BACKEND.** O frontend (dashboard web, PWA ou
> app nativo) manda só o que é da tela; o backend monta o **contexto que o
> agente precisa** (lê a planilha do próprio usuário) e repassa pro webhook.
> Nenhum frontend precisa conhecer a URL do n8n nem baixar a planilha pra
> isso.

**`POST /analyze-upload`** — OCR de comprovante.
- Body: `{ "upload-uri": "https://...", "record-id": "..." }`
  (`upload-uri` = URL pública do arquivo já enviado pelo cliente ao PB;
  o backend **não** monta essa URL porque o host interno não é confiável
  atrás do proxy)
- Query: `limit` (int, default 100; 0 = todos) — quantos lançamentos vão no
  **CSV de referência**. As listas de categorias/contas/datas-chave saem
  sempre da planilha inteira.

**`POST /analyze-chat`** — texto natural ("cria um lançamento de 50 no mercado").
- Body: `{ "userMessage": "..." }`
- Query: `limit` (mesmo do de cima)

**`POST /agent-chat`** — sessão de chat com o agente (canal "API" do n8n,
formato OpenAI Responses). **Não** é o `/analyze-chat`: aquele extrai
lançamentos, este conversa (a memória da conversa fica no agente).
- Body: `{ "message": "...", "conversation": "id-opcional" }`
- O **token do PocketBase** (header `Authorization` da requisição) vai
  **anexado ao texto** da mensagem, no formato
  `<mensagem>\n\nAuthorization: <pb-token>` — é assim que o agente chama
  `GET /agent-context` e lê a planilha do próprio usuário.
  ⚠️ Com isso o token entra no prompt do LLM e fica no histórico de execução
  do n8n (decisão do produto — **não** pinnar payload com token).
- Manda pro canal `{ input, conversation? }` e devolve
  `{ success, reply, conversationId }`. Do payload do n8n sai **só** o texto
  do agente + o id da conversa (o cru não é repassado: ele pode ecoar o
  `input`, que carrega o token).
- Sem `N8N_WEBHOOK_AGENT_URL` → 503. Timeout de 120s (LLM com tools passa
  dos 30s padrão do `$http.send`).
- Arquivos: `pb_hooks/agent-chat.pb.js` (rota) + `pb_hooks/_agent-reply.js`
  (montagem do `input` e leitura da resposta — `.js` puro, testável fora do PB).
- Tela: `pwa/src/components/AgentChatPage.vue`, rota `/agent` do PWA.
  O `ChatFAB` continua intacto (é o lançamento por texto).
- Testes: `node tests/agent-chat.test.mjs`.

**Payload enviado ao n8n — só o CONTEXTO, nunca a lista crua de lançamentos:**

| Campo | O que é |
|---|---|
| `csvDescricaoCategoria` | CSV `descricao,categoria` (aspas escapadas) — referência de descrições pra classificar. É uma **amostra** dos lançamentos mais recentes (`limit`) |
| `categorias_unicas` | **TODAS** as categorias usadas nos lançamentos (ordenadas) |
| `contas_unicas` | **TODAS** as contas existentes (ordenadas) |
| `orcamentosUnicos` | **TODAS** as datas-chave existentes, em `DD/MM/YYYY` (ordenadas) |

> ⚠️ As **listas** vêm da planilha **inteira**; só o **CSV** é amostrado.
> Antes as listas saíam só das últimas 100 — era artefato do Code node do
> n8n, que recebia os lançamentos já cortados. No backend a leitura é
> completa, então o agente conhece todas as categorias/contas/datas-chave
> que o usuário realmente usa (implementado em `buildAgentContext(entries,
> amostra)` — `pb_hooks/_lancamentos-domain.js`).

No `/analyze-upload` vão também `upload-uri`, `record-id`, `categories` (nomes
da aba Categorias) e `categoriasCompletas` (categoria + tipo + orçamento).

> Esse contexto é o **antigo node "Code in JavaScript" do workflow n8n**,
> que foi movido pro backend (`buildAgentContext` em
> `pb_hooks/_lancamentos-domain.js` — função pura, testável fora do PB;
> o hook `pb_hooks/analyze.pb.js` só lê a planilha e repassa).
> O workflow agora lê o contexto direto do body do webhook —
> vide `n8n/README.md`.

**Resposta**: o JSON do n8n é repassado como veio (o cliente aceita array,
`{ cartoes: [] }` ou `{ data: [] }`). Erro do n8n vira 502 com
`{ error: ... }`.

**Arquivos**: `pb_hooks/analyze.pb.js` (rotas),
`pb_hooks/_analyze-context.js` (montagem do CONTEXTO do agente) e
`pb_hooks/_n8n-helper.js` (URL do webhook + POST).
**Workflows**: `n8n/planilha-eh-tudo-analise-chat.json` e
`n8n/planilha-eh-tudo-analise-upload.json` (importar no n8n) — contrato
travado por `tests/n8n-workflows.test.mjs`.

**URL do n8n — variável de ambiente, SEM fallback hardcoded** (o repo é
público; a URL do webhook é credencial e não fica versionada):

| Variável | O que é |
|---|---|
| `N8N_WEBHOOK_OCR_URL` | URL **completa** do fluxo de OCR (ex.: `https://n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-upload`) |
| `N8N_WEBHOOK_CHAT_URL` | URL **completa** do fluxo de chat (ex.: `https://n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-chat`) |
| `N8N_WEBHOOK_AGENT_URL` | URL **completa** do canal "API" do agente, com o `/responses` (ex.: `https://n8n.exemplo.com/agent-webhook/<agentId>/responses`) |

**Não existe base compartilhada**: cada fluxo tem a sua URL porque cada
agente pode rodar num **servidor diferente** (o OCR num host, o chat noutro).
Os fluxos são independentes — um não bloqueia o outro.

> Sem a variável do fluxo, aquele endpoint responde **503** com
> `{ error: 'Análise por IA indisponível: ... não configurada ...' }`.
> Erro do n8n (webhook respondeu non-2xx) vira 502.

⚠️ **Não reintroduzir a chamada direta no frontend.** O PWA já foi migrado
(antes ele chamava a URL do n8n e mandava `entries`/`categories` no corpo).

### Datas-chave sugeridas (formulários)

O backend calcula e entrega prontas em `meta`:

| Campo | Regra | Usado em |
|---|---|---|
| `meta.proximoOrcamento` | 1ª data-chave que ainda vem (>= hoje); senão a última existente; senão dia 1 do mês | modal de lançamento, lançamento futuro, transferência |
| `meta.orcamentoMesAtual` | data-chave que já existe no mês corrente; senão dia 1 do mês | modal de ajuste de saldo |

> ⚠️ **Não recalcule isso no frontend.** Antes da migração cada modal fazia a
> conta por conta própria (e 2 deles converteiam serial Excel pra data com
> um dia de diferença). O `hoje` do cliente é enviado em toda chamada
> (`fetchEntries` manda `hoje` automaticamente) — o fuso do servidor não pode
> decidir a data-chave.

### Cache

- **Servidor**: `$app.store()` (in-memory do processo) com TTL de 30s nas
  linhas de lançamentos e 5min nas categorias. `fresh=1` ignora.
  ⚠️ **Não use variável top-level nos hooks**: no PB 0.31 cada handler roda em
  contexto isolado e `let cache = {}` no topo do arquivo é resetado a cada
  requisição (dá `ReferenceError`). Use `$app.store()`.
- **Cliente**: `localStorage` via `CacheService`, com a query como sufixo da
  chave (`...:sheet-entries:conta=Carteira`). `invalidateCache()` limpa por
  prefixo (`CacheService.clearPrefix`).

### Escrita

`/append-entry` e `/edit-sheet-entry` aceitam a data **crua do formulário**
(`"2025-10-31T14:41"`, `"2025-10-31"`, `"31/10/2025 14:41"` ou serial numérico)
e normalizam no backend com `normalizeWriteDate()`.

---

## 6.3. Faturas de cartão de crédito (PRD-014, Fase 2)

> **A fatura NÃO é armazenada.** Ela é DERIVADA de
> `(data da compra, dia_fechamento)`. A identidade da fatura é a **data de
> fechamento**. `Lançamentos` continua **A:G intocada**.

### Regra de composição

```
data da compra ≤ fechamento(M)  →  fatura fechamento(M)
data da compra > fechamento(M)  →  fatura fechamento(M+1)
```

⚠️ **NÃO existe "data de corte"** — decisão do usuário (PRD-014): quem precisa
compensar o comportamento do emissor (a compra é contada pela data de
postagem) **edita a data do lançamento à mão**. Não reintroduzir coluna nem
parâmetro pra isso.

### Vencimento

O vencimento cai sempre na janela `(fechamento, próximo fechamento]`:

| `dia_fechamento` | `dia_vencimento` | vence |
|---|---|---|
| 25 | 5 | **mês seguinte** (fatura que fecha 25/11 → vence 05/12) |
| 1 | 10 | **mesmo mês** (fatura que fecha 01/11 → vence 10/11) |
| 25 | 28 | **mesmo mês** (28/11) |

Regra: `diaVencimento >= diaFechamento` → mesmo mês; senão → mês seguinte.
O dia é clampado no último dia do mês.

### Status

| Status | Quando |
|---|---|
| `aberta` | ainda acumulando compras (fecha depois de hoje) |
| `aguardando` | já fechou, não venceu |
| `vencida` | venceu sem ser quitada |
| `paga` | quitada (restante ≤ R$ 0,01) |

O `hoje` é o **dia local do cliente** (query `hoje`); o fuso do servidor não
decide o status da fatura.

### O que NÃO compõe a fatura

Só a `Transferência` fica fora. A **perna positiva** da `Transferência` no
cartão é o **pagamento** (quita a fatura); a perna negativa nunca quita.

⚠️ **A categoria `Saldo` COMPÕE a fatura do cartão** (constante
`SALDO_COMPOE_FATURA` em `_contas-domain.js`). No cartão, o lançamento de
categoria `Saldo` é o **saldo** da conta — o **valor inicial** dela (a dívida
que o emissor já tinha cobrado quando o app começou a acompanhar o cartão) ou
a correção que o emissor informou depois ("Fatura agosto", "Atualização
fatura"). É o único jeito de o app conhecer o valor que o emissor realmente
cobrou.

> **O que é a categoria `Saldo`**: é uma categoria/tipo ESPECIAL (tipo `SALDO`
> na aba `Categorias`, criada pelo `provision-sheet`).
>
> - **não é compra nem despesa** — é o **saldo** da conta: o **valor inicial**
>   de uma conta nova (ou a correção do emissor registrada pelo usuário);
> - **na criação da conta** (`src/dashboard/contas.html`): o campo "Saldo
>   inicial" do modal "Nova Conta" cria esse lançamento automaticamente via
>   `POST /append-entry` — categoria `Saldo`, descrição `Saldo inicial`,
>   orçamento `meta.orcamentoMesAtual` e valor **exatamente o informado** (não
>   é delta). Campo vazio ou `0` = nenhum lançamento. Na **edição** o campo
>   não aparece (reenviar o valor criaria lançamentos repetidos — para
>   corrigir o saldo de uma conta que já existe, use o "Ajuste de Saldo");
> - **no cartão** ela compõe a fatura do ciclo em que foi datada;
> - **no dashboard** o tipo `SALDO` é ignorado no gráfico por categoria (não
>   aparece como "gasto") — ver `TIPOS_IGNORADOS_NO_GRAFICO`;
> - ⚠️ **NÃO confundir com o "Ajuste de Saldo" do app**
>   (`src/components/balance-adjust-modal.ts`): ele ajusta uma conta que **já
>   existe** e grava a categoria **"Outras"** (comportamento antigo, mantido).
>   O "Saldo" é só para o **valor inicial**.

> **Por que isso é obrigatório** (dados reais de 03/12/2026, NUBANK):
>
> ```
> saldo do cartão ................. -9.003,35
> compras nas faturas ............. -25.043,03
> pagamentos (transferências) ..... +19.883,68
> "Saldo" (Fatura agosto -3.117,00 + Atualização fatura -727,00) = -3.844,00
> ```
>
> ```
> faturas em aberto COM "Saldo"  =  9.003,35  = saldo do cartão ✓
> faturas em aberto SEM "Saldo"  =  5.159,35  → sobra 3.844,00 sem
>                                                 explicação na tela ✗
> ```
>
> Ou seja: **as faturas em aberto e o saldo do cartão têm que dar o mesmo
> número** — é isso que o usuário confere.

### Ordem das compras dentro da fatura

As compras de uma fatura saem ordenadas pela **data da compra** (da mais
antiga pra mais nova), **não** pela linha da planilha — o `rowIndex` só
desempata quando a data é igual.

### Alocação do pagamento (ordem)

1. **Nota na descrição** — a ação "pagar fatura" escreve `fatura DD/MM/AAAA`
   na descrição → é essa fatura (torna o pagamento determinístico). A nota
   resolve pelo **fechamento OU pelo vencimento** (o vencimento é o que
   aparece no título da tela);
2. **Valor exato** — bate com o restante de uma fatura **já fechada** → é essa;
3. **FIFO** — a fatura em aberto mais **antiga** (por **fechamento**, nunca por
   vencimento — o cartão pode não ter dia de vencimento) que já fechou até a
   data do pagamento;
4. **Sobra = ADIANTAMENTO** — o que passou da fatura mais antiga em aberto foi
   pago **antes** do fechamento: entra na fatura que ainda vai fechar (a mais
   antiga em aberto) e é marcado como `adiantamento` (não como `pago`);
5. **Excedente sem fatura** → `pagamentoExtra` (rotativo/crédito, libera limite).

> ⚠️ **Pagamento NÃO quita fatura que fecha depois dele.** Em 09/10/2026 só
> podem ser quitadas faturas que fecharam até 09/10. Sem essa regra a sobra
> "cascateia" e o app mostra um pagamento em fatura que o usuário nunca quitou
> (foi o bug da fatura de 28/11/2026: "pago R$ 3.843,80" que não existia).
>
> ⚠️ **Transferência da conta PARA ELA MESMA não paga fatura** — as duas
> pernas se anulam no saldo e o dinheiro nem entra no cartão. O backend
> (`ehPagamentoDoCartao`) só trata a perna positiva como pagamento quando a
> outra perna da mesma transferência está em **outra conta**; o frontend
> bloqueia o caso no modal (`transfer-entry-modal.ts`).

> **Limite disponível** = `limite − faturas em aberto + pagamento em excesso +
> crédito em favor`. O crédito em favor (estorno maior que as compras) também
> libera limite — o cartão usou MENOS do que o total em aberto sugere.
>
> ⚠️ Um pagamento abaixo da tolerância (R$ 0,01) **não pode sumir**: ele não
> quita fatura, mas entra no `pagamentoExtra`.

### Endpoint

**`GET /get-card-invoices`** — query: `hoje` (YYYY-MM-DD, do cliente),
`fresh=1`, `max` (histórico por cartão, default 24).

```jsonc
{
  "success": true,
  "hoje": "2026-12-03",
  "faturas": [{
    "conta": "Nubank", "tipo": "CARTAO", "isCartao": true,
    "limite": 5000, "limiteDisponivel": 3150,
    "diaFechamento": 25, "diaVencimento": 5,
    "semFechamento": false,          // true = falta o dia de fechamento
    "totalEmAberto": 1850, "qtdEmAberto": 2, "pagamentoExtra": 0,
    "faturas": [{
      "fechamento": "2026-11-25", "fechamentoLabel": "25/11/2026",
      "vencimento": "2026-12-05", "vencimentoLabel": "05/12/2026",
      "total": 1200, "pago": 400, "adiantamento": 0, "restante": 800,
      "status": "vencida", "parcial": true, "count": 3,
      "itens": [{ "rowIndex": 12, "data": "10/11/2026 14:28",
                  "descricao": "Mercado", "categoria": "Alimentação",
                  "valor": -500 }]
    }]
  }],
  "resumo": { "totalEmAberto": 1850, "qtdCartoes": 1, "qtdFaturasAbertas": 2 },
  "contasSemRegistro": ["Poupança"]   // existem nos lançamentos, não no registro
}
```

> ⚠️ A fatura usa **data civil (ISO)**, não o serial do Excel: ela é um eixo
> NOVO, sem correspondência com a data-chave do orçamento. Por isso as regras
> de fatura vivem em `_contas-domain.js` (independente do
> `_lancamentos-domain.js`) e o módulo continua testável em node.

### Frontend (Fase 2)

- `src/dashboard/contas.ts` — seção "Faturas dos cartões" (renderiza o que o
  backend devolveu) + botão **Pagar fatura**
- `src/components/transfer-entry-modal.ts` — `openTransferEntryModal(prefill?)`
  + campo **Nota**: o prefill da fatura (valor, cartão de destino, nota) faz o
  modal abrir pronto, com o foco no campo que falta (a conta de origem).
  ⚠️ Bloqueia **origem = destino** (transferência da conta pra ela mesma não
  move dinheiro e não quita fatura)
- `src/services/contas.ts` → `getCardInvoices()` (cache
  `CACHE_KEYS.SHEET_CARD_INVOICES`, invalidado a cada lançamento — o
  pagamento da fatura É um lançamento)

### Card do CARTÃO no dashboard ("Saldo e contas")

> O card de uma conta do tipo **CARTAO** **não mostra o saldo** (o saldo de
> um cartão é DÍVIDA, não dinheiro na conta): ele mostra as **FATURAS do
> período** — o mesmo intervalo dos orçamentos em destaque (`hoje-5 ..
> hoje+35`), pela data de **VENCIMENTO**.

```
💳 NUBANK
fatura 05-12-2026      R$ 6.994,00
fatura 05-01-2027      R$ 2.009,15
```

- **Sem total e sem o botão ⚖️ (ajuste de saldo)** no card do cartão — o
  ajuste é de conta (caixa), o cartão só tem fatura.
- **Backend** (`pb_hooks/get-dashboard-data.pb.js`): cada conta `CARTAO` do
  `accounts[]` ganha `faturas: [{ dataLabel, total, pago, restante, status,
  vencimento, fechamento }]` e `semFechamento`.
  - `dataLabel` = "DD-MM-YYYY" (vencimento; cartão sem dia de vencimento cai
    no fechamento).
  - Regra de seleção: `faturasNoIntervalo()` em `pb_hooks/_contas-domain.js`
    (puro, testável) + `intervalCivil()` em `_lancamentos-domain.js` (mesmos
    offsets do `intervalSerials`, mas em data civil — a fatura é data civil).
    ⚠️ Os limites são **ESTRITOS** (`> hoje-5` e `< hoje+35`): a fatura que
    vence exatamente no limite não entra.
  - O "hoje" é o do **CLIENTE** (query `hoje`).
- **Frontend** (`src/components/details.ts`): renderiza a lista de faturas;
  o CSS é `src/css/components/details.css` (`.details__card--cartao`,
  `.details__card-fatura`).

---

## 6.4. Onboarding (wizard de primeiros passos)

**Uma página só** (`/onboarding.html`, responsiva, sem menu lateral) que decide o
passo pelo **estado do servidor** (`/onboarding-status` + `/get-contas`) — não
por flag no localStorage:

| Passo | Quando | O que faz |
|---|---|---|
| 1 | sem `refresh_token` | Autorizar o Google Drive (**não** dá pra pular) |
| 2 | sem `sheet_id` | Cria a planilha nova do app (categorias já preenchidas) |
| 3 | sem contas | Nome/tipo da primeira conta + saldo inicial (categoria `Saldo`) |
| 4 | tudo ok | Resumo + dashboard + guia |

**Login ≠ autorização do Drive**: são dois consentimentos separados. O usuário
pode se cadastrar com e-mail/senha diferentes da conta Google — o requisito é só
usar o Google Sheets/Drive como base de dados.

**Redirect pós-auth**: `redirectAfterAuth()` (`src/services/auth.ts`) consulta
`/onboarding-status`; quem falta algo vai pro wizard, quem já tem tudo vai pro
dashboard. O callback do OAuth volta pro wizard pelo `state`
(`<userId>|<caminho>`), validado em `_onboarding-domain.js` (nada de open
redirect). `configuracao.html` continua existindo pra trocar/desvincular/revogar.

**O app NÃO usa planilha existente do usuário.** Por restrição da API do
Google, ele sempre cria uma planilha nova no Drive do usuário, com as abas
`Lançamentos`, `Categorias` (já preenchida com as categorias padrão — o
usuário pode criar novas) e `Contas`. Quem já tem uma planilha própria copia
os lançamentos pra planilha nova (guia do blog: "Já tenho uma planilha: como
trazer seus dados sem perder nada"). Não documentar nem prometer fluxo de
"adotar/conectar planilha existente".

**Arquivos**: `pb_hooks/onboarding.pb.js` (rotas), `pb_hooks/_onboarding-domain.js`
(regras puras: `state`, caminho interno, `sheet_id` válido, abas),
`pb_hooks/_google-sheets-helper.js`,
`src/onboarding.html` + `src/onboarding.ts` + `src/css/pages/onboarding.css`,
`src/services/onboarding.ts`, `src/services/saldo-inicial.ts` (compartilhado com
`src/dashboard/contas.ts`).

**Testes**: `node tests/onboarding-domain.test.mjs` (22).

---

## 7. Integração Google

### OAuth 2.0

- **Tipo**: Authorization Code com **PKCE** (state + code_verifier no localStorage)
- **Config**: Client ID/Secret ficam **só no PB Admin UI** (collection `users`
  → Options → OAuth2), nunca no frontend
- **Callback**: dois fluxos coexistentes no projeto:
  1. **Login OAuth do user** (PB nativo) → `/api/oauth2-redirect` → hook redireciona pro `/pwa/login` (vide `pwa/OAUTH_CONFIG.md`)
  2. **OAuth pra Sheets/Drive** (custom) → `/google-oauth-callback` → hook troca code por tokens → salva em `google_infos`

- **Por que existem DOIS Client IDs no projeto?** São duas apps OAuth
  distintas no Google Cloud Console — uma pro login, outra pra permissão
  Sheets/Drive. Cada uma tem seu próprio Client ID e Client Secret
  configurados em lugares diferentes (valores **NÃO** commitados por
  segurança, vide `SECRETS.md` se existir):
  | Client OAuth | Onde é usado | Onde fica configurado |
  |---|---|---|
  | **Login** (PB nativo, `listAuthMethods()`) | OAuth login do user | PB Admin UI → `users` collection → Options → OAuth2 |
  | **Sheets/Drive** (custom, hook `google-oauth-callback.pb.js`) | Permissão pra ler/escrever na planilha + listar/criar planilhas no Drive | `.env` na raiz do repo (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`) |
  Se você ver "dois Client IDs diferentes" em logs/devtools, é isso.
  **NÃO** são versões obsoletas — é assim por design.

### Google Sheets API

- **Base URL**: `https://sheets.googleapis.com/v4/spreadsheets`
- **Operações usadas**:
  - `values.append` (range `Lançamentos!A:G` com `valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`)
  - `values.update` (pra edit)
  - `values.clear` (pra clear-sheet-content)
  - `values.get` (pra get-entries)
- **Refresh automático**: helper `callWithRefresh()` em `_google-sheets-helper.js`
  detecta 401 → renova token via `oauth2.googleapis.com/token` → retry

### Google Drive API

- **Listar planilhas**: query `mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`
- **Criar planilha programaticamente** (sem template): feito pelo `provision-sheet.pb.js`
  na primeira vez que o user faz OAuth Google. Usa `POST /v4/spreadsheets` com
  `sheets: [{ properties: { title: "Lançamentos" } }, { properties: { title: "Categorias" } ]`
  (nomes **hardcoded** — vide §8). Depois popula header de `Lançamentos!A1:G1` e
  a lista padrão de categorias em `Categorias!A1:B<n>`. **Não usa template nem copia nada do nosso Drive**.

### 7.4 Criar a planilha (`/provision-sheet`) — Sheets API com fallback na Drive API

> **Por que isso existe**: em 2026-12-04 um usuário novo autorizou o Google e
> o `POST /provision-sheet` respondeu **403**. O hook antigo logava
> `Resposta completa: [object Object]` — a mensagem real do Google era
> **descartada** — e só sabia reagir a 401 (token expirado). Resultado: nem
> o dev nem o usuário sabiam por que o Google recusou.

Ordem de tentativa (tudo em `pb_hooks/_provision-helper.js`):

1. **Sheets API** — `POST https://sheets.googleapis.com/v4/spreadsheets`
   (cria o arquivo E as 3 abas de uma vez).
2. Se o Google responder **401 ou 403** → **renova o token**
   (`refreshAccessToken`) e tenta **uma** vez. O Google não é consistente em
   responder 401 vs 403 pra token inválido/revogado.
3. Se ainda falhar → **fallback da Drive API** — `POST https://www.googleapis.com/drive/v3/files`
   com `mimeType=application/vnd.google-apps.spreadsheet` (o escopo `drive.file`
   permite criar arquivo), e as abas são montadas com `spreadsheets.batchUpdate`
   (`renameSheet` da aba padrão + `addSheet` das outras — o nome da aba padrão
   varia com o idioma da conta: `Sheet1`/`Planilha1`).
4. Se falhar nos **dois** caminhos → responde com a mensagem **real** do Google
   no corpo (`error` + `message` + `hint` + `googleError`) e loga o escopo real
   do token (`tokeninfo`). O `hint` traduz o erro do Google: escopo insuficiente,
   API desabilitada no projeto, sem espaço no Drive, app bloqueado ou cota.

> ⚠️ **O front precisa ler `error.response.message`/`error.response.error`** —
> o SDK do PocketBase só preenche `error.message` com o campo `message` do
> corpo. Sem isso o usuário vê um toast genérico e o motivo se perde.

**Escopo OAuth: `drive.file` (não sensível).** É o que o app pede em
`src/config/env.ts` e o que o Google concede. **NÃO trocar por
`https://www.googleapis.com/auth/spreadsheets`** sem decisão do dono: esse
escopo é **sensível** e obriga a **verificação do app no Google Cloud**
(o `drive.file` dispensa). Na prática `drive.file` serve tanto pro
`spreadsheets.create` quanto pro `files.create` do Drive — e é o que permite
o fallback acima.

**Diagnóstico rápido de um 403 na criação**: `tokenInfo()` (via
`https://oauth2.googleapis.com/tokeninfo`) mostra o escopo realmente concedido
ao token — é a forma de confirmar se o Google recusou por falta de permissão
(`ACCESS_TOKEN_SCOPE_INSUFFICIENT`) ou por política/cota da conta.

**Caso confirmado (2026-12-04)**: usuário novo tomou 403 nos DOIS caminhos.
A Sheets API respondeu 'The caller does not have permission' (genérico) e a
Drive API respondeu 'The user's Drive storage quota has been exceeded' — ou
seja, **a conta do Google está com a cota de armazenamento estourada** e não
consegue criar arquivo nenhum. Por isso o hook agora:

- reporta o erro **mais informado** dos dois (`escolherErroPrincipal`) — sem
  isso o usuário lia 'tente de novo' em vez de 'libere espaço no Drive';
- consulta `drive/v3/about?fields=storageQuota` (best effort) e loga/mostra
  quanto foi usado de quanto (ex.: `Drive: 15,0 GB usados de 15,0 GB`).


### Excel Serial (datas)

Datas no Sheets são armazenadas como **Excel Epoch Serial** (dias desde 30/12/1899).

> ⚠️ **DESDE 2026-11-25 a conversão de data é responsabilidade do BACKEND.**
> Os helpers `src/utils/date-helpers.ts`, `src/utils/sheet-entries.ts` e
> `src/utils/grouping.ts` foram **removidos** — todas as regras que moravam
> neles (conversão de serial, classificação consolidado/futuro, transferências,
> agregações, filtros e ordenação) foram movidas para
> `pb_hooks/_lancamentos-domain.js`. Vide §6.1.
>
> O frontend **não converte mais nada**: consome os campos prontos do DTO
> (`dataLabel`, `dataInput`, `orcamentoLabel`, `orcamentoSerial`,
> `orcamentoInput`, `isFuturo`, `isTransferencia`...).

Helpers (agora no backend, `pb_hooks/_lancamentos-domain.js`):

```javascript
excelSerialToCivil(serial)          // serial → {y,m,d,hh,mi,ss}
civilToExcelSerial(civil)           // → serial
civilToExcelSerialDia(civil)        // → serial (só dia)
formatDateLabel(civil)              // "DD/MM/YYYY"
formatDateTimeLabel(civil)          // "DD/MM/YYYY HH:MM"
formatDateInput(civil)              // "YYYY-MM-DD"
formatDateTimeInput(civil)          // "YYYY-MM-DDTHH:MM"
parseDateValue(raw)                 // serial | "DD/MM/YYYY" | "YYYY-MM-DD" → civil
parseOrcamentoFiltro(raw)           // "45991" | "30/11/2025" | "2025-11-30" → serial
normalizeWriteDate(raw, comHora)    // payload do form → texto pro Sheets
```

**Regra de formatação** (do `arquitetura.md`, atualizada):
- Planilha armazena como serial (Sheet faz auto-conversão com `USER_ENTERED`)
- Backend **converte** e devolve o DTO pronto (label + input + flags)
- Frontend só **exibe** os campos prontos
- Na escrita, o frontend manda o valor cru do formulário
  (`"2025-10-31T14:41"`, `"2025-10-31"`) e o backend normaliza pra
  `DD/MM/YYYY HH:mm` / `DD/MM/YYYY` antes de gravar
- Formato brasileiro `DD/MM/YYYY` é a "interface" com o Sheets

### Estrutura da planilha (criada no primeiro acesso)

**Aba `Lançamentos` (A:G):**

| Col | Campo | Tipo | Formato |
|---|---|---|---|
| A | data | Data/Hora | `DD/MM/YYYY HH:mm` (formato BR) |
| B | conta | Texto | ex: "Carteira", "Banco" |
| C | valor | Número | positivo=receita, negativo=despesa |
| D | descricao | Texto | max 255 chars |
| E | categoria | Texto | deve existir na aba Categorias |
| F | orcamento | Data | `DD/MM/YYYY` (só data) |
| G | observacao | Texto | opcional |

**Aba `Categorias` (A:C):**

| Col | Campo | Tipo | Notas |
|---|---|---|---|
| A | categoria | Texto | Chave única |
| B | tipo | Texto | `QUERO`, `PRECISO`, `RENDA`, `INVESTIMENTOS` |
| C | limite | Número | Orçamento mensal (opcional) |

**Validação recomendada** (manual na planilha, vide `arquitetura.md` §3.2):
- Coluna E de Lançamentos → data validation apontando pra `Categorias!A:A`

**Aba `Contas` (A:E)** — registro de contas (PRD-014, Fase 1):

| Col | Campo | Tipo | Notas |
|---|---|---|---|
| A | conta | Texto | Chave única (case-insensitive, sem acento). Casa com a coluna B de `Lançamentos` **por nome** |
| B | tipo | Texto | `CONTA` (padrão) \| `CARTAO` (cartão de crédito) |
| C | dia_fechamento | Número 1–31 | Define a fatura (Fase 2). Vazio = cartão sem fatura (a UI avisa) |
| D | dia_vencimento | Número 1–31 | Define o vencimento (Fase 2). Vazio = fatura sem vencimento |
| E | limite | Número | Limite do cartão (R$). Fase 2 mostra o limite disponível |

> ⚠️ A coluna `conta` de `Lançamentos` **continua texto livre** — o registro
> não é foreign key. Isso mantém a retrocompatibilidade com planilhas já
> existentes e não bloqueia lançamento com conta fora do registro.
> O vínculo é por NOME, comparado de forma tolerante
> (`_contas-domain.js` → `normalizeContaKey`: lowercase + dobra de acento +
> trim). Erro de digitação real ("Nubank Gold" vs "Nubank") **não** casa —
> por isso a Fase 2 devolve `contasSemRegistro` e a UI avisa ("cadastre com o
> mesmo nome"). Trocar o campo `conta` do formulário por `<select>` do registro
> é **backlog**.

**Regra da Fase 1:** conta marcada como `CARTAO` **não entra na soma do
saldo total** — o saldo de um cartão é DÍVIDA (fatura em aberto), não dinheiro
na conta. A marca é decidida no BACKEND (`annotateAccounts` em
`_contas-domain.js`) e chega no DTO como `excluidoDoTotal: true`. O frontend
só obedece a marca (`src/components/details.ts` → `somarSaldoTotal`).

**Regra da Fase 2:** o mesmo registro vira a **fatura** — dia de fechamento
define o ciclo, dia de vencimento define quando vence, limite define o total
disponível. Ver §6.3.

---

## 8. ⚠️ Contrato de nomes: abas Sheets são hardcoded

> **As abas `Lançamentos`, `Categorias` e `Contas` são parte do CONTRATO DO
> PRODUTO.**
> Não usar o `sheet_name` salvo em `google_infos` — é só informativo.

**Aplicar em TODOS os hooks** que mexem com Sheets:
- `append-entry`, `edit-sheet-entry`, `delete-sheet-entry`
- `get-sheet-entries`, `get-sheet-categories-complete`
- `clear-sheet-content` e qualquer outro que referencie aba
- `contas` (aba `Contas` — `gsheets.CONTAS_SHEET_NAME`)

Sempre usar a constante: `gsheets.SHEET_NAME_DEFAULT` (= `'Lançamentos'`).
Para categorias, o helper provavelmente tem `CATEGORIES_SHEET_NAME`
(= `'Categorias'`) — confirmar se existe no `_google-sheets-helper.js`.
Para contas: `gsheets.CONTAS_SHEET_NAME` (= `'Contas'`).

Se o user renomear a aba na planilha, **ele quebrou a integração** —
não é config personalizável. Não tem como contornar sem mudar o código.

**Por quê**: o `google_infos.sheet_name` é só pra display ("minha planilha de
dezembro"). Se a UI permitisse que o user renomeasse e a gente confiasse no nome
salvo, teríamos ambiguidade (duas planilhas com mesmo nome, etc).

---

## 9. Frontend `src/` — convenções

> ⚠️ **O frontend do dashboard NÃO tem regra de negócio.** Filtro, ordenação,
> agregação, conversão de data e classificação são do backend (§6.1).
> Se você precisa de um campo novo na tela, **adicione no DTO do backend** —
> não converta nada no TS.

### Estrutura de arquivos
- Cada página HTML tem um `<script type="module" src="...">` apontando pro TS
  correspondente. Ex: `dashboard/lancamentos.html` → `dashboard/lancamentos.ts`
- Páginas do dashboard: `index` (dashboard), `lancamentos`, `categorias`,
  `contas` (registro de contas/cartões — PRD-014), `configuracao`
- Componentes ficam em `src/components/*.ts` (são funções, não classes —
  vide `entry-modal.ts`, `lancamentos-list.ts`)
- Lógica de página fica em `src/dashboard/*.ts` (controller)
- Compartilhado vai pra `src/services/` ou `src/components/`
- **`src/utils/` foi removido** (as regras foram pro backend). Se precisar
  criar algo lá, pergunte antes — provavelmente é regra de negócio e o lugar
  certo é `pb_hooks/_lancamentos-domain.js`.

### Padrão de serviço
```typescript
// src/services/sheets.ts
import { pb } from '../main';
import { API_ENDPOINTS } from '../config/env';
import { CacheService, CACHE_KEYS } from './cache';

export class SheetsService {
  static async getSheetCategoriesComplete(forceRefresh = false): Promise<CategoryComplete[]> {
    if (!forceRefresh) {
      const cached = CacheService.get<{ categoriesComplete: CategoryComplete[] }>(
        CACHE_KEYS.SHEET_CATEGORIES_COMPLETE
      );
      if (cached) return cached.categoriesComplete || [];
    }
    const response = await pb.send<{ categoriesComplete: CategoryComplete[] }>(
      API_ENDPOINTS.getSheetCategoriesComplete
    );
    CacheService.set(CACHE_KEYS.SHEET_CATEGORIES_COMPLETE, response);
    return response.categoriesComplete || [];
  }
}
```

### Serviço de lançamentos (`src/services/lancamentos.ts`)
- `fetchEntries(query)` — manda os filtros pro backend e devolve
  `{ entries, meta, resumo, total, filtros.ativos, ... }` já prontos
  - **manda `hoje` (dia local) automaticamente** — o backend precisa dele pra
    sugerir a data-chave dos formulários
- `fetchDashboardData(hoje, fresh)` / `fetchDashboardDetails(orcamentos, fresh)`
- `invalidateCache()` — limpa por prefixo (as chaves carregam a query)
- `hojeLocal()` / `primeiroDiaDoMes()` — helpers de data local (o `primeiroDiaDoMes`
  é só fallback de rede; a regra é do backend)

### Cache (localStorage)

`src/services/cache.ts`:
- **TTL padrão**: 5 minutos (300.000ms)
- **Chaves** (`CACHE_KEYS`):
  - `ehtudoplanilha:sheet-entries` (+ sufixo com a query)
  - `ehtudoplanilha:sheet-categories`
  - `ehtudoplanilha:sheet-categories-complete`
  - `ehtudoplanilha:dashboard-data`
  - `ehtudoplanilha:dashboard-details`
- **Invalidação automática**: após `append`, `edit`, `delete` — sempre limpa
  `sheet-entries` + `sheet-categories` + os caches do dashboard
- **Logout**: `CacheService.clearAll()` antes de limpar auth
- `CacheService.clearPrefix(prefix)` limpa todas as chaves com um prefixo
  (necessário porque a chave de lançamentos inclui os filtros)
- ⚠️ `CacheService.clear(CACHE_KEYS.SHEET_ENTRIES)` **não invalida nada**: a
  chave real é `ehtudoplanilha:sheet-entries:<query>`. Usar sempre
  `clearPrefix` para `sheet-entries` (e para os caches do dashboard).

### Cards personalizados do dashboard (`src/components/custom-cards.ts`)

> Seção **"Meus cards"** — substitui a antiga seção fixa "Gastos por contas"
> (que saiu em 2026-12-04). Spec: `docs/prd/PRD-015-cards-personalizados-dashboard.md`.

- O botão **+** (`#addCustomCardBtn`) abre um modal com as **mesmas opções do
  filtro da página de Lançamentos**: conta, categoria, orçamento, busca, data
  início, data fim + a camada de tipo (consolidados/futuros).
- O **título do card** é montado pelo BACKEND: `filtros.ativos` (que já vem com
  o texto pronto — ex.: `NUBANK`, `30/10/2026`, `01/11/2026 — 30/11/2026`,
  `"mercado"`) unido por `" - "`.
- O **valor** também vem do backend: `GET /get-sheet-entries` com os filtros do
  card e `limit=1` (o `resumo.saldo` é a soma do conjunto filtrado INTEIRO, não
  da página). O frontend **não soma nada**.
- ⚠️ A personalização é **DO DISPOSITIVO**: `localStorage` na chave
  `dashboardCustomCards` (`{ id, filtros, nome? }[]`). Não vai pra planilha nem
  pro servidor — cada navegador tem a sua lista (mesmo contrato do antigo
  `excludedAccounts`).
- ⚠️ Bug do framework (picnic.css): ele fixa `height` nos inputs (2.1em) e nos
  selects (2.2em); com o `box-sizing: border-box` global + o padding do
  `.form-control`, sobra ~7px de caixa de texto e o **texto do select aparece
  cortado/esmagado**. A correção é a **altura explícita** no CSS do modal
  (`#customCardModal .entry-modal__form .form-control { height: 2.75rem }`) —
  mesma técnica do `.conta-modal__select`.

### Cache HTTP do site (`?v=` + `Cache-Control`)

> Duas peças diferentes, ambas necessárias pro site atualizar no celular.

**1. `?v=timestamp` nos assets** — plugin `htmlTransformPlugin` em
`src/vite.config.ts`. O Vite **não** hasheia os nomes dos arquivos
(`entryFileNames: 'assets/[name].js'`), então a query é o que quebra o
cache do bundle.

⚠️ **O `?v=` tem que ficar DENTRO das aspas**: `src="/assets/x.js?v=123"`.
Se ficar depois (`src="/assets/x.js"?v=123`), o parser HTML trata o
`?v=123` como atributo solto e o browser baixa a URL **sem** query — o
cache nunca quebra. Esse bug ficou no ar até 2026-11-26.

**2. `Cache-Control` no HTML** — hook `pb_hooks/static-html-cache.pb.js`
(helper `pb_hooks/_static-html-cache.js`).

O handler estático padrão do PB responde `pb_public/` com **só**
`Last-Modified` (sem `Cache-Control` nem `ETag`). Sem Cache-Control o
browser aplica cache **heurístico** (RFC 9111 §4.2.2: 10% da idade do
arquivo, teto de 24h) e continua servindo o HTML velho — que aponta pros
bundles velhos — por horas/dias. O `?v=` sozinho não resolve: ele só
ajuda quando o HTML é servido fresco.

O hook registra as rotas de HTML do site com o **mesmo** serving de arquivo do
PB, só que com `Cache-Control: no-cache, must-revalidate`:
- `/{$}` → a raiz `/` (index.html)
- rotas **literais** da raiz: `/login.html`, `/registro.html`,
  `/primeiros-passos.html`, `/prints.html`, `/privacidade.html`, `/termos.html`
- `/dashboard/{path...}` → páginas do dashboard (subpasta, sem colisão)
- `/blog/{path...}` → blog (subpasta, sem colisão): índice em `/blog/` e posts em
  `/blog/<post>.html`

⚠️ **Diretório vs arquivo no blog**: `/blog/` responde **200** com o
`index.html` (o `http.FileServer` serve o índice da pasta), mas
`/blog/index.html` responde **301** (redirect canônico do Go pro `./`).
**Ligar o blog sempre por `/blog/`**, nunca por `/blog/index.html`.

⚠️ **NUNCA registrar rota catch-all (ex.: `/{path}`) nesse hook.** Ela
sombreia as rotas do próprio PocketBase: foi exatamente o que quebrou o admin
em 2026-11-26 — `/_` (que o PB redireciona 30x para `/_/`) caía no catch-all
e voltava 404 ("File not found"). Rotas literais não sombriam nada.
`/_`, `/_/` e `/_/index.html` têm de continuar respondendo como o PB manda.

⚠️ **Regras do JSVM nesse hook**:
- `$apis.static` resolve o arquivo pelo **parâmetro `{path...}` da rota**
  (não pela URL) — por isso as rotas com wildcard precisam de root de FS
  relativo. Para rota **literal** use `c.fileFS($os.dirFS(dir), 'arquivo')`.
- O binding é `$os.dirFS` (**minúsculo**). `$os.DirFS` não existe → 400.
- Dentro do handler **não dá pra usar variável de topo do `.pb.js`**
  (escopo isolado) — só literais e o que vier do `require()` feito
  DENTRO do handler.

Ao **adicionar uma página HTML nova na raiz** (entry point do Vite), lembrar
de registrar a rota literal no `static-html-cache.pb.js` — senão ela volta pelo
handler padrão do PB (com cache heurístico).

**Blog** (`src/blog/`): os posts são entry points do Vite **também**
(`src/vite.config.ts` → `rollupOptions.input`, chave **sem barra**, ex.:
`post_comecar`) e saem em `dist/blog/`. A rota do PB é a de subpasta
(`/blog/{path...}`), então **um post novo não precisa de rota nova** — mas
precisa: (a) da entrada no `rollupOptions.input`, (b) do link no
`src/blog/index.html` e (c) do `../` nos `href`/`src` (o post está um nível
abaixo da raiz: `../favicon.svg`, `../css/main.css`, `../registro.html`).
Sem (a) o HTML não entra no build; com `./favicon.svg` o build quebra.

Os assets em `/assets/*` seguem no handler padrão do PB (sem
`Cache-Control`): a query `?v=timestamp` no HTML já os busta a cada build.

### Auth
- **PocketBase SDK** (cliente `pocketbase` v0.26+)
- Token guardado no localStorage pelo SDK (chave `pocketbase_auth`)
- Header: `Authorization: <token>` (NÃO cookie — confirmado via `/debug-auth`)
- **A sessão é validada no SERVIDOR**: `GET /auth-check` (hook
  `pb_hooks/auth-check.pb.js`). 200 = sessão ok, 401 = token inválido/expirado.
  É a fonte da verdade da sessão.
- ⚠️ `pb.authStore.isValid` (check local) olha **SÓ a claim `exp`** do JWT:
  um token com assinatura inválida e `exp` no futuro passa como "válido".
  Nunca decida sessão por ele — só por `checkSession()`.
- **Sessão inválida → limpa o storage**: `clearSession()` (caches +
  `pb.authStore.clear()`, que remove a chave `pocketbase_auth`) e redireciona
  pro `/login.html`. É isso que destrava o app quando sobra um token lixo.
- **Interceptor global de 401**: `src/services/auth.ts` (dashboard) e
  `pwa/src/pocketbase.ts` (PWA) registram um `pb.afterSend` que limpa a
  sessão em QUALQUER 401 e leva o user pro login (no PWA, via o evento
  `pwa:sessao-invalida`, escutado em `pwa/src/App.vue`).
  ⚠️ O `afterSend` **precisa devolver `data`** — o SDK substitui o corpo da
  resposta pelo valor retornado; devolver `undefined` faz TODAS as chamadas
  do SDK devolverem `undefined`.
- **Erro de rede (status 0) NUNCA invalida a sessão** — só um 401 explícito
  do PocketBase. Uma queda de internet não pode deslogar o usuário.
- **Keep-alive da sessão (renovação do token)**: o token da coleção `users`
  dura **7 dias** (`604800s` — default do PocketBase) e o app ficava sem
  renovar nada: passados 7 dias, TODO endpoint que exige auth caía em 401
  (inclusive o chat do agente, que precisa do token).
  - `renewSessionIfNeeded()` — `src/services/auth.ts` (dashboard) e
    `pwa/src/pocketbase.ts` (PWA): usa `isTokenExpired(token, 24h)` do SDK e,
    se faltar menos de 1 dia, chama `pb.collection('users').authRefresh()`.
  - **A renovação é PROATIVA** (antes de expirar): o `authRefresh()` do PB
    >= 0.42 devolve 401 pra token EXPIRADO (não renova) e não limpa o
    `pocketbase_auth` do storage. Ou seja: ele estende a sessão, mas não
    "resuscita" sessão morta — nesse caso o usuário entra de novo.
  - Dispara: ao abrir o app, quando a aba volta pra frente
    (`visibilitychange`) ou a janela ganha o foco, e a cada 30 min com o app
    aberto (`pwa/src/services/session.ts` → `startSessionKeepAlive()`).
  - No interceptor de 401 (PWA) a renovação é tentada ANTES de limpar a
    sessão: se o token ainda era válido (401 por outro motivo), a sessão
    sobrevive. Trava de reentrância impede o `authRefresh()` de se chamar em
    loop (o 401 da própria renovação não renova de novo).
  - O chat do agente (`pwa/src/components/AgentChatPage.vue`) reenvia a
    mensagem **uma vez** se o 401Vier e o token conseguir ser renovado.
- ⚠️ O PocketBase **não emite refresh token** pro login do usuário (ao
  contrário do Google): o token de sessão é a única credencial. Pra sessão
  mais longa, a opção é aumentar o `authToken.duration` da coleção `users`
  no Admin UI do PB.
- **Debug**: `pb_public/debug-localstorage.html` serve pra inspecionar localStorage

### Variáveis de ambiente (Vite)
- `src/config/env.ts` define a config por ambiente (dev/prod)
- `VITE_POCKETBASE_URL` e similares
- `src/vite-env.d.ts` declara os tipos

---

## 10. Frontend `pwa/` — convenções

### PWA / Manifest
- `base: '/pwa/'` (importante pra deploy em EasyPanel)
- `display: 'standalone'` (aparece como app instalado)
- **`share_target` no manifest** é o coração do app: permite o user
  **compartilhar imagem do app de galeria/fotos** direto pro PWA
  (vide `vite.config.js`)
- Aceita: `image/jpeg`, `image/png`, `image/gif`, `image/webp`
  (PDF **removido do manifest em 2026-08-08** — o agente n8n não tá
  preparado pra ler PDF. **Ideia em aberto** pra reativar no futuro:
  melhorar OCR pra extrair texto de PDF, então readicionar
  `application/pdf` aqui e em `pwa/vite.config.js`)

### Service Worker
- `pwa/src/sw.js` usa `workbox-precaching` + `workbox-routing`
- Estratégia: `injectManifest` (não `generateSW`)
- **CRÍTICO**: `denylist: [/\/pwa\/login/]` no NavigationRoute
  - Motivo: `/pwa/login` é o `redirect_uri` do OAuth callback. Se o SW
    interceptar e servir `/pwa/index.html`, o handler pode descartar os
    query params (`code` + `state`) e o callback OAuth nunca é processado.
- POST em `/pwa/` (do share target) é interceptado e os dados são
  guardados em `Cache API` (`share-target-cache`), depois redireciona
  pro app com `?share=true`. A `HomePage.vue` lê do cache e exibe.

### Roteamento
- `vue-router` com `createWebHistory('/pwa/')`
- Rotas: `/` (HomePage, requiresAuth) e `/login` (LoginPage)
- `testLogin` no sessionStorage: bypass de auth pra testes (NÃO usar em prod)
- **Sessão validada no servidor**: `HomePage.vue` chama `GET /auth-check` no
  `verificarToken()`; 401 → limpa o `pocketbase_auth` e volta pro `/login`.
  O interceptor de 401 em `pwa/src/pocketbase.ts` cobre as outras chamadas
  (evento `pwa:sessao-invalida` → `App.vue` redireciona pro `/login`).

### OAuth Login
- Fluxo manual com `listAuthMethods()` + `authWithOAuth2Code()`
- State e codeVerifier no localStorage
- O callback do PB nativo (`/api/oauth2-redirect`) cai no `/pwa/login` —
  config resolvida no PB Admin (vide `pwa/OAUTH_CONFIG.md`). Login
  funciona em ambos os apps (dashboard e PWA). **NÃO MEXER** sem testar
  em ambos.
- **Callback URL no Google Console**: `https://planilha.ehtudo.app/api/oauth2-redirect`
  (NÃO `/pwa/login` direto)

### Variáveis (Vite) — estratégia "Opção C", **zero .env files**

**Não existem `pwa/.env.development` nem `pwa/.env.production`.** Todas
as URLs são derivadas em `pwa/src/config.ts` baseado em
`import.meta.env.DEV`:

- **PocketBase**: SDK recebe `POCKETBASE_URL` **absoluto** baseado em
  `isDev`:
  - Dev: `http://localhost:5174/` → Vite proxy do PWA intercepta
    `/api/*` e os 21 custom endpoints, repassando pro PB em `:8090`.
  - Prod: `` `${window.location.origin}/` `` → o PB do **mesmo host** que
    serviu o PWA. Assim o **mesmo bundle** funciona em produção e em
    staging (`dev.planilha.ehtudo.app` → backend de staging), sem URL
    fixa no código.
  - **⚠️ NÃO passar `''` (vazio):** o `buildURL()` do
    `pocketbase@0.26.x` (vide `pocketbase.es.mjs:1`) trata URL
    vazia/relativa como `window.location.origin +
    window.location.pathname + baseURL + path`. Como o PWA roda em
    `/pwa/login` (subpath), isso monta
    `http://host/pwa/login/api/...` em vez de `http://host/api/...` e
    quebra **todas** as chamadas do SDK. **Esse bug também quebraria
    em prod** se o PWA tentasse fazer chamadas via SDK a partir de uma
    rota em `/pwa/...`. A regra é: sempre URL absoluta.
  - **⚠️ NÃO fixar o host de produção aqui.** Em 2026-12-01 o PWA tinha
    `https://planilha.ehtudo.app/` hardcoded: aberto no staging, ele
    chamava `/analyze-chat` (e todo o resto) **na produção** — o
    usuário testava o app do staging e batia no backend de prod. O
    dashboard (`src/config/env.ts`) já usava `window.location.origin`;
    o PWA ficou para trás.
- **Dashboard URLs** (`DASHBOARD_URL`, etc): em dev apontam pra
  `http://localhost:5173/`; em prod usam paths relativos
  (`/dashboard/...`).
- **Webhooks n8n** (OCR/Chat): **não ficam no frontend**. O PWA chama
  `/analyze-upload` e `/analyze-chat` (paths relativos) e o **backend**
  (`pb_hooks/analyze.pb.js`) é que fala com o n8n — a URL do n8n é env
  var do servidor (ver §6.2).
- **Endpoints PB** (`/get-sheet-entries`, etc): usados como paths
  relativos (sem `https://...`), mesma lógica do PB base.

Se precisar override temporário em dev (ex: webhook local), é
só editar `pwa/src/config.ts` — não precisa de env file.

O único var de Vite injetado é `APP_VERSION` (via `define` no
`vite.config.js`, lendo do `package.json`).

---

## 11. Fluxos principais (resumo)

### 11.1 Onboarding de user novo
1. User cria conta em `registro.html` (PB nativo) → **já fica logado**
   (`authWithPassword`); se o login automático falhar, cai no login
2. `redirectAfterAuth()` consulta `/onboarding-status`: falta algo →
   `/onboarding.html`; tudo ok → dashboard (vide §6.4)
3. **Passo 1** (sem `refresh_token`): botão "Autorizar o Google Drive" →
   `GoogleOAuthService.startAuthFlow(userId, '/onboarding.html')` — o `state`
   vai como `<userId>|<caminho>`
4. Google → `/google-oauth-callback?code=...&state=...` → o hook troca code por
   tokens, salva em `google_infos` e redireciona pro caminho do `state`
5. **Passo 2** (sem `sheet_id`): `POST /provision-sheet` (cria a planilha
   nova do app do zero, com a aba `Categorias` já preenchida; idempotente —
   se já tem `sheet_id`, retorna `action: existing`; 401/403 → renova o token
   e tenta 1x; depois cai no fallback da Drive API e devolve a mensagem real
   do Google no corpo — vide §7.4). O app não usa planilha existente do
   usuário: quem já tem uma copia os lançamentos pra planilha nova.
6. **Passo 3** (sem contas): `POST /post-contas` + lançamento de saldo inicial
7. **Passo 4**: resumo → dashboard
8. `configuracao.html` continua sendo o caminho pra trocar/desvincular/revogar

### 11.2 Adicionar lançamento (fluxo normal)
1. User preenche form (em `EntryModal.vue` no PWA ou `entry-modal.ts` no dashboard)
2. Frontend formata datas pra `DD/MM/YYYY` ou `DD/MM/YYYY HH:mm`
3. `POST /append-entry` com payload
4. Hook valida, pega `google_infos`, monta `values:[[...]]`
5. Sheets API `values.append` (atômico, sem race condition)
6. Hook retorna `success: true, rowIndex`
7. Frontend invalida cache (`sheet-entries` + `sheet-categories`)
8. Frontend recarrega

### 11.3 Lançamento futuro
Mesmo fluxo, mas `data` e `conta` ficam vazios. Linha vai pra planilha
com colunas A e B em branco.

### 11.4 Transferência entre contas
Frontend faz **DOIS POSTs** sequenciais em `/append-entry`:
- Saída: `valor: -X, conta: origem`
- Entrada: `valor: +X, conta: destino`
- Mesma descrição, mesma data, mesma categoria "Transferência"

### 11.5 Compartilhar imagem no PWA
1. User abre app de galeria, escolhe imagem, "Compartilhar"
2. PWA aparece na lista de share targets (do `manifest.share_target`)
3. Android/iOS faz POST pra `/pwa/` com a imagem
4. Service Worker intercepta o POST, guarda no `Cache API`
5. SW redireciona pro app (`/pwa/?share=true`)
6. `HomePage.vue` lê do cache, exibe preview, manda pro webhook
   n8n (`VITE_WEBHOOK_URL`) que faz OCR e retorna os dados extraídos
7. User confirma/ajusta e adiciona o lançamento

---

## 12. Tarefas comuns — como fazer

### Adicionar endpoint novo no PB
1. Criar `pb_hooks/<nome>.pb.js`
2. Usar `routerAdd('GET|POST', '/path', handler, $apis.requireAuth())` se precisar auth
3. Se compartilhar lógica com outros hooks, criar `<nome>-helper.js`
   (extensão `.js` pura) e usar `require(\`${__hooks}/_helper.js\`)`
   DENTRO do handler
4. Documentar no cabeçalho do arquivo
5. **Não usar `globalThis`** — handlers são isolados
6. **Não usar `import`** — só `require()`
7. Se for mexer com Sheets, usar `gsheets.callWithRefresh()` e constante
   `SHEET_NAME_DEFAULT`
8. Se a endpoint devolver lançamentos, **reusar o DTO** do
   `pb_hooks/_lancamentos-domain.js` (`normalizeRows` + `serializeEntry`) —
   nunca montar o payload na mão
9. **Reinicie o PocketBase** depois de mexer em hooks (PB 0.31 não recarrega)
10. Registrar o path novo em **três** lugares, senão o endpoint não existe
    em dev nem pro PWA:
    - `src/config/env.ts` → `API_ENDPOINTS`
    - `src/vite.config.ts` → `POCKETBASE_CUSTOM_ENDPOINTS` (proxy do dev)
    - `pwa/vite.config.js` → `POCKETBASE_CUSTOM_ENDPOINTS` (proxy do dev)

### Adicionar/mudar uma regra de negócio de lançamentos
1. Editar `pb_hooks/_lancamentos-domain.js` (é a fonte única)
2. Rodar `node tests/lancamentos-domain.test.mjs` — o teste compara com as
   regras do frontend pré-migração (se a mudança for intencional, atualizar
   as duas pontas e o comentário do teste)
3. Se a regra affecta o DTO, adicionar o campo em `src/types/index.ts`
4. **Nunca** reintroduzir a regra no `src/` (o frontend só renderiza)

### Mudar o que aparece na tela (label, pill, texto de option)
- O texto que o usuário lê é decided no **backend**:
  - `meta.orcamentos[].label` → texto do `<option>` do filtro de orçamento
  - `filtros.ativos[].valor` → texto do pill em "Filtros aplicados"
  - `entry.orcamentoLabel` → coluna "Orçamento" da lista
- Se precisar de um texto novo, calcule no `pb_hooks/_lancamentos-domain.js`
  e mande pronto no JSON — não monte no componente.

### Adicionar campo novo no DTO (ex.: novo campo na planilha)
1. Adicionar a coluna no DTO em `pb_hooks/_lancamentos-domain.js`
   (`normalizeRows`)
2. Propagar no `serializeEntry` (é o que vai pro JSON)
3. Tipar em `src/types/index.ts`
4. Renderizar no componente (`src/components/*.ts`)

### Adicionar página nova no dashboard (src/)
1. Criar `src/<pagina>.html` + `src/<pagina>.ts`
2. Importar `main.ts` no topo do `.ts` (instancia PB)
3. Adicionar link de navegação em `src/components/user-menu.ts` se aplicável
4. CSS em `src/css/pages/<pagina>.css` + import em `src/css/pages.css` (se houver)
5. Adicionar endpoint no PB se precisar

### Adicionar página/componente no PWA (pwa/)
1. Criar componente em `pwa/src/components/<Nome>.vue` com `<script setup lang="ts">`
2. Adicionar rota em `pwa/src/main.js` no array `routes`
3. Se precisar de auth, setar `meta: { requiresAuth: true }`
4. Proteger com `meta.requiresAuth` no `beforeEach` (já existe o padrão)

### Adicionar nova URL/config
1. Adicionar constante em `pwa/src/config.ts` (com fallback
   baseado em `import.meta.env.DEV`)
2. Importar e usar nos componentes
3. Se for endpoint do PB que vai ser chamado via fetch direto
   (não via SDK), usar path relativo (Vite proxy cuida em dev,
   PB serve em prod)

### Debugar cache do frontend
- Abrir `http://localhost:8090/debug-localstorage.html` (servido pelo PB)
- Ou DevTools → Application → Local Storage → `ehtudoplanilha:*`
- `CacheService.clearAll()` no console

### Debugar hook PB
- `console.log()` direto no hook → aparece nos logs do PB (`./pocketbase serve --dev`)
- Pra hot-reload de hook, basta dar refresh no PB (ele reimporta)
- Pra hot-reload de helper, **mesma coisa** (require é cached por execução, então
  reiniciar o PB ou matar o runtime é necessário pra garantir)

---

## 13. Gotchas e pegadinhas conhecidas

| Tema | Detalhe |
|---|---|
| **PB JSVM handlers isolados** | Variáveis/funções top-level num `.pb.js` NÃO são visíveis DENTRO do handler → `ReferenceError: X is not defined` (HTTP 500 em produção; local pode "funcionar" por acaso). Declare DENTRO do handler, ou mova pra helper `.js` puro e carregue com `require()` dentro do handler. **Trava automática:** `node tests/pb-hooks-escopo.test.mjs`. |
| **Estado entre requisições no PB** | Top-level **de dentro do handler** também não sobrevive: `let cache = {}` no topo do `.pb.js` dá `ReferenceError: cache is not defined` na 2ª request (PB 0.31 isola o escopo). Use `$app.store()` (in-memory do processo, não sobrevive restart). |
| **Hook não faz hot-reload** | PB 0.31: alterar um `.pb.js` só loga "File ... changed, please restart the app manually". **Reinicie o processo** pra carregar a mudança. |
| **Extensão de helper** | Helper compartilhado **deve ser `.js` puro** (não `.pb.js`). Senão PB rejeita com `ReferenceError: module is not defined`. |
| **Path wildcard em `routerAdd`** | Usar `{path...}` (Go ServeMux), NÃO `*` (path-to-regexp). |
| **`/pwa/login` no SW** | Deve estar no `denylist` do NavigationRoute senão OAuth callback perde os query params. |
| **Abas Sheets hardcoded** | `Lançamentos` e `Categorias` são contrato. NÃO ler do `google_infos.sheet_name`. |
| **`pb_public/` é output** | Não editar. Próximo build apaga. **Mas está versionado no git** com um build antigo (40 arquivos) — não confie nele como fonte da verdade; o Dockerfile regenera. |
| **`?v=` fora das aspas** | `src="/assets/x.js"?v=123` → o browser baixa SEM a query e o cache nunca quebra. Tem que ser `src="/assets/x.js?v=123"`. |
| **HTML sem `Cache-Control`** | O PB só manda `Last-Modified` → cache heurístico (10% da idade) → o celular fica no app velho. Resolvido pelo hook `static-html-cache.pb.js` (vide §9). |
| **Catch-all sombreia rota do PB** | `routerAdd('GET', '/{path}', ...)` casa paths de 1 segmento — inclusive `/_` (admin do PB), que voltava 404. **Nunca** usar catch-all; use rota literal. |
| **`$os.dirFS` (minúsculo)** | O binding do JSVM é `$os.dirFS(dir)`. `$os.DirFS` não existe → `TypeError` → 400. |
| **`$apis.static` usa o wildcard** | O handler do PB resolve o arquivo pelo **parâmetro `{path...}` da rota**, não pela URL. Rota sem wildcard → 404/301 errado. |
| **`pwa/pwa/` commitado** | Output do build do PWA. Commitado pra rodar dev sem buildar, mas em prod o Dockerfile regenera. |
| **Largura do shell do PWA** | `.app-content` é item de um flex-column: com `margin: 0 auto` a largura vira **fit-content** (depende do conteúdo) e a tela "pula" de largura quando um card de orçamento é clicado. Fix: `width: 100%` + `box-sizing: border-box` em `.app-content` e `scrollbar-gutter: stable` no `html` (a barra de rolagem também não pode mudar a largura do viewport). |
| **Menu fixo por cima do conteúdo** | O `BottomNav` é `position: fixed` (70px): ele **flutua sobre** o conteúdo, não empurra ele. Qualquer tela de altura cheia precisa reservar a altura dele (`--bottom-nav-height` + `env(safe-area-inset-bottom)`) — foi assim que o campo de texto do Agente sumiu atrás do menu (2026-12-22). E o container precisa de altura **definida** (`height`, não só `min-height`): com `min-height` a altura fica indeterminada e o container cresce junto com o conteúdo, levando o campo de texto para baixo do menu quando a conversa é longa. |
| **Excel Serial** | Desde 2026-11-25 o **backend converte e devolve o DTO pronto** (`dataLabel`, `dataInput`, `orcamentoSerial`...). Frontend não converte mais nada (§6.1). |
| **Orçamento = DATA** | O orçamento é a **data-chave** (serial do dia). **Não existe chave de mês "MM/YYYY"** — nem no DTO, nem nos filtros, nem nas agregações. Duas datas no mesmo mês são DOIS orçamentos. Antes de 2026-11-25 a coluna Orçamento usava `excelSerialToMonthLabel` e mostrava "11/2026" — não voltar atrás disso. |
| **`hoje` do cliente** | Toda chamada que dependa de "hoje" manda `hoje=YYYY-MM-DD` (dia local). O fuso do servidor não pode decidir data-chave nem intervalo. |
| **`USER_ENTERED` no Sheets** | Permite enviar string `"31/10/2025 14:41"` e Sheets converte automaticamente pra serial. |
| **OAuth login vs OAuth Sheets** | Dois fluxos distintos. Login usa PB nativo + redirect custom. Sheets/Drive usa hook custom `/google-oauth-callback`. |
| **403 do Google no `/provision-sheet`** | A mensagem real do Google vem no corpo da resposta (`error`/`message`/`hint`) — o SDK do PB só preenche `error.message` com o campo `message`. **NÃO logar `console.log(resposta.json)`**: o PB imprime `[object Object]` e o motivo se perde (foi assim que um 403 ficou sem diagnóstico em 2026-12-04). Use `JSON.stringify`. |
| **CLIENT_SECRET** | Só no PB (env var ou Admin UI). Nunca no frontend. |
| **Token no localStorage** | Chave `pocketbase_auth` (gerenciado pelo SDK). NÃO cookie. Token lixo/expirado trava o app — a limpeza mora em `clearSession()` (`src/services/auth.ts`) e no interceptor de 401. |
| **`afterSend` precisa devolver `data`** | O SDK faz `data = await pb.afterSend(res, data, opts)` — o corpo da resposta é **SUBSTITUÍDO** pelo retorno. Devolver `undefined` faz TODAS as chamadas do SDK devolverem `undefined` (quebra o app inteiro, silenciosamente). |
| **Login com senha errada é 400** | `auth-with-password` devolve **400** ("Failed to authenticate."), não 401. Não tratar 400 como sessão inválida (não limpar o token do usuário). |
| **Token inválido = 401 do próprio PB** | Com `Authorization` inválido/expirado, o PB responde 401 **antes** do handler do hook (middleware de record auth). O corpo é o default do PB, não o do hook — o frontend decide pelo **status**. |
| **`authWithOAuth2()` automático** | Dá timeout (EventSource connect too long). Usar fluxo manual com `listAuthMethods()` + `authWithOAuth2Code()`. |
| **dev vs prod env** | PWA usa estratégia "Opção C" — **zero .env files**,
URLs derivadas em `pwa/src/config.ts` baseado em
`import.meta.env.DEV`. Dev: localhost:5174 + proxy → PB:8090.
Prod: `window.location.origin` → **PB do mesmo host** (staging fala com
staging, prod com prod). **POCKETBASE_URL sempre absoluto**
(vide §10 — URL vazia quebra o `buildURL` do pocketbase@0.26.x). **NUNCA
fixar o host de produção**: o PWA hardcoded chamava a produção mesmo
aberto no staging (bug de 2026-12-01). |
| **Easypanel** | Termina TLS, mas NÃO envia `X-Forwarded-Host` (só `X-Forwarded-Proto`). Em prod, `request.url` chega como `localhost:3000` no Next.js — mas isso é problema de outro projeto (arvio), aqui não tem isso. |

---

## 14. Documentação de referência (no repo)

| Doc | Onde | Cobre |
|---|---|---|
| `README.md` | raiz | Apresentação + setup básico |
| `arquitetura.md` | raiz | **Arquitetura completa**, fluxos, formato de dados, sistema de cache — **leitura obrigatória** |
| `principaisFluxos.md` | raiz | **Desatualizado** — descreve estrutura antiga do `src/` (sem `pwa/`). Útil só como histórico. |
| `CHANGELOG.md` | raiz | Changelog do PocketBase (parece ser o upstream). Não é changelog do projeto. |
| `LICENSE.md` | raiz | MIT |
| `pb_hooks/README.md` | `pb_hooks/` | Documenta endpoints Google OAuth |
| `tests/lancamentos-domain.test.mjs` | `tests/` | Teste diferencial das regras de lançamentos (backend vs frontend antigo). Rodar: `node tests/lancamentos-domain.test.mjs` |
| `tests/n8n-helper.test.mjs` | `tests/` | Teste da resolução da URL do n8n (env var) + guarda contra URL hardcoded. Rodar: `node tests/n8n-helper.test.mjs` |
| `docs/prd/PRD-015-cards-personalizados-dashboard.md` | `docs/prd/` | Spec dos "Meus cards" (cards personalizados do dashboard, personalização no dispositivo) |
| `pwa/OAUTH_CONFIG.md` | `pwa/` | **Setup OAuth login** do PWA — bem completo |
| `pwa/ref/20251122 OAUTH_SETUP.md` | `pwa/ref/` | Idem, mais antigo |
| `pwa/ref/20251122 OAUTH_IMPLEMENTATION_SUMMARY.md` | `pwa/ref/` | Resumo da implementação |
| `pwa/ref/20251128 Authentication.md` | `pwa/ref/` | Fluxo de autenticação |
| `src/docs/20251105 CONFIGURACAO-DOCUMENTATION.md` | `src/docs/` | Página de configuração |
| `src/docs/20251105 ENTRY-MODAL-DOCUMENTATION.md` | `src/docs/` | Modal de lançamento |
| `src/docs/20251105 JS_ORIGINAL_RESUMO.md` | `src/docs/` | Histórico do código JS antes de migrar pra TS |
| `src/docs/20251122 OAUTH_SETUP.md` | `src/docs/` | OAuth (legado) |
| `src/docs/20251122 OAUTH_IMPLEMENTATION_SUMMARY.md` | `src/docs/` | OAuth (legado) |

**Nota**: tem documentação duplicada entre `src/docs/`, `pwa/ref/` e
`pwa/*.md` — provavelmente acumulada em diferentes ondas de refactor.
Vale a pena uma passada de limpeza eventualmente.

---

## 15. Pendências / débitos técnicos

Itens que valem atenção mas não estão quebrando nada:

- [ ] `principaisFluxos.md` desatualizado (estrutura antiga do `src/`)
- [ ] Documentação duplicada entre `src/docs/`, `pwa/ref/`, `pwa/*.md`
- [ ] Falta confirmar helper de `CATEGORIES_SHEET_NAME` no `_google-sheets-helper.js`
- [ ] `pb_public/` continua **versionado no git** com um build antigo (pré-migração
      das regras de negócio). O Dockerfile regenera em produção, então não quebra
      o deploy — mas o artefato commitado é uma armadilha. Duas saídas:
      desversionar (`git rm -r --cached pb_public` + `.gitignore`) ou passar a
      rebuildar e commitar a cada deploy.

**Já limpos nesta sessão (2026-08-06):**
- ✅ `dockerfile.vite` (legado) — deletado
- ✅ `pwa/src/components/HelloWorld.vue` (template Vue) — deletado
- ✅ `src/docs/20251105 CONFIGURACAO-DOCUMENTATION.md` — stub substituiu conteúdo
- ✅ `src/docs/20251105 JS_ORIGINAL_RESUMO.md` — stub substituiu conteúdo
- ✅ Conteúdo de `pb_public/` (snapshot antigo commitado) — tudo deletado
- ✅ Env `SHEET_TEMPLATE_ID` removida do AGENTS.md, Dockerfile e dockerfile.vite
- ✅ Fluxo antigo de "copiar planilha template" removido de:
  README.md, arquitetura.md, pb_hooks/README.md, .github/copilot-instructions.md

---

## 16. Comandos úteis (cola)

```powershell
# Status
cd D:/repos/edsonlcandido/ehtudoplanilha
git status
git log --oneline -10

# Subir PB
./pocketbase.exe serve --dev
# ou
./iniciar-pb.sh       # só funciona em Git Bash / WSL

# Build dashboard
cd src
npm install
npm run build         # gera src/dist/

# Dev dashboard
npm run dev           # http://localhost:5173

# Build PWA
cd ../pwa
npm install
npm run build         # gera pwa/pwa/

# Dev PWA
npm run dev           # http://localhost:5174 (PWA, porta fixa)
```

---

## 17. Quando atualizar este arquivo

- Adicionar/remover **endpoint** no PB → atualizar §6
- Adicionar/remover **página** no src/ ou pwa/ → atualizar §9 / §10
- Adicionar/remover **env var** → atualizar §9 / §10
- Mudar **estrutura de pasta** → atualizar §2 e §3
- Descobrir um **novo gotcha** → atualizar §13
- Mexer em **helper de Sheets** (renomear constante, mudar contrato) → atualizar §8
- Limpar **débito técnico** → atualizar §15

**Princípio**: este arquivo é a **fonte de verdade** do "como o projeto
funciona". Se você (agente ou humano) fizer algo que mude uma premissa aqui,
atualize junto no mesmo PR.
