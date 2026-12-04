# Google OAuth Integration - PocketBase Hooks

Este conjunto de arquivos implementa a integração com Google OAuth para obter tokens de acesso ao Google Sheets API usando uma estrutura modular.

## Arquivos Criados

### Backend Hooks (pb_hooks)

#### 1. `pb_hooks/google-oauth-callback.pb.js`
Hook para o callback do Google OAuth:
- **Endpoint GET `/google-oauth-callback`**: Recebe o código de autorização do Google e troca por tokens (access + refresh) e salva em `google_infos`.
- **NÃO cria planilha** — isso é responsabilidade do frontend, que chama `/provision-sheet` logo após.

#### 2. `pb_hooks/google-refresh-token.pb.js`
Hook para renovação de tokens:
- **Endpoint POST `/google-refresh-token`**: Renova o access_token usando o refresh_token

#### 3. `pb_hooks/google-endpoints.pb.js`
Endpoints auxiliares para integração Google:
- **Endpoint GET `/env-variables`**: Retorna variáveis de ambiente OAuth
- **Endpoint GET `/check-refresh-token`**: Verifica se usuário possui refresh token
- **Endpoint GET `/list-google-sheets`**: Lista planilhas do usuário
- **Endpoint POST `/save-sheet-id`**: Salva planilha selecionada

#### 4. `pb_hooks/provision-sheet.pb.js`
Hook para **criar planilha programaticamente** no Drive do usuário:
- **Endpoint POST `/provision-sheet`**: Cria planilha do zero via Sheets API
  com as abas `Lançamentos`, `Categorias` e `Contas` hardcoded (parte do
  contrato do produto — não configurável, não usa template, não copia do
  nosso Drive).
  Popula header de `Lançamentos!A1:G1`, a lista padrão de categorias em
  `Categorias!A1:B<n>` e o header de `Contas!A1:E1`. Salva `sheet_id` em
  `google_infos`. Idempotente (se já tem `sheet_id`, retorna
  `action: existing`).

#### 5. `pb_hooks/get-sheet-categories.pb.js`
Hook para buscar categorias da planilha:
- **Endpoint GET `/get-sheet-categories`**: Retorna lista de nomes de categorias da aba CATEGORIAS (coluna A)
- Mantido para retrocompatibilidade com PWA

#### 6. `pb_hooks/get-sheet-categories-complete.pb.js`
Hook para buscar categorias completas da planilha:
- **Endpoint GET `/get-sheet-categories-complete`**: Retorna categorias completas (categoria, tipo, orcamento)
- Lê colunas A (categoria), B (tipo) e C (orcamento) da aba CATEGORIAS
- Formato de resposta:
  ```json
  {
    "success": true,
    "categoriesComplete": [
      {"categoria": "Transporte", "tipo": "DESPESA", "orcamento": 500},
      {"categoria": "Salário", "tipo": "RECEITA", "orcamento": 0}
    ]
  }
  ```
- Filtra apenas categorias do tipo DESPESA com orçamento > 0 para análise de orçamento
- Implementa refresh token automático igual aos outros endpoints

#### 7. `pb_hooks/contas.pb.js`
Hooks do **registro de contas** (aba `Contas` da planilha) — PRD-014, Fase 1:
- **Endpoint GET `/get-contas`**: Lê a aba `Contas` (A:E) com cache de 5min.
  Devolve `{contas: [...], tabExists}`. `tabExists: false` = a planilha foi
  criada antes da feature e ainda não tem a aba — **não é erro**.
- **Endpoint POST `/post-contas`**: Sobrescreve a aba `Contas` inteira (mesmo
  modelo do `post-categories`). Cria a aba antes de escrever, se faltar.
- **Endpoint POST `/ensure-contas-tab`**: Cria a aba `Contas` (idempotente) e
  a popula com as contas já detectadas nos lançamentos (todas como `CONTA`).
  Usado por quem tem planilha antiga.

