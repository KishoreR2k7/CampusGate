import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { roleHomePath } from '../auth/permissions';

export function ProtectedRoute({ roles, children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen bg-tint flex items-center justify-center text-muted text-[14px]">
        Verifying session...
      </div>
    );
  }

  if (!user) {
    const target = `${location.pathname}${location.search || ''}`;
    const loginUrl =
      target && target !== '/' && target !== '/login'
        ? `/login?next=${encodeURIComponent(target)}`
        : '/login';
    return <Navigate to={loginUrl} replace />;
  }

  if (roles && !roles.includes(user.role)) {
    return <Navigate to={roleHomePath(user.role)} replace />;
  }

  return children;
}
