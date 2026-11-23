import { Link, Route, Routes } from 'react-router-dom';
import HomePage from './pages/HomePage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';

/**
 * Rutele SPA. În M2/M3 se adaugă paginile din docs/architecture.md §8:
 * /login, /documents/new, /documents/:id, /review, /members, /export.
 */
export default function App() {
  return (
    <div className="layout">
      <header className="topbar">
        <Link to="/" className="brand">
          Documente
        </Link>
        <nav aria-label="Navigare principală">
          <Link to="/">Acasă</Link>
        </nav>
      </header>

      <main className="content">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>

      <footer className="footer">Tehnologii Web 2026–2027 · Tema 5 · TEN + SEC</footer>
    </div>
  );
}
