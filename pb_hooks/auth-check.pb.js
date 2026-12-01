/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook: verificação da sessão (fonte da verdade do token)
 * Endpoint: GET /auth-check
 *
 * POR QUE EXISTE
 * O check local do SDK (`pb.authStore.isValid`) olha SÓ a claim `exp` do JWT:
 * um token com assinatura inválida (ou vindo de outra instalação) e `exp` no
 * futuro passa como "válido" e só quebra depois, espalhando erro pela tela.
 * Quem sabe se o token é válido de verdade é o servidor.
 *
 * O frontend usa este endpoint pra decidir se limpa o `pocketbase_auth` do
 * localStorage (sessão inválida) ou se mantém a sessão (falha de rede).
 *
 * Resposta:
 *   200 { success: true,  authenticated: true,  user: { id, email, ... } }
 *   401 { success: false, authenticated: false, error: "..." }
 *
 * ⚠️ NÃO usa `$apis.requireAuth()`: o corpo da resposta precisa ser
 * diferente do 401 padrão do PocketBase, porque o frontend diferencia
 * "token inválido" de "sem token" pelo corpo, não só pelo status.
 *
 * ⚠️ Regra do JSVM: nada de variável no topo do arquivo (cada handler roda
 * em contexto isolado) — só literais dentro do handler.
 */

routerAdd('GET', '/auth-check', (c) => {
  const auth = c.auth;

  if (!auth || !auth.id) {
    return c.json(401, {
      success: false,
      authenticated: false,
      error: 'Sessão inválida ou expirada'
    });
  }

  return c.json(200, {
    success: true,
    authenticated: true,
    user: {
      id: auth.id,
      email: auth.get('email'),
      name: auth.get('name'),
      avatar: auth.get('avatar'),
      verified: auth.get('verified')
    }
  });
});
