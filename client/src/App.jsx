import { Link, NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import { useAuth } from './auth/AuthContext.jsx';
import RequireAuth from './auth/RequireAuth.jsx';
import DocumentsPage from './pages/DocumentsPage.jsx';
import HomePage from './pages/HomePage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';

const ROLE_LABELS = { admin: 'Administrator', member: 'Membru' };

/** Bara de sus: cine e logat, în ce organizație, plus butonul de ieșire. */
function UserBox() {
  const { status, user, logout } = useAuth();
  const navigate = useNavigate();

  if (status !== 'authenticated') {
    return status === 'anonymous' ? <Link to="/login">Autentificare</Link> : null;
  }

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="userbox" data-testid="current-user">
      <span>
        <strong>{user.name}</strong>
        <span className="muted">
          {' '}
          · {user.organization?.name} · {ROLE_LABELS[user.role] ?? user.role}
        </span>
      </span>
      <button type="button" className="button button-secondary" onClick={handleLogout}>
        Ieșire
      </button>
    </div>
  );
}

/**
 * Rutele SPA (docs/architecture.md §8). `/` este lista de documente (C2); `/stare` verifică
 * legătura SPA → API → bază de date. În M3 se adaugă: /documents/new, /documents/:id,
 * /review, /members, /export.
 */
export default function App() {
  return (
    <div className="layout">
      <header className="topbar">
        <Link to="/" className="brand">
          Documente
        </Link>
        <nav aria-label="Navigare principală">
          <NavLink to="/" end>
            Documente
          </NavLink>
          <NavLink to="/stare">Starea sistemului</NavLink>
        </nav>
        <UserBox />
      </header>

      <main className="content">
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <RequireAuth>
                <DocumentsPage />
              </RequireAuth>
            }
          />
          <Route path="/stare" element={<HomePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>

      <footer className="footer">Tehnologii Web 2026–2027 · Tema 5 · TEN + SEC</footer>
    </div>
  );
}
