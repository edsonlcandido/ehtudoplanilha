# PRD-014 — Contas e Cartão de Crédito (Fases 1 e 2: registro de contas + faturas)

> ⚠️ **PRD PROSPECTIVO** — diferente dos PRDs 001–013 (que são retroativos e
> descrevem código já existente), este documenta uma feature **em construção**.
> A Fase 1 (aba `Contas`, seção de contas, cartão fora do saldo total) e a
> Fase 2 (faturas dos cartões + ação "pagar fatura") estão implementadas na
> branch `feat/cartao-credito`.

## Contexto

Hoje a **conta** de um lançamento é texto livre na coluna B da aba `Lançamentos`.
Não existe um registro de contas: o app só conhece as contas *que já têm
lançamento* (a lista `meta.contas` é extraída dos lançamentos).

Isso quebra em dois pontos quando o usuário tem **cartão de crédito**:

1. **O saldo do cartão é dívida, não caixa.** A seção "Saldo e contas" do
   dashboard soma o saldo de todas as contas. Um cartão com fatura em aberto
   entra como valor **negativo** e distorce o total de patrimônio do usuário.
   Hoje existe um contorno: `excludedAccounts` no `localStorage`
   (`src/components/details.ts`), em que o usuário clicava no card da conta
   para tirá-la do total. É **por navegador**, não viaja entre dispositivos,
   some ao limpar cache e o app não tem como saber que aquela conta é um
   cartão. Na Fase 1 esse contorno é **removido**: a exclusão passa a ser
   do registro de contas (servidor) e vale em todos os dispositivos.

2. **Não existe o conceito de fatura.** O usuário de cartão quer ver as
   faturas do cartão e quer que a compra caia na fatura certa. Para isso o app
   precisa conhecer, por cartão: dia de fechamento, dia de vencimento e
   limite.

A Fase 1 resolve o item 1 e cria a base de dados (schema) pro item 2, sem
ainda entregar a fatura.

### O problema do "orçamento x fatura" (e por que não conflita)

São **quatro** datas distintas, e hoje só duas existem:

| Data | O que é | Onde vive |
|---|---|---|
| Data da **compra** | quando você comprou | `Lançamentos!A` (coluna `data`) |
| Data de **fechamento** | a fatura fecha aqui | — (não existe) |
| Data de **vencimento** | você paga aqui | — (não existe) |
| Data-chave do **orçamento** | a qual balde de orçamento pertence | `Lançamentos!F` (coluna `orçamento`) |

O orçamento é um **ponto** que identifica uma gaveta (`01/12/2026` = gaveta de
dezembro). A fatura é um **ciclo** com âncora (fecha todo dia 25). Forçar as
duas a dividirem a mesma coluna é o que torna o diseño complexo.

**Decisão de arquitetura:** a fatura **não é armazenada**. Ela é *derivada*
de `(data da compra, regra do cartão)` — a identidade da fatura é a **data de
fechamento**. E o `orçamento` continua sendo só o `orçamento`: os dois são
**eixos paralelos**, nunca o mesmo campo. Por isso a Fase 1 **não toca** na
coluna `orçamento` nem no schema de `Lançamentos`.

### Decisões de escopo da Fase 1

- **A coluna `conta` de `Lançamentos` continua texto livre.** A aba `Contas` é
  um *registro* (com atributos), não uma foreign key. Isso mantém
  retrocompatibilidade total (planilhas antigas, lançamentos já gravados) e
  não obriga o app a bloquear lançamentos com conta fora do registro.
- **O schema completo da aba já nasce nesta fase** (`dia_fechamento`,
  `dia_vencimento`, `limite`), mesmo com o cartão ainda não tendo efeito
  além do saldo. Criar a aba agora com 2 colunas e acrescentar 3 depois
  exigiria migração das planilhas de quem já criou a aba — custo alto,
  benefício zero.
- **São 5 colunas e não 6.** Não existe "data de corte" do cartão: a regra
  de fatura é `data ≤ fechamento(M)` → fatura `fechamento(M)`, e quem
  precisar compensar o comportamento do emissor ajusta a data do
  lançamento à mão. Ver a decisão completa em "Notas / Pendências".
- **O efeito do cartão na Fase 1 é um só:** não entrar na soma do saldo total.
  O restante (fatura, vencimento, limite disponível) é Fase 2.

## Objetivos

- Criar a aba `Contas` na planilha do usuário, com header e schema fixos
- Criar a seção de contas no front (CRUD completo)
- Permitir marcar uma conta como **cartão de crédito**
- Fazer o cartão de crédito **não entrar** na soma do saldo total
  (decisão do backend, não do frontend)
- Deixar o schema pronto para a Fase 2 (faturas) sem precisar de migração
- Não quebrar nada para quem já usa o app hoje (inclusive quem nunca ouviu
  falar de cartão de crédito)

**Fase 2 (faturas):**

- Mostrar as faturas de cada cartão, com total em aberto, status e vencimento
- Fazer o pagamento da fatura ser a **Transferência** que o app já faz
- Quitar a fatura certa quando o usuário paga (alocação determinística)
- Mostrar o limite disponível do cartão
- Explicar (com aviso na tela) por que uma fatura pode estar vazia

