import {
  normalizeUfolepLicenceNumber,
  parseClubName,
  parseDepartement,
  parseUfolepELicence,
  splitNomPrenom,
  ufolepFileSeason,
  ufolepLicenceSeason,
} from './ufolep-elicence.utils';

const row = (overrides: Record<string, string> = {}): Record<string, string> => ({
  code_adherent: '031_12345678',
  'Nom prenom': 'DUPONT DE LA TOUR Jean-François',
  sexe: 'M',
  club: '002602009 - UNION VELOCIPEDIQUE DE PINON ANIZY',
  departement: '002 - UFOLEP 02',
  date_naissance: '02/12/1959',
  type_carte: 'Carte Cyclosport',
  etat: 'Active',
  categorie_valeur: '2nde catégorie',
  categorie_age: 'Adulte masculin 65+',
  ...overrides,
});

describe('ufolep-elicence.utils', () => {
  describe('normalizeUfolepLicenceNumber', () => {
    it.each([
      ['06496287404', '064_96287404'],
      ['064 96287404', '064_96287404'],
      ['064-96287404', '064_96287404'],
      ['064_96287404', '064_96287404'],
      ['032TA10000801', 'TA10000801'],
      ['ta10000801', 'TA10000801'],
    ])('normalise %s en %s', (input, expected) => {
      expect(normalizeUfolepLicenceNumber(input)).toBe(expected);
    });

    it.each(['0319114403', '024557006', 'EB1000005', '', null, undefined])(
      'ne devine pas %s',
      input => {
        expect(normalizeUfolepLicenceNumber(input)).toBeUndefined();
      },
    );
  });

  describe('splitNomPrenom', () => {
    it('coupe au premier mot qui n’est pas en majuscules et garde l’écriture du fichier', () => {
      expect(splitNomPrenom('DUPONT DE LA TOUR Jean-François')).toEqual({
        name: 'DUPONT DE LA TOUR',
        firstName: 'Jean-François',
      });
      expect(splitNomPrenom("GOUAL'CH Rémy")).toEqual({ name: "GOUAL'CH", firstName: 'Rémy' });
    });

    it('prend le dernier mot comme prénom quand tout est en majuscules', () => {
      expect(splitNomPrenom('DUPONT JEAN')).toEqual({ name: 'DUPONT', firstName: 'JEAN' });
    });
  });

  it('extrait le département, DOM compris', () => {
    expect(parseDepartement('023 - UFOLEP 23')).toBe('23');
    expect(parseDepartement('002 - UFOLEP 02')).toBe('02');
    expect(parseDepartement('971 - UFOLEP 971')).toBe('971');
    expect(parseDepartement('inconnu')).toBeUndefined();
  });

  it('retire le code du nom de club', () => {
    expect(parseClubName('002602009 - UNION VELOCIPEDIQUE DE PINON ANIZY')).toBe(
      'UNION VELOCIPEDIQUE DE PINON ANIZY',
    );
    expect(parseClubName('002631001 - LA CHERIZIENNE - VILLE  DE CHAUNY')).toBe(
      'LA CHERIZIENNE - VILLE DE CHAUNY',
    );
  });

  describe('parseUfolepELicence', () => {
    it('lit le département du club dans son code, à défaut celui du licencié', () => {
      const departement = '031 - UFOLEP 31';
      expect(parseUfolepELicence(row({ departement, club: '971602009 - CLUB' })).clubDept).toBe(
        '971',
      );
      expect(parseUfolepELicence(row({ departement, club: 'CLUB SANS CODE' })).clubDept).toBe('31');
    });

    it('lit une licence route adulte', () => {
      expect(parseUfolepELicence(row())).toEqual({
        line: 2,
        licenceNumber: '031_12345678',
        name: 'DUPONT DE LA TOUR',
        firstName: 'Jean-François',
        gender: 'H',
        clubRaw: '002602009 - UNION VELOCIPEDIQUE DE PINON ANIZY',
        clubName: 'UNION VELOCIPEDIQUE DE PINON ANIZY',
        clubDept: '02',
        dept: '02',
        birthYear: '1959',
        elicenceType: 'ROUTE',
        etat: 'Active',
        catev: '2',
        catea: 'AM 65+',
        cateaLabel: 'Adulte masculin 65+',
      });
    });

    it('ne reprend pas la catégorie de valeur route des jeunes', () => {
      const elicence = parseUfolepELicence(
        row({ categorie_valeur: '3ème catégorie', categorie_age: 'Jeunes M/F 13/14 ans' }),
      );
      expect(elicence.catev).toBeUndefined();
      expect(elicence.catea).toBe('JMF 13/14');
    });

    it('reprend la catégorie de valeur cyclocross des jeunes', () => {
      const elicence = parseUfolepELicence(
        row({
          type_carte: 'Carte Cyclocross',
          categorie_valeur: '13/14 ans',
          categorie_age: 'Jeunes M/F 13/14 ans',
        }),
      );
      expect(elicence.elicenceType).toBe('CX');
      expect(elicence.catev).toBe('M');
    });

    it('laisse la catégorie d’âge vide pour un libellé sans correspondance', () => {
      const elicence = parseUfolepELicence(row({ categorie_age: 'Adulte masculin 60/69 ans' }));
      expect(elicence.catea).toBeUndefined();
      expect(elicence.cateaLabel).toBe('Adulte masculin 60/69 ans');
    });

    it('accepte un sexe et une date de naissance vides', () => {
      const elicence = parseUfolepELicence(row({ sexe: '', date_naissance: '' }));
      expect(elicence.gender).toBeUndefined();
      expect(elicence.birthYear).toBeUndefined();
    });
  });

  describe('saison', () => {
    const season = (...dates: string[]) =>
      ufolepFileSeason(dates.map(date_creation => ({ date_creation })));

    it('bascule sur la saison suivante au 1er septembre', () => {
      expect(season('31/08/2026')).toBe(2026);
      expect(season('01/09/2026')).toBe(2027);
      expect(season('11/11/2026')).toBe(2027);
      expect(season('15/02/2027')).toBe(2027);
    });

    it('prend la date de création la plus récente du fichier', () => {
      expect(season('02/10/2025', '03/12/2026', '15/01/2026')).toBe(2027);
    });

    it('le statut dicte la saison de la licence', () => {
      expect(ufolepLicenceSeason('Active', 2027)).toBe('2027');
      expect(ufolepLicenceSeason('Expirée', 2027)).toBe('2026');
    });
  });
});
