import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Délégation de la gestion des comptes (« segmentation des droits »).
 *
 * Une ligne = un user gère les comptes Organisateur des clubs d'une
 * fédération, dans les départements listés (`depts` vide = toute la
 * fédération). Aucune reprise de données : personne n'est délégué au départ.
 *
 * - PK composite `(user_id, fede)` : une seule ligne par fédération.
 * - FK CASCADE : supprimer un user supprime ses délégations.
 */
export class AddUserDelegation1799000000000 implements MigrationInterface {
  name = 'AddUserDelegation1799000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "user_delegation" (
        "user_id" INTEGER     NOT NULL,
        "fede"    VARCHAR(16) NOT NULL,
        "depts"   TEXT[]      NOT NULL DEFAULT '{}',
        CONSTRAINT "PK_user_delegation" PRIMARY KEY ("user_id", "fede")
      )
    `);
    await queryRunner.query(
      `ALTER TABLE "user_delegation" ADD CONSTRAINT "FK_user_delegation_user" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "user_delegation"`);
  }
}
