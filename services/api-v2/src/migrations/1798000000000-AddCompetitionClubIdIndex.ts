import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Index sur `competition.club_id`.
 *
 * La liste paginée des clubs calcule « organisateur » par un
 * `EXISTS (SELECT 1 FROM competition c WHERE c.club_id = club.id)`. Sans
 * index, PostgreSQL estimait un parcours complet de `competition` par club
 * sauté : l'estimation gonflait avec l'offset jusqu'à déclencher la
 * compilation JIT, bien plus coûteuse que la requête elle-même (plusieurs
 * secondes en fin de liste sur la PROD, décembre 2026).
 *
 * `IF NOT EXISTS` : l'index a pu être posé à la main sur un serveur avant le
 * déploiement.
 */
export class AddCompetitionClubIdIndex1798000000000 implements MigrationInterface {
  name = 'AddCompetitionClubIdIndex1798000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_competition_club_id" ON "competition" ("club_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_competition_club_id"`);
  }
}
