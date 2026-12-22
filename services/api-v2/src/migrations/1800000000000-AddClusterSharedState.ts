import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * État partagé entre les copies de l'API (mode cluster, `API_WORKERS` > 1).
 *
 * `helloasso_oauth_state` : liaison HelloAsso d'un club en cours (entre
 * l'ouverture de la mire et le retour de HelloAsso). Elle vivait dans la
 * mémoire d'un processus ; avec plusieurs copies, le retour peut arriver sur
 * une autre copie. Le `state` n'est stocké que sous forme d'empreinte, le
 * vérificateur PKCE est chiffré. Lignes à durée de vie courte, purgées au fil
 * de l'eau.
 */
export class AddClusterSharedState1800000000000 implements MigrationInterface {
  name = 'AddClusterSharedState1800000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "helloasso_oauth_state" (
        "state_hash"              VARCHAR(64) NOT NULL,
        "user_id"                 INTEGER     NOT NULL,
        "code_verifier_encrypted" TEXT        NOT NULL,
        "origin_club_id"          INTEGER,
        "created_at"              TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_helloasso_oauth_state" PRIMARY KEY ("state_hash")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "helloasso_oauth_state"`);
  }
}
