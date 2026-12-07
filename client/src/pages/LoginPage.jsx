import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { ErrorMessage, Loading } from '../components/Status.jsx';

/**
 * Pagina de autentificare (UC-01).
 * Validarea din browser e doar pentru confort; serverul validează oricum (zod)
 * și răspunde 400 / 401 / 429, mesaje pe care le afișăm aici.
 */
export default function LoginPage() {
  const { status, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = location.state?.from?.pathname ?? '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  if (status === 'loading') return <Loading label="Se verifică sesiunea..." />;
  if (status === 'authenticated') return <Navigate to={redirectTo} replace />;

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err);
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  }

  const fieldErrors = Object.fromEntries((error?.details ?? []).map((d) => [d.field, d.message]));

  return (
    <section className="card auth-card">
      <h1>Autentificare</h1>
      <p className="muted">Intrați cu emailul și parola contului din organizația dumneavoastră.</p>

      <form className="form" onSubmit={handleSubmit} noValidate>
        <label className="field">
          <span>Email</span>
          <input
            type="email"
            name="email"
            autoComplete="username"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={Boolean(fieldErrors.email)}
            disabled={submitting}
          />
          {fieldErrors.email && <small className="field-error">{fieldErrors.email}</small>}
        </label>

        <label className="field">
          <span>Parolă</span>
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            required
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={Boolean(fieldErrors.password)}
            disabled={submitting}
          />
          {fieldErrors.password && <small className="field-error">{fieldErrors.password}</small>}
        </label>

        {error && <ErrorMessage error={error} />}

        <button type="submit" className="button" disabled={submitting || !email || !password}>
          {submitting ? 'Se autentifică...' : 'Intră în cont'}
        </button>
      </form>
    </section>
  );
}
