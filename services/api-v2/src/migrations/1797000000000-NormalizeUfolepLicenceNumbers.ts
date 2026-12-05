import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Met les numéros des licences UFOLEP saisis à la main au format e-licence :
 * `08296600063` (département 82) → `082_96600063`.
 *
 * Ne touche qu'aux numéros sans ambiguïté :
 *  - exactement 11 chiffres (3 de département + 8) ;
 *  - dont les 3 premiers sont le département de la licence ;
 *  - et seulement si aucune autre licence UFOLEP ne porte déjà le numéro
 *    normalisé (pas de doublon créé).
 * Tout autre numéro (9, 10 ou 12 chiffres, lettres, département différent)
 * reste tel quel.
 *
 * La recherche d'une licence par numéro ignore la ponctuation : un coureur
 * qui saisit encore `08296600063` retrouve sa licence.
 *
 * down() retire le séparateur des numéros de cette forme ; il ne distingue
 * pas ceux que la migration a normalisés de ceux créés depuis par l'import.
 */
export class NormalizeUfolepLicenceNumbers1797000000000 implements MigrationInterface {
  name = 'NormalizeUfolepLicenceNumbers1797000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE licence l
       SET licence_number = LEFT(l.licence_number, 3) || '_' || RIGHT(l.licence_number, 8)
       WHERE l.fede = 'UFOLEP'
         AND l.licence_number ~ '^[0-9]{11}$'
         AND LEFT(l.licence_number, 3) = LPAD(TRIM(l.dept), 3, '0')
         AND NOT EXISTS (
           SELECT 1 FROM licence o
           WHERE o.fede = 'UFOLEP'
             AND o.id <> l.id
             AND o.licence_number = LEFT(l.licence_number, 3) || '_' || RIGHT(l.licence_number, 8)
         )`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE licence
       SET licence_number = REPLACE(licence_number, '_', '')
       WHERE fede = 'UFOLEP' AND licence_number ~ '^[0-9]{3}_[0-9]{8}$'`,
    );
  }
}