## Não-objetivos

- **Faturas** (visualizar, agrupar por fechamento, status aberta/fechada/paga,
  vencimento, limite disponível) — ✅ **entregue na Fase 2** (ver US-14.8+)
- **Parcelamento** de compra em N parcelas e **estorno** — fora de escopo
- **Importação de fatura** do emissor do cartão
- Usar `dia_fechamento` / `dia_vencimento` / `limite` para **qualquer**
  cálculo — na Fase 1 eles são só dados guardados
- Alterar a coluna `conta` da planilha (continua texto livre)
- Trocar o `conta` do formulário de lançamento por `<select>` do registro
  (backlog — na Fase 2 o app avisa com a lista de "contas fora do registro")
- **PWA** — as Fases 1 e 2 são só no dashboard web
- Fazer o cartão ser uma "conta" de verdade no cálculo de saldo por conta
  (o saldo do cartão continua sendo a soma dos lançamentos dele)

## Personas

- **Usuário com cartão de crédito** — quer o saldo total do app reflita só o
  dinheiro que ele tem, e não a soma das faturas em aberto com o saldo das
  contas. É o usuário-alvo da Fase 1.
- **Usuário sem cartão** — o registro de contas serve pra nomear/organizar as
  contas dele (Carteira, Poupança, Conta Corrente). O efeito é nulo: nenhuma
  conta marcada como `CONTA` muda o comportamento do app.
- **Usuário multi-dispositivo** — o registro vive na planilha (Drive), então a
  marcação de cartão vale no PC e no celular (quando a Fase 2 chegar).

## User Stories

### US-14.1 — Ver as contas

**Como** usuário,
**quero** ver a lista das minhas contas com o tipo de cada uma,
**para** saber o que está cadastrado e o que é cartão de crédito.

**Critérios de aceite:**
- [ ] Lista carrega de `GET /get-contas`
- [ ] Exibe: nome da conta, badge de tipo (`Conta` / `Cartão de crédito`) e,
      quando preenchidos, dia de fechamento, dia de vencimento e limite
- [ ] Cartão tem badge visual distinto (💳)
- [ ] Estado vazio: "Nenhuma conta cadastrada" + botão de adicionar
- [ ] Estado "aba ainda não existe": CTA "Criar aba Contas na planilha"

### US-14.2 — Criar a aba Contas (planilha antiga)

**Como** usuário que já tem planilha,
**quero** que o app crie a aba `Contas` na minha planilha,
**para** poder cadastrar contas sem precisar mexer no Sheets na mão.

**Critérios de aceite:**
- [ ] `GET /get-contas` devolve `tabExists: false` quando a aba não existe
      (planilha criada antes desta feature)
- [ ] A UI mostra o CTA "Criar aba Contas na planilha"
- [ ] `POST /ensure-contas-tab` cria a aba (idempotente) e **pré-popula** com
      as contas já detectadas nos lançamentos, todas como tipo `CONTA`
- [ ] Usuário não precisa criar nada manualmente
- [ ] Usuário novo (aba já criada no `provision-sheet`) nunca vê esse CTA

### US-14.3 — Adicionar conta

**Como** usuário,
**quero** adicionar uma conta,
**para** ela aparecer com nome e tipo corretos.

**Critérios de aceite:**
- [ ] Form: nome (texto, obrigatório), tipo (`Conta` ou `Cartão de crédito`),
      dia de fechamento (número 1–31, opcional), dia de vencimento (número
      1–31, opcional), limite (número ≥ 0, opcional)
- [ ] Nome não pode duplicar conta existente (comparação case-insensitive)
- [ ] Ao marcar o tipo como `Cartão de crédito`, os campos de fechamento,
      vencimento e limite ficam visíveis (relevantes só na Fase 2, mas faz
      parte do cadastro)
- [ ] Submeter: `POST /post-contas` com a lista completa (o endpoint
      **sobrescreve** a aba inteira — não é append, igual ao `post-categories`)
- [ ] Sucesso: cache invalidado, lista recarregada, toast

### US-14.4 — Editar conta

**Como** usuário,
**quero** corrigir o nome ou o tipo de uma conta,
**para** o registro refletir a realidade.

**Critérios de aceite:**
- [ ] Click no editar abre form pré-preenchido
- [ ] Mesma validação do add
- [ ] **Trocar `CONTA` → `CARTAO` muda o saldo total do dashboard** (o cartão
      sai da soma) — avisar na UI: "Cartões de crédito não entram no saldo total"

### US-14.5 — Excluir conta

**Como** usuário,
**quero** excluir uma conta que não existe mais,
**para** limpar o registro.

**Critérios de aceite:**
- [ ] Click no deletar → modal de confirmação
- [ ] **Conta com lançamentos NÃO é erro**: os lançamentos continuam como
      estão (o `conta` é texto livre) — a conta volta a ser tratada como
      conta normal, sem nenhum efeito no saldo
- [ ] Avisar no modal: "Esta conta tem N lançamentos. Eles continuam na
      planilha, mas a conta sai do registro."

