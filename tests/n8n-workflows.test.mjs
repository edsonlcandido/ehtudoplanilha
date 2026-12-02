/**
 * GUARDA do contrato dos workflows do n8n (n8n/*.json).
 *
 *   node tests/n8n-workflows.test.mjs
 *
 * O CONTEXTO do agente é montado no BACKEND (`buildAgentContext` em
 * `pb_hooks/_lancamentos-domain.js`). O n8n recebe só esse contexto no body do
 * webhook — a lista crua de lançamentos NÃO vai pelo wire.
 *
 * Este arquivo trava essa regra nos DOIS fluxos (chat e OCR):
 *   1) nenhum node "Code in JavaScript" (a lógica dele virou o backend);
 *   2) nenhuma referência a `$('Code in JavaScript')` nas expressões;
 *   3) as expressões do system message leem do BODY do webhook;
 *   4) o pinData não carrega `entries[]` (dump da planilha do usuário), nem
 *      `webhookUrl`/host interno do n8n, nem IP do usuário nos headers;
 *   5) o path do webhook bate com o nome do arquivo.
 *
 * Sem esse guard, uma importação de workflow desatualizado no n8n volta a
 * quebrar em produção (foi o que aconteceu com o OCR em 2026-12-02).
 */

import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const N8N_DIR = path.join(__dirname, '../n8n');

let passed = 0;
function check(nome, fn) {
  try {
    fn();
    console.log('  ok  ' + nome);
    passed++;
  } catch (e) {
    console.log('  FAIL ' + nome);
    console.log('       ' + (e && e.message));
    process.exitCode = 1;
  }
}

function carregar(arquivo) {
  return JSON.parse(fs.readFileSync(path.join(N8N_DIR, arquivo), 'utf8'));
}

/** Todo texto (expressões, prompts, jsCode) de um workflow. */
function todoOTexto(wf) {
  return JSON.stringify(wf);
}

const FLUXOS = [
  { arquivo: 'planilha-eh-tudo-analise-chat.json', path: 'v1/planilha-eh-tudo-analise-chat' },
  { arquivo: 'planilha-eh-tudo-analise-upload.json', path: 'v1/planilha-eh-tudo-analise-upload' }
];

for (const fluxo of FLUXOS) {
  const wf = carregar(fluxo.arquivo);
  const texto = todoOTexto(wf);

  check(fluxo.arquivo + ': existe e é JSON válido', () => {
    assert.ok(wf && Array.isArray(wf.nodes) && wf.nodes.length > 0);
  });

  check(fluxo.arquivo + ': nenhum node "Code in JavaScript"', () => {
    const code = wf.nodes.filter((n) => n.type === 'n8n-nodes-base.code');
    assert.equal(code.length, 0, 'ainda tem ' + code.length + ' node(s) de Code');
  });

  check(fluxo.arquivo + ': nenhuma referência ao node removido', () => {
    assert.equal(texto.includes('Code in JavaScript'), false);
  });

  check(fluxo.arquivo + ': as expressões leem do body do webhook', () => {
    const agent = wf.nodes.find((n) => n.type === '@n8n/n8n-nodes-langchain.agent');
    assert.ok(agent, 'sem AI Agent');
    const sys = agent.parameters.options.systemMessage;
    assert.match(sys, /\$\{?node\["Webhook"\]\.json\["body"\]\["csvDescricaoCategoria"\]\}?/);
    assert.match(sys, /\$\{?node\["Webhook"\]\.json\["body"\]\["contas_unicas"\]\}?/);
    assert.match(sys, /\$\{?node\["Webhook"\]\.json\["body"\]\["orcamentosUnicos"\]\}?/);
  });

  check(fluxo.arquivo + ': pinData sem entries[] (dump da planilha)', () => {
    const pin = JSON.stringify(wf.pinData || {});
    assert.equal(pin.includes('"entries"'), false, 'pinData ainda tem entries[]');
  });

  check(fluxo.arquivo + ': pinData sem URL/host interno do n8n', () => {
    const pin = JSON.stringify(wf.pinData || {});
    assert.equal(pin.includes('webhookUrl'), false, 'pinData ainda tem webhookUrl');
    assert.equal(pin.includes('easypanel.host'), false, 'pinData ainda vaza host interno');
    assert.equal(pin.includes('x-forwarded-for'), false, 'pinData ainda vaza IP do user');
    assert.equal(pin.includes('x-real-ip'), false, 'pinData ainda vaza IP do user');
  });

  check(fluxo.arquivo + ': path do webhook bate com o arquivo', () => {
    const hook = wf.nodes.find((n) => n.type === 'n8n-nodes-base.webhook');
    assert.ok(hook, 'sem node Webhook');
    assert.equal(hook.parameters.path, fluxo.path);
  });

  check(fluxo.arquivo + ': Webhook responde com o output do agent', () => {
    const resp = wf.nodes.find((n) => n.type === 'n8n-nodes-base.respondToWebhook');
    assert.ok(resp, 'sem node Respond to Webhook');
    assert.equal(resp.parameters.responseBody, '={{ $json.output }}');
  });
}

