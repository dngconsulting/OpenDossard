import * as request from 'supertest';
import { strToU8, zipSync } from 'fflate';
import { DataSource } from 'typeorm';

import { getApp, getAuthHelper } from './setup-e2e';
import { ClubEntity } from '../src/clubs/entities/club.entity';
import { Federation } from '../src/common/enums';
import { ImportResultDto } from '../src/licences/dto';
import { LicenceEntity } from '../src/licences/entities/licence.entity';
import { UserEntity } from '../src/users/entities/user.entity';

const API = '/api/v2/licences';

const HEADER = [
  'date_creation',
  'code_adherent',
  'Nom prenom',
  'sexe',
  'club',
  'departement',
  'date_naissance',
  'type_carte',
  'etat',
  'categorie_valeur',
  'categorie_age',
];

type ELicenceRow = Partial<Record<(typeof HEADER)[number], string>>;

const elicence = (overrides: ELicenceRow): ELicenceRow => ({
  date_creation: '01/10/2026',
  sexe: 'M',
  club: '031555001 - VELO CLUB DE TEST',
  departement: '031 - UFOLEP 31',
  date_naissance: '',
  type_carte: 'Carte Cyclocross',
  etat: 'Active',
  categorie_valeur: '2nde catégorie',
  categorie_age: 'Adulte masculin 40/49',
  ...overrides,
});