### US-14.6 — Cartão de crédito fora do saldo total

**Como** usuário com cartão de crédito,
**quero** que o saldo total do dashboard mostre só o meu dinheiro,
**para** não ver uma fatura em aberto falsificando meu patrimônio.

**Critérios de aceite:**
- [ ] O backend marca cada conta em `GET /get-dashboard-data` com
      `tipo`, `isCartao` e `excluidoDoTotal`
- [ ] A soma do saldo total ignora as contas com `excluidoDoTotal: true`
- [ ] O card do cartão continua visível na lista de contas (com 💳 e com o
      próprio saldo), apenas não compõe o total
- [ ] A regra é do **backend** — o frontend não decide o que é cartão
- [ ] O card da conta **não é clicável**: não existe mais exclusão manual
      (o `excludedAccounts` do `localStorage` foi removido — só o cartão de
      crédito fica fora do total)
- [ ] O saldo **por conta** (card individual) não muda — só o total

### US-14.7 — Fechamento/vencimento/limite guardados (Fase 1)

**Como** usuário,
**quero** informar o dia de fechamento, o dia de vencimento e o limite do
cartão,
**para** ter esses dados prontos quando as faturas chegarem.

**Critérios de aceite:**
- [ ] Os campos são gravados na aba e lidos de volta
- [ ] **Nenhum cálculo é feito com eles na Fase 1** (nenhuma fatura é criada,
      nenhum limite é descontado)
- [ ] A UI deixa isso explícito ("usado nas faturas — Fase 2")
- [ ] `dia_fechamento`/`dia_vencimento` aceitam 1–31; valor inválido é
      rejeitado na validação do form

### US-14.8 — Ver as faturas do cartão (Fase 2)

**Como** usuário com cartão de crédito,
**quero** ver as faturas do meu cartão,
**para** saber quanto está aberto e quando vence.

**Critérios de aceite:**
- [ ] Lista carrega de `GET /get-card-invoices`
- [ ] A fatura é **derivada** — não existe na planilha e nada é gravado
- [ ] Cada compra cai na fatura que fecha depois dela:
      `data ≤ fechamento(M)` → fatura `fechamento(M)`; senão → `fechamento(M+1)`
- [ ] Status calculado pelo backend: `aberta` (ainda fechando),
      `aguardando` (fechou, não venceu), `vencida` (venceu sem ser paga),
      `paga` (quitada)
- [ ] Vencimento: dia `dia_vencimento` na janela (fechamento, próximo
      fechamento] — se `dia_vencimento >= dia_fechamento`, vence no **mesmo**
      mês do fechamento; senão, no **mês seguinte**
- [ ] O card do cartão mostra o **total em aberto**, a **quantidade** de
      faturas em aberto e o **limite disponível** (limite − faturas em aberto
      + pagamento em excesso + crédito em favor)
- [ ] As compras de cada fatura em aberto são expansíveis (`<details>`)
      e vêm ordenadas pela **data da compra** (da mais antiga pra mais nova),
      **não** pela linha da planilha
- [ ] `Transferência` **não** compõe a fatura (a perna positiva é o pagamento)
- [ ] `Saldo` **compõe** a fatura do ciclo (é a correção que o emissor
      informou) — sem isso as faturas em aberto não fecham com o saldo do
      cartão

### US-14.9 — Pagar fatura (Fase 2)

**Como** usuário,
**quero** pagar uma fatura com um clique,
**para** quitar a dívida sem sair do app.

**Critérios de aceite:**
- [ ] Botão "Pagar fatura" abre o modal de **Transferência** já preenchido:
      valor = restante da fatura, conta de entrada = o cartão, nota =
      `fatura DD/MM/AAAA`
- [ ] O que falta pro usuário é só a **conta de origem** do dinheiro (o foco
      vai nesse campo)
- [ ] O pagamento é a Transferência que o app já faz (2 pernas, categoria
      `Transferência`) — **nenhum conceito novo**, e não duplica despesa
- [ ] A nota entra na descrição das duas pernas; é ela que amarra o
      pagamento àquela fatura
- [ ] Depois de pagar, a fatura aparece como `paga` e o total em aberto cai

### US-14.10 — Alocação do pagamento (Fase 2)

**Como** usuário,
**quero** que o pagamento caia na fatura que eu estou pagando,
**para** a fatura certaina ficar quitada e as outras intactas.

**Critérios de aceite:**
- [ ] Ordem das regras (todas no backend):
      1. a nota do pagamento marca a fatura → é essa (a nota resolve pelo
         fechamento **ou** pelo vencimento);
      2. o valor bate exatamente com o restante de uma fatura **já fechada** →
         é essa;
      3. FIFO: a fatura em aberto mais **antiga** (por fechamento) que já
         fechou até a data do pagamento;
      4. a **sobra** é **adiantamento**: entrou na fatura que ainda vai fechar
         (a mais antiga em aberto) e é mostrada como `adiantamento`, **não**
         como `pago`;
      5. o que sobrar sem fatura que receba vira `pagamentoExtra`
         (rotativo/crédito)
- [ ] A ordem é sempre por **fechamento**, nunca por vencimento (o cartão
      pode não ter dia de vencimento)
