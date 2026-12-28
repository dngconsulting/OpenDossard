import {
  computeCateaFromBirthYear,
  normalizeSaison,
  parseElicenceCsv,
} from './fsgt-elicence.utils';

/** Année de naissance donnant `age` ans sur la saison courante (même base que la fonction). */
const birthYearForAge = (age: number): string => String(new Date().getFullYear() - age);

describe('computeCateaFromBirthYear', () => {
  it.each([
    [3, 'H', 'PUC'],
    [4, 'H', 'PUC'],
    [3, 'F', 'FPUC'],
    [4, 'F', 'FPUC'],
  ])('%i ans (%s) → Puceron %s', (age, gender, expected) => {
    expect(computeCateaFromBirthYear(birthYearForAge(age), gender)).toBe(expected);
  });

  it('les bornes voisines restent inchangées : 5 ans = Moustic, 2 ans = aucune catégorie', () => {
    expect(computeCateaFromBirthYear(birthYearForAge(5), 'H')).toBe('MO');
    expect(computeCateaFromBirthYear(birthYearForAge(5), 'F')).toBe('FMO');
    expect(computeCateaFromBirthYear(birthYearForAge(2), 'H')).toBe('');
  });

  it.each([
    [7, 'PO'],
    [9, 'PU'],
    [11, 'B'],
    [13, 'M'],
    [15, 'C'],
    [17, 'J'],
    [19, 'E'],
    [23, 'S'],
    [40, 'V'],
    [50, 'SV'],
    [60, 'A'],
    [70, 'SA'],
  ])('%i ans (H) → %s (non-régression)', (age, expected) => {
    expect(computeCateaFromBirthYear(birthYearForAge(age), 'H')).toBe(expected);
  });
});

describe('computeCateaFromBirthYear — saison de la licence', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each(['2026-12-12', '2027-06-01', '2030-01-01'])(
    'né en 2012, saison 2027 → Cadet, même si on est le %s',
    today => {
      jest.useFakeTimers().setSystemTime(new Date(today));
      expect(computeCateaFromBirthYear('2012', 'H', '2027')).toBe('C');
      expect(computeCateaFromBirthYear('2012', 'F', '2027')).toBe('FC');
    },
  );

  it('né en 2012, saison 2026 → Minime', () => {
    expect(computeCateaFromBirthYear('2012', 'H', '2026')).toBe('M');
  });

  it.each([undefined, '', 'abc'])('saison %p → repli sur l’année en cours', saison => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-12'));
    expect(computeCateaFromBirthYear('2012', 'H', saison)).toBe('M');
  });
});

describe('normalizeSaison', () => {
  it.each([
    ['2026', '2026'],
    ['2025-2026', '2026'],
    ['2025 - 2026', '2026'],
    [' 2025-2026 ', '2026'],
  ])('%p → %p', (input, expected) => {
    expect(normalizeSaison(input)).toBe(expected);
  });

  it('laisse undefined tel quel', () => {
    expect(normalizeSaison(undefined)).toBeUndefined();
  });
});

describe('parseElicenceCsv — saison', () => {
  it('gère dans un même fichier l’année simple et l’année double', () => {
    const csv = [
      'Code adhérent;Nom;Prénom;Genre;Nom Club;Saison',
      '1;DUPONT;Jean;M;VC TEST;2026',
      '2;MARTIN;Paul;M;VC TEST;2025-2026',
    ].join('\n');
    expect(parseElicenceCsv(csv).map(r => r.saison)).toEqual(['2026', '2026']);
  });
});

describe('parseElicenceCsv — colonnes obligatoires', () => {
  it.each([
    'Code adhérent;Nom;Prénom;Genre;Nom Club;Saison',
    'Numéro adhérent;Nom;Prénom;Civilité;Nom club;Saison',
  ])('accepte les variantes d’en-têtes : %s', header => {
    expect(parseElicenceCsv(`${header}\n1;DUPONT;Jean;M;VC TEST;2026`)).toHaveLength(1);
  });

  it('refuse le fichier en nommant les colonnes manquantes', () => {
    expect(() => parseElicenceCsv('Nom;Saison;Nom Club\nDUPONT;2026;VC TEST')).toThrow(
      'colonnes manquantes : Code adhérent, Prénom, Genre',
    );
  });
});
