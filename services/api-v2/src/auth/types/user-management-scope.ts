import { Federation } from '../../common/enums';

/** Une ligne de périmètre : une fédération, limitée ou non à des départements. */
export interface DelegationScope {
  fede: Federation;
  /** Vide = toute la fédération. */
  depts: string[];
}

/**
 * Ce qu'un user a le droit de gérer dans l'écran Utilisateurs :
 * `'ALL'` pour un super admin, sinon la liste de ses délégations.
 */
export type UserManagementScope = 'ALL' | DelegationScope[];
