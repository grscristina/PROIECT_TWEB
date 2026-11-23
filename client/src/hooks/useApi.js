import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api/client.js';

/**
 * Încarcă date de la API cu stările cerute de RNF-07: loading / error / data.
 * Cererea în curs este anulată la demontare sau la o nouă încărcare.
 *
 * @param {string | null} path ruta relativă la /api, sau null pentru a nu încărca nimic
 * @returns {{ data: any, error: import('../api/client.js').ApiError | null, loading: boolean, reload: () => void }}
 */
export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, loading: Boolean(path) });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!path) return undefined;
    const controller = new AbortController();
    setState((previous) => ({ ...previous, loading: true, error: null }));

    apiFetch(path, { signal: controller.signal })
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((error) => {
        if (error.name !== 'AbortError') setState({ data: null, error, loading: false });
      });

    return () => controller.abort();
  }, [path, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, reload };
}