- [ ] **Pagamento não quita fatura que fecha depois dele** — em 09/10/2026 só
      faturas que fecharam até 09/10 podem ser quitadas
- [ ] A **perna negativa** da transferência nunca quita fatura (só a positiva,
      que é a entrada no cartão)
- [ ] Transferência da conta **para ela mesma** não quita fatura (as pernas se
      anulam no saldo); o modal de transferência bloqueia o caso
- [ ] **As faturas em aberto e o saldo do cartão dão o mesmo número** (é a
      conferência que o usuário faz)

### US-14.11 — Avisos que explicam a fatura vazia (Fase 2)

**Como** usuário,
**quero** entender por que a fatura do meu cartão está vazia,
**para** corrigir o cadastro em vez de achar que o app está quebrado.

**Critérios de aceite:**
- [ ] Cartão **sem dia de fechamento** aparece com o aviso "falta o dia de
      fechamento" e um botão que abre a edição do cartão — ele **não some**
      silenciosamente da lista
- [ ] Contas que existem nos lançamentos mas **não estão no registro** são
      listadas num aviso ("contas fora do registro") com a dica de cadastrar
      com o mesmo nome
- [ ] Estorno maior que as compras vira **crédito** (a fatura não fica com
      valor negativo)

### US-14.12 — Faturas do período no card do cartão (dashboard)

**Como** usuário com cartão de crédito,
**quero** ver as faturas que vencem por perto direto no dashboard,
**para** saber o que está vencendo sem abrir a página de Contas.

**Critérios de aceite:**
- [ ] O card da conta do tipo **CARTAO** na seção "Saldo e contas" **não
      mostra o saldo** (o saldo de um cartão é dívida) — mostra as **faturas
      do período**, uma linha por fatura:
      `fatura 05-12-2026  R$ 6.994,00`
- [ ] O período é o pedido: **`> hoje-5` e `< hoje+35`** (limites **estritos** —
      a fatura que vence exatamente no limite não entra)
- [ ] A data da linha é o **vencimento** (cartão sem dia de vencimento usa o
      fechamento), no formato `DD-MM-YYYY`
- [ ] As linhas vêm em **ordem crescente** de vencimento
- [ ] O card do cartão **não tem o botão ⚖️** (ajuste de saldo) — o ajuste é
      de conta (caixa), o cartão só tem fatura
- [ ] Cartão sem fatura no período mostra "Nenhuma fatura no período"; cartão
      sem dia de fechamento mostra "Sem dia de fechamento configurado"
- [ ] A regra (quais faturas entram no período) mora no **BACKEND**
      (`faturasNoIntervalo` em `_contas-domain.js` + `intervalCivil` em
      `_lancamentos-domain.js`) — o frontend só renderiza

## Fase 2 — Faturas (modelo)

> A fatura **não é armazenada**: ela é *derivada* de
> `(data da compra, dia_fechamento)`. A identidade da fatura é a **data de
> fechamento** — duas compras em dias diferentes caem na mesma fatura se
> fecham no mesmo dia.

### Composição

| Entrada | Entra na fatura? |
|---|---|
| Compra (data ≤ fechamento do ciclo) | ✅ sim (valor negativo no cartão) |
| `Transferência` (perna **positiva** no cartão) | ❌ não — é o **pagamento** |
| `Transferência` (perna negativa) | ❌ não |
| `Saldo` (valor inicial / correção da fatura informada pelo emissor) | ✅ sim — é do ciclo em que foi datado |
| Lançamento **sem data** | ❌ não — não está em ciclo nenhum |

> ⚠️ **Por que o `Saldo` compõe a fatura** (dados reais de 03/12/2026, NUBANK):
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
> No cartão, o lançamento de categoria `Saldo` é o **saldo da conta** — o
> **valor inicial** dela (a dívida que o emissor já tinha cobrado quando o app
> começou a acompanhar o cartão) ou a correção que o emissor informou depois
> ("Fatura agosto", "Atualização fatura"). É o único jeito de o app conhecer
> o valor que o emissor realmente cobrou. Regra no backend:
> `SALDO_COMPOE_FATURA` (`pb_hooks/_contas-domain.js`).
>
> **`Saldo` é uma categoria/tipo ESPECIAL** (tipo `SALDO` na aba `Categorias`),
> não uma compra nem uma despesa:
>
> - é o **saldo** da conta — o **valor inicial** de uma conta nova (ou a
>   correção do emissor registrada pelo usuário);
> - no cartão, compõe a fatura do ciclo em que foi datado;
> - no dashboard, o tipo `SALDO` é ignorado no gráfico por categoria (não
>   aparece como "gasto");
> - ⚠️ **não se mistura com o "Ajuste de Saldo" do app**: ele ajusta uma conta
>   que **já existe** e continua gravando a categoria **"Outras"** (comportamento
>   antigo, mantido). O "Saldo" é só para o **valor inicial**.

### Ciclo do cartão

```
fechamento(M-1) < compra ≤ fechamento(M)   →  fatura que fecha em fechamento(M)
fechamento(M)   < compra ≤ fechamento(M+1) →  fatura que fecha em fechamento(M+1)
```