// ---------------------------------------------------------------- fluxo de OCR
const ocr = carregar('planilha-eh-tudo-analise-upload.json');

check('OCR: o Webhook vai direto pro GET-imageUri (Code fora do meio)', () => {
  const prox = ocr.connections['Webhook'].main[0].map((c) => c.node);
  assert.deepEqual(prox, ['GET-imageUri']);
});

check('OCR: GET-imageUri lê o upload-uri do body', () => {
  const getImg = ocr.nodes.find((n) => n.name === 'GET-imageUri');
  assert.ok(getImg);
  assert.match(getImg.parameters.url, /body"\]\["upload-uri"\]/);
});

check('OCR: a lista de categorias vem de categorias_unicas (paridade com o fluxo antigo)', () => {
  const agent = ocr.nodes.find((n) => n.type === '@n8n/n8n-nodes-langchain.agent');
  const sys = agent.parameters.options.systemMessage;
  assert.match(sys, /body"\]\["categorias_unicas"\]/);
});

check('OCR: o pinData traz o contrato novo (sem entries)', () => {
  const body = ocr.pinData.Webhook[0].body;
  assert.ok(body['upload-uri']);
  assert.ok(body['record-id']);
  assert.ok(body.csvDescricaoCategoria);
  assert.ok(body.categories);
  assert.ok(body.contas_unicas);
  assert.ok(body.orcamentosUnicos);
});

// ============================================================================
// O WORKFLOW LÊ O QUE O BACKEND MANDA
// ============================================================================

// chaves que o hook monta no payload enviado ao n8n
const HOOK = fs.readFileSync(path.join(__dirname, '../pb_hooks/analyze.pb.js'), 'utf8');
const CHAVES_DO_BACKEND = [
  'upload-uri',
  'record-id',
  'csvDescricaoCategoria',
  'categorias_unicas',
  'contas_unicas',
  'orcamentosUnicos',
  'categories',
  'categoriasCompletas'
].filter((k) => HOOK.includes(k));

check('o backend monta todas as chaves que os workflows leem', () => {
  assert.ok(CHAVES_DO_BACKEND.length >= 6, 'hook sem o payload esperado');

  for (const fluxo of FLUXOS) {
    const wf = carregar(fluxo.arquivo);
    const texto = todoOTexto(wf);
    const lidas = new Set();
    for (const m of texto.matchAll(/body"\]\["([^"]+)"\]/g)) lidas.add(m[1]);

    for (const chave of lidas) {
      assert.equal(
        CHAVES_DO_BACKEND.includes(chave),
        true,
        `${fluxo.arquivo} lê "${chave}" mas o backend não manda essa chave no payload`
      );
    }
  }
});

console.log('');
console.log(passed + ' verificações passaram');
