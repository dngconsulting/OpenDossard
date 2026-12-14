import { Repository, SelectQueryBuilder } from 'typeorm';

import { FilterClubDto } from './dto/filter-club.dto';
import { ClubEntity } from './entities/club.entity';

/** Colonnes brutes de la liste paginée (`club_id` = alias TypeORM de `club.id`). */
export interface ClubListRawRow {
  club_id: number;
  ha_linked_at: Date | null;
  ha_expires_at: Date | null;
  ha_cash_in_compliant: boolean | null;
  organizer: boolean;
}

const toIso = (value: Date | null | undefined): string | null =>
  value ? value.toISOString() : null;

/**
 * Nom de club normalisé en SQL, pour la détection de doublons : minuscules,
 * sans accents, toute suite de caractères non alphanumériques (tiret,
 * apostrophe, point, espaces multiples) réduite à un espace.
 * « Saint-Juéry  O.C. » → « saint juery o c ».
 * À garder aligné avec `normalizeClubName` (webapp-v2/src/utils/club-name.ts).
 */
export const normalizedClubName = (expr: string): string =>
  `TRIM(REGEXP_REPLACE(LOWER(unaccent(${expr})), '[^a-z0-9]+', ' ', 'g'))`;

function applyFilter(
  qb: SelectQueryBuilder<ClubEntity>,
  field: string,
  value: string,
  options?: { multiValue?: boolean; cast?: string },
): void {
  const col = options?.cast ? `club.${field}::${options.cast}` : `club.${field}`;
  if (value === '__empty__') {
    const emptyCol = options?.cast ? `club.${field}::${options.cast}` : `club.${field}`;
    qb.andWhere(`(${emptyCol} IS NULL OR ${emptyCol} = '')`);
  } else if (options?.multiValue && value.includes(',')) {
    const values = value.split(',').map(v => v.trim());
    qb.andWhere(`${col} IN (:...${field}Array)`, { [`${field}Array`]: values });
  } else {
    qb.andWhere(`${col} ILIKE :${field}`, { [field]: `%${value}%` });
  }
}

/** Requête de la liste des clubs : recherche, filtres par colonne et tri (sans pagination). */
export function buildFilteredClubsQuery(
  clubRepository: Repository<ClubEntity>,
  filterDto: FilterClubDto,
): SelectQueryBuilder<ClubEntity> {
  const {
    search,
    orderBy = 'shortName',
    orderDirection = 'ASC',
    shortName,
    dept,
    fede,
    longName,
    elicenceName,
    helloAsso,
    organizer,
  } = filterDto;

  const qb = clubRepository.createQueryBuilder('club');

  if (search) {
    const contains = (col: string): string =>
      `${normalizedClubName(col)} LIKE '%' || ${normalizedClubName(':search')} || '%'`;
    qb.andWhere(
      `(${contains('club.short_name')} OR ${contains('club.long_name')} OR ${contains('club.elicence_name')})`,
      { search },
    );
  }

  // Column-level filters
  if (shortName) applyFilter(qb, 'shortName', shortName);
  if (dept) applyFilter(qb, 'dept', dept, { multiValue: true });
  if (fede) applyFilter(qb, 'fede', fede, { multiValue: true, cast: 'text' });
  if (longName === '__empty__') {
    applyFilter(qb, 'longName', longName);
  } else if (longName) {
    qb.andWhere(
      `${normalizedClubName('club.long_name')} LIKE '%' || ${normalizedClubName(':longName')} || '%'`,
      { longName },
    );
  }
  if (elicenceName) applyFilter(qb, 'elicenceName', elicenceName);

  // Liaison HelloAsso : la ligne `helloasso_details` fait foi (expirée ou
  // non), pas le slug de la fiche club. Postgres réécrit ces EXISTS en
  // semi/anti-join hashés (un seul scan par table). Aucun join → la
  // pagination skip/take reste un LIMIT/OFFSET plat (TypeORM passerait sinon
  // en requête DISTINCT en deux temps).
  if (helloAsso === 'linked') {
    qb.andWhere('EXISTS (SELECT 1 FROM helloasso_details d WHERE d.club_id = club.id)');
  } else if (helloAsso === 'unlinked') {
    qb.andWhere('NOT EXISTS (SELECT 1 FROM helloasso_details d WHERE d.club_id = club.id)');
  }
  // Organisateur = au moins une épreuve rattachée, passée ou à venir.
  if (organizer) {
    qb.andWhere('EXISTS (SELECT 1 FROM competition c WHERE c.club_id = club.id)');
  }

  const validOrderFields = ['id', 'shortName', 'longName', 'dept', 'fede', 'elicenceName'];
  const orderField = validOrderFields.includes(orderBy) ? orderBy : 'shortName';
  qb.orderBy(`club.${orderField}`, orderDirection as 'ASC' | 'DESC');

  if (orderField !== 'shortName') {
    qb.addOrderBy('club.shortName', 'ASC');
  }

  return qb;
}

/**
 * Champs calculés exposés par la liste paginée, en sous-requêtes scalaires :
 * pas de join (voir buildFilteredClubsQuery), une ligne raw par entité corrélée
 * par l'id. Les sous-requêtes sur helloasso_details ne renvoient au plus
 * qu'une ligne grâce à l'index unique sur club_id ; expiration et conformité
 * viennent de l'orga à laquelle le club est rattaché.
 */
export function addClubListComputedColumns(
  qb: SelectQueryBuilder<ClubEntity>,
): SelectQueryBuilder<ClubEntity> {
  return qb
    .addSelect(
      '(SELECT d.linked_at FROM helloasso_details d WHERE d.club_id = club.id)',
      'ha_linked_at',
    )
    .addSelect(
      `(SELECT o.refresh_token_expires_at FROM helloasso_details d
         JOIN helloasso_organization o ON o.id = d.organization_id
         WHERE d.club_id = club.id)`,
      'ha_expires_at',
    )
    .addSelect(
      `(SELECT o.is_cash_in_compliant FROM helloasso_details d
         JOIN helloasso_organization o ON o.id = d.organization_id
         WHERE d.club_id = club.id)`,
      'ha_cash_in_compliant',
    )
    .addSelect('EXISTS (SELECT 1 FROM competition c WHERE c.club_id = club.id)', 'organizer');
}

/** Recopie sur chaque club les champs calculés de sa ligne brute. */
export function fillClubListComputedFields(entities: ClubEntity[], raw: ClubListRawRow[]): void {
  const rawById = new Map(raw.map(r => [r.club_id, r]));
  for (const club of entities) {
    const r = rawById.get(club.id);
    club.helloAssoLinkedAt = toIso(r?.ha_linked_at);
    club.helloAssoRefreshTokenExpiresAt = toIso(r?.ha_expires_at);
    club.helloAssoIsCashInCompliant = r?.ha_cash_in_compliant ?? null;
    club.organizer = r?.organizer === true;
  }
}
