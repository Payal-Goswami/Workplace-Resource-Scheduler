import { Navigate } from 'react-router-dom';
import { useAuth } from './AuthProvider';

export default function RequireAdmin({ children }) {
  const { profile } = useAuth();
  if (profile?.role !== 'FACILITY_ADMIN') return <Navigate to="/dashboard" replace />;
  return children;
}