/** Classeur xlsx minimal (chaînes en ligne), comme en lit `readXlsxRows`. */
function buildXlsx(elicences: ELicenceRow[]): Buffer {
  const escape = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const column = (index: number) => String.fromCharCode(65 + index);
  const row = (values: string[], line: number) =>
    `<row r="${line}">${values
      .map(
        (value, index) =>
          `<c r="${column(index)}${line}" t="inlineStr"><is><t>${escape(value)}</t></is></c>`,
      )
      .join('')}</row>`;
  const rows = [
    row(HEADER, 1),
    ...elicences.map((c, index) =>
      row(
        HEADER.map(name => c[name] ?? ''),
        index + 2,
      ),
    ),
  ];
  const sheet =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<sheetData>${rows.join('')}</sheetData></worksheet>`;
  return Buffer.from(zipSync({ 'xl/worksheets/sheet1.xml': strToU8(sheet) }));
}

describe('Import e-licence UFOLEP (e2e)', () => {
  let adminToken: string;
  let orgaToken: string;
  let dataSource: DataSource;

  const importFile = (elicences: ELicenceRow[], token = adminToken): request.Test =>
    request(getApp().getHttpServer())
      .post(`${API}/import-ufolep`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', buildXlsx(elicences), 'licences.xlsx');

  const licences = () =>
    dataSource.getRepository(LicenceEntity).find({ where: { fede: Federation.UFOLEP } });
  const clubs = () =>
    dataSource.getRepository(ClubEntity).find({ where: { fede: Federation.UFOLEP } });

  beforeAll(() => {
    adminToken = getAuthHelper().getAdminToken();
    orgaToken = getAuthHelper().getOrgaToken();
    dataSource = getApp().get(DataSource);
  });

  afterEach(async () => {
    await dataSource.getRepository(LicenceEntity).delete({ fede: Federation.UFOLEP });
    await dataSource.getRepository(ClubEntity).delete({ fede: Federation.UFOLEP });
  });

  it('refuse un non-admin', async () => {
    await importFile(
      [elicence({ code_adherent: '031_00000001', 'Nom prenom': 'DURAND Paul' })],
      orgaToken,
    ).expect(403);
  });

  describe('rattachement à une fédération', () => {
    const setAdminFederations = (federations: Federation[]) =>
      dataSource.getRepository(UserEntity).update({ id: 1 }, { federations });

    afterEach(() => setAdminFederations([]));

    const one = () => [elicence({ code_adherent: '031_00000001', 'Nom prenom': 'DURAND Paul' })];
    const importFsgt = () =>
      request(getApp().getHttpServer())
        .post(`${API}/import-fsgt`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach(
          'file',
          Buffer.from('Code adhérent;Nom;Prénom;Genre;Nom Club;Saison\n'),
          'fsgt.csv',
        );

    it('un admin rattaché à la seule FSGT ne peut pas importer de l’UFOLEP', async () => {
      await setAdminFederations([Federation.FSGT]);
      const res = await importFile(one()).expect(403);
      expect((res.body as { message: string }).message).toContain('fédération UFOLEP');
      expect(await licences()).toHaveLength(0);
      await importFsgt().expect(201);
    });

    it('un admin rattaché à la seule UFOLEP ne peut pas importer de la FSGT', async () => {
      await setAdminFederations([Federation.UFOLEP]);
      await importFsgt().expect(403);
      await importFile(one()).expect(201);
    });

    it('l’import FSGT renvoie les compteurs et le même rapport CSV', async () => {
      const csv = [
        'Code adhérent;Nom;Prénom;Genre;Nom Club;Saison',
        '12345678;DUPONT;Jean;M;CLUB INCONNU;2027',
        ';SANS;Numero;M;CLUB INCONNU;2027',
      ].join('\n');
      const res = await request(getApp().getHttpServer())
        .post(`${API}/import-fsgt`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from(csv), 'fsgt.csv')
        .expect(201);

      const body = res.body as ImportResultDto;
      expect(body.summary).toMatchObject({ total: 2, created: 0, skipped: 2 });
      expect(body.report.trim().split('\r\n')).toEqual([
        '"resultat";"club";"departement_club";"nom";"prenom";"numero_licence";"detail";"avertissements";"ligne"',
        '"ignorée";"CLUB INCONNU";"";"DUPONT";"Jean";"12345678";"Club ""CLUB INCONNU"" introuvable";"";"2"',
        '"ignorée";"CLUB INCONNU";"";"SANS";"Numero";"";"Champs obligatoires manquants (numéro, prénom, nom, genre, club elicence ou saison)";"";"3"',
      ]);
    });

    it('l’import FSGT refuse en bloc un fichier sans les colonnes attendues', async () => {
      const res = await request(getApp().getHttpServer())
        .post(`${API}/import-fsgt`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from('Nom;Nom Club;Saison\nDUPONT;VC TEST;2027'), 'fsgt.csv')
        .expect(400);

      expect((res.body as { message: string }).message).toContain(
        'colonnes manquantes : Code adhérent, Prénom, Genre',
      );
    });

    it('un admin sans fédération ou rattaché aux deux importe les deux', async () => {
      await importFile(one()).expect(201);
      await importFsgt().expect(201);
      await setAdminFederations([Federation.FSGT, Federation.UFOLEP]);
      await importFile(one()).expect(201);
      await importFsgt().expect(201);
    });
  });

  it('refuse un fichier sans la colonne date_creation', async () => {
    const withoutDate = {
      ...elicence({ code_adherent: '031_00000001', 'Nom prenom': 'DURAND Paul' }),
    };
    delete withoutDate.date_creation;
    const header = HEADER.filter(name => name !== 'date_creation');
    const csv = [header.join(';'), header.map(name => withoutDate[name] ?? '').join(';')].join(
      '\n',
    );

    const res = await request(getApp().getHttpServer())
      .post(`${API}/import-ufolep`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from(csv), 'licences.csv')
      .expect(400);
    expect((res.body as { message: string }).message).toContain(
      'colonnes manquantes : date_creation',
    );
  });

  it('le statut dicte la saison : Active → saison du fichier, Expirée → saison précédente', async () => {
    const res = await importFile([
      elicence({ code_adherent: '031_00000001', 'Nom prenom': 'DURAND Jean-François' }),
      elicence({ code_adherent: '031_00000002', 'Nom prenom': 'MARTIN Luc', etat: 'Annulée' }),
      elicence({ code_adherent: '031_00000003', 'Nom prenom': 'PETIT Léa', etat: 'Expirée' }),
      elicence({
        code_adherent: '031_00000004',
        'Nom prenom': 'ROUX Marc',
        etat: 'Attente validation',
      }),
    ]).expect(201);

    const body = res.body as ImportResultDto;
    // Fichier daté du 01/10/2026 : saison en cours 2027.
    expect(body.saison).toBe('2027');
    expect(body.summary).toMatchObject({ total: 4, created: 2, skipped: 2, clubsCreated: 1 });

    const [club] = await clubs();
    expect(club).toMatchObject({
      longName: 'VELO CLUB DE TEST',
      shortName: null,
      dept: '31',
      elicenceName: '031555001 - VELO CLUB DE TEST',
    });
    const byNumber = new Map((await licences()).map(l => [l.licenceNumber, l]));
    expect(byNumber.get('031_00000001')).toMatchObject({
      name: 'DURAND',
      firstName: 'Jean-François',
      gender: 'H',
      club: 'VELO CLUB DE TEST',
      dept: '31',
      catea: 'AM 40/49',
      catevCX: '2',
      saison: '2027',
    });
    expect(byNumber.get('031_00000003')).toMatchObject({ saison: '2026' });

    // Le rapport reprend les 4 lignes du fichier, triées par club, résultat, nom.
    const report = body.report.trim().split('\r\n').slice(1);
    expect(report.map(line => [0, 5, 8].map(i => line.split(';')[i]).join(';'))).toEqual([
      '"ignorée";"031_00000002";"3"',
      '"ignorée";"031_00000004";"5"',
      '"créée";"031_00000001";"2"',
      '"créée";"031_00000003";"4"',
      '"club créé";"";""',
    ]);
    expect(report[0]).toContain(
      '"VELO CLUB DE TEST";"31";"MARTIN";"Luc";"031_00000002";"Licence au statut « Annulée »"',
    );
  });

  it('rapport : une ligne ignorée porte le nom OD du club, lié ou non à l’e-licence', async () => {
    await dataSource.getRepository(ClubEntity).save([
      {
        longName: 'NOM OD DU CLUB',
        dept: '31',
        fede: Federation.UFOLEP,
        elicenceName: '031555001 - VELO CLUB DE TEST',
      },
      { longName: 'AUTRE-CLUB', dept: '31', fede: Federation.UFOLEP },
    ]);

    const res = await importFile([
      elicence({ code_adherent: '031_00000001', 'Nom prenom': 'DURAND Paul' }),
      elicence({ code_adherent: '031_00000002', 'Nom prenom': 'MARTIN Luc', etat: 'Annulée' }),
      elicence({
        code_adherent: '031_00000003',
        'Nom prenom': 'PETIT Léa',
        etat: 'Annulée',
        club: '031555002 - AUTRE CLUB',
      }),
    ]).expect(201);

    const report = (res.body as ImportResultDto).report.trim().split('\r\n').slice(1);
    expect(report.map(line => line.split(';').slice(0, 4).join(';'))).toEqual([
      '"ignorée";"AUTRE-CLUB";"31";"PETIT"',
      '"ignorée";"NOM OD DU CLUB";"31";"MARTIN"',
      '"créée";"NOM OD DU CLUB";"31";"DURAND"',
    ]);
    // Une ligne ignorée ne lie pas son club.
    expect((await clubs()).find(club => club.longName === 'AUTRE-CLUB')?.elicenceName).toBeNull();
  });

  it('refuse le fichier en bloc et n’enregistre rien si une ligne est hors format', async () => {
    const res = await importFile([
      elicence({ code_adherent: '031_00000001', 'Nom prenom': 'DURAND Paul' }),
      elicence({ code_adherent: '031_00000002', 'Nom prenom': 'MARTIN Luc', etat: 'Suspendue' }),
    ]).expect(400);

    expect((res.body as { message: string }).message).toContain('etat inconnu « Suspendue »');
    expect(await licences()).toHaveLength(0);
    expect(await clubs()).toHaveLength(0);
  });

  it('met à jour une licence existante sans écraser sa catégorie de valeur', async () => {
    await dataSource.getRepository(ClubEntity).save({
      longName: 'VELO-CLUB DE TEST',
      dept: '31',
      fede: Federation.UFOLEP,
    });
    await dataSource.getRepository(LicenceEntity).save({
      licenceNumber: '03100000001',
      name: 'DURAND',
      firstName: 'PAUL',
      gender: 'H',
      club: 'VELO-CLUB DE TEST',
      dept: '31',
      catea: 'AM 30/39',
      catevCX: '3',
      fede: Federation.UFOLEP,
      saison: '2026',
    });

    const res = await importFile([
      elicence({ code_adherent: '031_00000001', 'Nom prenom': 'DURAND Paul' }),
    ]).expect(201);

    const body = res.body as ImportResultDto;
    // Le club existant est lié par son nom, pas recréé.
    expect(body.summary).toMatchObject({ updated: 1, created: 0, clubsLinked: 1, clubsCreated: 0 });
    // Rapport : une ligne par licence du fichier, puis les clubs.
    expect(body.report.trim().split('\r\n')).toEqual([
      '"resultat";"club";"departement_club";"nom";"prenom";"numero_licence";"detail";"avertissements";"ligne"',
      '"mise à jour";"VELO-CLUB DE TEST";"31";"DURAND";"Paul";"031_00000001";"Numéro : 03100000001 → 031_00000001 | Prénom : PAUL → Paul | Saison : 2026 → 2027 | Catégorie d\'âge : AM 30/39 → AM 40/49";"Catégorie cyclocross OD « 3 » ≠ e-licence « 2 »";"2"',
      '"club lié";"VELO-CLUB DE TEST";"31";"";"";"";"031555001 - VELO CLUB DE TEST";"";""',
    ]);

    const [licence] = await licences();
    expect(licence).toMatchObject({
      licenceNumber: '031_00000001',
      // Le prénom saisi en majuscules prend l'écriture de la fédération.
      firstName: 'Paul',
      saison: '2027',
      catea: 'AM 40/49',
      catevCX: '3',
      club: 'VELO-CLUB DE TEST',
    });
    expect((await clubs())[0].elicenceName).toBe('031555001 - VELO CLUB DE TEST');
  });

  it('une licence lue « Expirée » repasse à la saison précédente, même si elle était à jour', async () => {
    const active = elicence({ code_adherent: '031_00000001', 'Nom prenom': 'DURAND Paul' });
    await importFile([active]).expect(201);
    expect((await licences())[0].saison).toBe('2027');

    await importFile([
      {
        ...active,
        etat: 'Expirée',
        categorie_age: 'Adulte masculin 30/39',
        type_carte: 'Carte Cyclosport',
      },
    ]).expect(201);

    const [licence] = await licences();
    expect(licence).toMatchObject({ saison: '2026', catea: 'AM 30/39', catev: '2', catevCX: '2' });
  });

  it('le numéro est la seule clé : même coureur sous un autre numéro = nouvelle licence et doublon signalé', async () => {
    await dataSource.getRepository(LicenceEntity).save({
      licenceNumber: '040_80923632',
      name: 'DURAND',
      firstName: 'PAUL',
      gender: 'H',
      dept: '31',
      fede: Federation.UFOLEP,
      saison: '2022',
    });

    const res = await importFile([
      elicence({ code_adherent: '031_00000001', 'Nom prenom': 'DURAND Paul' }),
    ]).expect(201);

    const body = res.body as ImportResultDto;
    expect(body.summary).toMatchObject({ created: 1, updated: 0 });
    expect(body.report).toContain(
      'Doublon possible : même nom, prénom et département que la licence 040_80923632',
    );
    expect(await licences()).toHaveLength(2);
  });

  it('prend toujours les valeurs du fichier quand elles diffèrent, sauf la catégorie de valeur', async () => {
    await dataSource.getRepository(LicenceEntity).save({
      licenceNumber: '031_00000001',
      name: 'DURANT',
      firstName: 'PAULE',
      gender: 'F',
      birthYear: '1990',
      club: 'ANCIEN CLUB',
      dept: '82',
      catea: 'AF 30/39',
      catevCX: '4A',
      fede: Federation.UFOLEP,
      saison: '2025',
    });

    const res = await importFile([
      elicence({
        code_adherent: '031_00000001',
        'Nom prenom': 'DURAND Paul',
        date_naissance: '02/12/1985',
      }),
    ]).expect(201);

    const [licence] = await licences();
    expect(licence).toMatchObject({
      name: 'DURAND',
      firstName: 'Paul',
      gender: 'H',
      birthYear: '1985',
      club: 'VELO CLUB DE TEST',
      dept: '31',
      catea: 'AM 40/49',
      saison: '2027',
      // Catégorie de valeur déjà renseignée : jamais écrasée.
      catevCX: '4A',
    });
    const report = (res.body as ImportResultDto).report;
    expect(report).toContain('Nom : DURANT → DURAND | Prénom : PAULE → Paul | Genre : F → H');
    expect(report).toContain('Identité OD « DURANT PAULE » remplacée par celle du fichier');
    expect(report).toContain('Catégorie cyclocross OD « 4A » ≠ e-licence « 2 »');
  });

  it('une valeur vide dans le fichier n’efface pas celle de la licence', async () => {
    await dataSource.getRepository(LicenceEntity).save({
      licenceNumber: '031_00000001',
      name: 'DURAND',
      firstName: 'Paul',
      gender: 'H',
      birthYear: '1985',
      fede: Federation.UFOLEP,
    });

    await importFile([
      elicence({ code_adherent: '031_00000001', 'Nom prenom': 'DURAND Paul', sexe: '' }),
    ]).expect(201);

    expect((await licences())[0]).toMatchObject({ gender: 'H', birthYear: '1985' });
  });

  it('signale aussi le doublon entre deux licences créées par l’import', async () => {
    const first = elicence({ code_adherent: '031_00000001', 'Nom prenom': 'DURAND Paul' });
    await importFile([first]).expect(201);

    const res = await importFile([{ ...first, code_adherent: '031_00000002' }]).expect(201);

    expect((res.body as ImportResultDto).summary).toMatchObject({ created: 1, updated: 0 });
    expect((res.body as ImportResultDto).report).toContain('Doublon possible');
    expect(await licences()).toHaveLength(2);
  });

  it('met NC et avertit quand la catégorie d’âge du fichier n’a pas de correspondance', async () => {
    const res = await importFile([
      elicence({
        code_adherent: '031_00000001',
        'Nom prenom': 'DURAND Paul',
        categorie_age: 'Adulte masculin 70 ans et plus',
      }),
    ]).expect(201);

    expect((await licences())[0].catea).toBe('NC');
    expect((res.body as ImportResultDto).report).toContain(
      '"Aucune correspondance de catégorie d\'âge : NC"',
    );
  });

  it('retrouve une licence normalisée avec l’ancienne saisie du numéro', async () => {
    await importFile([
      elicence({ code_adherent: '031_00000001', 'Nom prenom': 'DURAND Paul' }),
    ]).expect(201);

    const res = await request(getApp().getHttpServer())
      .get(`${API}/by-number/03100000001`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect((res.body as { licenceNumber: string }).licenceNumber).toBe('031_00000001');
  });

  it('accepte le même fichier au format csv', async () => {
    const values = elicence({ code_adherent: '031_00000001', 'Nom prenom': 'DURAND Paul' });
    const csv = [HEADER.join(';'), HEADER.map(name => values[name] ?? '').join(';')].join('\r\n');

    const res = await request(getApp().getHttpServer())
      .post(`${API}/import-ufolep`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from(csv, 'latin1'), 'licences.csv')
      .expect(201);

    expect((res.body as ImportResultDto).summary).toMatchObject({ created: 1 });
    expect((await licences())[0]).toMatchObject({ licenceNumber: '031_00000001', catevCX: '2' });
  });
});
