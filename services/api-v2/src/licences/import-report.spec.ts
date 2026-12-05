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
      '"ligne";"resultat";"numero_licence";"nom";"prenom";"club";"detail";"avertissements"',
      '"2";"créée";"031_12345678";"DUPONT";"JEAN";"VELO CLUB";"";""',
      '"3";"mise à jour";"031_12345678";"DUPONT";"JEAN";"VELO CLUB";"Saison : 2026 → 2027 | Club : A → B";"Genre OD « H » ≠ e-licence « F » | Doublon possible"',
      '',
    ]);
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
        detail: '031555001 - VELO CLUB',
        warnings: [],
      },
    ]);
    expect(csv.split('\r\n')[1]).toBe(
      '"";"club créé";"";"";"";"VELO CLUB";"031555001 - VELO CLUB";""',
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
