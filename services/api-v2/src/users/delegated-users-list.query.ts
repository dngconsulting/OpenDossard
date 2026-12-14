import { DataSource, SelectQueryBuilder } from 'typeorm';

import { DelegationScope } from '../auth/types/user-management-scope';
import { Role } from '../common/enums';
import { UserEntity } from './entities/user.entity';

export interface ScopedClubRow {
  id: number;
  fede: string | null;
  dept: string | null;
}

/** Clubs (id, fédération, département) de chaque compte d'une page, en une requête. */
export async function findClubsOfUsers(
  dataSource: DataSource,
  userIds: number[],
): Promise<Map<number, ScopedClubRow[]>> {
  const byUser = new Map<number, ScopedClubRow[]>();
  if (userIds.length === 0) return byUser;
  const rows: (ScopedClubRow & { userId: number })[] = await dataSource.query(
    `SELECT uc.user_id AS "userId", c.id, c.fede::text AS fede, c.dept
       FROM user_club uc JOIN club c ON c.id = uc.club_id
      WHERE uc.user_id = ANY($1)`,
    [userIds],
  );
  for (const { userId, ...club } of rows) {
    byUser.set(userId, [...(byUser.get(userId) ?? []), club]);
  }
  return byUser;
}

/**
 * Filtre SQL de la liste d'un délégué, équivalent à `isDelegableAccount` +
 * « au moins un club du périmètre ». Un compte délégué n'est écarté que si sa
 * délégation porte sur une fédération du périmètre : la délégation n'a de sens
 * qu'au sein d'une fédération.
 */
export function restrictUsersToScope(
  qb: SelectQueryBuilder<UserEntity>,
  actorId: number,
  scope: DelegationScope[],
): void {
  const params: Record<string, unknown> = {
    delegActorId: actorId,
    delegRole: Role.ORGANISATEUR,
    delegScopeFedes: scope.map(d => d.fede),
  };
  const clubConditions = scope.map((d, i) => {
    params[`delegFede${i}`] = d.fede;
    if (d.depts.length === 0) return `c.fede::text = :delegFede${i}`;
    params[`delegDepts${i}`] = d.depts;
    return `(c.fede::text = :delegFede${i} AND c.dept = ANY(:delegDepts${i}))`;
  });
  qb.andWhere('user.roles = :delegRole')
    .andWhere('user.id <> :delegActorId')
    .andWhere(
      `NOT EXISTS (SELECT 1 FROM user_delegation ud
         WHERE ud.user_id = user.id AND ud.fede::text = ANY(:delegScopeFedes))`,
    )
    .andWhere(
      `EXISTS (SELECT 1 FROM user_club uc JOIN club c ON c.id = uc.club_id
         WHERE uc.user_id = user.id AND (${clubConditions.join(' OR ')}))`,
    )
    .setParameters(params);
}
