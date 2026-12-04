# PRD-015 — Meus cards (cards personalizados do dashboard)

> 📄 Documento **retroativo**: descreve o que o código já faz.
> Implementado na branch `feat/cartao-credito` (dashboard web, `src/`).

## Contexto

O dashboard tinha uma seção fixa chamada **"Gastos por contas"**: um card por
conta que aparecia nos orçamentos selecionados, com o total de gastos daquela
conta dentro do recorte. O problema é que essa seção **não responde a
nenhuma pergunta do usuário**:

- O app decide o que é importante (por conta, e só dentro dos orçamentos
  selecionados) — o usuário não escolhe.
- Ela não permite recortes que as pessoas realmente fazem: "quanto gastei na
  NUBANK na fatura de 30/10", "quanto de mercado eu gastei em novembro", "quanto
  saiu da carteira no período X".
- O total que ela mostra é uma dedução do app, não um número que a pessoa
  escolheu olhar.

Além disso, a seção ocupava uma faixa fixa do dashboard com informação
redundante com a seção "Saldo e contas".

**Decisão de produto:** a seção fixa sai e dá lugar a **"Meus cards"** — uma
área onde **o usuário monta os cards que quer ver**, usando as **mesmas
opções do filtro da página de Lançamentos** (conta, categoria, orçamento,
busca, período e a camada de tipo consolidado/futuro). O card nasce com a
mesma aparência dos cards de conta que existiam ali.

**Escopo da personalização: o DISPOSITIVO.** A lista de cards fica no
`localStorage` do navegador — por enquanto. Ela **não** vai para a planilha
nem para o servidor, e não viaja entre dispositivos (é o mesmo contrato do
`excludedAccounts` que existiu na Fase 1 do PRD-014).

## Objetivos

- Remover do dashboard a seção fixa "Gastos por contas"
- Criar a seção "Meus cards" com um botão **+** que abre as opções de filtro
- Criar cards com a **aparência** dos cards de conta: título + valor
  (ex.: `NUBANK - 30/10/2026`)
- Cobrir **todas** as opções do filtro de Lançamentos no modal de criação
- Somar os valores **no backend** (nunca no frontend) e no **mesmo recorte** que
  o filtro de Lançamentos aplica
- Guardar a personalização no dispositivo (`localStorage`)

## Não-objetivos

- Sincronizar os cards entre dispositivos ou entre navegadores
- Editar, renomear ou reordenar cards (hoje só dá pra **criar** e **remover**)
- Card de fatura de cartão de crédito no dashboard (é o PRD-014)
- Cards personalizados no PWA
- Escolher a planilha/aba do card (o app já tem uma planilha por usuário)
- Layout de grade configurável (o grid é fixo: `auto-fill minmax(298px, 1fr)`)

## Personas

| Persona | Necesidade |
|---|---|
| **Cliente com várias contas e cartões** | Quer olhar "NUBANK na fatura de 30/10" e "gastos de mercado em novembro" sem abrir a página de Lançamentos e refazer o filtro toda vez |
| **Usuário que só quer 2 números** | Não liga pra ver 8 cards de conta: quer ver o total do mês e o da semana |

## User Stories

### US-1 — Criar um card a partir de um recorte

```
Como cliente com várias contas,
quero criar um card com um recorte (conta + orçamento, por exemplo),
para ver esse total direto no dashboard, sem refazer o filtro a cada visita.
```

**Critérios de aceite**

- [x] Dado o dashboard aberto, quando o usuário clica no botão **+** da seção
      "Meus cards", então um modal abre com as opções de filtro
- [x] Dado o modal aberto, quando o usuário escolhe "NUBANK" em Conta e
      "30/10/2026" em Orçamento e cria o card, então aparece um card com o
      **título** `NUBANK - 30/10/2026`
- [x] Dado o card criado, quando a tela termina de carregar, então o **valor**
      é a soma do recorte (mesma base do filtro de Lançamentos)
- [x] Dado o modal, quando o usuário não escolhe nenhum filtro, então o card
      se chama "Todos os lançamentos"

### US-2 — Remover um card

```
Como cliente que criou um card que não quer mais,
quero removê-lo do dashboard,
para o dashboard voltar a ter só o que me interessa.
```

**Critérios de aceite**

- [x] Dado um card na seção, quando o usuário clica no **✕**, então o card
      some da tela
- [x] Dado um card removido, quando o dashboard é recarregado, então o card
      continua removido (a lista é persistida)

