import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Empty, ErrorMessage, Loading } from '../components/Status.jsx';
import { useApi } from '../hooks/useApi.js';
import { useFolders } from '../hooks/useFolders.js';

/**
 * Pagina Documente (C2, UC-05): listă cu căutare, filtre, sortare și paginare.
 *
 * Filtrele stau în URL (`?q=...&status=...&page=2`): pagina se poate reîncărca,
 * trimite ca link sau naviga cu Înapoi fără să se piardă căutarea.
 * Serverul decide ce documente vede utilizatorul (doar firma lui, doar ce îi e vizibil);
 * pagina doar transmite filtrele și afișează rezultatul.
 */

export const STATUS_LABELS = {
  draft: 'Ciornă',
  in_review: 'În revizuire',
  approved: 'Aprobat',
  rejected: 'Respins',
  archived: 'Arhivat',
};

const SORT_LABELS = { updatedAt: 'Ultima modificare', createdAt: 'Data creării', title: 'Titlu' };
const PAGE_SIZES = [10, 20, 50];
const FILTER_KEYS = ['q', 'status', 'folderId', 'ownerId', 'tag', 'from', 'to'];
const DEFAULTS = { sort: 'updatedAt', order: 'desc', page: '1', pageSize: '20' };

const formatDate = (iso) =>
  new Date(iso).toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** Textul căutat se trimite după o pauză scurtă la tastare, nu la fiecare literă. */