E as **faturas dos cartões** — PRD-014, Fase 2:
- **Endpoint GET `/get-card-invoices`**: Deriva as faturas de cada cartão a
  partir dos lançamentos + do registro de contas. Query: `hoje` (YYYY-MM-DD,
  dia local do cliente), `fresh=1`, `max` (histórico por cartão, default 24).
  Devolve `{faturas: [...], resumo, contasSemRegistro}`.

> A fatura **não é armazenada**: identidade = data de fechamento
> (`data ≤ fechamento(M)` → fatura `fechamento(M)`; senão `fechamento(M+1)`).
> ⚠️ **Não existe "data de corte"** — quem precisa compensar o emissor edita
> a data do lançamento à mão (decisão do usuário, PRD-014).
> O pagamento é a **Transferência** que o app já faz (2 pernas): a perna
> positiva no cartão quita a fatura. Ver AGENTS.md §6.3.
>
> ⚠️ Duas regras que evitam a tela mostrar um pagamento que não existe:
>  - **pagamento só quita fatura que já FECHOU** (a sobra é *adiantamento*);
>  - **transferência da conta pra ela mesma não quita fatura** (e o `Saldo` do
>    cartão compõe a fatura do ciclo, senão as faturas não batem com o saldo).

> A coluna `conta` da aba `Lançamentos` continua **texto livre** — o registro
> é vinculado por NOME (case-insensitive, sem acentos). Não é foreign key.

> ℹ️ **Frontend mudou**: este README ainda menciona `pb_public/js/google/oauth-service.js`
> e `pb_public/js/google/sheets-api.js` como módulos ES6 usados pelo frontend.
> **Esses arquivos não existem mais** — o frontend foi migrado pra Vite + TypeScript
> em `src/services/` (vide `AGENTS.md` §9 e `README.md` do projeto).
>
> Para exemplos atuais de uso do OAuth Sheets, ver:
> - `src/services/google-oauth.ts` (login do user via Google)
> - `src/services/sheets.ts` (operações sobre Sheets/Drive)
> - `pwa/src/services/auth-oauth.ts` (login OAuth dentro do PWA)

## Helpers compartilhados (`.js` puro)

Helpers **não** são `.pb.js`: são carregados via `require()` **dentro** do
handler. Motivo: no JSVM do PocketBase cada handler roda em contexto isolado e
o top-level de um `.pb.js` NÃO é visível dentro dele (AGENTS.md §6 e §13).
Um `const`/`function` no topo do hook dá `ReferenceError: X is not defined`
em produção.

| Arquivo | Papel |
|---|---|
| `_lancamentos-domain.js` | Regras de lançamento (datas, normalização, filtros, agregações) — JS puro, sem `$app`/`$http`, roda fora do PB. |
| `_contas-domain.js` | Regras do registro de contas (aba `Contas`): normalização, matching de nome (case/acento), a regra "cartão de crédito fora do saldo total" **e as regras de fatura** (composição, vencimento, status, alocação do pagamento) — JS puro, roda fora do PB. |
| `_google-sheets-helper.js` | Leitura da planilha (Sheets API) + cache curto em `$app.store()`. Também lê/cria a aba `Contas`. |
| `_n8n-helper.js` | URL do webhook do n8n (env var por fluxo) + POST. |
| `_analyze-context.js` | Montagem do CONTEXTO do agente (n8n) a partir da planilha. |
| `_static-html-cache.js` | `Cache-Control` dos HTMLs do site. |

Um helper `.js` pode chamar `require()` de OUTRO helper de dentro de uma
função dele — o `require` do JSVM e os globals (`$app`, `$os`, `$http`) ficam
disponíveis no módulo carregado.

**Trava automática:** `node tests/pb-hooks-escopo.test.mjs` falha se um `.pb.js`
usar, dentro de uma função, algo declarado no top-level.

## Configuração Necessária