### US-3 — Recortes que combinam com o filtro de Lançamentos

```
Como cliente,
 quero as mesmas opções que uso no filtro da página de Lançamentos,
para o card mostrar exatamente o que eu veria lá.
```

**Critérios de aceite**

- [x] Dado o modal, ele oferece: Conta, Categoria, Orçamento, Busca, Data
      início, Data fim e a camada de tipo (consolidados / futuros)
- [x] Dado um card com período, quando ele é renderizado, então o título
      mostra o período no mesmo formato do pill de filtro
      (ex.: `01/11/2026 — 30/11/2026`)
- [x] Dado um card com busca textual, quando ele é renderizado, então o título
      mostra o termo entre aspas (ex.: `"mercado"`)

## Critérios de aceite (gerais)

- [x] A seção "Gastos por contas" **saiu** do dashboard (HTML + renderer
      `renderizarContasDoOrcamento` removidos)
- [x] O botão **+** só aparece na seção "Meus cards" do dashboard
- [x] Nenhum cálculo é feito no frontend: o valor do card é o `resumo.saldo`
      devolvido pelo backend
- [x] A lista de cards é do **dispositivo** (`localStorage`), sem chamada de
      escrita ao servidor
- [x] Sem cards, a seção mostra um estado vazio explicando o que fazer
- [x] Em telas pequenas (≤768px) os cards ocupam a largura toda

## Fluxo de uso

1. O usuário abre o dashboard.
2. Clica no **+** ao lado do título "Meus cards".
3. O modal abre; as opções (contas, categorias, orçamentos) são carregadas do
   backend (`meta` do `/get-sheet-entries`).
4. O usuário escolhe o recorte e marca/desmarca a camada de tipo.
5. Clica em **"Criar card"**: o card é salvo no `localStorage` e renderizado
   na hora.
6. O card busca o valor do recorte no backend e mostra o total.
7. O usuário pode remover o card quando quiser (✕).

## Diagrama de sequência

```mermaid
sequenceDiagram
    actor U as Usuário
    participant D as Dashboard (dashboard.ts)
    participant C as custom-cards.ts
    participant LS as localStorage
    participant S as lancamentosService
    participant PB as Backend (/get-sheet-entries)

    U->>D: abre o dashboard
    D->>C: inicializarCustomCards(fresh)
    C->>LS: lê "dashboardCustomCards"
    LS-->>C: [{id, filtros}]
    C->>C: renderiza os cards (título provisório)
    loop para cada card
        C->>S: fetchEntries(limit=1, filtros do card, hoje)
        S->>PB: GET /get-sheet-entries
        PB-->>S: { resumo.saldo, filtros.ativos, meta }
        S-->>C: response
        C->>C: título = filtros.ativos.join(" - "), valor = resumo.saldo
    end

    U->>C: clica no "+"
    C->>S: fetchEntries(limit=1, hoje) (só pra meta)
    S->>PB: GET /get-sheet-entries
    PB-->>C: meta.contas / meta.categorias / meta.orcamentos
    C-->>U: modal com as opções
    U->>C: escolhe o recorte e cria o card
    C->>LS: salva o card
    C->>C: renderiza e busca o valor
```

## Edge cases

| Caso | O que acontece |
|---|---|
| Nenhum filtro escolhido | Card chamado "Todos os lançamentos" (soma tudo) |
| Orçamento salvo que não existe mais na planilha | O backend resolve o serial e devolve a data no título (`buildActiveFilters`); o card mostra R$ 0,00 se não houver mais lançamentos |
| Camada de tipo com as duas caixas desmarcadas | `tipo: 'nenhum'` → o backend não devolve lançamento nenhum → total R$ 0,00 |
| Falha ao carregar as **opções** do modal | Mensagem de erro no modal ("Não foi possível carregar as opções…"); o card não é criado |
| Falha ao carregar o **valor** de um card | O card mostra "—" no lugar do valor (os outros cards continuam funcionando) |
| `localStorage` corrompido / de outra versão | `JSON.parse` falha → lista vazia (o app abre sem quebrar) |
| Card salvo antes da opção "Busca" existir | Ao ler, os filtros são mesclados com o padrão → `q: ''` (sem impacto) |
| Entrada adicionada/alterada depois | O botão "Atualizar" do dashboard recarrega os valores (`fresh=1`) |
| Usuário deslogado | A lista é local, mas some com o storage do navegador (como todo o resto do app) |

## Métricas de sucesso

