import { Navigate, Outlet } from 'react-router-dom';

import useUserStore from '@/store/UserStore';
import { canManageUsers } from '@/utils/user-management';

/** Routes de gestion des comptes : super admin, ou délégué sur son périmètre. */
export function UserManagementRoute() {
  const allowed = useUserStore(state => canManageUsers(state.user));

  if (!allowed) {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
}