**Vencimento**: sempre na janela `(fechamento, próximo fechamento]`:

| fecha dia | vence dia | vence em |
|---|---|---|
| 25 | 5 | mês **seguinte** (05/12 para a fatura que fecha 25/11) |
| 1 | 10 | **mesmo** mês (10/11 para a fatura que fecha 01/11) |
| 25 | 28 | **mesmo** mês (28/11) |

### Status

| Status | Quando |
|---|---|
| `aberta` | ainda está acumulando compras (fecha depois de hoje) |
| `aguardando` | já fechou, mas ainda não venceu |
| `vencida` | venceu e não foi quitada |
| `paga` | quitada (restante ≤ R$ 0,01) |

> O "hoje" é o **dia local do cliente** — o fuso do servidor não decide o
> status da fatura.

## Fluxo de uso

### Primeiro acesso (usuário com planilha antiga)

```
User abre /dashboard/contas.html
  → GET /get-contas → { tabExists: false, contas: [] }
  → UI mostra: "Sua planilha ainda não tem a aba Contas"
       [ Criar aba Contas na planilha ]
  → click → POST /ensure-contas-tab
       → hook lê Lançamentos, extrai meta.contas
       → cria a aba Contas (batchUpdate addSheet) + header
       → grava as contas detectadas com tipo CONTA
  → UI recarrega → lista com as contas detectadas
  → user marca "Nubank" como Cartão de crédito
  → POST /post-contas (lista completa)
  → dashboard: Nubank sai da soma do saldo total
```

### Adicionar conta

```
User na página de contas
  → clica "+ Conta"
  → modal: nome, tipo, (fechamento, vencimento, limite se cartão)
  → submit
  → frontend valida (nome obrigatório, sem duplicidade, dia 1–31)
  → POST /post-contas com a lista completa
  → hook sobrescreve a aba Contas inteira
  → cache invalidado, lista recarregada, toast
```

### Marcar cartão

```
User clica no ✏️ de uma conta
  → modal: troca o tipo pra "Cartão de crédito"
  → campos de fechamento/vencimento/limite aparecem
  → submit → POST /post-contas
  → dashboard (GET /get-dashboard-data) passa a devolver
     isCartao: true, excluidoDoTotal: true pra essa conta
  → saldo total do dashboard não inclui mais o cartão
```

### Pagar fatura (Fase 2)

```
User na página de contas, seção "Faturas dos cartões"
  → clica "Pagar fatura" na fatura vencida de 25/11
  → modal de Transferência abre preenchido:
     valor = 800 (restante), conta entrada = "Nubank",
     nota = "fatura 25/11/2026", foco no campo "Conta Saída"
  → user escolhe "Carteira" e confirma
  → POST /append-entry (2 pernas, categoria "Transferência", mesma data)
  → cache das faturas invalidado → GET /get-card-invoices de novo
  → fatura 25/11 aparece como "paga"; total em aberto cai
```

## Diagrama de sequência

### Criar a aba Contas (planilha antiga)

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant F as Frontend
    participant PB as PocketBase
    participant S as Sheets API

    U->>F: abre /dashboard/contas.html
    F->>PB: GET /get-contas
    PB->>S: GET values Contas!A2:E
    S-->>PB: 400 (aba não existe)
    PB-->>F: { tabExists: false, contas: [] }
    F-->>U: CTA "Criar aba Contas na planilha"

    U->>F: clica "Criar aba Contas"
    F->>PB: POST /ensure-contas-tab
    PB->>S: GET values Lançamentos!A1:G
    S-->>PB: { values: [...] }
    PB->>PB: extrai meta.contas (nomes distintos)
    PB->>S: POST spreadsheets/:id:batchUpdate<br/>{ addSheet: { title: "Contas" } }
    S-->>PB: { replies: [{ addSheet: {...} }] }
    PB->>S: PUT values Contas!A1:E1 (header)
    PB->>S: PUT values Contas!A2:E (contas detectadas, tipo CONTA)
    PB-->>F: { success, created: true, contas: [...] }
    F-->>U: lista renderizada
```

### Marcar cartão e o efeito no saldo

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant F as Frontend
    participant PB as PocketBase
    participant S as Sheets API

    U->>F: edita "Nubank" → tipo Cartão de crédito
    F->>PB: POST /post-contas { contas: [...] }
    PB->>S: POST values Contas!A2:E:clear
    PB->>S: PUT values Contas!A2:E (lista nova)
    PB-->>F: { success, count }

    U->>F: abre o Dashboard
    F->>PB: GET /get-dashboard-data?hoje=...
    PB->>S: GET values Lançamentos!A1:G
    PB->>S: GET values Contas!A2:E (cache 5min)
    PB->>PB: aggregateByAccount + anota com o registro
    PB-->>F: { accounts: [{ conta: "Nubank", isCartao: true,<br/>excluidoDoTotal: true, ... }] }
    F->>F: soma o total ignorando excluidoDoTotal
    F-->>U: saldo total sem o cartão; card do cartão com 💳
```

**Atores:** User, Frontend, PocketBase (hooks), Sheets API.

