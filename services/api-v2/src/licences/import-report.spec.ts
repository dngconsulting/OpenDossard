import {
  buildImportReportCsv,
  describeChange,
  IMPORT_RESULT,
  ImportReportRow,
  summarizeImportReport,
} from './import-report';

const row = (overrides: Partial<ImportReportRow>): ImportReportRow => ({
  line: 2,
  result: IMPORT_RESULT.created,
  licenceNumber: '031_12345678',
  name: 'DUPONT',
  firstName: 'JEAN',
  club: 'VELO CLUB',
  clubDept: '31',
  warnings: [],
  ...overrides,
});

describe('import-report', () => {
  it('écrit une ligne par licence, avec en-tête, point-virgule et CRLF', () => {
    const csv = buildImportReportCsv([
      row({}),
      row({
        line: 3,
        result: IMPORT_RESULT.updated,
        detail: 'Saison : 2026 → 2027 | Club : A → B',
        warnings: ['Genre OD « H » ≠ e-licence « F »', 'Doublon possible'],
      }),
    ]);

    expect(csv.split('\r\n')).toEqual([
      '"resultat";"club";"departement_club";"nom";"prenom";"numero_licence";"detail";"avertissements";"ligne"',
      '"mise à jour";"VELO CLUB";"31";"DUPONT";"JEAN";"031_12345678";"Saison : 2026 → 2027 | Club : A → B";"Genre OD « H » ≠ e-licence « F » | Doublon possible";"3"',
      '"créée";"VELO CLUB";"31";"DUPONT";"JEAN";"031_12345678";"";"";"2"',
      '',
    ]);
  });

  /** Numéros de ligne du fichier importé, dans l'ordre du rapport. */
  const reportedLines = (rows: ImportReportRow[]) =>
    buildImportReportCsv(rows)
      .trim()
      .split('\r\n')
      .slice(1)
      .map(line => line.split(';').at(-1)?.replace(/"/g, ''));

  it('trie par résultat au sein d’un club, les lignes ignorées d’abord et le club à la fin', () => {
    const rows = [
      row({ line: undefined, result: IMPORT_RESULT.clubLinked }),
      row({ line: 2, result: IMPORT_RESULT.unchanged }),
      row({ line: 3, result: IMPORT_RESULT.created }),
      row({ line: 4, result: IMPORT_RESULT.updated }),
      row({ line: 5, result: IMPORT_RESULT.skipped }),
    ];
    expect(reportedLines(rows)).toEqual(['5', '4', '3', '2', '']);
    // Les lignes fournies ne sont pas réordonnées.
    expect(rows[1].line).toBe(2);
  });

  it('regroupe toutes les lignes d’un club, quel que soit leur résultat', () => {
    expect(
      reportedLines([
        row({ line: 2, club: 'B', result: IMPORT_RESULT.skipped }),
        row({ line: 3, club: 'A', result: IMPORT_RESULT.unchanged }),
        row({ line: 4, club: 'B', result: IMPORT_RESULT.updated }),
        row({ line: 5, club: 'A', result: IMPORT_RESULT.skipped }),
      ]),
    ).toEqual(['5', '3', '2', '4']);
  });

  it('trie par club, nom et prénom, sans tenir compte de la casse ni des accents', () => {
    expect(
      reportedLines([
        row({ line: 2, club: null }),
        row({ line: 3, club: 'VELO CLUB', name: 'DURAND' }),
        row({ line: 4, club: 'vélo club', name: 'DUPONT', firstName: 'Zoé' }),
        row({ line: 5, club: 'VELO CLUB', name: 'Dupont', firstName: 'Éric' }),
        row({ line: 6, club: 'AS TEST', name: 'ZIDANE' }),
      ]),
    ).toEqual(['6', '5', '4', '3', '2']);
  });

  it('ne mélange pas deux clubs homonymes de départements différents', () => {
    expect(
      reportedLines([
        row({ line: 2, clubDept: '82', name: 'A' }),
        row({ line: 3, clubDept: '31', name: 'B' }),
        row({ line: 4, clubDept: '82', name: 'C' }),
        row({ line: 5, clubDept: '31', name: 'D' }),
      ]),
    ).toEqual(['3', '5', '2', '4']);
  });

  it('échappe les guillemets, les points-virgules et les retours à la ligne', () => {
    const csv = buildImportReportCsv([row({ club: 'CLUB "LES AS"; SECTION\nROUTE' })]);
    expect(csv).toContain('"CLUB ""LES AS""; SECTION ROUTE"');
  });

  it('neutralise les valeurs qu’un tableur lirait comme une formule', () => {
    const csv = buildImportReportCsv([
      row({ name: '=HYPERLINK("http://x")', firstName: '+33', club: '@club', detail: '-1' }),
    ]);
    expect(csv).toContain('"\'=HYPERLINK(""http://x"")"');
    expect(csv).toContain('"\'+33"');
    expect(csv).toContain('"\'@club"');
    expect(csv).toContain('"\'-1"');
  });

  it('laisse vides les colonnes de licence d’une ligne club', () => {
    const csv = buildImportReportCsv([
      {
        result: IMPORT_RESULT.clubCreated,
        club: 'VELO CLUB',
        clubDept: '31',
        detail: '031555001 - VELO CLUB',
        warnings: [],
      },
    ]);
    expect(csv.split('\r\n')[1]).toBe(
      '"club créé";"VELO CLUB";"31";"";"";"";"031555001 - VELO CLUB";"";""',
    );
  });

  it('compte les lignes par résultat, le total ne comptant que les licences', () => {
    const rows = [
      row({ result: IMPORT_RESULT.created }),
      row({ result: IMPORT_RESULT.created }),
      row({ result: IMPORT_RESULT.updated }),
      row({ result: IMPORT_RESULT.unchanged }),
      row({ result: IMPORT_RESULT.skipped }),
      row({ result: IMPORT_RESULT.clubCreated }),
      row({ result: IMPORT_RESULT.clubLinked }),
    ];
    expect(summarizeImportReport(rows)).toEqual({
      total: 5,
      created: 2,
      updated: 1,
      unchanged: 1,
      skipped: 1,
      clubsLinked: 1,
      clubsCreated: 1,
    });
  });

  it('décrit un changement en clair, « vide » pour une valeur absente', () => {
    expect(describeChange('catev', null, '1')).toBe('Catégorie route : vide → 1');
    expect(describeChange('catevCX', '', '4A')).toBe('Catégorie cyclocross : vide → 4A');
    expect(describeChange('catea', 'AM 30/39', 'AM 40/49')).toBe(
      "Catégorie d'âge : AM 30/39 → AM 40/49",
    );
    expect(describeChange('licenceNumber', '03100000001', '031_00000001')).toBe(
      'Numéro : 03100000001 → 031_00000001',
    );
  });
});
