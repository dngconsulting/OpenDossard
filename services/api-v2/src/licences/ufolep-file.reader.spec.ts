import { readUfolepRows, UfolepFileError } from './ufolep-file.reader';

const HEADER =
  'date_creation;code_adherent;Nom prenom;sexe;club;departement;date_naissance;type_carte;etat;categorie_valeur;categorie_age';

const line = (overrides: Record<string, string> = {}): string => {
  const values: Record<string, string> = {
    date_creation: '11/11/2026',
    code_adherent: '031_12345678',
    'Nom prenom': 'LEFÈVRE Rémy',
    sexe: 'M',
    club: '"031555001 - VÉLO CLUB; SECTION ROUTE"',
    departement: '031 - UFOLEP 31',
    date_naissance: '02/12/1959',
    type_carte: 'Carte Cyclosport',
    etat: 'Active',
    categorie_valeur: '2nde catégorie',
    categorie_age: 'Adulte masculin 65+',
    ...overrides,
  };
  return HEADER.split(';')
    .map(name => values[name])
    .join(';');
};

const csv = (...lines: string[]): string => [HEADER, ...lines].join('\r\n') + '\r\n';

const refusal = (buffer: Buffer): string => {
  try {
    readUfolepRows(buffer);
  } catch (error) {
    expect(error).toBeInstanceOf(UfolepFileError);
    return (error as Error).message;
  }
  throw new Error('le fichier aurait dû être refusé');
};

describe('readUfolepRows', () => {
  describe('encodages acceptés', () => {
    it('lit un csv UTF-8 avec BOM et point-virgule entre guillemets', () => {
      const [row] = readUfolepRows(Buffer.from(`\uFEFF${csv(line())}`, 'utf-8'));
      expect(row['Nom prenom']).toBe('LEFÈVRE Rémy');
      expect(row.club).toBe('031555001 - VÉLO CLUB; SECTION ROUTE');
    });

    it('lit un csv Windows-1252 (export Excel)', () => {
      const [row] = readUfolepRows(Buffer.from(csv(line()), 'latin1'));
      expect(row['Nom prenom']).toBe('LEFÈVRE Rémy');
      expect(row.categorie_valeur).toBe('2nde catégorie');
    });

    it('accepte un nom slave en Windows-1252 quand le vocabulaire du fichier est lisible', () => {
      // Š = octet 0x8A en Windows-1252.
      const name = `${String.fromCharCode(0x8a)}IMEK Jan`;
      const [row] = readUfolepRows(Buffer.from(csv(line({ 'Nom prenom': name })), 'latin1'));
      expect(row['Nom prenom']).toBe('ŠIMEK Jan');
    });

    it('accepte la virgule et la tabulation comme séparateur', () => {
      for (const separator of [',', '\t']) {
        const content = csv(line({ club: '031555001 - VELO CLUB' })).replace(/;/g, separator);
        expect(readUfolepRows(Buffer.from(content))).toHaveLength(1);
      }
    });
  });

  describe('fichiers refusés', () => {
    it('refuse un csv Macintosh (Mac Roman)', () => {
      // En Mac Roman : È = 0xE9, é = 0x8E, É = 0x83.
      const bytes = Buffer.from(csv(line()), 'latin1').map(byte =>
        byte === 0xc8 ? 0xe9 : byte === 0xe9 ? 0x8e : byte === 0xc9 ? 0x83 : byte,
      );
      expect(refusal(Buffer.from(bytes))).toContain('CSV Macintosh');
    });

    it('refuse un csv Macintosh dont seul le vocabulaire porte des accents', () => {
      const content = csv(line({ 'Nom prenom': 'DUPONT Jean', club: '031555001 - VELO CLUB' }));
      const bytes = Buffer.from(content, 'latin1').map(byte => (byte === 0xe9 ? 0x8e : byte));
      expect(refusal(Buffer.from(bytes))).toContain('CSV Macintosh');
    });

    it('sans vocabulaire accentué, refuse par prudence un caractère suspect', () => {
      const content = csv(
        line({
          'Nom prenom': `${String.fromCharCode(0x8a)}IMEK Jan`,
          club: '031555001 - VELO CLUB',
          categorie_valeur: '4A',
        }),
      );
      expect(refusal(Buffer.from(content, 'latin1'))).toContain('CSV Macintosh');
    });

    it('refuse un csv UTF-16', () => {
      const content = Buffer.concat([
        Buffer.from('fffe', 'hex'),
        Buffer.from(csv(line()), 'utf16le'),
      ]);
      expect(refusal(content)).toContain('UTF-16');
    });

    it('refuse un fichier binaire', () => {
      expect(refusal(Buffer.from('d0cf11e0a1b11ae100000000', 'hex'))).toContain(
        'ni un classeur xlsx ni un fichier csv',
      );
    });

    it('refuse un xlsx endommagé', () => {
      expect(refusal(Buffer.from('504b0304deadbeef', 'hex'))).toContain('xlsx illisible');
    });

    it('refuse des accents doublement encodés', () => {
      const broken = Buffer.from(csv(line()), 'utf-8').toString('latin1');
      expect(refusal(Buffer.from(broken, 'utf-8'))).toContain('caractères corrompus');
    });

    it('refuse un fichier sans la colonne date_creation', () => {
      const withoutDate = csv(line())
        .split('\r\n')
        .map(row => row.split(';').slice(1).join(';'))
        .join('\r\n');
      expect(refusal(Buffer.from(withoutDate))).toContain('colonnes manquantes : date_creation');
    });

    it('refuse un fichier sans les colonnes attendues', () => {
      expect(refusal(Buffer.from('Nom;Prénom\nDUPONT;Jean\n'))).toContain(
        'colonnes manquantes : date_creation, code_adherent',
      );
    });

    it('refuse un fichier sans licence', () => {
      expect(refusal(Buffer.from(`${HEADER}\n`))).toContain('aucune licence');
    });

    it('refuse une ligne au nombre de colonnes incorrect', () => {
      expect(refusal(Buffer.from(csv(line(), `${line()};en trop`)))).toContain(
        'csv mal formé à la ligne 3',
      );
    });

    it.each([
      [{ etat: 'Suspendue' }, 'etat inconnu « Suspendue »'],
      [{ type_carte: 'Carte VTT' }, 'type_carte inconnu « Carte VTT »'],
      [{ sexe: 'X' }, 'sexe inconnu « X »'],
      [{ club: 'VELO CLUB SANS CODE' }, 'club mal formé'],
      [{ departement: 'Haute-Garonne' }, 'departement mal formé'],
      [{ date_naissance: '1959-12-02' }, 'date_naissance mal formée'],
      [{ categorie_valeur: '5ème catégorie' }, 'categorie_valeur inconnue'],
      [{ categorie_age: 'Senior' }, 'categorie_age inconnue'],
      [{ code_adherent: '' }, 'code_adherent vide'],
      [{ date_creation: '' }, 'date_creation mal formée'],
      [{ date_creation: '2026-11-11' }, 'date_creation mal formée'],
    ])('refuse une valeur hors format %j', (overrides, expected) => {
      const message = refusal(Buffer.from(csv(line(), line(overrides))));
      expect(message).toContain('1 ligne ne respecte pas le format attendu');
      expect(message).toContain(`ligne 3 : ${expected}`);
    });

    it('accepte une catégorie d’âge sans correspondance mais bien formée', () => {
      const content = csv(line({ categorie_age: 'Adulte masculin 60/69 ans' }));
      expect(readUfolepRows(Buffer.from(content))).toHaveLength(1);
    });
  });
});