**Highlights:**
- `POST /post-contas` **sobrescreve** a aba `Contas` inteira (mesmo modelo do
  `post-categories`) — o frontend busca a lista, aplica a mudança e manda tudo
  de volta
- `POST /ensure-contas-tab` é **idempotente**: rodar duas vezes não cria
  duas abas
- A aba `Contas` é criada no `provision-sheet` para usuário **novo**; para
  usuário **antigo** ela só nasce via `ensure-contas-tab`
- A regra "cartão não entra no total" mora no **backend** (`_contas-domain.js`)
- Leitura da aba `Contas` usa cache de 5min no servidor (igual `Categorias`)

## Edge cases

- **Planilha sem a aba `Contas`** (usuário antigo): `GET /get-contas` devolve
  `tabExists: false` com HTTP 200 — **não** é erro. O dashboard continua
  funcionando: sem registro, nenhuma conta é cartão, o total é o de sempre.
- **Nome da conta no registro diferente do texto em `Lançamentos`**
  (ex.: registro "Nubank", lançamento "nubank"): a comparação é
  **case-insensitive e sem acentos**, então "Nubank"/"nubank" casam. Diferença
  real de nome ("Nubank Gold" vs "Nubank") **não** casa — e é pra isso que a
  Fase 2 vai trocar o campo `conta` do formulário por `<select>` do registro.
- **Conta no registro sem nenhum lançamento**: aparece na lista de contas,
  mas não aparece no dashboard (que só lista contas com movimento). Não é
  erro.
- **Conta que o usuário tinha excluído manualmente** (antes da Fase 1):
  volta a compor o saldo total — a exclusão manual foi removida. A chave
  legada `excludedAccounts` é apagada do `localStorage` na carga.
- **Conta com lançamentos e excluída do registro**: os lançamentos continuam
  intactos e a conta volta a ser conta normal. Exclusão de conta **nunca**
  mexe em `Lançamentos`.
- **`tipo` vazio ou inválido** na planilha (usuário editou à mão): fallback
  para `CONTA`. Só `CARTAO` (case-insensitive) marca cartão.
- **`dia_fechamento`/`dia_vencimento` fora de 1–31** ou `limite` negativo:
  rejeitado na validação do form; se o usuário editar a planilha à mão com
  valor inválido, o backend ignora o valor (não derruba a leitura).
- **Cartão que vira conta comum** (`CARTAO` → `CONTA`): volta a entrar no
  total. A regra é sempre derivada do registro atual, não de estado guardado.
- **Usuário sem nenhuma conta cadastrada**: nada muda no app. O registro é
  opcional.
- **Duplicidade de nome**: bloqueada no form (case-insensitive). Se o usuário
  duplicar na planilha à mão, o backend usa a **primeira** ocorrência.
- **`POST /post-contas` com a aba ausente**: o hook **cria** a aba antes de
  escrever (não dá 400). Cria e escreve em sequência.
- **Perda de acesso ao Drive (token expirado)**: os hooks usam o
  `callWithRefresh` do helper, que renova o token e repete a chamada.
- **`Lançamentos` continua intacta**: a Fase 1 não adiciona coluna, não muda
  `append-entry`/`edit`/`delete` e não muda o cálculo de orçamento.

**Edge cases da Fase 2 (faturas):**

- **Cartão sem dia de fechamento**: não dá pra fechar fatura. O cartão
  **aparece** com o aviso "falta o dia de fechamento" (e um botão pra
  editar) — ele não some da lista.
- **Cartão sem dia de vencimento**: a fatura não tem data de vencimento (fica
  "aguardando" depois de fechar) e a alocação do pagamento segue pelo
  **fechamento**, que nunca falta.
- **Conta do lançamento com nome diferente do registro**: a compra não entra
  em fatura nenhuma. A resposta da API traz `contasSemRegistro` e a UI avisa
  ("cadastre com o mesmo nome").
- **Compra sem data**: não pertence a ciclo nenhum → fica fora das faturas.
- **Estorno maior que as compras**: a fatura vira **crédito** (total 0,
  `credito` > 0) — nunca um valor negativo. O crédito também **libera
  limite** (o cartão usou menos do que o total em aberto sugere).
- **Pagamento menor que a tolerância (R$ 0,01)**: não quita fatura, mas
  **não some** — vira `pagamentoExtra`.
- **Pagamento maior que a fatura**: a sobra é **adiantamento** (entra na
  fatura que ainda vai fechar, marcada como `adiantamento`); se não houver
  fatura que receba, vira `pagamentoExtra` (crédito/rotativo) e **libera
  limite**.
- **Pagamento que sobra não pode cair em fatura que fecha depois dele**: em
  09/10/2026 só faturas que fecharam até 09/10 podem ser quitadas. Sem essa
  regra a sobra cascateia e o app mostra um pagamento em fatura que o
  usuário nunca quitou (bug da fatura de 28/11/2026).
- **Transferência da conta para ela mesma**: as duas pernas se anulam no
  saldo e o dinheiro nem entra no cartão — **não quita fatura**. O backend
  só trata a perna positiva como pagamento quando a outra perna está em
  **outra conta**; o modal de transferência bloqueia o caso.