function useDebounced(value, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export default function DocumentsPage() {
  const [urlParams, setUrlParams] = useSearchParams();

  // Filtrele stau în starea paginii, iar URL-ul este doar o copie a lor. Inițial am scris direct
  // în URL, dar React Router îl actualizează cu întârziere: două filtre schimbate rapid unul după
  // altul se suprascriau (al doilea îl pierdea pe primul). Cu setState(prev => ...) nu se pierde nimic.
  const [params, setParams] = useState(() => new URLSearchParams(urlParams));
  useEffect(() => {
    if (params.toString() !== urlParams.toString()) setUrlParams(params, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const get = (key) => params.get(key) ?? DEFAULTS[key] ?? '';

  /** Schimbă unul sau mai multe filtre. Orice filtru nou te duce înapoi la pagina 1. */
  function update(changes, { resetPage = true } = {}) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(changes)) {
        if (value === '' || value === null || value === undefined || String(value) === DEFAULTS[key]) next.delete(key);
        else next.set(key, String(value));
      }
      if (resetPage && !('page' in changes)) next.delete('page');
      return next;
    });
  }

  // Căutarea: câmpul se actualizează imediat, URL-ul (și cererea) după pauză.
  const [searchText, setSearchText] = useState(get('q'));
  const debouncedSearch = useDebounced(searchText);
  useEffect(() => {
    if (debouncedSearch.trim() !== get('q')) update({ q: debouncedSearch.trim() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch]);

  const apiPath = useMemo(() => {
    const query = new URLSearchParams();
    for (const key of [...FILTER_KEYS, 'sort', 'order', 'page', 'pageSize']) {
      const value = params.get(key) ?? DEFAULTS[key];
      if (value) query.set(key, value);
    }
    return `/documents?${query}`;
  }, [params]);

  const { data, error, loading, reload } = useApi(apiPath);
  const folders = useFolders();
  const members = useApi('/members?pageSize=100');

  const folderNames = useMemo(() => new Map(folders.folders.map((f) => [f.id, f.name])), [folders.folders]);
  const memberNames = useMemo(
    () => new Map((members.data?.items ?? []).map((m) => [m.id, m.name])),
    [members.data],
  );

  const page = Number(get('page'));
  const pageSize = Number(get('pageSize'));
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const activeFilters = FILTER_KEYS.filter((key) => params.get(key)).length;

  function clearFilters() {
    setSearchText('');
    update(Object.fromEntries(FILTER_KEYS.map((key) => [key, ''])));
  }

  return (
    <section className="card">
      <div className="page-header">
        <h1>Documente</h1>
        {data && (
          <p className="muted" data-testid="documents-total">
            {total === 1 ? '1 document' : `${total} documente`}
          </p>
        )}
      </div>

      <form className="filters" role="search" onSubmit={(e) => e.preventDefault()}>
        <label className="field field-wide">
          <span>Caută</span>
          <input
            type="search"
            placeholder="Titlu, descriere sau etichetă"
            maxLength={100}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </label>

        <label className="field">
          <span>Stare</span>
          <select value={get('status')} onChange={(e) => update({ status: e.target.value })}>
            <option value="">Toate</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Folder</span>
          <select
            value={get('folderId')}
            onChange={(e) => update({ folderId: e.target.value })}
            disabled={folders.loading}
          >
            <option value="">{folders.loading ? 'Se încarcă...' : 'Toate'}</option>
            {folders.folders.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {'  '.repeat(folder.depth)}
                {folder.name}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Proprietar</span>
          <select value={get('ownerId')} onChange={(e) => update({ ownerId: e.target.value })}>
            <option value="">Toți</option>
            {(members.data?.items ?? []).map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Etichetă</span>
          <input
            type="text"
            maxLength={30}
            defaultValue={get('tag')}
            key={`tag-${get('tag')}`}
            onBlur={(e) => update({ tag: e.target.value.trim() })}
            onKeyDown={(e) => e.key === 'Enter' && update({ tag: e.currentTarget.value.trim() })}
          />
        </label>

        <label className="field">
          <span>De la</span>
          <input type="date" value={get('from')} max={get('to') || undefined} onChange={(e) => update({ from: e.target.value })} />
        </label>

        <label className="field">
          <span>Până la</span>
          <input type="date" value={get('to')} min={get('from') || undefined} onChange={(e) => update({ to: e.target.value })} />
        </label>

        <label className="field">
          <span>Sortare</span>
          <select value={get('sort')} onChange={(e) => update({ sort: e.target.value })}>
            {Object.entries(SORT_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Ordine</span>
          <select value={get('order')} onChange={(e) => update({ order: e.target.value })}>
            <option value="desc">{get('sort') === 'title' ? 'Z → A' : 'Cele mai noi'}</option>
            <option value="asc">{get('sort') === 'title' ? 'A → Z' : 'Cele mai vechi'}</option>
          </select>
        </label>

        {activeFilters > 0 && (
          <button type="button" className="button button-secondary filters-clear" onClick={clearFilters}>
            Șterge filtrele ({activeFilters})
          </button>
        )}
      </form>

      {error && <ErrorMessage error={error} onRetry={reload} />}
      {loading && !data && <Loading label="Se încarcă documentele..." />}

      {data && data.items.length === 0 && page > 1 && total > 0 && (
        <Empty>
          Pagina {page} nu mai există.{' '}
          <button type="button" className="link-button" onClick={() => update({ page: 1 }, { resetPage: false })}>
            Mergi la prima pagină
          </button>
        </Empty>
      )}

      {data && data.items.length === 0 && !(page > 1 && total > 0) && (
        <Empty>
          {activeFilters > 0 ? 'Niciun document nu corespunde filtrelor.' : 'Nu există încă documente.'}
        </Empty>
      )}

      {data && data.items.length > 0 && (
        <div className={`table-wrap ${loading ? 'is-refreshing' : ''}`} aria-busy={loading}>
          <table className="documents">
            <thead>
              <tr>
                <th scope="col">Titlu</th>
                <th scope="col">Stare</th>
                <th scope="col">Folder</th>
                <th scope="col">Proprietar</th>
                <th scope="col">Etichete</th>
                <th scope="col">Modificat</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((doc) => (
                <tr key={doc.id} data-testid="document-row">
                  <td data-label="Titlu">
                    <div>
                      <span className="doc-title">{doc.title}</span>
                      {doc.visibility === 'private' && <span className="badge badge-muted">privat</span>}
                    </div>
                  </td>
                  <td data-label="Stare">
                    <span className={`badge status-${doc.status}`}>{STATUS_LABELS[doc.status] ?? doc.status}</span>
                  </td>
                  <td data-label="Folder">{folderNames.get(doc.folderId) ?? '—'}</td>
                  <td data-label="Proprietar">{memberNames.get(doc.ownerId) ?? '—'}</td>
                  <td data-label="Etichete">
                    <div>
                      {doc.tags?.length
                        ? doc.tags.map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              className="tag"
                              title={`Filtrează după „${tag}”`}
                              onClick={() => update({ tag })}
                            >
                              {tag}
                            </button>
                          ))
                        : '—'}
                    </div>
                  </td>
                  <td data-label="Modificat">{formatDate(doc.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && data.items.length > 0 && (
        <nav className="pagination" aria-label="Paginare">
          <button
            type="button"
            className="button button-secondary"
            disabled={page <= 1 || loading}
            onClick={() => update({ page: page - 1 }, { resetPage: false })}
          >
            ← Anterioară
          </button>
          <span data-testid="page-info">
            Pagina {page} din {pageCount}
          </span>
          <button
            type="button"
            className="button button-secondary"
            disabled={page >= pageCount || loading}
            onClick={() => update({ page: page + 1 }, { resetPage: false })}
          >
            Următoarea →
          </button>
          <label className="page-size">
            <span>Pe pagină</span>
            <select value={pageSize} onChange={(e) => update({ pageSize: e.target.value })}>
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        </nav>
      )}
    </section>
  );
}
