import { useApi } from '../hooks/useApi.js';
import { ErrorMessage, Loading } from '../components/Status.jsx';

/** Pagina de start (M1): verifică legătura SPA → API → baza de date. */
export default function HomePage() {
  const { data, error, loading, reload } = useApi('/health');

  return (
    <section className="card">
      <h1>Documente pentru organizații multiple</h1>
      <p className="muted">
        Organizații independente își gestionează documentele, versiunile și partajările într-o aplicație
        comună, fără acces la datele celorlalte organizații.
      </p>

      <h2>Starea sistemului</h2>
      {loading && <Loading label="Se verifică API-ul..." />}
      {error && <ErrorMessage error={error} onRetry={reload} />}
      {data && (
        <dl className="health" data-testid="health">
          <dt>API</dt>
          <dd className={data.status === 'ok' ? 'ok' : 'bad'}>{data.status}</dd>
          <dt>Bază de date</dt>
          <dd className={data.db === 'ok' ? 'ok' : 'bad'}>{data.db}</dd>
        </dl>
      )}
    </section>
  );
}
