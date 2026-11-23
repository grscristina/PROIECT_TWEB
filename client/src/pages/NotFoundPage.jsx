import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <section className="card">
      <h1>Pagina nu există</h1>
      <p className="muted">Adresa accesată nu corespunde niciunei pagini.</p>
      <Link to="/" className="button">
        Înapoi la pagina principală
      </Link>
    </section>
  );
}