- **`Saldo` no cartão**: compõe a fatura do ciclo (é a correção que o
  emissor informou). É o que faz as faturas em aberto baterem com o saldo do
  cartão.
- **Pagamento sem nota**: cai por valor exato ou FIFO (a mais antiga em
  aberto que já fechou) — a alocação é sempre determinística, nunca aleatória.
- **Fatura vencida sem pagamento**: status `vencida`; a `paga` só aparece
  depois de um pagamento real.
- **Duas faturas com o mesmo restante**: só a nota (`fatura DD/MM/AAAA`)
  desambigua — por isso a ação "Pagar fatura" sempre preenche a nota.
- **`hoje` do cliente**: o status da fatura usa o dia local do cliente; o
  fuso do servidor não decide se a fatura está vencida.

## Métricas de sucesso

- **% de usuários com ao menos 1 cartão cadastrado** — quantos chegam na
  Fase 1 e depois na Fase 2
- **% de contas marcadas como cartão** entre os que cadastram contas
- **Erro de reconciliation**: o saldo total do dashboard deve bater com a
  soma manual do usuário (regressão zero em relação a antes da Fase 1 para
  quem não marcou cartão)
- **Adoção da aba `Contas`** entre usuários com planilha antiga: quantos
  criam a aba em até 30 dias

## Requisitos técnicos

### Hooks (backend)

| Endpoint | Hook | O que faz |
|---|---|---|
| `GET /get-contas` | `contas.pb.js` | Lê a aba `Contas` (A:E) com cache 5min. Devolve `{contas[], tabExists}` |
| `POST /post-contas` | `contas.pb.js` | Sobrescreve a aba `Contas` (cria a aba antes, se faltar) |
| `POST /ensure-contas-tab` | `contas.pb.js` | Cria a aba `Contas` (idempotente) pré-populada com as contas detectadas |
| `GET /get-card-invoices` | `contas.pb.js` | **Fase 2** — deriva as faturas dos cartões (lançamentos + registro). Devolve `{faturas[], resumo, contasSemRegistro}` |
| `GET /get-dashboard-data` | `get-dashboard-data.pb.js` | **Fase 2** — cada conta `CARTAO` do `accounts[]` ganha `faturas[]` (as do período `hoje-5 .. hoje+35`, pela data de vencimento) e `semFechamento` |

### Domínio (puro, testável)

- `pb_hooks/_contas-domain.js` — JS puro (CommonJS), sem `$app`/`$http`:
  normalização das linhas da aba, parsing de `tipo`/dias/limite, comparação de
  nomes de conta (case/acento-insensitive) e a função que **anota** as contas
  do dashboard com `tipo` / `isCartao` / `excluidoDoTotal`.
  **Fase 2** — o mesmo módulo ganhou as regras de fatura (funções puras):
  `resolveFatura`, `resolveVencimento`, `statusFatura`,
  `extrairFaturaDaDescricao`, `mesmaDataCivil`, `ehPagamentoDoCartao`,
  `alocarPagamentos`, `buildFaturas`, `faturasNoIntervalo`,
  `resumoFaturasAbertas`,
  `findContasSemRegistro`.
  ⚠️ A fatura usa **data civil (ISO)**, não o serial do Excel: ela é um eixo
  novo, sem correspondência com a data-chave do orçamento — assim o módulo
  continua independente do `_lancamentos-domain.js` e testável em node.
- `tests/contas-domain.test.mjs` — `node tests/contas-domain.test.mjs`

### Helper de Sheets

- `pb_hooks/_google-sheets-helper.js` ganha:
  - `CONTAS_SHEET_NAME = 'Contas'`
  - `getContasRows(googleInfo, {fresh})` — leitura com cache (5min)
  - `ensureContasSheet(googleInfo)` — cria a aba via `batchUpdate addSheet`
    (idempotente) e escreve o header

### Contrato: aba `Contas` (A:E)

| Col | Campo | Tipo | Fase 1 | Fase 2 |
|---|---|---|---|---|
| A | `conta` | Texto | chave única (case-insensitive) | igual |
| B | `tipo` | Texto | `CONTA` (padrão) \| `CARTAO` | igual |
| C | `dia_fechamento` | Número 1–31 | só guardado | define a fatura |
| D | `dia_vencimento` | Número 1–31 | só guardado | define o vencimento |
| E | `limite` | Número | só guardado | limite disponível |

> A coluna B de `Lançamentos` (o `conta` do lançamento) **continua texto
> livre** e não é referenciada pela aba `Contas` — o vínculo é por **nome**,
> com comparação case-insensitive e sem acentos.

### DTO do dashboard (mudança **aditiva**)

`GET /get-dashboard-data` → cada item de `accounts` ganha:

```jsonc
{
  "conta": "Nubank",
  "total": -1234.56,
  "count": 12,
  "tipo": "CARTAO",        // novo
  "isCartao": true,        // novo
  "excluidoDoTotal": true  // novo
}
```

Nenhum campo existente muda de formato → **compatível**.

### Frontend

