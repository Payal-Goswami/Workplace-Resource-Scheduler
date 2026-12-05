import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider';

export default function RequireAuth() {
  const { session, profile, loading, authError } = useAuth();
  const location = useLocation();

  if (loading) {
    return <div className="loading-screen">Loading your workspace...</div>;
  }

  if (!session) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (authError) {
    return (
      <div className="loading-screen" role="alert">
        <p>{authError}</p>
        <button className="secondary-button" onClick={() => window.location.reload()}>Try again</button>
      </div>
    );
  }

  if (!profile) {
    return <div className="loading-screen">Loading your account...</div>;
  }

  return <Outlet />;
}