### Variáveis de Ambiente
```bash
GOOGLE_CLIENT_ID=SEU_CLIENT_ID.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=SEU_CLIENT_SECRET
GOOGLE_REDIRECT_URI=http://localhost:8090/google-oauth-callback
```

### Google Cloud Console
1. Criar projeto no Google Cloud Console
2. Habilitar APIs:
   - Google Sheets API
   - Google Drive API
3. Criar credenciais OAuth 2.0:
   - Tipo: Aplicação Web
   - URI de redirecionamento: `http://localhost:8090/google-oauth-callback` (ou sua URL de produção)

## Fluxo de Funcionamento

### 1. Autorização Initial
```
1. Frontend → Google OAuth URL (com state=user_id)
2. Usuário autoriza no Google
3. Google → /google-oauth-callback?code=XXX&state=user_id
4. Hook troca código por tokens
5. Tokens salvos na coleção google_infos
```

### 2. Renovação de Token
```
1. Frontend → POST /google-refresh-token
2. Hook busca refresh_token do usuário
3. Hook faz requisição ao Google para renovar
4. Novo access_token salvo no banco
```

## Estrutura da Resposta do Google

### Token Exchange Response
```json
{
  "access_token": "ya29.a0AW...b-lA",
  "expires_in": 3599,
  "refresh_token": "1//0AZ...u_lA",
  "scope": "https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/spreadsheets",
  "token_type": "Bearer"
}
```

### Refresh Token Response
```json
{
  "access_token": "ya29.a0AW...new",
  "expires_in": 3599,
  "token_type": "Bearer"
}
```

## Coleção google_infos

### Campos
- `id`: ID único do registro
- `user_id`: Referência ao usuário (_pb_users_auth_)
- `access_token`: Token de acesso ao Google APIs
- `refresh_token`: Token para renovação
- `sheet_id`: ID da planilha Google (usado em outras partes do sistema)
- `created`: Data de criação
- `updated`: Data de atualização

## Segurança

### Implementado
- Mascaramento do access_token na resposta JSON
- Validação de entrada (code, user_id)
- Tratamento de erros HTTP
- Logs para debug (sem expor tokens)

### Recomendações
- Usar HTTPS em produção
- Configurar CORS adequadamente
- Implementar rate limiting
- Validar origem das requisições
- Rotacionar client_secret periodicamente

## Teste

### Via Página de Teste
1. Acesse `http://localhost:8090/oauth-test.html`
2. Configure as variáveis de ambiente
3. Digite um User ID de teste
4. Clique em "Iniciar Autorização Google"

### Via curl (Renovação)
```bash
curl -X POST http://localhost:8090/google-refresh-token \
  -H "Content-Type: application/json" \
  -d '{"user_id": "test-user-123"}'
```

## Possíveis Erros

### Configuração
- `GOOGLE_CLIENT_ID` não definido ou inválido
- `GOOGLE_CLIENT_SECRET` não definido ou inválido
- URI de redirecionamento não configurado no Google Console

### Runtime
- Código de autorização expirado
- Refresh token inválido ou revogado
- Usuário não encontrado na base
- Falha na comunicação com Google APIs

## Integração com Frontend

O frontend (em `src/` e `pwa/`) chama esses endpoints HTTP normalmente — vide
`AGENTS.md` §6 (tabela de endpoints) e os serviços correspondentes em
`src/services/sheets.ts` e `pwa/src/services/auth-oauth.ts`.

**Não há mais módulos JS em `pb_public/js/`** — esse caminho era usado quando
o frontend era JS puro (antes da migração pra Vite + TypeScript). O conteúdo
foi removido do repo em 2026-08-06.

## Próximos Passos

1. **Testes automatizados**: implementar testes unitários nos hooks
2. **Documentação**: expandir JSDoc nos hooks de `pb_hooks/`
3. **Migrations**: revisar `pb_migrations/` se ainda bate com o schema atual
4. (A migração pra TypeScript e o cache local já foram feitos — itens 2 e 3
   da versão antiga deste README não se aplicam mais)