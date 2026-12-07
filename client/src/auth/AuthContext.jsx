import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiFetch, UNAUTHENTICATED_EVENT } from '../api/client.js';

/**
 * Starea de autentificare a SPA (UC-01).
 *
 * - La pornire întreabă serverul `GET /api/auth/me`: cookie-ul `sid` este HttpOnly,
 *   deci JavaScript nu îl poate citi; singura sursă de adevăr este serverul.
 * - `user` este profilul `Me` din openapi.yaml (id, email, name, role, organization).
 * - La orice 401 primit de la API (evenimentul `auth:unauthenticated`), sesiunea
 *   locală se golește și rutele protejate trimit la /login.
 *
 * Rolul din `user` servește DOAR la ascunderea butoanelor. Permisiunile reale
 * sunt verificate de server la fiecare cerere.
 */
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // status: 'loading' (verificăm sesiunea), 'authenticated', 'anonymous'
  const [state, setState] = useState({ status: 'loading', user: null });

  useEffect(() => {
    const controller = new AbortController();
    apiFetch('/auth/me', { signal: controller.signal })
      .then((user) => setState({ status: 'authenticated', user }))
      .catch((error) => {
        if (error.name !== 'AbortError') setState({ status: 'anonymous', user: null });
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const onUnauthenticated = () => setState({ status: 'anonymous', user: null });
    window.addEventListener(UNAUTHENTICATED_EVENT, onUnauthenticated);
    return () => window.removeEventListener(UNAUTHENTICATED_EVENT, onUnauthenticated);
  }, []);

  const login = useCallback(async (email, password) => {
    const user = await apiFetch('/auth/login', { method: 'POST', body: { email, password } });
    setState({ status: 'authenticated', user });
    return user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } finally {
      // Chiar dacă serverul nu răspunde, utilizatorul nu mai rămâne „logat” în interfață.
      setState({ status: 'anonymous', user: null });
    }
  }, []);

  const value = useMemo(() => ({ ...state, login, logout }), [state, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth trebuie folosit în interiorul <AuthProvider>.');
  return context;
}
