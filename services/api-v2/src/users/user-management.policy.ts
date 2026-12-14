import { DelegationScope } from '../auth/types/user-management-scope';
import { Role } from '../common/enums';

/** Ce qu'un délégué peut faire sur un compte de son périmètre. */
export type ManagementLevel = 'full' | 'clubs';

interface ScopedClub {
  id: number;
  fede?: string | null;
  dept?: string | null;
}

interface AccountLike {
  id: number;
  roles: string | null;
  firebaseUid?: string | null;
}

/**
 * Seuls les Organisateurs et les Admins portent des fédérations, donc des
 * délégations : un super admin gère déjà tout, un compte mobile n'est pas
 * concerné.
 */
export function canHaveFederations(roles: string[]): boolean {
  return (
    !roles.includes(Role.SUPER_ADMIN) &&
    (roles.includes(Role.ADMIN) || roles.includes(Role.ORGANISATEUR))
  );
}

/** Un club est dans le périmètre s'il correspond à au moins une délégation. */
export function isClubInScope(club: ScopedClub, scope: DelegationScope[]): boolean {
  return scope.some(
    d => club.fede === d.fede && (d.depts.length === 0 || d.depts.includes(club.dept ?? '')),
  );
}

/**
 * Clubs d'un compte qu'un délégué a le droit de voir : ceux des fédérations
 * qu'il a en délégation, tous départements confondus. Les rattachements à une
 * autre fédération ne le regardent pas et ne lui sont jamais montrés.
 */
export function visibleClubs<T extends ScopedClub>(clubs: T[], scope: DelegationScope[]): T[] {
  return clubs.filter(c => scope.some(d => d.fede === c.fede));
}

/**
 * Clubs qu'un compte perd quand ses fédérations changent : ceux qu'il avait le
 * droit de porter avant (liste vide = toutes) et que la nouvelle liste exclut.
 * Une nouvelle liste vide n'exclut rien. Un club déjà hors des fédérations
 * d'avant (rattachement antérieur à la règle) n'est pas concerné.
 */
export function clubsOfLostFederations<T extends ScopedClub>(
  clubs: T[],
  previous: string[],
  current: string[],
): T[] {
  if (current.length === 0) return [];
  const inList = (list: string[], c: T) => list.includes(c.fede ?? '');
  return clubs.filter(c => (previous.length === 0 || inList(previous, c)) && !inList(current, c));
}

/**
 * Niveau de gestion d'un compte d'après ses clubs :
 * - aucun club dans le périmètre → `null` (compte invisible pour le délégué) ;
 * - tous ses clubs dans le périmètre → `full` ;
 * - sinon → `clubs` (compte mixte : rattachements du périmètre seulement).
 *
 * Un compte lui-même délégué (forcément dans une autre fédération, cf.
 * `isDelegableAccount`) n'est jamais géré entièrement : `clubs` au mieux.
 */
export function managementLevel(
  clubs: ScopedClub[],
  scope: DelegationScope[],
  accountIsDelegate = false,
): ManagementLevel | null {
  const inScope = clubs.filter(c => isClubInScope(c, scope)).length;
  if (inScope === 0) return null;
  return inScope === clubs.length && !accountIsDelegate ? 'full' : 'clubs';
}

/**
 * Un délégué ne gère que des comptes back-office purement Organisateur, qui
 * ne sont ni lui-même ni un autre délégué de l'une de ses fédérations.
 *
 * La délégation n'a de sens qu'au sein d'une fédération : un compte délégué
 * dans une autre fédération est, pour ce délégué, un organisateur comme un
 * autre.
 */
export function isDelegableAccount(
  account: AccountLike,
  accountDelegationFedes: string[],
  actorId: number,
  scope: DelegationScope[],
): boolean {
  return (
    !account.firebaseUid &&
    account.roles === Role.ORGANISATEUR &&
    !scope.some(d => accountDelegationFedes.includes(d.fede)) &&
    account.id !== actorId
  );
}

/** Identifiants des clubs ajoutés ou retirés entre deux listes. */
export function changedClubIds(before: number[], after: number[]): number[] {
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  return [...before.filter(id => !afterSet.has(id)), ...after.filter(id => !beforeSet.has(id))];
}
