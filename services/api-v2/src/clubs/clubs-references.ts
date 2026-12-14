import { Repository } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';

import { CompetitionEntity } from '../competitions/entities/competition.entity';
import { LicenceEntity } from '../licences/entities/licence.entity';
import { RaceEntity } from '../races/entities/race.entity';
import { ClubEntity } from './entities/club.entity';

/** Les tables qui référencent un club : par son nom (participations, licences) ou son id (épreuves). */
export interface ClubReferenceRepositories {
  raceRepository: Repository<RaceEntity>;
  licenceRepository: Repository<LicenceEntity>;
  competitionRepository: Repository<CompetitionEntity>;
}

/** Compte les participations, licences et épreuves qui référencent le club. */
export async function countClubReferences(
  { raceRepository, licenceRepository, competitionRepository }: ClubReferenceRepositories,
  club: Pick<ClubEntity, 'id' | 'longName'>,
): Promise<{ raceCount: number; licenceCount: number; competitionCount: number }> {
  const longName = club.longName.trim();

  // Run all 3 independent count queries in parallel
  const [raceCount, licenceCount, competitionCount] = await Promise.all([
    raceRepository
      .createQueryBuilder('race')
      .where('TRIM(race.club) = :longName', { longName })
      .getCount(),
    licenceRepository
      .createQueryBuilder('licence')
      .where('TRIM(licence.club) = :longName', { longName })
      .getCount(),
    competitionRepository
      .createQueryBuilder('competition')
      .where('competition.clubId = :id', { id: club.id })
      .getCount(),
  ]);

  return { raceCount, licenceCount, competitionCount };
}

/** Renomme le club dans les participations et les licences qui le citent par son nom. */
export async function propagateClubName(
  { raceRepository, licenceRepository }: ClubReferenceRepositories,
  oldName: string,
  newName: string,
  author?: string,
): Promise<{ racesUpdated: number; licencesUpdated: number }> {
  const trimmedOld = oldName.trim();
  const trimmedNew = newName.trim();

  const raceSetValues: QueryDeepPartialEntity<RaceEntity> = {
    club: trimmedNew,
    lastChanged: () => 'CURRENT_TIMESTAMP',
  };
  if (author !== undefined) {
    raceSetValues.author = author;
  }
  const raceResult = await raceRepository
    .createQueryBuilder()
    .update(RaceEntity)
    .set(raceSetValues)
    .where('TRIM(club) = :oldName', { oldName: trimmedOld })
    .execute();

  const licenceResult = await licenceRepository
    .createQueryBuilder()
    .update(LicenceEntity)
    .set({ club: trimmedNew })
    .where('TRIM(club) = :oldName', { oldName: trimmedOld })
    .execute();

  return {
    racesUpdated: raceResult.affected ?? 0,
    licencesUpdated: licenceResult.affected ?? 0,
  };
}