- `src/dashboard/contas.html` + `src/dashboard/contas.ts` — página de contas
  (sidebar: Dashboard | Lançamentos | Categorias | **Contas** | Celular)
  + seção de **faturas** (Fase 2)
- `src/css/pages/contas.css` — estilos da página (e das faturas)
- `src/services/contas.ts` — serviço (listar/salvar/criar aba/**faturas**) com
  cache local (`CACHE_KEYS.SHEET_CONTAS`, `CACHE_KEYS.SHEET_CARD_INVOICES`)
- `src/config/env.ts` — `API_ENDPOINTS.getContas` / `postContas` /
  `ensureContasTab` / `getCardInvoices`
- `src/vite.config.ts` — entrada do build da página + proxy dos 4 endpoints
- `src/components/details.ts` — soma do saldo total passa a ignorar
  `excluidoDoTotal`
- `src/components/transfer-entry-modal.ts` — campo **Nota** + `open(prefill)`:
  é o que a ação "pagar fatura" usa (Fase 2)

### Cache

- **Servidor**: `$app.store()`, TTL 5min pra aba `Contas` (mesmo TTL das
  categorias — muda raramente)
- **Cliente**: `localStorage`, TTL 5min, chave `ehtudoplanilha:sheet-contas`,
  invalidado a cada escrita; faturas em `ehtudoplanilha:sheet-card-invoices`,
  invalidado a cada lançamento (o pagamento da fatura é um lançamento)

## Notas / Pendências

- ✅ **Fase 2 (faturas) — implementada** nesta branch:
  - a fatura é **derivada** de `(data da compra, dia_fechamento)`; a
    identidade da fatura é a **data de fechamento**
  - `resolveFatura(civil, diaFechamento)` em `_contas-domain.js` (função pura)
  - ⚠️ **NÃO existe "data de corte"** — ver a decisão abaixo
  - o **pagamento da fatura é a Transferência que o app já faz** (2 pernas,
    categoria `Transferência`) — não precisa de conceito novo, e não
    duplica despesa
  - fatura em aberto / aguardando / vencida / paga: `paga` pela alocação dos
    pagamentos (pernas positivas de `Transferência`) às faturas **por ordem de
    fechamento** (FIFO), com 3 desvios: marca na descrição → valor exato →
    FIFO; o excedente vira `pagamentoExtra`
  - `Transferência` e `Saldo` ficam **fora** da composição da fatura (como já
    são ignoradas no gráfico por tipo)
  - total da fatura **≠** total do orçamento: são eixos paralelos (uma fatura
    cobre um período "meio a meio", que não mapeia numa gaveta de orçamento)
  - endpoint: `GET /get-card-invoices`
- **Parcelamento** fica fora: exigiria coluna nova ou convenção de escrita.
- ⚠️ **Decisão: NÃO modelar "data de corte" do cartão.**
  - A regra do app é sempre `data da compra ≤ fechamento(M)` → fatura
    `fechamento(M)`; senão → `fechamento(M+1)`.
  - Na prática o emissor conta a compra pela data de **postagem**, que
    costuma ser 1–3 dias depois da compra. Então a fronteira real do ciclo
    (o "corte") quase nunca coincide com o dia de fechamento.
  - **Não vamos adicionar coluna nem parâmetro pra isso.** O usuário
    compensa manualmente: quando o emissor empurra a compra pra fatura
    anterior, ele edita a data do lançamento (ex.: coloca dia 29 em vez de
    28) e o app segue a data.
  - O custo disso é a data exibida do lançamento ficar 1 dia deslocada da
    data real da compra — trade-off aceito. O benefício: schema enxuto
    (5 colunas), sem migração de planilha, sem regra extra.
  - **Não reintroduzir** essa coluna na Fase 2 sem rever esta decisão.
  - **Limitação conhecida:** compra que o emissor contou numa fatura que já
    tinha fechado aparece na fatura vizinha. Não há como o app saber — o
    usuário ajusta a data.
- **`limite`**: na Fase 1 era só guardado; na Fase 2 vira o **limite
  disponível** (limite − faturas em aberto + pagamento em excesso + crédito
  em favor).
- O `excludedAccounts` do `localStorage` foi **removido**. Antes, clicar no
  card de uma conta a tirava do saldo total e a lista ficava salva por
  navegador. Agora a **única** conta fora do total é o cartão de crédito, e
  a marca vem do servidor (vale em todos os dispositivos). A chave legada é
  apagada do `localStorage` na carga.
- **PWA**: a Fase 1 é só no dashboard web. O PWA não lê a aba `Contas` nem as
  faturas (Fase 2 também só no dashboard web).
- O **agente de IA (n8n)** não muda nas Fases 1 e 2.
- **Backlog (não implementado)**:
  - trocar o campo `conta` do formulário de lançamento por `<select>` do
    registro — reduziria a chance de o nome não casar e a compra não cair em
    nenhuma fatura (hoje o app avisa com a lista de "contas fora do
    registro");
  - resumo de fatura em aberto no **card do dashboard** (o dado já existe no
    backend: `resumoFaturasAbertas`);
  - **parcelamento** e **estorno** de compra;
  - PWA com faturas.
