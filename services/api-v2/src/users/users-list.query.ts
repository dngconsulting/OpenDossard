import { Logger } from '@nestjs/common';
import type * as admin from 'firebase-admin';
import { SelectQueryBuilder } from 'typeorm';

import { FilterUserDto, UserSource } from './dto/filter-user.dto';
import { UserEntity } from './entities/user.entity';

/**
 * Filtres, tri et pagination de la liste des users, appliqués à un query
 * builder d'alias `user`. Commun au super admin et au délégué (qui ajoute son
 * périmètre avant d'appeler cette fonction).
 */
export function applyUsersListFilters(
  queryBuilder: SelectQueryBuilder<UserEntity>,
  filterDto: FilterUserDto,
): void {
  const {
    offset = 0,
    limit = 20,
    search,
    source,
    orderBy = 'lastName',
    orderDirection = 'ASC',
  } = filterDto;

  // Filtre par origine du compte : firebase_uid discrimine les users
  // mobile Firebase (Dossardeur) des users backoffice (Open Dossard)
  if (source === UserSource.DOSSARDEUR) {
    queryBuilder.andWhere('user.firebaseUid IS NOT NULL');
  } else if (source === UserSource.OPENDOSSARD) {
    queryBuilder.andWhere('user.firebaseUid IS NULL');
  }

  // Global search across email, firstName, lastName, organisation, firebaseUid
  // (les users firebase n'ont pas d'email : leur identifiant visible est le
  // firebase_uid).
  // Si le terme est un entier, on matche aussi l'id technique (match exact :
  // taper « 42 » trouve l'utilisateur 42, pas 142/420).
  if (search) {
    const conditions = [
      'LOWER(user.email) LIKE LOWER(:search)',
      'LOWER(user.firstName) LIKE LOWER(:search)',
      'LOWER(user.lastName) LIKE LOWER(:search)',
      'LOWER(user.organisation) LIKE LOWER(:search)',
      'LOWER(user.firebaseUid) LIKE LOWER(:search)',
    ];
    const params: Record<string, unknown> = { search: `%${search}%` };

    const trimmed = search.trim();
    if (/^\d+$/.test(trimmed)) {
      conditions.push('user.id = :idSearch');
      params.idSearch = parseInt(trimmed, 10);
    }

    queryBuilder.andWhere(`(${conditions.join(' OR ')})`, params);
  }

  // Ordering
  const validOrderFields = [
    'id',
    'email',
    'firstName',
    'lastName',
    'phone',
    'organisation',
    'roles',
    'firebaseUid',
    // Persistées pour les users Open Dossard (NULL pour Dossardeur).
    'createdAt',
    'lastLoginAt',
  ];
  const orderField = validOrderFields.includes(orderBy) ? orderBy : 'lastName';
  // Colonnes nullables : NULL en bas quel que soit le sens (Postgres = NULLS
  // FIRST en DESC). Dates NULL = comptes pré-migration / jamais reconnectés.
  const NULLS_LAST_FIELDS = ['createdAt', 'lastLoginAt', 'organisation'];
  queryBuilder.orderBy(
    `user.${orderField}`,
    orderDirection,
    NULLS_LAST_FIELDS.includes(orderField) ? 'NULLS LAST' : undefined,
  );

  // Secondary sort for consistency
  if (orderField !== 'lastName') {
    queryBuilder.addOrderBy('user.lastName', 'ASC');
  }
  if (orderField !== 'firstName') {
    queryBuilder.addOrderBy('user.firstName', 'ASC');
  }

  // Pagination
  queryBuilder.skip(offset).take(limit);
}

/**
 * Enrichit les users Dossardeur avec leurs métadonnées Firebase Auth
 * (date de création + dernier sign-in), non persistées en base. Lecture en
 * batch via auth().getUsers() (max 100 uids par appel) pour éviter le N+1 :
 * une page de 500 users = au plus 5 appels Firebase.
 * Best-effort : un échec Firebase n'empêche pas le rendu de la liste (les
 * colonnes dates restent simplement vides).
 */
export async function enrichWithFirebaseMetadata(
  firebaseApp: admin.app.App,
  users: UserEntity[],
  logger: Logger,
): Promise<void> {
  const uids = users.map(u => u.firebaseUid).filter((uid): uid is string => !!uid);
  if (uids.length === 0) return;

  const metaByUid = new Map<string, { creationTime?: string; lastSignInTime?: string }>();
  const BATCH = 100;
  try {
    for (let i = 0; i < uids.length; i += BATCH) {
      const chunk = uids.slice(i, i + BATCH).map(uid => ({ uid }));
      const result = await firebaseApp.auth().getUsers(chunk);
      for (const record of result.users) {
        metaByUid.set(record.uid, {
          creationTime: record.metadata.creationTime,
          lastSignInTime: record.metadata.lastSignInTime,
        });
      }
    }
  } catch (err) {
    logger.warn(
      `Enrichissement Firebase des users Dossardeur échoué : ` +
        `${err instanceof Error ? err.message : String(err)}`,
    );
    return;
  }

  for (const user of users) {
    if (!user.firebaseUid) continue;
    const meta = metaByUid.get(user.firebaseUid);
    if (meta) {
      user.creationTime = meta.creationTime ?? null;
      user.lastSignInTime = meta.lastSignInTime ?? null;
    }
  }
}
