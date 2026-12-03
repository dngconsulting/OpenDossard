import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Fédérations auxquelles un user Organisateur ou Admin est rattaché.
 *
 * Tableau vide = aucune restriction : tous les comptes existants démarrent
 * ainsi, sans reprise de données. Les valeurs autorisées (FSGT, UFOLEP, FFC)
 * sont contrôlées par `UsersService`, pas par une contrainte SQL.
 */
export class AddUserFederations1794000000000 implements MigrationInterface {
  name = 'AddUserFederations1794000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user" ADD COLUMN "federations" text[] NOT NULL DEFAULT '{}'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "federations"`);
  }
}
