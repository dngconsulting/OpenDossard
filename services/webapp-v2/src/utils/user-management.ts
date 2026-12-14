import type { UserProfile } from '@/api/auth.api';
import useUserStore from '@/store/UserStore';
import type { UserDelegation } from '@/types/users';

type Profile = Pick<UserProfile, 'roles' | 'delegations'> | null | undefined;

export const isSuperAdmin = (user: Profile): boolean =>
  user?.roles?.includes('SUPER_ADMIN') ?? false;

/** Délégué = compte (hors super admin) qui porte au moins une délégation. */
export const isDelegate = (user: Profile): boolean =>
  !isSuperAdmin(user) && (user?.delegations?.length ?? 0) > 0;

/**
 * Profil affiché sous l'e-mail dans le menu du compte : le rôle le plus élevé,
 * un Organisateur délégué étant présenté comme « Délégué ». `null` pour un
 * compte sans rôle de back-office.
 */
export const profileLabel = (user: Profile): string | null => {
  if (isSuperAdmin(user)) {
    return 'Super Admin';
  }
  if (user?.roles?.includes('ADMIN')) {
    return 'Admin';
  }
  if (user?.roles?.includes('ORGANISATEUR')) {
    return isDelegate(user) ? 'Délégué' : 'Organisateur';
  }
  return null;
};

/** L'écran Utilisateurs est ouvert au super admin et au délégué. */
export const canManageUsers = (user: Profile): boolean => isSuperAdmin(user) || isDelegate(user);

/** Un club est dans le périmètre s'il correspond à au moins une délégation. */
export const isClubInDelegations = (
  club: { fede: string | null; dept: string | null },
  delegations: UserDelegation[],
): boolean =>
  delegations.some(
    d => club.fede === d.fede && (d.depts.length === 0 || d.depts.includes(club.dept ?? '')),
  );

/** Libellé court d'une délégation : « UFOLEP (31, 32) » ou « UFOLEP (toute la fédération) ». */
export const formatDelegation = (delegation: UserDelegation): string =>
  `${delegation.fede} (${delegation.depts.length > 0 ? delegation.depts.join(', ') : 'toute la fédération'})`;

const NO_DELEGATIONS: UserDelegation[] = [];

/**
 * Profil de gestion des comptes du user connecté. `scope` est le périmètre du
 * délégué, et `undefined` pour un super admin (aucune limite).
 */
export function useUserManagement(): {
  isSuperAdmin: boolean;
  isDelegate: boolean;
  scope: UserDelegation[] | undefined;
} {
  const user = useUserStore(state => state.user);
  const delegate = isDelegate(user);
  return {
    isSuperAdmin: isSuperAdmin(user),
    isDelegate: delegate,
    scope: delegate ? (user?.delegations ?? NO_DELEGATIONS) : undefined,
  };
}
