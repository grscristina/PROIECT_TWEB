/**
 * Client HTTP unic pentru API. Toate cererile trec pe aici.
 * - trimite cookie-ul de sesiune (`credentials: 'include'`);
 * - transformă răspunsurile de eroare în ApiError, cu formatul serverului
 *   { error: { code, message, details } };
 * - la 401 emite evenimentul `auth:unauthenticated` (aplicația redirecționează la /login).
 *
 * Frontendul NU decide permisiunile. Serverul verifică fiecare cerere.
 */
export class ApiError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const UNAUTHENTICATED_EVENT = 'auth:unauthenticated';

export async function apiFetch(path, { method = 'GET', body, signal, headers = {} } = {}) {
  const init = { method, signal, credentials: 'include', headers: { Accept: 'application/json', ...headers } };

  if (body !== undefined) {
    if (body instanceof FormData) {
      init.body = body; // browserul setează singur Content-Type cu boundary
    } else {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
  }

  let response;
  try {
    response = await fetch(`/api${path}`, init);
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError(0, 'NETWORK', 'Serverul nu poate fi contactat. Verificați conexiunea.');
  }

  if (response.status === 204) return null;

  const isJson = response.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await response.json() : null;

  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new CustomEvent(UNAUTHENTICATED_EVENT));
    const unavailable = [502, 503, 504].includes(response.status);
    throw new ApiError(
      response.status,
      data?.error?.code ?? (unavailable ? 'UNAVAILABLE' : 'HTTP_ERROR'),
      data?.error?.message ??
        (unavailable
          ? 'Serverul nu este disponibil momentan. Încercați din nou.'
          : `Cererea a eșuat (HTTP ${response.status}).`),
      data?.error?.details ?? [],
    );
  }
  return data;
}