- Quantidade de cards criados por usuário (dá pra medir no `localStorage`)
- Proporção de usuários que remove o card em menos de 1 minuto (recorte errado)
- Uso da seção "Meus cards" como ponto de entrada do dashboard

## Requisitos técnicos

**Nenhum endpoint novo.** A feature reaproveita o `/get-sheet-entries`
(§6.1 do AGENTS.md).

| Peça | Onde | O que faz |
|---|---|---|
| Componente | `src/components/custom-cards.ts` | Estado dos cards, persistência, render, modal |
| Estilos | `src/css/components/custom-cards.css` | Seção, grid, card, botão ✕, modal |
| Tipos | `src/types/index.ts` (`CustomCard`, `CustomCardFiltros`) | Contrato dos filtros do card |
| HTML | `src/dashboard/index.html` | Seção "Meus cards" + botão `#addCustomCardBtn` |
| Controller | `src/dashboard/dashboard.ts` | Chama `inicializarCustomCards(forceRefresh)` |

**Contrato do card**

```ts
interface CustomCard {
  id: string;
  nome?: string;                  // rótulo manual (reservado; hoje é sempre undefined)
  filtros: {
    conta: string;
    categoria: string;
    orcamento: string;            // serial da data-chave
    dataInicio: string;           // YYYY-MM-DD
    dataFim: string;              // YYYY-MM-DD
    q: string;                    // busca textual
    tipo: 'todos' | 'consolidado' | 'futuro' | 'nenhum';
  };
}
```

**Persistência**

- Chave: `dashboardCustomCards` (no `localStorage`, **fora** do prefixo
  `ehtudoplanilha:` usado pelo `CacheService` — é configuração do usuário, não
  cache de dados)
- Formato: `CustomCard[]` em JSON
- É apagada junto com o storage do navegador (logout/limpar dados)

**Título e valor vêm do backend**

- Título: `response.filtros.ativos.map(a => a.valor).join(' - ')` — o backend já
  devolve o texto pronto pra tela (`NUBANK`, `30/10/2026`,
  `01/11/2026 — 30/11/2026`, `"mercado"`). Como a **camada de tipo não entra**
  nos `filtros.ativos`, o frontend acrescenta a marca dela no final
  (`só consolidados` / `só futuros` / `sem lançamentos`) pra dois cards
  diferentes nunca ficarem com o mesmo título.
- Valor: `response.resumo.saldo` — `summarize()` do backend soma **exatamente o
  conjunto filtrado** (mesmo conjunto, mesma base do filtro de Lançamentos)
- A chamada usa `limit=1` porque o que interessa é o `resumo` (soma do conjunto
  inteiro), não a página de lançamentos

**⚠️ Pegadinha do framework (picnic.css)**

O `picnic.css` fixa `height` nos inputs (2.1em) e nos selects (2.2em). Com o
`box-sizing: border-box` global e o `padding: 0.75rem` do `.form-control`,
sobra ~7px de caixa de texto e o **texto do `<select>` aparece esmagado**
(parece pontilhado). A correção é a **altura explícita** no CSS do modal:

```css
#customCardModal .entry-modal__form .form-control {
    height: 2.75rem;
    padding: 0.5rem 0.75rem;
    line-height: 1.5;
}
```

Mesma técnica já usada no `.conta-modal__select` (PRD-014).

## Notas / Pendências

- **Sincronizar entre dispositivos**: hoje a lista é do navegador. O caminho
  natural é uma coleção no PocketBase (ex.: `dashboard_cards`) com
  `user_id` + `filtros` em JSON, espelhando o que `google_infos` faz por
  usuário.
- **Editar / renomear card**: o campo `nome` já existe no tipo (`CustomCard.nome`)
  e o renderizador já respeita um rótulo manual — falta só a UI.
- **Reordenar cards**: hoje a ordem é a de criação.
- **Card de fatura**: o card de fatura do cartão de crédito (PRD-014) é um
  card de outro tipo (tem status, vencimento e pagamento) e **não** se
  mistura com esses cards genéricos.
- **PWA**: não implementado — o PWA não tem dashboard.

## Links cruzados

- [PRD-008 — Filtros e Busca](./PRD-008-filtros-e-busca.md) (as opções que o
  card reaproveita)
- [PRD-014 — Contas e Cartão de Crédito](./PRD-014-contas-e-cartao-credito.md)
  (a seção "Gastos por contas" que saiu veio da Fase 1 dele)
- `AGENTS.md` §6.1 (endpoints de leitura) e §9 (convenções do frontend)
