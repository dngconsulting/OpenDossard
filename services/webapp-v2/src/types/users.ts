/**
 * Fédérations auxquelles un user Organisateur ou Admin peut être rattaché.
 * Miroir de `USER_FEDERATIONS` côté backend (users.service.ts).
 */
export const USER_FEDERATIONS = ['FSGT', 'UFOLEP', 'FFC'] as const;
export type UserFederation = (typeof USER_FEDERATIONS)[number];

/** Seuls les Organisateurs et les Admins (hors super admin) portent des fédérations. */
export const canHaveFederations = (roles: string): boolean => {
  const list = roles.split(',');
  return !list.includes('SUPER_ADMIN') && (list.includes('ADMIN') || list.includes('ORGANISATEUR'));
};

/** Une délégation : une fédération, limitée ou non à des départements. */
export type UserDelegation = {
  fede: UserFederation;
  /** Vide = toute la fédération. */
  depts: string[];
};

/**
 * Ce qu'un délégué peut faire sur un compte : `full` = gestion complète,
 * `clubs` = seulement les rattachements aux clubs de son périmètre.
 */
export type ManagementLevel = 'full' | 'clubs';

export type UserType = {
  id: number;
  email: string | null;
  firstName: string;
  lastName: string;
  phone: string | null;
  organisation: string | null;
  roles: string;
  /** Fédérations de rattachement. Liste vide = aucune restriction. */
  federations: UserFederation[];
  /**
   * UID Firebase Auth — set uniquement pour les users mobile firebase.
   * Quand renseigné, la row est en lecture seule côté backoffice :
   * Firebase Auth est la source de vérité pour ces users.
   */
  firebaseUid?: string | null;
  /**
   * Métadonnées Firebase Auth (users Dossardeur uniquement) — non persistées
   * en base, enrichies à la volée par le backend. Chaînes de date UTC.
   */
  creationTime?: string | null;
  lastSignInTime?: string | null;
  /**
   * Dates persistées (users Open Dossard uniquement). `createdAt` est NULL pour
   * les comptes créés avant la migration ; `lastLoginAt` se renseigne à la
   * première connexion post-déploiement. Chaînes de date ISO.
   */
  createdAt?: string | null;
  lastLoginAt?: string | null;
  /** Périmètres de délégation du compte (renvoyé à un super admin). */
  delegations?: UserDelegation[];
  /** Niveau de gestion (renvoyé à un délégué). */
  management?: ManagementLevel;
};

/**
 * Ce qu'on peut faire d'une adresse avant d'ajouter un compte : en créer un
 * (`new`), rattacher le compte existant à ses clubs (`linkable`, délégué), ou
 * rien (`unavailable`).
 */
export type EmailStatus = 'new' | 'linkable' | 'unavailable';

export type CreateUserInput = {
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  organisation: string | null;
  roles: string;
  federations: UserFederation[];
  password: string;
  /** Clubs à rattacher dès la création (obligatoire pour un délégué). */
  clubIds?: number[];
};

/**
 * Origine du compte : 'dossardeur' = users mobile Firebase (firebaseUid
 * renseigné), 'opendossard' = users backoffice. Miroir de l'enum backend
 * `UserSource` (filter-user.dto.ts).
 */
export type UserSource = 'dossardeur' | 'opendossard';

export type UserPaginationParams = {
  offset?: number;
  limit?: number;
  search?: string;
  source?: UserSource;
  orderBy?: string;
  orderDirection?: 'ASC' | 'DESC';
};

export type { PaginationMeta, PaginatedResponse } from './pagination';
