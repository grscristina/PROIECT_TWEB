import { Navigate, useLocation } from 'react-router-dom';
import { Loading } from '../components/Status.jsx';
import { useAuth } from './AuthContext.jsx';

/**
 * Protejează o pagină: dacă nu există sesiune, trimite la /login și ține minte
 * pagina cerută, ca după autentificare utilizatorul să revină acolo.
 */
export default function RequireAuth({ children }) {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <Loading label="Se verifică sesiunea..." />;
  if (status === 'anonymous') return <Navigate to="/login" replace state={{ from: location }} />;
  return children;
}
