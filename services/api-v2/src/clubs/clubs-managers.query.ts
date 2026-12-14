import { DataSource } from 'typeorm';

import { ClubManagerDto } from './dto/club-manager.dto';
import { ClubEntity } from './entities/club.entity';

/**
 * Gestionnaires du club : les comptes back-office qui y sont rattachés
 * (`user_club`) et les délégués dont le périmètre le couvre
 * (`user_delegation` : même fédération, tous départements ou le sien). Même
 * règle que `isClubInScope`, à garder alignée. Délégués d'abord, puis par nom.
 */
export function findClubManagers(
  dataSource: DataSource,
  club: Pick<ClubEntity, 'id' | 'fede' | 'dept'>,
): Promise<ClubManagerDto[]> {
  return dataSource.query(
    `SELECT m.id, m."firstName", m."lastName", m.email, m.delegate, m.linked
       FROM (
         SELECT u.id, u.first_name AS "firstName", u.last_name AS "lastName", u.email,
                EXISTS (
                  SELECT 1 FROM user_delegation ud
                   WHERE ud.user_id = u.id AND ud.fede = $2
                     AND (cardinality(ud.depts) = 0 OR $3 = ANY(ud.depts))
                ) AS delegate,
                EXISTS (
                  SELECT 1 FROM user_club uc WHERE uc.user_id = u.id AND uc.club_id = $1
                ) AS linked
           FROM "user" u
          WHERE u.firebase_uid IS NULL
       ) m
      WHERE m.delegate OR m.linked
      ORDER BY m.delegate DESC, LOWER(m."lastName") NULLS LAST, LOWER(m."firstName") NULLS LAST, m.id`,
    [club.id, club.fede ?? null, club.dept ?? null],
  );
}
