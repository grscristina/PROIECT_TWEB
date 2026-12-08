import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client.js';

const MAX_DEPTH = 5;

/**
 * Toate folderele organizației, aplatizate în ordinea arborelui, cu `depth` pentru indentare.
 * API-ul întoarce doar copiii unui folder (`GET /api/folders?parentId=`), deci arborele se
 * încarcă nivel cu nivel. Serverul filtrează deja pe organizație; aici doar afișăm.
 *
 * @returns {{ folders: Array<{ id: number, name: string, depth: number }>, error: Error | null, loading: boolean }}
 */
export function useFolders() {
  const [state, setState] = useState({ folders: [], error: null, loading: true });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function loadLevel(parentId, depth) {
      const query = parentId ? `?parentId=${parentId}` : '';
      const { items } = await apiFetch(`/folders${query}`, { signal });
      const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name, 'ro'));
      const result = [];
      for (const folder of sorted) {
        result.push({ id: folder.id, name: folder.name, depth });
        if (depth < MAX_DEPTH) result.push(...(await loadLevel(folder.id, depth + 1)));
      }
      return result;
    }

    loadLevel(null, 0)
      .then((folders) => setState({ folders, error: null, loading: false }))
      .catch((error) => {
        if (error.name !== 'AbortError') setState({ folders: [], error, loading: false });
      });

    return () => controller.abort();
  }, []);

  return state;
}
