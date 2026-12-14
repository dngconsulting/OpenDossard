import { Logger } from '@nestjs/common';

/** Qui agit sur un compte, et à quel titre. */
export interface AuditActor {
  id: number;
  email: string;
  scope: 'super-admin' | 'delegate';
}

export type UserAuditAction =
  | 'user.create'
  | 'user.link-existing'
  | 'user.update'
  | 'user.delete'
  | 'user.reset-password'
  | 'user.clubs.set'
  | 'user.delegations.set';

interface UserAuditEntry {
  action: UserAuditAction;
  actor?: AuditActor;
  target: { id: number; email?: string | null };
  /** Phrase lisible, affichée telle quelle dans l'outil de logs. */
  msg: string;
  /** Détails propres à l'action (champs modifiés, clubs ajoutés…). */
  details?: Record<string, unknown>;
}

/**
 * Trace de gestion des comptes. Le message est un objet : `JsonLogger` en fait
 * des champs de premier niveau, filtrables dans l'outil de logs
 * (`audit=user-management`, `action=…`, `actorId=…`, `targetUserId=…`).
 *
 * Ne jamais y mettre de mot de passe ni de téléphone.
 */
export function logUserAudit(logger: Logger, entry: UserAuditEntry): void {
  logger.log({
    msg: entry.msg,
    audit: 'user-management',
    action: entry.action,
    actorId: entry.actor?.id ?? null,
    actorEmail: entry.actor?.email ?? null,
    actorScope: entry.actor?.scope ?? null,
    targetUserId: entry.target.id,
    targetEmail: entry.target.email ?? null,
    ...entry.details,
  });
}
