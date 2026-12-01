/**
 * Erro de API com o status HTTP preservado.
 *
 * Os serviços reempacotam o `ClientResponseError` do SDK em `Error` — mas
 * sem o status. Quem precisa distinguir "401 (sessão inválida)" de "400
 * (requisição inválida)" ou "0 (erro de rede)" perde a informação.
 */
export class ApiError extends Error {
  /** status HTTP da resposta (0 = erro de rede, sem resposta do servidor) */
  readonly status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/**
 * Extrai a mensagem e o status de um erro do SDK (`ClientResponseError`)
 * ou de um erro comum.
 */
export function toApiError(error: any, fallbackMessage: string): ApiError {
  const message = error?.data?.message || error?.message || fallbackMessage;
  const status = typeof error?.status === 'number' ? error.status : 0;
  return new ApiError(message, status);
}
