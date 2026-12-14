import { Logger } from '@nestjs/common';

import { UserClubService } from '../auth/user-club.service';
import { ClubsService } from '../clubs/clubs.service';
import { UserEntity } from './entities/user.entity';
import { AuditActor, logUserAudit } from './user-audit.log';
import { clubsOfLostFederations } from './user-management.policy';

interface Deps {
  clubsService: ClubsService;
  userClubService: UserClubService;
  logger: Logger;
}

/**
 * À appeler après un changement des fédérations d'un compte : retire ses
 * rattachements aux clubs des fédérations qu'il ne porte plus (cf.
 * `clubsOfLostFederations`). Sans effet si rien n'est perdu.
 */
export async function removeClubsOfLostFederations(
  { clubsService, userClubService, logger }: Deps,
  user: UserEntity,
  previousFederations: string[],
  actor?: AuditActor,
): Promise<void> {
  const clubs = await clubsService.findByIds(await userClubService.findClubIdsForUser(user.id));
  const lost = new Set(
    clubsOfLostFederations(clubs, previousFederations, user.federations ?? []).map(c => c.id),
  );
  if (lost.size === 0) return;

  const { removed } = await userClubService.setClubIdsForUser(
    user.id,
    clubs.filter(c => !lost.has(c.id)).map(c => c.id),
  );
  logUserAudit(logger, {
    action: 'user.clubs.set',
    actor,
    target: user,
    msg: `Clubs retirés de l'utilisateur #${user.id} (fédération retirée du compte)`,
    details: { clubsAdded: [], clubsRemoved: removed },
  });
}
