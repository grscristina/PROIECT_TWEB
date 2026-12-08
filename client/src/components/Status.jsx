/** Componente comune pentru stările de încărcare, eroare și listă goală (RNF-07). */

export function Loading({ label = 'Se încarcă...' }) {
  return (
    <p className="status status-loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      {label}
    </p>
  );
}

export function ErrorMessage({ error, onRetry }) {
  return (
    <div className="status status-error" role="alert">
      <p>{error?.message ?? 'A apărut o eroare.'}</p>
      {/* Erorile de validare (400) au și motivul pe câmp, ex. „Data de început este după data de sfârșit.” */}
      {error?.details?.some((d) => d.message) && (
        <ul className="error-details">
          {error.details
            .filter((d) => d.message)
            .map((d) => (
              <li key={`${d.field}-${d.message}`}>{d.message}</li>
            ))}
        </ul>
      )}
      {onRetry && (
        <button type="button" className="button" onClick={onRetry}>
          Reîncearcă
        </button>
      )}
    </div>
  );
}

export function Empty({ children = 'Nu există elemente.' }) {
  return <p className="status status-empty">{children}</p>;
}
