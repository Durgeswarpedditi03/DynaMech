import { Navigate, useLocation } from 'react-router-dom';

export default function ProtectedRoute({ authUser, requiredRole, allowedRoles, children }) {
  const location = useLocation();
  const isAllowed = requiredRole ? authUser?.role === requiredRole : !allowedRoles || allowedRoles.includes(authUser?.role);

  if (!authUser) {
    const loginPath = requiredRole === 'admin'
      ? '/admin/login'
      : allowedRoles
        ? '/worker/login'
        : '/login';
    return <Navigate to={loginPath} state={{ from: location }} replace />;
  }

  if (!isAllowed) {
    const destination = authUser.role === 'admin'
      ? '/admin/dashboard'
      : ['mechanic', 'deliveryBoy'].includes(authUser.role)
        ? '/worker/dashboard'
        : '/dashboard';
    return <Navigate to={destination} replace />;
  }

  return children;
}
