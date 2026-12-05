import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Passe les catégories d'âge des licences UFOLEP sur les tranches de
 * l'e-licence UFOLEP (AM 40/49, AF 50/64, JMF 13/14…), en remplacement des
 * codes FSGT.
 *
 * Les tranches ne se superposent pas (un Espoir 19-22 ans tombe en 17/19 ou en
 * 20/29), d'où trois cas, dans cet ordre :
 *  1. année de naissance et saison connues → recalcul, âge = saison − année ;
 *  2. sinon, code FSGT entièrement contenu dans une tranche UFOLEP → renommage ;
 *  3. sinon → NC (on ne devine pas).
 * Une catégorie vide reste vide si elle ne peut pas être recalculée.
 *
 * Périmètre : `licence` UFOLEP uniquement. Les engagements (`race.catea`) et
 * les archives de challenge gardent leur copie figée à l'inscription.
 *
 * down() restaure des codes FSGT approchés (préfixe F selon le genre) : la
 * distinction Junior/Espoir/Sénior et Ancien/Super Ancien est perdue.
 */
const RECOMPUTABLE = `fede = 'UFOLEP' AND birth_year ~ '^[0-9]{4}$' AND saison ~ '^[0-9]{4}$'`;

// Codes FSGT (sans préfixe F) contenus dans une seule tranche UFOLEP.
const JEUNES_RENAMES: Record<string, string> = {
  MO: 'JMF 5/6',
  PO: 'JMF 7/8',
  PU: 'JMF 9/10',
  B: 'JMF 11/12',
  M: 'JMF 13/14',
  C: 'JMF 15/16',
};
const ADULTES_RENAMES: Record<string, string> = {
  J: 'AM 17/19',
  V: 'AM 40/49',
  SV: 'AM 50/59',
  SA: 'AM 65+',
  FJ: 'AF 17/19',
  FV: 'AF 40/49',
  FSV: 'AF 50/64',
  FSA: 'AF 65+',
};

const DOWN_RENAMES: Record<string, string> = {
  'JMF 5/6': 'MO',
  'JMF 7/8': 'PO',
  'JMF 9/10': 'PU',
  'JMF 11/12': 'B',
  'JMF 13/14': 'M',
  'JMF 15/16': 'C',
  'AM 17/19': 'J',
  'AF 17/19': 'J',
  'AM 20/29': 'S',
  'AF 20/29': 'S',
  'AM 30/39': 'S',
  'AF 30/39': 'S',
  'AM 40/49': 'V',
  'AF 40/49': 'V',
  'AM 50/59': 'SV',
  'AF 50/64': 'SV',
  'AM 60/64': 'A',
  'AM 65+': 'A',
  'AF 65+': 'A',
};

const NEW_CODES = [...Object.keys(DOWN_RENAMES), 'NC'];

export class MigrateUfolepAgeCategories1795000000000 implements MigrationInterface {
  name = 'MigrateUfolepAgeCategories1795000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Recalcul depuis l'année de naissance.
    await queryRunner.query(
      `UPDATE licence l
       SET catea = CASE
         WHEN a.age < 5 THEN 'NC'
         WHEN a.age <= 6 THEN 'JMF 5/6'
         WHEN a.age <= 8 THEN 'JMF 7/8'
         WHEN a.age <= 10 THEN 'JMF 9/10'
         WHEN a.age <= 12 THEN 'JMF 11/12'
         WHEN a.age <= 14 THEN 'JMF 13/14'
         WHEN a.age <= 16 THEN 'JMF 15/16'
         WHEN a.age <= 19 THEN a.prefix || ' 17/19'
         WHEN a.age <= 29 THEN a.prefix || ' 20/29'
         WHEN a.age <= 39 THEN a.prefix || ' 30/39'
         WHEN a.age <= 49 THEN a.prefix || ' 40/49'
         WHEN a.prefix = 'AF' AND a.age <= 64 THEN 'AF 50/64'
         WHEN a.age <= 59 THEN 'AM 50/59'
         WHEN a.age <= 64 THEN 'AM 60/64'
         ELSE a.prefix || ' 65+'
       END
       FROM (
         SELECT id,
                saison::int - birth_year::int AS age,
                CASE WHEN gender = 'F' THEN 'AF' ELSE 'AM' END AS prefix
         FROM licence
         WHERE ${RECOMPUTABLE}
       ) a
       WHERE l.id = a.id`,
    );

    // 2. Renommage des codes sans ambiguïté (année de naissance inconnue).
    for (const [oldCode, newCode] of Object.entries(JEUNES_RENAMES)) {
      await queryRunner.query(
        `UPDATE licence SET catea = $1
         WHERE NOT (${RECOMPUTABLE}) AND fede = 'UFOLEP'
           AND catea IN ($2::varchar, 'F' || $2::varchar)`,
        [newCode, oldCode],
      );
    }
    for (const [oldCode, newCode] of Object.entries(ADULTES_RENAMES)) {
      await queryRunner.query(
        `UPDATE licence SET catea = $1
         WHERE NOT (${RECOMPUTABLE}) AND fede = 'UFOLEP' AND catea = $2`,
        [newCode, oldCode],
      );
    }

    // 3. Le reste (E, S, A… sans année de naissance) n'est pas devinable.
    await queryRunner.query(
      `UPDATE licence SET catea = 'NC'
       WHERE fede = 'UFOLEP' AND catea IS NOT NULL AND catea <> ''
         AND NOT (catea = ANY($1::varchar[]))`,
      [NEW_CODES],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [newCode, oldCode] of Object.entries(DOWN_RENAMES)) {
      await queryRunner.query(
        `UPDATE licence
         SET catea = (CASE WHEN gender = 'F' THEN 'F' ELSE '' END) || $1
         WHERE fede = 'UFOLEP' AND catea = $2`,
        [oldCode, newCode],
      );
    }
  }
}
